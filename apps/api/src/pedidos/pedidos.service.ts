import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PromocionesService } from '../promociones/promociones.js';
import { aplicarPorcentaje, calcularCargaConTramos, calcularImpuestos, calcularPlataforma, formatearPesos, MOTIVOS_RECHAZO, siguienteEstado, type AccionPedido, type MotivoRechazo } from '@carga24/shared';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { impuestosDe, saldoCaja } from '../caja/balance.js';
import { bloquearCaja, SIN_TURNO, turnoAbiertoDe } from '../caja/candado.js';
import type { UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import { normalizarTelefono } from '../comun/telefono.js';
import { ConfiguracionService } from '../configuracion/configuracion.service.js';
import type { EstadoPedido, MedioPago, Prisma, TipoComprobante } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AlmacenArchivos } from './archivos.js';
import { EventosPedidos } from './eventos.service.js';

const nombre = { select: { id: true, nombreVisible: true, nombreUsuario: true } } as const;

export const INCLUIR_PEDIDO = {
  jugador: { select: { id: true, nombreUsuario: true, telefono: true, usuarioPlataforma: true, usuariosEnPlataformas: { select: { plataformaId: true, usuario: true } } } },
  plataforma: { select: { id: true, nombre: true } },
  cuenta: { select: { id: true, cbuCvu: true, alias: true, banco: true, titular: true, estado: true } },
  tomadoPor: nombre,
  verificadoPor: nombre,
  ejecutadoPor: nombre,
  comprobantes: { select: { id: true, tipo: true, mime: true, tamanoBytes: true, creadoEn: true }, orderBy: { creadoEn: 'asc' } },
  promocion: { select: { codigo: true, titulo: true, condiciones: true } },
} as const satisfies Prisma.PedidoInclude;

type PedidoCompleto = Prisma.PedidoGetPayload<{ include: typeof INCLUIR_PEDIDO }>;

const persona = (p: { id: string; nombreVisible: string | null; nombreUsuario: string | null } | null) =>
  p ? { id: p.id, nombre: p.nombreVisible ?? p.nombreUsuario ?? '' } : null;

export interface DatosNuevoPedido {
  tipo: 'carga' | 'retiro';
  jugadorId?: string;
  telefono?: string;
  plataformaId: string;
  /** Carga con recargo: lo que se acredita. Carga con descuento: lo que transfiere. Retiro: lo que se transfiere. */
  monto: number;
  medioPago: MedioPago;
  cuentaId?: string;
  nota?: string;
  /** Código de promo (solo cargas). El bono lo aplica el operador al acreditar. */
  codigoPromo?: string;
}

export interface OpcionesAlta {
  canal?: 'manual' | 'web';
  /** Comprobante ya guardado en disco, que se asocia al pedido en la misma transacción. */
  comprobante?: { clave: string; mime: string; tamanoBytes: number };
}

/** Aviso que recibe el jugador cuando su pedido se cierra. */
export function avisoParaJugador(id: number, tipo: 'carga' | 'retiro', estado: EstadoPedido, monto: number, motivo?: string): { titulo: string; texto: string } | null {
  if (estado === 'acreditado') return { titulo: `Tu carga #${id} fue acreditada`, texto: `Ya tenés ${formatearPesos(monto)} en tu usuario de la plataforma.` };
  if (estado === 'pagado') return { titulo: `Tu retiro #${id} fue pagado`, texto: `Te transferimos ${formatearPesos(monto)}.` };
  if (estado === 'rechazado') return { titulo: `Tu ${tipo} #${id} fue rechazado`, texto: motivo ?? 'Escribinos por WhatsApp si tenés dudas.' };
  return null;
}

export interface OpcionesTransicion {
  referenciaMovimiento?: string;
  motivo?: MotivoRechazo;
  detalle?: string;
}

/** Lo que mueve plata o fichas pide un turno abierto. Liberar y aprobar, no. */
const ACCIONES_CON_TURNO: ReadonlySet<AccionPedido> = new Set(['tomar', 'verificar', 'acreditar', 'pagar', 'rechazar']);

/** Zona horaria del negocio: "cerrados hoy" es el día en Argentina. */
export function inicioDelDia(ahora = new Date()): Date {
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(ahora);
  return new Date(`${fecha}T00:00:00-03:00`);
}

@Injectable()
export class PedidosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly configuracion: ConfiguracionService,
    private readonly eventos: EventosPedidos,
    private readonly archivos: AlmacenArchivos,
    private readonly promociones: PromocionesService,
  ) {}

  async parametros() {
    const [parametros, plataformas] = await Promise.all([
      this.configuracion.parametrosPedidos(),
      this.prisma.plataforma.findMany({
        where: { activa: true },
        select: { id: true, nombre: true, comisionRetiroPb: true, retiroDiasSinCarga: true, impuestosCarga: true, impuestosExtraccion: true },
        orderBy: { nombre: 'asc' },
      }),
    ]);
    return {
      ...parametros,
      plataformas: plataformas.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        retiro: { comisionPb: p.comisionRetiroPb, diasSinCarga: p.retiroDiasSinCarga },
        impuestosCarga: impuestosDe(p.impuestosCarga),
        impuestosExtraccion: impuestosDe(p.impuestosExtraccion),
      })),
    };
  }

  /** Pedidos abiertos y los que se cerraron hoy. */
  async cola() {
    const pedidos = await this.prisma.pedido.findMany({
      where: {
        OR: [
          { estado: { in: ['pendiente', 'en_proceso', 'espera_aprobacion', 'verificado'] } },
          { estado: { in: ['acreditado', 'pagado', 'rechazado'] }, actualizadoEn: { gte: inicioDelDia() } },
        ],
      },
      include: INCLUIR_PEDIDO,
      orderBy: { creadoEn: 'asc' },
      take: 500,
    });
    const { montos } = await this.configuracion.parametrosPedidos();
    return pedidos.map((p) => this.presentar(p, montos.retiroConAprobacionDesde));
  }

  async obtener(id: number) {
    const pedido = await this.prisma.pedido.findUnique({
      where: { id },
      include: {
        ...INCLUIR_PEDIDO,
        eventos: { orderBy: { creadoEn: 'asc' }, select: { id: true, de: true, a: true, nota: true, creadoEn: true, actorId: true } },
      },
    });
    if (!pedido) throw new NotFoundException(`No existe el pedido #${id}`);
    const actores = await this.prisma.usuario.findMany({
      where: { id: { in: pedido.eventos.flatMap((e) => (e.actorId ? [e.actorId] : [])) } },
      select: { id: true, nombreVisible: true, nombreUsuario: true, tipo: true },
    });
    const { montos } = await this.configuracion.parametrosPedidos();
    return {
      ...this.presentar(pedido, montos.retiroConAprobacionDesde),
      eventos: pedido.eventos.map(({ actorId, ...e }) => {
        const actor = actores.find((a) => a.id === actorId);
        return { ...e, actor: actor ? { id: actor.id, nombre: actor.nombreVisible ?? actor.nombreUsuario ?? '', tipo: actor.tipo } : null };
      }),
    };
  }

  // ---------- Alta manual (pedidos que llegan por WhatsApp) ----------

  async crear(datos: DatosNuevoPedido, actor: UsuarioAutenticado, ip?: string, extra: OpcionesAlta = {}) {
    const parametros = await this.configuracion.parametrosPedidos();
    const plataforma = await this.prisma.plataforma.findFirst({ where: { id: datos.plataformaId, activa: true } });
    if (!plataforma) throw new BadRequestException('Elegí una plataforma activa');

    // Jugador: el elegido, o el dueño del teléfono si ya tiene cuenta y el staff confirmó que ese
    // número es suyo. Si no está confirmado, el pedido queda solo con el teléfono y se le vincula
    // cuando se confirme.
    const telefono = datos.telefono ? normalizarTelefono(datos.telefono) : null;
    if (datos.telefono && !telefono) throw new BadRequestException('El teléfono no es válido');
    const jugador = datos.jugadorId
      ? await this.prisma.usuario.findFirst({ where: { id: datos.jugadorId, tipo: 'jugador' } })
      : telefono
        ? await this.prisma.usuario.findFirst({ where: { telefono, tipo: 'jugador', telefonoConfirmado: true } })
        : null;
    if (datos.jugadorId && !jugador) throw new BadRequestException('Ese jugador no existe');
    if (!jugador && !telefono) throw new BadRequestException('Elegí un jugador o escribí un teléfono');
    if (jugador?.estado === 'bloqueado') throw new ConflictException('Ese jugador está bloqueado');

    // Cuenta: de origen (carga) o de destino (retiro). Siempre del mismo jugador.
    let cuentaId: string | null = null;
    if (datos.medioPago === 'cuenta_registrada') {
      if (!jugador || !datos.cuentaId) throw new BadRequestException('Elegí una cuenta del jugador');
      const cuenta = await this.prisma.cuentaBancaria.findFirst({ where: { id: datos.cuentaId, usuarioId: jugador.id } });
      if (!cuenta) throw new BadRequestException('Esa cuenta no es del jugador');
      if (cuenta.estado === 'rechazada') throw new BadRequestException('Esa cuenta fue rechazada');
      if (datos.tipo === 'retiro' && cuenta.estado !== 'verificada') {
        throw new BadRequestException('Los retiros van solo a cuentas verificadas');
      }
      cuentaId = cuenta.id;
    } else if (datos.tipo === 'retiro' && datos.medioPago === 'otra_cuenta') {
      throw new BadRequestException('Los retiros van solo a cuentas verificadas del jugador o en efectivo');
    }

    let promo: { id: string; codigo: string } | null = null;
    if (datos.codigoPromo) {
      if (datos.tipo !== 'carga') throw new BadRequestException('Los códigos de promo son solo para cargas');
      if (actor.tipo === 'staff' && !actor.permisos.has('promos.aplicar')) throw new ForbiddenException('Te falta el permiso: promos.aplicar');
      promo = await this.promociones.validar(datos.codigoPromo);
    }

    const { montos, comision } = parametros;
    let importes: { monto: number; montoPagado: number | null; ganancia: number; comisionPb: number; impuesto: number; comisionPlataforma: number };
    let notaComision: string | undefined;
    if (datos.tipo === 'carga') {
      if (datos.monto < montos.cargaMinima || datos.monto > montos.cargaMaxima) {
        throw new BadRequestException(`La carga tiene que ser de ${formatearPesos(montos.cargaMinima)} a ${formatearPesos(montos.cargaMaxima)}`);
      }
      // Comisión por tramos según lo que transfiere el jugador; el % va sobre todo el monto.
      const calculo = calcularCargaConTramos(datos.monto, comision);
      // `monto` = el ticket: lo que la operadora carga en la plataforma y recibe el jugador entero.
      // La retención y la comisión de la plataforma son de la facturación con ella, cada una con su regla.
      const factura = calcularPlataforma(calculo.ticket, { retencionPb: plataforma.retencionPb, retencionIncluida: plataforma.retencionIncluida, comisionPb: plataforma.comisionPb });
      importes = {
        monto: calculo.ticket,
        montoPagado: calculo.pagado,
        ganancia: calculo.ganancia,
        comisionPb: calculo.porcentaje,
        impuesto: factura.retencion,
        comisionPlataforma: factura.comision,
      };
    } else {
      if (datos.monto < montos.retiroMinimo) throw new BadRequestException(`El retiro mínimo es de ${formatearPesos(montos.retiroMinimo)}`);
      // Comisión de retiro: solo para quien no cargó con nosotros (nunca, o en los últimos N días).
      // `montoPagado` = las fichas que pide; `monto` = lo que se le transfiere.
      // Cada plataforma tiene su comisión de retiro (ingreso de la agencia).
      const retiro = { comisionPb: plataforma.comisionRetiroPb, diasSinCarga: plataforma.retiroDiasSinCarga };
      // La comisión de la plataforma es sobre el neto cargado: las extracciones no la tocan.
      const comisionPlataforma = 0;
      const cobra = retiro.comisionPb > 0 && !(await this.cargoAntes(jugador?.id ?? null, telefono, retiro.diasSinCarga));
      if (cobra) {
        const cargo = aplicarPorcentaje(datos.monto, retiro.comisionPb);
        importes = { monto: datos.monto - cargo, montoPagado: datos.monto, ganancia: cargo, comisionPb: retiro.comisionPb, impuesto: 0, comisionPlataforma };
        notaComision = `Comisión de retiro ${String(retiro.comisionPb / 100).replace(".", ",")} %: no cargó con nosotros${retiro.diasSinCarga ? ` en los últimos ${retiro.diasSinCarga} días` : ''}`;
      } else {
        importes = { monto: datos.monto, montoPagado: null, ganancia: 0, comisionPb: 0, impuesto: 0, comisionPlataforma };
      }
    }

    // Impuestos del banco de la etapa (carga: sobre lo transferido; extracción: sobre lo que se le transfiere).
    // En efectivo no pasa por el banco.
    const base = datos.tipo === 'carga' ? (importes.montoPagado ?? importes.monto) : importes.monto;
    const impuestos =
      datos.medioPago === 'efectivo' ? { impuestos: [], total: 0 } : calcularImpuestos(base, impuestosDe(datos.tipo === 'carga' ? plataforma.impuestosCarga : plataforma.impuestosExtraccion));

    const canal = extra.canal ?? 'manual';
    const pedido = await this.prisma.$transaction(async (tx) => {
      if (actor.tipo === 'staff' && !actor.permisos.has('turnos.opcional') && !(await turnoAbiertoDe(tx, actor.id))) throw new ForbiddenException(SIN_TURNO);
      const creado = await tx.pedido.create({
        data: {
          tipo: datos.tipo,
          canal,
          medioPago: datos.medioPago,
          jugadorId: jugador?.id ?? null,
          telefono: jugador?.telefono ?? telefono,
          plataformaId: plataforma.id,
          cuentaId,
          modoComision: comision.modo,
          codigoPromo: promo?.codigo ?? null,
          promocionId: promo?.id ?? null,
          ...importes,
          impuestosOperacion: impuestos.total,
          impuestosDetalle: impuestos.impuestos,
        },
      });
      const notaInicial = canal === 'web' ? 'Pedido desde la web' : 'Registrado desde el panel';
      const nota = [datos.nota?.trim() || notaInicial, notaComision].filter(Boolean).join('. ');
      await tx.eventoPedido.create({ data: { pedidoId: creado.id, a: 'pendiente', actorId: actor.id, nota } });
      if (extra.comprobante) {
        await tx.comprobante.create({
          data: { pedidoId: creado.id, tipo: 'pago', claveAlmacenamiento: extra.comprobante.clave, mime: extra.comprobante.mime, tamanoBytes: extra.comprobante.tamanoBytes, subidoPorId: actor.id },
        });
      }
      await this.auditoria.registrar({ actorId: actor.id, accion: 'pedido.crear', entidad: 'pedido', entidadId: String(creado.id), datos: { tipo: datos.tipo, monto: importes.monto }, ip }, tx);
      return creado;
    });
    this.eventos.emitir({ tipo: 'pedido.creado', pedidoId: pedido.id, estado: pedido.estado, actorId: actor.id, jugadorId: pedido.jugadorId });
    return this.obtener(pedido.id);
  }

  /** ¿Tiene alguna carga acreditada (en los últimos `dias` días; 0 = alguna vez)? */
  async cargoAntes(jugadorId: string | null, telefono: string | null, dias: number): Promise<boolean> {
    if (!jugadorId && !telefono) return false;
    const carga = await this.prisma.pedido.findFirst({
      where: {
        tipo: 'carga',
        estado: 'acreditado',
        ...(jugadorId ? { jugadorId } : { telefono }),
        ...(dias > 0 ? { ejecutadoEn: { gte: new Date(Date.now() - dias * 24 * 3600_000) } } : {}),
      },
      select: { id: true },
    });
    return Boolean(carga);
  }

  // ---------- Cambios de estado ----------

  /**
   * Aplica una acción de forma atómica: la actualización solo prospera si el pedido sigue
   * en el estado (y la versión) que se leyó. Si dos personas actúan a la vez, gana una
   * y la otra recibe un 409 con lo que pasó.
   */
  async accionar(id: number, accion: AccionPedido, actor: UsuarioAutenticado, opciones: OpcionesTransicion = {}, ip?: string) {
    const { montos } = await this.configuracion.parametrosPedidos();

    const destinoFinal = await this.prisma
      .$transaction(async (tx) => {
        // Acreditar y pagar mueven la caja: van de a uno, para no cruzarse con un cierre de turno.
        if (accion === 'acreditar' || accion === 'pagar') await bloquearCaja(tx);
        const pedido = await tx.pedido.findUnique({ where: { id }, include: { tomadoPor: nombre, cuenta: true, comprobantes: true } });
        if (!pedido) throw new NotFoundException(`No existe el pedido #${id}`);
        const turno = ACCIONES_CON_TURNO.has(accion) ? await turnoAbiertoDe(tx, actor.id) : null;
        if (ACCIONES_CON_TURNO.has(accion) && !turno && !actor.permisos.has('turnos.opcional')) throw new ForbiddenException(SIN_TURNO);

        // Validar un retiro grande lo manda a aprobación en lugar de a "por pagar".
        const accionReal: AccionPedido =
          accion === 'verificar' && pedido.tipo === 'retiro' && pedido.monto >= montos.retiroConAprobacionDesde ? 'enviar_a_aprobacion' : accion;
        const destino = siguienteEstado(pedido.tipo, pedido.estado, accionReal);
        if (!destino) throw new ConflictException(this.explicarEstado(pedido.id, pedido.estado, pedido.tomadoPor));

        const esDelActor = pedido.tomadoPorId === actor.id;
        const requiereSerQuienLoTomo = accion === 'liberar' || accion === 'verificar' || (accion === 'rechazar' && pedido.estado === 'en_proceso');
        if (requiereSerQuienLoTomo && !esDelActor) {
          throw new ForbiddenException(`Lo tomó ${persona(pedido.tomadoPor)?.nombre ?? 'otra persona'}: solo esa persona puede seguir con este pedido`);
        }

        const ahora = new Date();
        const datos: Prisma.PedidoUpdateManyMutationInput & { tomadoPorId?: string | null; verificadoPorId?: string; ejecutadoPorId?: string; turnoId?: string } = {};
        let nota: string | undefined;
        switch (accion) {
          case 'tomar':
            Object.assign(datos, { tomadoPorId: actor.id, tomadoEn: ahora });
            break;
          case 'liberar':
            Object.assign(datos, { tomadoPorId: null, tomadoEn: null });
            break;
          case 'verificar': {
            const referencia = opciones.referenciaMovimiento?.trim();
            if (pedido.tipo === 'carga' && pedido.medioPago !== 'efectivo' && !referencia) {
              throw new BadRequestException('Escribí el número de operación del banco');
            }
            if (referencia) {
              const usado = await tx.pedido.findFirst({ where: { referenciaMovimiento: referencia, id: { not: id } }, select: { id: true } });
              if (usado) throw new ConflictException(`Ese número de operación ya se usó en el pedido #${usado.id}`);
            }
            Object.assign(datos, { referenciaMovimiento: referencia || null, verificadoPorId: actor.id, verificadoEn: ahora });
            nota = referencia ? `Operación ${referencia}` : undefined;
            if (accionReal === 'enviar_a_aprobacion') nota = `${nota ? `${nota}. ` : ''}Supera el límite: espera aprobación`;
            break;
          }
          case 'acreditar':
          case 'pagar':
            if (accion === 'pagar' && pedido.medioPago !== 'efectivo' && !pedido.comprobantes.some((c) => c.tipo === 'retiro')) {
              throw new BadRequestException('Adjuntá el comprobante de la transferencia antes de marcarlo pagado');
            }
            // Cuenta en la caja del turno de quien lo acredita o paga.
            // Sin turno (permiso turnos.opcional) va directo a la caja, más abajo.
            Object.assign(datos, { ejecutadoPorId: actor.id, ejecutadoEn: ahora, ...(turno ? { turnoId: turno.id } : {}) });
            break;
          case 'rechazar': {
            if (!opciones.motivo) throw new BadRequestException('Elegí un motivo');
            const detalle = opciones.detalle?.trim();
            datos.motivoRechazo = detalle ? `${MOTIVOS_RECHAZO[opciones.motivo]}: ${detalle}` : MOTIVOS_RECHAZO[opciones.motivo];
            nota = datos.motivoRechazo;
            break;
          }
        }

        const { count } = await tx.pedido.updateMany({
          where: { id, estado: pedido.estado, version: pedido.version, ...(accion === 'tomar' ? { tomadoPorId: null } : {}) },
          data: { ...datos, estado: destino, version: { increment: 1 } },
        });
        if (count === 0) {
          const actual = await tx.pedido.findUnique({ where: { id }, include: { tomadoPor: nombre } });
          throw new ConflictException(actual ? this.explicarEstado(id, actual.estado, actual.tomadoPor) : 'El pedido cambió. Actualizá la cola.');
        }

        if ((accion === 'acreditar' || accion === 'pagar') && !turno) {
          const monto = pedido.tipo === 'carga' ? (pedido.montoPagado ?? pedido.monto) : -pedido.monto;
          const saldo = await saldoCaja(tx);
          await tx.movimientoCaja.create({
            data: { tipo: 'pedido_sin_turno', monto, saldoPosterior: saldo + monto, pedidoId: id, nota: `${pedido.tipo === 'carga' ? 'Carga' : 'Retiro'} #${id} sin turno`, creadoPorId: actor.id, creadoEn: ahora },
          });
          // Los impuestos del banco de esa transferencia salen enseguida, en un movimiento aparte.
          if (pedido.impuestosOperacion > 0) {
            await tx.movimientoCaja.create({
              data: {
                tipo: 'impuestos',
                monto: -pedido.impuestosOperacion,
                saldoPosterior: saldo + monto - pedido.impuestosOperacion,
                nota: `Impuestos del banco de la ${pedido.tipo === 'carga' ? 'carga' : 'extracción'} #${id}`,
                creadoPorId: actor.id,
                creadoEn: ahora,
              },
            });
          }
        }

        // El primer pago confirmado desde una cuenta pendiente la verifica.
        if (accion === 'verificar' && pedido.tipo === 'carga' && pedido.cuenta?.estado === 'pendiente') {
          await tx.cuentaBancaria.update({ where: { id: pedido.cuenta.id }, data: { estado: 'verificada', verificadaConPedidoId: id } });
          nota = `${nota ? `${nota}. ` : ''}Cuenta verificada con este pago`;
        }

        await tx.eventoPedido.create({ data: { pedidoId: id, de: pedido.estado, a: destino, actorId: actor.id, nota } });
        const aviso = avisoParaJugador(pedido.id, pedido.tipo, destino, pedido.monto, datos.motivoRechazo as string | undefined);
        if (pedido.jugadorId && aviso) await tx.notificacion.create({ data: { usuarioId: pedido.jugadorId, pedidoId: id, ...aviso } });
        await this.auditoria.registrar(
          { actorId: actor.id, accion: `pedido.${accionReal}`, entidad: 'pedido', entidadId: String(id), datos: { de: pedido.estado, a: destino, ...(nota ? { nota } : {}) }, ip },
          tx,
        );
        return { destino, jugadorId: pedido.jugadorId };
      })
      .catch((error: unknown) => {
        if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Ese número de operación ya se usó en otro pedido');
        throw error;
      });
    // Se avisa recién con el cambio guardado, así quien recarga la cola ya lo ve.
    this.eventos.emitir({ tipo: 'pedido.actualizado', pedidoId: id, estado: destinoFinal.destino, actorId: actor.id, jugadorId: destinoFinal.jugadorId });
    return this.obtener(id);
  }

  private explicarEstado(id: number, estado: EstadoPedido, tomadoPor: { id: string; nombreVisible: string | null; nombreUsuario: string | null } | null): string {
    if (estado === 'en_proceso' && tomadoPor) return `El pedido #${id} ya lo tomó ${persona(tomadoPor)?.nombre}`;
    const textos: Record<EstadoPedido, string> = {
      pendiente: 'está pendiente',
      en_proceso: 'está en proceso',
      espera_aprobacion: 'espera aprobación',
      verificado: 'ya está verificado',
      acreditado: 'ya está acreditado',
      pagado: 'ya está pagado',
      rechazado: 'ya está rechazado',
    };
    return `El pedido #${id} ${textos[estado]}: actualizá la cola`;
  }

  // ---------- Comprobantes ----------

  async adjuntar(id: number, tipo: TipoComprobante, archivo: { buffer: Buffer; size: number }, actor: UsuarioAutenticado, ip?: string) {
    const pedido = await this.prisma.pedido.findUnique({ where: { id } });
    if (!pedido) throw new NotFoundException(`No existe el pedido #${id}`);
    if (['acreditado', 'pagado', 'rechazado'].includes(pedido.estado)) throw new ConflictException('El pedido ya está cerrado');
    if (tipo === 'retiro' && pedido.tipo !== 'retiro') throw new BadRequestException('El comprobante de retiro va solo en retiros');
    const { clave, mime } = await this.archivos.guardar(archivo.buffer);
    const comprobante = await this.prisma.comprobante.create({
      data: { pedidoId: id, tipo, claveAlmacenamiento: clave, mime, tamanoBytes: archivo.size, subidoPorId: actor.id },
      select: { id: true, tipo: true, mime: true, tamanoBytes: true, creadoEn: true },
    });
    await this.auditoria.registrar({ actorId: actor.id, accion: 'pedido.comprobante', entidad: 'pedido', entidadId: String(id), datos: { comprobanteId: comprobante.id, tipo }, ip });
    this.eventos.emitir({ tipo: 'pedido.actualizado', pedidoId: id, estado: pedido.estado, actorId: actor.id, jugadorId: pedido.jugadorId });
    return comprobante;
  }

  async archivoComprobante(comprobanteId: string) {
    const comprobante = await this.prisma.comprobante.findUnique({ where: { id: comprobanteId } });
    if (!comprobante) throw new NotFoundException('No existe ese comprobante');
    return { comprobante, flujo: this.archivos.leer(comprobante.claveAlmacenamiento) };
  }

  // ---------- Presentación ----------

  presentar(p: PedidoCompleto, limiteAprobacion: number) {
    return {
      id: p.id,
      tipo: p.tipo,
      estado: p.estado,
      canal: p.canal,
      medioPago: p.medioPago,
      monto: p.monto,
      montoPagado: p.montoPagado,
      ganancia: p.ganancia,
      comisionPb: p.comisionPb,
      modoComision: p.modoComision,
      // Impuestos del banco de esta transferencia (no los paga el jugador: salen de la caja).
      impuestosOperacion: p.impuestosOperacion,
      impuestosDetalle: p.impuestosDetalle,
      referenciaMovimiento: p.referenciaMovimiento,
      motivoRechazo: p.motivoRechazo,
      telefono: p.telefono,
      jugador: p.jugador ? { id: p.jugador.id, nombreUsuario: p.jugador.nombreUsuario, telefono: p.jugador.telefono, usuarioPlataforma: p.jugador.usuarioPlataforma } : null,
      // Su usuario en la plataforma de este pedido (si lo cargó); si no, el de registro.
      usuarioEnPlataforma: p.jugador ? (p.jugador.usuariosEnPlataformas.find((u) => u.plataformaId === p.plataforma.id)?.usuario ?? p.jugador.usuarioPlataforma) : null,
      plataforma: p.plataforma,
      cuenta: p.cuenta,
      tomadoPor: persona(p.tomadoPor),
      tomadoEn: p.tomadoEn,
      verificadoPor: persona(p.verificadoPor),
      verificadoEn: p.verificadoEn,
      ejecutadoPor: persona(p.ejecutadoPor),
      ejecutadoEn: p.ejecutadoEn,
      comprobantes: p.comprobantes,
      promo: p.promocion,
      requiereAprobacion: p.tipo === 'retiro' && p.monto >= limiteAprobacion,
      creadoEn: p.creadoEn,
      actualizadoEn: p.actualizadoEn,
    };
  }
}
