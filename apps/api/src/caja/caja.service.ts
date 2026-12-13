import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { calcularImpuestos, formatearPesos } from '@carga24/shared';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import type { Prisma } from '../generated/prisma/client.js';
import { EventosPedidos } from '../pedidos/eventos.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { balance, comisionDelPeriodo, efectivo, impuestosDe, impuestosDelTurno, inicioDeSemana, saldoCaja, type Balance } from './balance.js';
import { bloquearCaja, turnoAbiertoDe } from './candado.js';
import type { DatosAjuste, DatosArqueo, DatosCierre, DatosLiquidacionTurnos, DatosPeriodo, DatosRendicion, DatosRetiroDueno } from './esquemas.js';
import { inicioDeFecha } from '../reportes/fechas.js';

type Tx = Prisma.TransactionClient;

const nombreDe = (u: { nombreVisible: string | null; nombreUsuario: string | null } | null) => (u ? (u.nombreVisible ?? u.nombreUsuario ?? '') : null);
const PERSONA = { select: { id: true, nombreVisible: true, nombreUsuario: true } } as const;

type MovimientoConDatos = Prisma.MovimientoCajaGetPayload<{ include: { creadoPor: typeof PERSONA; turno: { include: { usuario: typeof PERSONA } } } }>;

/** "08/12 06:00" en hora de Argentina. */
const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
const fechaCorta = (fecha: Date) => FORMATO_FECHA.format(fecha).replace(',', '');

/** Pedidos que cuentan para la caja y la plataforma: los acreditados o pagados. */
const CERRADOS = { estado: { in: ['acreditado', 'pagado'] } } satisfies Prisma.PedidoWhereInput;

const LIQUIDACION = {
  include: {
    creadoPor: { select: { id: true, nombreVisible: true, nombreUsuario: true } },
    turnos: { include: { usuario: { select: { id: true, nombreVisible: true, nombreUsuario: true } } }, orderBy: { cerradoEn: 'asc' } },
    rendicion: { select: { id: true, creadoEn: true } },
  },
} as const satisfies Prisma.LiquidacionTurnosDefaultArgs;

type LiquidacionConDatos = Prisma.LiquidacionTurnosGetPayload<typeof LIQUIDACION>;

/** Una liquidación de turnos con sus cierres y lo que queda para rendir (en fichas). */
function presentarLiquidacion({ creadoPor, creadoPorId: _c, turnos, rendicion, rendicionId: _r, ...l }: LiquidacionConDatos) {
  return {
    ...l,
    aRendir: l.cargasNetas - l.retirosFichas,
    creadoPor: nombreDe(creadoPor),
    rendicion,
    turnos: turnos.map((t) => ({
      id: t.id,
      usuario: nombreDe(t.usuario),
      abiertoEn: t.abiertoEn,
      cerradoEn: t.cerradoEn,
      resultado: t.resultado - impuestosDelTurno(t),
      cargasNetas: t.cargasNetas,
      retirosFichas: t.retirosFichas,
    })),
  };
}

function presentarMovimiento(m: MovimientoConDatos) {
  return {
    id: m.id,
    tipo: m.tipo,
    monto: m.monto,
    saldoPosterior: m.saldoPosterior,
    nota: m.nota,
    creadoEn: m.creadoEn,
    creadoPor: nombreDe(m.creadoPor),
    pedidoId: m.pedidoId,
    turno: m.turno ? { id: m.turno.id, usuario: nombreDe(m.turno.usuario), abiertoEn: m.turno.abiertoEn, cerradoEn: m.turno.cerradoEn } : null,
  };
}

function presentarArqueo({ creadoPor, creadoPorId: _c, ...a }: Prisma.ArqueoGetPayload<{ include: { creadoPor: typeof PERSONA } }>) {
  return { ...a, cuentas: a.cuentas as { nombre: string; monto: number }[], creadoPor: nombreDe(creadoPor) };
}

type TurnoConPersonas = Prisma.TurnoGetPayload<{ include: { usuario: typeof PERSONA; cerradoPor: typeof PERSONA } }>;

@Injectable()
export class CajaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly eventos: EventosPedidos,
  ) {}

  private presentarTurno(t: TurnoConPersonas, b: Balance & { efectivoCobrado: number; efectivoPagado: number; impuestosComision: number; comisionNeta: number }) {
    return {
      id: t.id,
      usuario: { id: t.usuario.id, nombre: nombreDe(t.usuario) },
      abiertoEn: t.abiertoEn,
      cerradoEn: t.cerradoEn,
      cerradoPor: t.cerradoPor ? { id: t.cerradoPor.id, nombre: nombreDe(t.cerradoPor) } : null,
      cajaAlAbrir: t.cajaAlAbrir,
      cajaAlCerrar: t.cajaAlCerrar,
      saldoInformado: t.saldoInformado,
      ticketPlataforma: t.ticketPlataforma,
      extraccionesPlataforma: t.extraccionesPlataforma,
      nota: t.nota,
      ...b,
    };
  }

  /** Balance de un turno: el congelado si está cerrado, el de este momento si sigue abierto. */
  private async conBalance(t: TurnoConPersonas) {
    // La comisión de la plataforma no se congela en el turno: cada pedido guarda la suya y no cambia.
    // Es una estimación: la plataforma la paga (menos sus impuestos) recién al rendir.
    const c = await comisionDelPeriodo(this.prisma, { turnoId: t.id });
    const b: Balance = t.cerradoEn
      ? { cantidadCargas: t.cantidadCargas, cantidadRetiros: t.cantidadRetiros, ingresos: t.ingresos, comision: t.comision, cargasNetas: t.cargasNetas, premios: t.premios, retirosFichas: t.retirosFichas, impuesto: t.impuesto, comisionPlataforma: c.bruta, impuestosCargas: t.impuestosCargas, impuestosExtracciones: t.impuestosExtracciones, resultado: t.resultado }
      : await balance(this.prisma, { turnoId: t.id });
    return this.presentarTurno(t, { ...b, comisionPlataforma: c.bruta, impuestosComision: c.totalImpuestos, comisionNeta: c.neta, ...(await efectivo(this.prisma, { turnoId: t.id })) });
  }

  // ---------- Turnos ----------

  /** Lo que necesita la cola: mi turno abierto, el saldo de la caja y el último cierre. */
  async actual(actor: UsuarioAutenticado) {
    const [turno, caja, ultimo] = await Promise.all([
      this.prisma.turno.findFirst({ where: { usuarioId: actor.id, cerradoEn: null }, include: { usuario: PERSONA, cerradoPor: PERSONA } }),
      saldoCaja(this.prisma),
      this.prisma.turno.findFirst({ where: { cerradoEn: { not: null } }, orderBy: { cerradoEn: 'desc' }, include: { usuario: PERSONA } }),
    ]);
    return {
      turno: turno ? await this.conBalance(turno) : null,
      // Quien tiene turnos.opcional opera sin turno (puede abrir uno igual).
      requiereTurno: !actor.permisos.has('turnos.opcional'),
      caja,
      ultimoCierre: ultimo ? { usuario: nombreDe(ultimo.usuario), cerradoEn: ultimo.cerradoEn } : null,
    };
  }

  async abrir(actor: UsuarioAutenticado, ip?: string) {
    try {
      await this.prisma.$transaction(async (tx) => {
        if (await turnoAbiertoDe(tx, actor.id)) throw new ConflictException('Ya tenés un turno abierto');
        const turno = await tx.turno.create({ data: { usuarioId: actor.id, cajaAlAbrir: await saldoCaja(tx) } });
        await this.auditoria.registrar({ actorId: actor.id, accion: 'turno.abrir', entidad: 'turno', entidadId: turno.id, ip }, tx);
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Ya tenés un turno abierto');
      throw error;
    }
    return this.actual(actor);
  }

  private puedeVer(turno: { usuarioId: string }, actor: UsuarioAutenticado): boolean {
    return turno.usuarioId === actor.id || actor.permisos.has('caja.ver') || actor.permisos.has('turnos.cerrar_ajenos');
  }

  /** Detalle para cerrar o revisar un turno, con los pedidos que quedaron a mitad de camino. */
  async resumen(id: string, actor: UsuarioAutenticado) {
    const turno = await this.prisma.turno.findUnique({ where: { id }, include: { usuario: PERSONA, cerradoPor: PERSONA } });
    if (!turno || !this.puedeVer(turno, actor)) throw new NotFoundException('No existe ese turno');
    const [presentado, tomados, abiertos, caja] = await Promise.all([
      this.conBalance(turno),
      turno.cerradoEn
        ? Promise.resolve([])
        : this.prisma.pedido.findMany({ where: { estado: 'en_proceso', tomadoPorId: turno.usuarioId }, select: { id: true, tipo: true, monto: true }, orderBy: { id: 'asc' } }),
      this.prisma.pedido.count({ where: { estado: { in: ['pendiente', 'en_proceso', 'espera_aprobacion', 'verificado'] } } }),
      saldoCaja(this.prisma),
    ]);
    return {
      ...presentado,
      // Si se cerrara ahora: la caja actual más el resultado del turno, menos los impuestos del banco.
      cajaAlCerrar: turno.cerradoEn ? turno.cajaAlCerrar : caja + presentado.resultado - impuestosDelTurno(presentado),
      cajaAntes: turno.cerradoEn ? (turno.cajaAlCerrar ?? 0) - turno.resultado + impuestosDelTurno(turno) : caja,
      tomados,
      pedidosAbiertos: abiertos,
    };
  }

  /** Comprobante del turno, estilo ticket: el resumen y cada pedido que se acreditó o pagó en él. */
  async comprobante(id: string, actor: UsuarioAutenticado) {
    const resumen = await this.resumen(id, actor);
    const pedidos = await this.prisma.pedido.findMany({
      where: { turnoId: id, estado: { in: ['acreditado', 'pagado'] } },
      orderBy: { ejecutadoEn: 'asc' },
      select: {
        id: true, tipo: true, canal: true, medioPago: true, monto: true, montoPagado: true, ganancia: true, impuesto: true, impuestosOperacion: true, ejecutadoEn: true,
        jugador: { select: { nombreUsuario: true, telefono: true } },
        telefono: true,
      },
    });
    return {
      ...resumen,
      pedidos: pedidos.map(({ jugador, telefono, ...p }) => ({ ...p, jugador: jugador?.nombreUsuario ?? jugador?.telefono ?? telefono })),
    };
  }

  async listarTurnos() {
    const turnos = await this.prisma.turno.findMany({ include: { usuario: PERSONA, cerradoPor: PERSONA }, orderBy: { abiertoEn: 'desc' }, take: 100 });
    return Promise.all(turnos.map((t) => this.conBalance(t)));
  }

  /**
   * Cierra el turno: libera los pedidos que la persona dejó tomados, congela el balance
   * y suma el resultado a la caja. Un turno cerrado no se modifica más.
   */
  async cerrar(id: string, datos: DatosCierre, actor: UsuarioAutenticado, ip?: string) {
    const liberados = await this.prisma.$transaction(async (tx) => {
      await bloquearCaja(tx);
      const turno = await tx.turno.findUnique({ where: { id } });
      if (!turno || !this.puedeVer(turno, actor)) throw new NotFoundException('No existe ese turno');
      if (turno.usuarioId !== actor.id && !actor.permisos.has('turnos.cerrar_ajenos')) throw new ForbiddenException('Te falta el permiso: turnos.cerrar_ajenos');
      if (turno.cerradoEn) throw new ConflictException('Ese turno ya está cerrado');

      const tomados = await tx.pedido.findMany({ where: { estado: 'en_proceso', tomadoPorId: turno.usuarioId }, select: { id: true, version: true, jugadorId: true } });
      for (const p of tomados) {
        const { count } = await tx.pedido.updateMany({
          where: { id: p.id, estado: 'en_proceso', version: p.version },
          data: { estado: 'pendiente', tomadoPorId: null, tomadoEn: null, version: { increment: 1 } },
        });
        if (count === 1) await tx.eventoPedido.create({ data: { pedidoId: p.id, de: 'en_proceso', a: 'pendiente', actorId: actor.id, nota: 'Liberado al cerrar el turno' } });
      }

      const b = await balance(tx, { turnoId: id });
      const saldo = await saldoCaja(tx);
      // Los impuestos del banco de las transferencias del turno salen de la caja en un movimiento aparte.
      const impuestos = impuestosDelTurno(b);
      const cajaAlCerrar = saldo + b.resultado - impuestos;
      const ahora = new Date();
      const { count } = await tx.turno.updateMany({
        where: { id, cerradoEn: null },
        data: {
          // La comisión de la plataforma queda en cada pedido; el turno no tiene esa columna.
          ...{ ...b, comisionPlataforma: undefined },
          cerradoEn: ahora,
          cerradoPorId: actor.id,
          cajaAlCerrar,
          saldoInformado: datos.saldoInformado ?? null,
          ticketPlataforma: datos.ticketPlataforma ?? null,
          extraccionesPlataforma: datos.extraccionesPlataforma ?? null,
          nota: datos.nota || null,
        },
      });
      if (count === 0) throw new ConflictException('Ese turno ya está cerrado');
      await tx.movimientoCaja.create({ data: { tipo: 'cierre_turno', monto: b.resultado, saldoPosterior: saldo + b.resultado, turnoId: id, creadoPorId: actor.id, creadoEn: ahora } });
      if (impuestos > 0) {
        const quien = await tx.usuario.findUnique({ where: { id: turno.usuarioId }, select: PERSONA.select });
        await tx.movimientoCaja.create({
          data: {
            tipo: 'impuestos',
            monto: -impuestos,
            saldoPosterior: cajaAlCerrar,
            nota: `Impuestos del banco de las transferencias del turno de ${quien ? nombreDe(quien) : 'alguien'}`,
            creadoPorId: actor.id,
            // Un instante después del cierre, para que quede debajo en la lista.
            creadoEn: new Date(ahora.getTime() + 1),
          },
        });
      }
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'turno.cerrar',
          entidad: 'turno',
          entidadId: id,
          datos: {
            ...b,
            cajaAlCerrar,
            ...(datos.saldoInformado !== undefined ? { saldoInformado: datos.saldoInformado } : {}),
            ...(datos.ticketPlataforma !== undefined ? { ticketPlataforma: datos.ticketPlataforma } : {}),
            ...(datos.extraccionesPlataforma !== undefined ? { extraccionesPlataforma: datos.extraccionesPlataforma } : {}),
          },
          ip,
        },
        tx,
      );
      return tomados;
    });
    for (const p of liberados) this.eventos.emitir({ tipo: 'pedido.actualizado', pedidoId: p.id, estado: 'pendiente', actorId: actor.id, jugadorId: p.jugadorId });
    return this.resumen(id, actor);
  }

  // ---------- Caja ----------

  /** Lo operado sin turno (por quien tiene turnos.opcional) que todavía no entró en una liquidación. */
  private async sinTurnoSinLiquidar(tx: Pick<Tx, 'pedido'>) {
    const donde = { turnoId: null, liquidacionTurnosId: null, ...CERRADOS } satisfies Prisma.PedidoWhereInput;
    const [b, primero] = await Promise.all([balance(tx, donde), tx.pedido.findFirst({ where: donde, orderBy: { ejecutadoEn: 'asc' }, select: { ejecutadoEn: true } })]);
    const cantidad = b.cantidadCargas + b.cantidadRetiros;
    return { cantidad, desde: primero?.ejecutadoEn ?? null, resultado: b.resultado - impuestosDelTurno(b), cargasNetas: b.cargasNetas, retirosFichas: b.retirosFichas };
  }

  async caja() {
    const [saldo, abiertos, sinLiquidar, sinTurno, semana, movimientos, impuestosRetiro, liquidaciones] = await Promise.all([
      saldoCaja(this.prisma),
      this.prisma.turno.findMany({ where: { cerradoEn: null }, include: { usuario: PERSONA, cerradoPor: PERSONA }, orderBy: { abiertoEn: 'asc' } }),
      this.prisma.turno.findMany({ where: { cerradoEn: { not: null }, liquidacionId: null }, include: { usuario: PERSONA, cerradoPor: PERSONA }, orderBy: { cerradoEn: 'asc' } }),
      this.sinTurnoSinLiquidar(this.prisma),
      comisionDelPeriodo(this.prisma, { ...CERRADOS, ejecutadoEn: { gte: inicioDeSemana() } }),
      this.prisma.movimientoCaja.findMany({ include: { creadoPor: PERSONA, turno: { include: { usuario: PERSONA } } }, orderBy: { creadoEn: 'desc' }, take: 50 }),
      this.prisma.configuracion.findUnique({ where: { clave: 'liquidacion.impuestos' } }),
      this.prisma.liquidacionTurnos.findMany({ ...LIQUIDACION, orderBy: { creadoEn: 'desc' }, take: 30 }),
    ]);
    return {
      saldo,
      // Para mostrar al retirar cuánto sale con los impuestos.
      impuestosRetiro: impuestosDe(impuestosRetiro?.valor),
      // Comisión de la plataforma por lo operado desde el lunes: bruta, sus impuestos y lo que queda (se cobra al rendir).
      comisionSemana: { bruta: semana.bruta, impuestos: semana.totalImpuestos, neta: semana.neta },
      turnosAbiertos: await Promise.all(abiertos.map((t) => this.conBalance(t))),
      turnosSinLiquidar: await Promise.all(sinLiquidar.map((t) => this.conBalance(t))),
      sinTurnoSinLiquidar: sinTurno,
      liquidaciones: liquidaciones.map(presentarLiquidacion),
      movimientos: movimientos.map(presentarMovimiento),
    };
  }

  /**
   * Liquida turnos: agrupa los cierres elegidos (y, si se pide, lo operado sin turno que falta liquidar) y
   * congela sus totales. No mueve plata: la plata sale de la caja al rendir a la plataforma.
   */
  async liquidarTurnos(datos: DatosLiquidacionTurnos, actor: UsuarioAutenticado, ip?: string) {
    await this.prisma.$transaction(async (tx) => {
      await bloquearCaja(tx);
      const turnos = await tx.turno.findMany({ where: { id: { in: datos.turnos } }, orderBy: { abiertoEn: 'asc' } });
      if (turnos.length !== datos.turnos.length) throw new NotFoundException('Alguno de esos turnos no existe');
      const abierto = turnos.find((t) => !t.cerradoEn);
      if (abierto) throw new ConflictException('Hay un turno abierto: primero hay que cerrarlo');
      if (turnos.some((t) => t.liquidacionId)) throw new ConflictException('Alguno de esos turnos ya está liquidado. Actualizá la página.');
      const sinTurno = datos.incluirSinTurno
        ? await tx.pedido.findMany({ where: { turnoId: null, liquidacionTurnosId: null, ...CERRADOS }, select: { id: true, ejecutadoEn: true } })
        : [];
      if (turnos.length === 0 && sinTurno.length === 0) throw new BadRequestException('No hay nada para liquidar');

      const ahora = new Date();
      const fechas = [...turnos.flatMap((t) => [t.abiertoEn, t.cerradoEn!]), ...sinTurno.map((p) => p.ejecutadoEn ?? ahora)];
      const liquidacion = await tx.liquidacionTurnos.create({
        data: {
          desde: new Date(Math.min(...fechas.map((f) => f.getTime()))),
          hasta: new Date(Math.max(...fechas.map((f) => f.getTime()))),
          cantidadTurnos: turnos.length,
          cantidadSinTurno: sinTurno.length,
          nota: datos.nota || null,
          creadoPorId: actor.id,
          creadoEn: ahora,
        },
      });
      await tx.turno.updateMany({ where: { id: { in: turnos.map((t) => t.id) } }, data: { liquidacionId: liquidacion.id } });
      await tx.pedido.updateMany({
        where: { OR: [{ turnoId: { in: turnos.map((t) => t.id) } }, { id: { in: sinTurno.map((p) => p.id) } }] },
        data: { liquidacionTurnosId: liquidacion.id },
      });
      // Los totales salen de los pedidos que quedaron adentro (los de un turno cerrado ya no cambian).
      const donde = { liquidacionTurnosId: liquidacion.id };
      const [b, c] = await Promise.all([balance(tx, donde), comisionDelPeriodo(tx, donde)]);
      const totales = {
        resultado: b.resultado - impuestosDelTurno(b),
        cargasNetas: b.cargasNetas,
        retirosFichas: b.retirosFichas,
        retencion: b.impuesto,
        comisionPlataforma: c.bruta,
        impuestosComision: c.totalImpuestos,
        comisionNeta: c.neta,
      };
      await tx.liquidacionTurnos.update({ where: { id: liquidacion.id }, data: totales });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'caja.liquidar_turnos', entidad: 'liquidacion_turnos', entidadId: liquidacion.id, datos: { turnos: turnos.map((t) => t.id), sinTurno: sinTurno.length, ...totales }, ip },
        tx,
      );
    });
    return this.caja();
  }

  // ---------- Arqueo ----------

  /**
   * Lo que tendría que haber en la caja al final del período, como la planilla:
   *   Saldo inicial + cierres de turno + pedidos sin turno ± ajustes − retiros del dueño − rendiciones a Palpitos
   *   − impuestos del banco = Tenés que tener (banco + efectivo; el Mercado Pago de extracciones va aparte).
   * Cuenta cada movimiento por su fecha (un turno cuenta el día que se cierra). Al lado, lo de la plataforma
   * (Ticket, Extracciones, RDO neto) de esos mismos turnos y pedidos, para compararlo con su ticket.
   */
  private async calcularArqueo(tx: Pick<Tx, 'movimientoCaja' | 'turno' | 'pedido' | 'configuracion'>, periodo: DatosPeriodo) {
    const desde = inicioDeFecha(periodo.desde);
    const hasta = new Date(inicioDeFecha(periodo.hasta).getTime() + 24 * 3600_000);
    const enPeriodo = { gte: desde, lt: hasta };
    const [inicial, porTipo, movimientos, turnos, sinTurno, abiertos, enEfectivo, fondo, sinDevolver] = await Promise.all([
      tx.movimientoCaja.aggregate({ where: { creadoEn: { lt: desde } }, _sum: { monto: true } }),
      tx.movimientoCaja.groupBy({ by: ['tipo'], where: { creadoEn: enPeriodo }, _sum: { monto: true }, _count: { _all: true } }),
      tx.movimientoCaja.findMany({ where: { creadoEn: enPeriodo }, include: { creadoPor: PERSONA, turno: { include: { usuario: PERSONA } } }, orderBy: { creadoEn: 'desc' }, take: 1000 }),
      tx.turno.findMany({ where: { cerradoEn: enPeriodo }, include: { usuario: PERSONA, cerradoPor: PERSONA }, orderBy: { cerradoEn: 'asc' } }),
      balance(tx, { turnoId: null, ejecutadoEn: enPeriodo }),
      tx.turno.findMany({ where: { cerradoEn: null, abiertoEn: { lt: hasta } }, include: { usuario: PERSONA } }),
      // Lo mismo que cuenta en la caja: los pedidos de los turnos cerrados en el período y los operados sin turno.
      efectivo(tx, { OR: [{ turno: { cerradoEn: enPeriodo } }, { turnoId: null, ejecutadoEn: enPeriodo }] }),
      tx.configuracion.findUnique({ where: { clave: 'caja.fondo_extracciones' } }),
      // Extracciones pagadas por transferencia en turnos que siguen abiertos: salieron del Mercado Pago
      // y se le devuelven desde el banco recién al cerrar el turno.
      tx.pedido.aggregate({
        where: { tipo: 'retiro', estado: 'pagado', turno: { cerradoEn: null }, ejecutadoEn: { lt: hasta }, NOT: { medioPago: 'efectivo' } },
        _sum: { monto: true },
      }),
    ]);
    const montoFondo = typeof fondo?.valor === 'number' ? fondo.valor : 0;
    const suma = (tipo: string) => porTipo.find((g) => g.tipo === tipo)?._sum.monto ?? 0;
    const cantidad = (tipo: string) => porTipo.find((g) => g.tipo === tipo)?._count._all ?? 0;
    const saldoInicial = inicial._sum.monto ?? 0;
    const caja = {
      saldoInicial,
      cierres: suma('cierre_turno'),
      sinTurno: suma('pedido_sin_turno'),
      ajustes: suma('ajuste'),
      retirosDueno: suma('retiro_dueno'),
      rendiciones: suma('rendicion'),
      impuestos: suma('impuestos'),
      comisiones: suma('comision_plataforma'),
      cantidades: {
        cierres: cantidad('cierre_turno'),
        sinTurno: cantidad('pedido_sin_turno'),
        ajustes: cantidad('ajuste'),
        retirosDueno: cantidad('retiro_dueno'),
        rendiciones: cantidad('rendicion'),
        impuestos: cantidad('impuestos'),
        comisiones: cantidad('comision_plataforma'),
      },
    };
    const esperado = saldoInicial + caja.cierres + caja.sinTurno + caja.ajustes + caja.retirosDueno + caja.rendiciones + caja.impuestos + caja.comisiones;
    const deTurnos = (f: (t: (typeof turnos)[number]) => number) => turnos.reduce((n, t) => n + f(t), 0);
    const ticket = deTurnos((t) => t.cargasNetas) + sinTurno.cargasNetas;
    const extracciones = deTurnos((t) => t.retirosFichas) + sinTurno.retirosFichas;
    const informados = turnos.filter((t) => t.saldoInformado !== null);
    return {
      desde,
      hasta,
      ...caja,
      esperado,
      plataforma: {
        ticket,
        extracciones,
        rdoNeto: ticket - extracciones,
        ganancia: deTurnos((t) => t.comision) + sinTurno.comision,
        // Lo que copiaron del ticket de la plataforma al cerrar cada turno (solo de los turnos que lo cargaron).
        ticketInformado: turnos.some((t) => t.ticketPlataforma !== null) ? deTurnos((t) => t.ticketPlataforma ?? 0) : null,
        extraccionesInformadas: turnos.some((t) => t.extraccionesPlataforma !== null) ? deTurnos((t) => t.extraccionesPlataforma ?? 0) : null,
      },
      efectivo: { cobrado: enEfectivo.efectivoCobrado, pagado: enEfectivo.efectivoPagado, neto: enEfectivo.efectivoCobrado - enEfectivo.efectivoPagado },
      // Mercado Pago de extracciones: fondo fijo que se repone al cerrar cada turno. Null si no se usa.
      fondo: montoFondo > 0 ? { monto: montoFondo, sinDevolver: sinDevolver._sum.monto ?? 0, tieneQueHaber: montoFondo - (sinDevolver._sum.monto ?? 0) } : null,
      // Sobra/falta que anotaron al cerrar cada turno.
      diferenciaTurnos: informados.length ? informados.reduce((n, t) => n + (t.saldoInformado! - (t.cajaAlCerrar ?? 0)), 0) : null,
      turnos: await Promise.all(turnos.map((t) => this.conBalance(t))),
      pedidosSinTurno: sinTurno,
      // Turnos que siguen abiertos: su plata ya está en la cuenta pero todavía no en la caja.
      turnosAbiertos: abiertos.map((t) => ({ id: t.id, usuario: nombreDe(t.usuario), abiertoEn: t.abiertoEn })),
      movimientos: movimientos.map(presentarMovimiento),
    };
  }

  async arqueo(periodo: DatosPeriodo) {
    const [calculo, guardados] = await Promise.all([
      this.calcularArqueo(this.prisma, periodo),
      this.prisma.arqueo.findMany({ include: { creadoPor: PERSONA }, orderBy: { creadoEn: 'desc' }, take: 30 }),
    ]);
    return { ...calculo, guardados: guardados.map(presentarArqueo) };
  }

  /** Guarda lo contado contra lo que tendría que haber, congelando los números del período. */
  async guardarArqueo(datos: DatosArqueo, actor: UsuarioAutenticado, ip?: string) {
    const periodo = { desde: datos.desde, hasta: datos.hasta };
    await this.prisma.$transaction(async (tx) => {
      await bloquearCaja(tx);
      const c = await this.calcularArqueo(tx, periodo);
      const contado = datos.cuentas.reduce((n, cuenta) => n + cuenta.monto, 0);
      const arqueo = await tx.arqueo.create({
        data: {
          desde: c.desde,
          hasta: c.hasta,
          saldoInicial: c.saldoInicial,
          cierres: c.cierres,
          sinTurno: c.sinTurno,
          ajustes: c.ajustes,
          retirosDueno: c.retirosDueno,
          rendiciones: c.rendiciones,
          impuestos: c.impuestos,
          comisiones: c.comisiones,
          esperado: c.esperado,
          fondo: c.fondo?.tieneQueHaber ?? null,
          fondoContado: c.fondo ? (datos.fondoContado ?? null) : null,
          contado,
          cuentas: datos.cuentas,
          diferencia: contado - c.esperado,
          nota: datos.nota || null,
          creadoPorId: actor.id,
        },
      });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'caja.arqueo', entidad: 'arqueo', entidadId: arqueo.id, datos: { desde: datos.desde, hasta: datos.hasta, esperado: c.esperado, contado, diferencia: contado - c.esperado }, ip },
        tx,
      );
    });
    return this.arqueo(periodo);
  }

  /** Registra lo que se llevó el dueño de la caja (todo el saldo o una parte). */
  async retirarDueno(datos: DatosRetiroDueno, actor: UsuarioAutenticado, ip?: string) {
    await this.prisma.$transaction(async (tx) => {
      await bloquearCaja(tx);
      const saldo = await saldoCaja(tx);
      if (saldo <= 0) throw new ConflictException('No hay saldo en la caja para retirar');
      // Impuestos del retiro (configurables; por ahora ninguno), sobre lo que se saca.
      const config = await tx.configuracion.findUnique({ where: { clave: 'liquidacion.impuestos' } });
      const impuestos = calcularImpuestos(datos.monto, impuestosDe(config?.valor));
      if (datos.monto + impuestos.total > saldo) {
        throw new BadRequestException(
          impuestos.total > 0
            ? `No alcanza el saldo de la caja (${formatearPesos(saldo)}): con los impuestos del retiro salen ${formatearPesos(datos.monto + impuestos.total)}`
            : `No podés retirar más que el saldo de la caja (${formatearPesos(saldo)})`,
        );
      }
      const ahora = new Date();
      const movimiento = await tx.movimientoCaja.create({ data: { tipo: 'retiro_dueno', monto: -datos.monto, saldoPosterior: saldo - datos.monto, nota: datos.nota || null, creadoPorId: actor.id, creadoEn: ahora } });
      if (impuestos.total > 0) {
        await tx.movimientoCaja.create({
          data: {
            tipo: 'impuestos',
            monto: -impuestos.total,
            saldoPosterior: saldo - datos.monto - impuestos.total,
            nota: `Impuestos del retiro del dueño: ${impuestos.impuestos.filter((i) => i.monto > 0).map((i) => `${i.nombre} ${formatearPesos(i.monto)}`).join(', ')}`,
            creadoPorId: actor.id,
            creadoEn: new Date(ahora.getTime() + 1),
          },
        });
      }
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'caja.retiro_dueno', entidad: 'caja', entidadId: movimiento.id, datos: { monto: datos.monto, impuestos: impuestos.total, saldoAnterior: saldo }, ip },
        tx,
      );
    });
    return this.caja();
  }

  /** Corrige la caja (un error en un turno cerrado, un gasto, un aporte). Siempre con motivo. */
  async ajustar(datos: DatosAjuste, actor: UsuarioAutenticado, ip?: string) {
    await this.prisma.$transaction(async (tx) => {
      await bloquearCaja(tx);
      const saldo = await saldoCaja(tx);
      const movimiento = await tx.movimientoCaja.create({ data: { tipo: datos.tipo, monto: datos.monto, saldoPosterior: saldo + datos.monto, nota: datos.nota, creadoPorId: actor.id } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: datos.tipo === 'impuestos' ? 'caja.impuestos' : 'caja.ajustar', entidad: 'caja', entidadId: movimiento.id, datos: { monto: datos.monto, nota: datos.nota, saldoAnterior: saldo }, ip },
        tx,
      );
    });
    return this.caja();
  }

  // ---------- Rendiciones ----------

  /**
   * Rendiciones a la plataforma: se rinde cuando se quiere, eligiendo liquidaciones de turnos sin rendir.
   * Lo que corresponde rendir (en fichas) es lo cargado menos lo que volvió por extracciones de esas
   * liquidaciones, más lo que quedó pendiente de la rendición anterior (correspondía − rendido).
   * Aparte, la comisión que la plataforma le paga a la agencia al rendir (la neta de esas liquidaciones).
   */
  async rendiciones() {
    const [pendientes, ultima, historial] = await Promise.all([
      this.prisma.liquidacionTurnos.findMany({ where: { rendicionId: null }, ...LIQUIDACION, orderBy: { creadoEn: 'asc' } }),
      this.prisma.rendicion.findFirst({ orderBy: { creadoEn: 'desc' } }),
      this.prisma.rendicion.findMany({
        include: { creadoPor: PERSONA, liquidaciones: { select: { id: true, desde: true, hasta: true, cantidadTurnos: true, cantidadSinTurno: true, cargasNetas: true, retirosFichas: true, creadoEn: true }, orderBy: { creadoEn: 'asc' } } },
        orderBy: { creadoEn: 'desc' },
        take: 50,
      }),
    ]);
    return {
      pendientes: pendientes.map(presentarLiquidacion),
      arrastre: ultima ? ultima.correspondia - ultima.rendido : 0,
      historial: historial.map(({ creadoPor, creadoPorId: _c, liquidaciones, ...r }) => ({
        ...r,
        creadoPor: nombreDe(creadoPor),
        liquidaciones: liquidaciones.map((l) => ({ ...l, aRendir: l.cargasNetas - l.retirosFichas })),
      })),
    };
  }

  async rendir(datos: DatosRendicion, actor: UsuarioAutenticado, ip?: string) {
    await this.prisma.$transaction(async (tx) => {
      await bloquearCaja(tx);
      const liquidaciones = await tx.liquidacionTurnos.findMany({ where: { id: { in: datos.liquidaciones } }, orderBy: { desde: 'asc' } });
      if (liquidaciones.length !== datos.liquidaciones.length) throw new NotFoundException('Alguna de esas liquidaciones no existe');
      if (liquidaciones.some((l) => l.rendicionId)) throw new ConflictException('Alguna de esas liquidaciones ya está rendida. Actualizá la página.');
      const ultima = await tx.rendicion.findFirst({ orderBy: { creadoEn: 'desc' } });
      const arrastre = ultima ? ultima.correspondia - ultima.rendido : 0;
      const sumar = (f: (l: (typeof liquidaciones)[number]) => number) => liquidaciones.reduce((n, l) => n + f(l), 0);
      const cargasNetas = sumar((l) => l.cargasNetas);
      const premios = sumar((l) => l.retirosFichas);
      const comisionNeta = sumar((l) => l.comisionNeta);
      const cobrada = datos.comisionCobrada ?? Math.max(comisionNeta, 0);
      const desde = new Date(Math.min(...liquidaciones.map((l) => l.desde.getTime())));
      const hasta = new Date(Math.max(...liquidaciones.map((l) => l.hasta.getTime())));
      const rendicion = await tx.rendicion.create({
        data: {
          desde,
          hasta,
          cargasNetas,
          premios,
          arrastre,
          correspondia: cargasNetas - premios + arrastre,
          retencion: sumar((l) => l.retencion),
          comisionPlataforma: sumar((l) => l.comisionPlataforma),
          impuestosComision: sumar((l) => l.impuestosComision),
          comisionCobrada: cobrada,
          rendido: datos.monto,
          nota: datos.nota || null,
          creadoPorId: actor.id,
        },
      });
      await tx.liquidacionTurnos.updateMany({ where: { id: { in: datos.liquidaciones } }, data: { rendicionId: rendicion.id } });
      // Se le paga a la plataforma desde el banco: sale de la caja. La comisión que paga la plataforma entra.
      const cuales = `${liquidaciones.length === 1 ? '1 liquidación' : `${liquidaciones.length} liquidaciones`} (${fechaCorta(desde)} a ${fechaCorta(hasta)})`;
      if (datos.monto !== 0) {
        const saldo = await saldoCaja(tx);
        await tx.movimientoCaja.create({ data: { tipo: 'rendicion', monto: -datos.monto, saldoPosterior: saldo - datos.monto, nota: `Rendición a la plataforma: ${cuales}`, creadoPorId: actor.id } });
      }
      if (cobrada !== 0) {
        const saldo = await saldoCaja(tx);
        await tx.movimientoCaja.create({ data: { tipo: 'comision_plataforma', monto: cobrada, saldoPosterior: saldo + cobrada, nota: `Comisión de la plataforma: ${cuales}`, creadoPorId: actor.id } });
      }
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'rendicion.registrar',
          entidad: 'rendicion',
          entidadId: rendicion.id,
          datos: { liquidaciones: datos.liquidaciones, correspondia: rendicion.correspondia, rendido: datos.monto, comisionNeta, comisionCobrada: cobrada },
          ip,
        },
        tx,
      );
    });
    return this.rendiciones();
  }
}
