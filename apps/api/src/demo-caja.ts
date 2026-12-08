/**
 * Datos de demostración para probar cierres de turno, caja y rendiciones.
 *
 *   node dist/demo-caja.js cargar   Crea personas y jugadores "demo_" y recorre el circuito en orden.
 *                                   Si ya había una demo, primero la borra.
 *   node dist/demo-caja.js borrar   Borra todo lo que creó la demo (la caja vuelve a como estaba).
 *                                   La auditoría se conserva: la base no permite borrarla.
 *
 * En el servidor: ./deploy/carga24.sh demo-caja cargar (o borrar).
 *
 * El orden de trabajo que recorre: turnos que cierran (cada uno con su ticket) → impuestos del banco
 * → arqueo de esos días (con el Mercado Pago de extracciones) → rendición a la plataforma → liquidación.
 *
 * Usa los mismos servicios que el panel (abrir turno, tomar, verificar, acreditar o pagar, cerrar,
 * liquidar, ajustar, arquear, rendir), así que los números son los del cálculo real con la
 * configuración actual (comisión, facturación de la plataforma, montos). Lo único que escribe "a mano"
 * son las fechas: los turnos se corren a los dos días antes del último corte de rendición, con horarios
 * de turno de verdad, para que entren en la rendición y en el arqueo. El turno abierto queda en el día de hoy.
 * Pensado para un entorno de prueba: si se usa la caja de verdad entre "cargar" y "borrar",
 * los saldos posteriores de esos movimientos quedan corridos.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { NestFactory } from "@nestjs/core";
import { formatearPesos, type Permiso } from "@carga24/shared";
import { AppModule } from "./app.module.js";
import type { UsuarioAutenticado } from "./auth/usuario-autenticado.js";
import {
  cortesRendicion,
  DIAS_CORTE_POR_DEFECTO,
  saldoCaja,
} from "./caja/balance.js";
import { CajaService } from "./caja/caja.service.js";
import { ConfiguracionService } from "./configuracion/configuracion.service.js";
import { PedidosService } from "./pedidos/pedidos.service.js";
import { PrismaService } from "./prisma/prisma.service.js";
import { fechaArgentina } from "./reportes/fechas.js";

const PREFIJO = "demo_";
const pesos = (p: number) => p * 100;

const STAFF = [
  { usuario: "demo_carla", nombre: "Carla (demo)", perfil: "Operador" },
  { usuario: "demo_martin", nombre: "Martín (demo)", perfil: "Operador" },
  { usuario: "demo_sofia", nombre: "Sofía (demo)", perfil: "Operador" },
  { usuario: "demo_admin", nombre: "Admin (demo)", perfil: "Admin" },
] as const;
const JUGADORES = [
  { usuario: "demo_juan", telefono: "5491100000101" },
  { usuario: "demo_maria", telefono: "5491100000102" },
  { usuario: "demo_lucas", telefono: "5491100000103" },
  // Nunca cargó: sus retiros pagan la comisión de retiro (si está configurada).
  { usuario: "demo_nuevo", telefono: "5491100000104" },
] as const;

type NombreStaff = (typeof STAFF)[number]["usuario"];
type NombreJugador = (typeof JUGADORES)[number]["usuario"];

async function main(): Promise<void> {
  const orden = process.argv[2];
  if (orden !== "cargar" && orden !== "borrar") {
    console.error("Uso: node dist/demo-caja.js cargar | borrar");
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ["error", "warn"],
  });
  try {
    const prisma = app.get(PrismaService);
    if (orden === "borrar") await borrar(prisma);
    else
      await cargar(
        prisma,
        app.get(PedidosService),
        app.get(CajaService),
        app.get(ConfiguracionService),
      );
  } finally {
    await app.close();
  }
}

// ---------- Borrar ----------

export async function borrar(prisma: PrismaService): Promise<void> {
  const usuarios = await prisma.usuario.findMany({
    where: { nombreUsuario: { startsWith: PREFIJO } },
    select: { id: true },
  });
  if (usuarios.length === 0) {
    console.log("No hay datos de demo para borrar.");
    return;
  }
  const ids = usuarios.map((u) => u.id);
  const antes = await saldoCaja(prisma);
  await prisma.$transaction(async (tx) => {
    const pedidos = (
      await tx.pedido.findMany({
        where: { jugadorId: { in: ids } },
        select: { id: true },
      })
    ).map((p) => p.id);
    const turnos = (
      await tx.turno.findMany({
        where: { usuarioId: { in: ids } },
        select: { id: true },
      })
    ).map((t) => t.id);
    await tx.movimientoCaja.deleteMany({
      where: {
        OR: [
          { creadoPorId: { in: ids } },
          { turnoId: { in: turnos } },
          { pedidoId: { in: pedidos } },
        ],
      },
    });
    await tx.rendicion.deleteMany({ where: { creadoPorId: { in: ids } } });
    await tx.arqueo.deleteMany({ where: { creadoPorId: { in: ids } } });
    // Pedidos de jugadores reales que una persona demo haya tocado: no hay, la demo solo opera los suyos.
    await tx.pedido.deleteMany({ where: { id: { in: pedidos } } });
    await tx.turno.deleteMany({ where: { id: { in: turnos } } });
    // La auditoría no se toca (la base no deja borrarla): queda el registro de que se corrió la demo.
    await tx.sesion.deleteMany({ where: { usuarioId: { in: ids } } });
    await tx.ajustePermiso.deleteMany({ where: { usuarioId: { in: ids } } });
    await tx.cuentaBancaria.deleteMany({ where: { usuarioId: { in: ids } } });
    await tx.usuario.deleteMany({ where: { id: { in: ids } } });
  });
  console.log(
    `Datos de demo borrados. Caja: ${formatearPesos(antes)} → ${formatearPesos(await saldoCaja(prisma))}`,
  );
}

// ---------- Fechas ----------

const DIA_MS = 24 * 3600_000;

/** Lo que creó un paso (entre desde y hasta) se corre a inicio, estirado a la duración del turno. */
interface Horario {
  /** Fin del paso anterior: lo creado desde ahí es de este paso. */
  desde: Date;
  /** Cuándo empezó el paso de verdad (la duración se estira desde acá). */
  empezo: Date;
  hasta: Date;
  inicio: Date;
  minutos: number;
}

async function ultimoCorteDeRendicion(prisma: PrismaService): Promise<Date> {
  const fila = await prisma.configuracion.findUnique({
    where: { clave: "rendicion.dias_corte" },
  });
  const dias = Array.isArray(fila?.valor)
    ? (fila.valor as number[])
    : DIAS_CORTE_POR_DEFECTO;
  return cortesRendicion(new Date(), dias).ultimo;
}

/** Mueve las fechas de lo que hizo la demo a su horario (conserva el orden y lo estira a la duración de cada paso). */
async function correrFechas(
  prisma: PrismaService,
  horarios: Horario[],
): Promise<void> {
  const horarioDe = (fecha: Date) =>
    horarios.find((x) => fecha >= x.desde && fecha <= x.hasta);
  const mover = (fecha: Date | null): Date | undefined => {
    if (!fecha) return undefined;
    const h = horarioDe(fecha);
    if (!h) return undefined;
    const escala =
      (h.minutos * 60_000) /
      Math.max(h.hasta.getTime() - h.empezo.getTime(), 1);
    return new Date(
      h.inicio.getTime() +
        Math.max(fecha.getTime() - h.empezo.getTime(), 0) * escala,
    );
  };
  const usuarios = (
    await prisma.usuario.findMany({
      where: { nombreUsuario: { startsWith: PREFIJO } },
      select: { id: true },
    })
  ).map((u) => u.id);
  await prisma.$transaction(async (tx) => {
    const pedidos = await tx.pedido.findMany({
      where: { jugadorId: { in: usuarios } },
      select: {
        id: true,
        creadoEn: true,
        tomadoEn: true,
        verificadoEn: true,
        ejecutadoEn: true,
      },
    });
    for (const p of pedidos) {
      await tx.pedido.update({
        where: { id: p.id },
        data: {
          creadoEn: mover(p.creadoEn),
          tomadoEn: mover(p.tomadoEn),
          verificadoEn: mover(p.verificadoEn),
          ejecutadoEn: mover(p.ejecutadoEn),
        },
      });
    }
    const eventos = await tx.eventoPedido.findMany({
      where: { pedidoId: { in: pedidos.map((p) => p.id) } },
      select: { id: true, creadoEn: true },
    });
    for (const e of eventos)
      await tx.eventoPedido.update({
        where: { id: e.id },
        data: { creadoEn: mover(e.creadoEn) },
      });
    const turnos = await tx.turno.findMany({
      where: { usuarioId: { in: usuarios } },
      select: { id: true, abiertoEn: true, cerradoEn: true },
    });
    // Los turnos cerrados duran justo su horario (el cierre y su movimiento, al final).
    const cierres = new Map<string, Date>();
    for (const t of turnos) {
      const h = t.cerradoEn ? horarioDe(t.cerradoEn) : undefined;
      if (!h) continue;
      const cerradoEn = new Date(h.inicio.getTime() + h.minutos * 60_000);
      cierres.set(t.id, cerradoEn);
      await tx.turno.update({
        where: { id: t.id },
        data: { abiertoEn: h.inicio, cerradoEn },
      });
    }
    const movimientos = await tx.movimientoCaja.findMany({
      where: {
        OR: [
          { creadoPorId: { in: usuarios } },
          { turnoId: { in: turnos.map((t) => t.id) } },
        ],
      },
      select: { id: true, creadoEn: true, turnoId: true },
    });
    for (const m of movimientos)
      await tx.movimientoCaja.update({
        where: { id: m.id },
        data: {
          creadoEn: (m.turnoId && cierres.get(m.turnoId)) || mover(m.creadoEn),
        },
      });
  });
}

// ---------- Cargar ----------

export interface PasoDemo {
  paso: string;
  /** Resultado del turno, si el paso es un cierre. */
  resultado?: number;
  /** Saldo de la caja después del paso. */
  caja: number;
}

export async function cargar(
  prisma: PrismaService,
  pedidos: PedidosService,
  caja: CajaService,
  configuracion: ConfiguracionService,
): Promise<PasoDemo[]> {
  // Volver a cargarla reemplaza la anterior.
  if (
    await prisma.usuario.count({
      where: { nombreUsuario: { startsWith: PREFIJO } },
    })
  )
    await borrar(prisma);
  const plataforma = await prisma.plataforma.findFirst({
    where: { activa: true },
    orderBy: { nombre: "asc" },
  });
  if (!plataforma) throw new Error("No hay ninguna plataforma activa");
  const { montos } = await configuracion.parametrosPedidos();
  // Los montos de los escenarios se ajustan a los límites configurados.
  const carga = (p: number) =>
    Math.min(Math.max(pesos(p), montos.cargaMinima), montos.cargaMaxima);
  const retiro = (p: number) => Math.max(pesos(p), montos.retiroMinimo);

  // Personas y jugadores. No pueden ingresar: contraseña al azar, sin hash válido.
  const staff = {} as Record<NombreStaff, UsuarioAutenticado>;
  for (const s of STAFF) {
    const perfil = await prisma.perfil.findUniqueOrThrow({
      where: { nombre: s.perfil },
      include: { permisos: true },
    });
    const u = await prisma.usuario.create({
      data: {
        tipo: "staff",
        nombreUsuario: s.usuario,
        nombreVisible: s.nombre,
        perfilId: perfil.id,
        contrasenaHash: `demo-sin-ingreso-${randomBytes(8).toString("hex")}`,
      },
    });
    staff[s.usuario] = {
      id: u.id,
      tipo: "staff",
      permisos: new Set(perfil.permisos.map((p) => p.permiso as Permiso)),
      sesionId: "demo",
      nivel: "completa",
      debeCambiarContrasena: false,
    };
  }
  const jugador = {} as Record<NombreJugador, string>;
  for (const j of JUGADORES) {
    const u = await prisma.usuario.create({
      data: {
        tipo: "jugador",
        nombreUsuario: j.usuario,
        telefono: j.telefono,
        usuarioPlataforma: `${j.usuario}_casino`,
        contrasenaHash: `demo-sin-ingreso-${randomBytes(8).toString("hex")}`,
      },
    });
    jugador[j.usuario] = u.id;
  }
  const {
    demo_carla: carla,
    demo_martin: martin,
    demo_sofia: sofia,
    demo_admin: admin,
  } = staff;

  // ---- Ayudas ----
  const pasos: PasoDemo[] = [];
  const anotar = async (paso: string, detalle: string, resultado?: number) => {
    const saldo = await saldoCaja(prisma);
    pasos.push({
      paso,
      caja: saldo,
      ...(resultado !== undefined ? { resultado } : {}),
    });
    console.log(`• ${paso}: ${detalle}  →  caja ${formatearPesos(saldo)}`);
  };

  async function nuevo(
    quien: UsuarioAutenticado,
    tipo: "carga" | "retiro",
    a: NombreJugador,
    monto: number,
  ) {
    const p = await pedidos.crear(
      {
        tipo,
        jugadorId: jugador[a],
        plataformaId: plataforma!.id,
        monto,
        medioPago: "efectivo",
      },
      quien,
    );
    return p.id;
  }
  /** Tomar, verificar (y aprobar si hace falta) y acreditar o pagar. Devuelve el pedido. */
  async function completar(
    quien: UsuarioAutenticado,
    tipo: "carga" | "retiro",
    a: NombreJugador,
    monto: number,
  ) {
    const id = await nuevo(quien, tipo, a, monto);
    await pedidos.accionar(id, "tomar", quien);
    const verificado = await pedidos.accionar(id, "verificar", quien);
    if (verificado.estado === "espera_aprobacion")
      await pedidos.accionar(id, "aprobar", admin);
    await pedidos.accionar(id, tipo === "carga" ? "acreditar" : "pagar", quien);
    return prisma.pedido.findUniqueOrThrow({ where: { id } });
  }
  async function turnoDe(quien: UsuarioAutenticado) {
    const { turno } = await caja.abrir(quien);
    return turno!.id;
  }
  async function cerrar(
    id: string,
    quien: UsuarioAutenticado,
    diferencia: number | null,
    nota: string,
  ) {
    const previo = await caja.resumen(id, quien);
    const informado =
      diferencia === null ? undefined : (previo.cajaAlCerrar ?? 0) + diferencia;
    return caja.cerrar(
      id,
      {
        ...(informado !== undefined ? { saldoInformado: informado } : {}),
        nota,
      },
      quien,
    );
  }

  // Fechas: dos días (D y D+1) que terminan antes del último corte de rendición. Cada paso se corre a su horario.
  const ultimoCorte = await ultimoCorteDeRendicion(prisma);
  const dia = (n: 0 | 1, hora: string) =>
    new Date(
      `${fechaArgentina(new Date(ultimoCorte.getTime() - (2 - n) * DIA_MS))}T${hora}:00-03:00`,
    );
  const horarios: Horario[] = [];
  let finDelAnterior = new Date(Date.now() - 5_000);
  /** Corre un paso y anota a qué horario se corre lo que crea (inicio y duración en minutos). */
  async function enHorario<T>(
    inicio: Date,
    minutos: number,
    paso: () => Promise<T>,
  ): Promise<T> {
    const desde = finDelAnterior;
    const empezo = new Date();
    const resultado = await paso();
    finDelAnterior = new Date();
    horarios.push({ desde, empezo, hasta: finDelAnterior, inicio, minutos });
    return resultado;
  }

  console.log(
    `Plataforma: ${plataforma.nombre}. Caja al empezar: ${formatearPesos(await saldoCaja(prisma))}`,
  );
  console.log(
    `Los turnos van del ${fechaArgentina(dia(0, "06:00"))} al ${fechaArgentina(dia(1, "06:00"))} (antes del corte de rendición).\n`,
  );

  // ===== Primero: los turnos del día y sus cierres (cada uno con su ticket) =====

  // 1. Turno POSITIVO: entra más de lo que sale. El saldo informado coincide.
  let r = await enHorario(dia(0, "06:00"), 470, async () => {
    const t = await turnoDe(carla);
    await completar(carla, "carga", "demo_juan", carga(50_000));
    await completar(carla, "carga", "demo_maria", carga(120_000));
    await completar(carla, "carga", "demo_lucas", carga(30_000));
    await completar(carla, "retiro", "demo_juan", retiro(40_000));
    const rechazada = await nuevo(carla, "carga", "demo_maria", carga(15_000));
    await pedidos.accionar(rechazada, "tomar", carla);
    await pedidos.accionar(rechazada, "rechazar", carla, {
      motivo: "monto_no_coincide",
    });
    return cerrar(t, carla, 0, "Turno de la mañana. Todo en orden.");
  });
  await anotar(
    "1. Carla cierra con resultado POSITIVO",
    `resultado ${formatearPesos(r.resultado)}, informado coincide; 1 carga rechazada (no cuenta)`,
    r.resultado,
  );

  // 2. Liquidación de todo lo que hay: la caja queda en CERO.
  const saldo = await saldoCaja(prisma);
  if (saldo > 0) {
    await enHorario(dia(0, "13:55"), 1, () =>
      caja.liquidar(
        { monto: saldo, nota: "Transferencia al dueño (demo)" },
        admin,
      ),
    );
    await anotar(
      "2. El admin liquida toda la caja",
      `se retiran ${formatearPesos(saldo)}: la caja queda en cero`,
    );
  }

  // 3. Turno NEGATIVO: se pagan más premios de lo que entra. Faltan $5.000 al contar.
  let conComision!: Awaited<ReturnType<typeof completar>>;
  r = await enHorario(dia(0, "14:00"), 470, async () => {
    const t = await turnoDe(martin);
    await completar(martin, "carga", "demo_lucas", carga(20_000));
    await completar(martin, "retiro", "demo_maria", retiro(150_000));
    await completar(martin, "retiro", "demo_juan", retiro(60_000));
    conComision = await completar(
      martin,
      "retiro",
      "demo_nuevo",
      retiro(30_000),
    );
    return cerrar(
      t,
      martin,
      -pesos(5_000),
      "Faltan $5.000 en la cuenta: lo reviso mañana.",
    );
  });
  await anotar(
    "3. Martín cierra con resultado NEGATIVO",
    `resultado ${formatearPesos(r.resultado)}, informado con −$5.000 de diferencia; retiro de demo_nuevo con comisión ${formatearPesos(conComision.ganancia)}`,
    r.resultado,
  );

  // 4. Aporte para cubrir la caja negativa: vuelve a cero.
  const negativo = await saldoCaja(prisma);
  if (negativo < 0) {
    await enHorario(dia(0, "21:55"), 1, () =>
      caja.ajustar(
        {
          tipo: "ajuste",
          monto: -negativo,
          nota: "Aporte del dueño para cubrir premios (demo)",
        },
        admin,
      ),
    );
    await anotar(
      "4. El admin hace un ajuste (aporte)",
      `entran ${formatearPesos(-negativo)}: la caja vuelve a cero`,
    );
  }

  // 5. Turno en CERO: el premio pagado es exactamente lo que entró.
  let entra!: Awaited<ReturnType<typeof completar>>;
  r = await enHorario(dia(0, "22:00"), 470, async () => {
    const t = await turnoDe(sofia);
    entra = await completar(sofia, "carga", "demo_juan", carga(70_000));
    await completar(
      sofia,
      "retiro",
      "demo_maria",
      entra.montoPagado ?? entra.monto,
    );
    return cerrar(t, sofia, null, "Entró lo mismo que salió.");
  });
  await anotar(
    "5. Sofía cierra con resultado CERO",
    `resultado ${formatearPesos(r.resultado)}: entró ${formatearPesos(entra.montoPagado ?? entra.monto)} y se pagó lo mismo; sin saldo informado`,
    r.resultado,
  );

  // 6. Turno SIN MOVIMIENTOS.
  r = await enHorario(dia(1, "06:00"), 470, async () =>
    cerrar(await turnoDe(carla), carla, 0, "No entró ningún pedido."),
  );
  await anotar(
    "6. Carla cierra un turno SIN MOVIMIENTOS",
    `resultado ${formatearPesos(r.resultado)}`,
    r.resultado,
  );

  // 7. El admin acredita sin turno (permiso de turno opcional): va directo a la caja.
  const sinTurno = await enHorario(dia(1, "13:55"), 1, () =>
    completar(admin, "carga", "demo_lucas", carga(25_000)),
  );
  await anotar(
    "7. El admin acredita una carga SIN TURNO",
    `pedido #${sinTurno.id}: movimiento "pedido sin turno" de ${formatearPesos(sinTurno.montoPagado ?? sinTurno.monto)}`,
  );

  // 8. Turno positivo que deja un pedido tomado sin terminar: al cerrar, vuelve a pendientes.
  let colgado = 0;
  r = await enHorario(dia(1, "14:00"), 470, async () => {
    const t = await turnoDe(martin);
    await completar(martin, "carga", "demo_maria", carga(80_000));
    colgado = await nuevo(martin, "carga", "demo_lucas", carga(15_000));
    await pedidos.accionar(colgado, "tomar", martin);
    return cerrar(
      t,
      martin,
      pesos(2_000),
      "Sobran $2.000: un jugador transfirió de más.",
    );
  });
  await anotar(
    "8. Martín cierra POSITIVO y deja un pedido tomado",
    `resultado ${formatearPesos(r.resultado)}, sobran $2.000; el pedido #${colgado} vuelve a pendientes`,
    r.resultado,
  );

  // ===== Después: impuestos, arqueo, rendición y liquidación =====

  // 9. Impuestos del banco: lo que descontó el banco esos días (resta de la caja).
  const impuestos = pesos(1_800);
  await enHorario(dia(1, "22:10"), 1, () =>
    caja.ajustar(
      {
        tipo: "impuestos",
        monto: -impuestos,
        nota: "Impuestos del banco (débitos y créditos) (demo)",
      },
      admin,
    ),
  );
  await anotar(
    "9. El admin carga los impuestos del banco",
    `el banco descontó ${formatearPesos(impuestos)}`,
  );

  // Hasta acá todo se hizo "ahora": se corre a su horario de los días D y D+1.
  await correrFechas(prisma, horarios);

  // 10. Arqueo de esos dos días: se cuenta lo que hay en el banco y en el Mercado Pago de extracciones.
  const periodo = {
    desde: fechaArgentina(dia(0, "12:00")),
    hasta: fechaArgentina(dia(1, "12:00")),
  };
  const calculo = await caja.arqueo(periodo);
  const falta = pesos(1_500);
  await caja.guardarArqueo(
    {
      ...periodo,
      cuentas: [{ nombre: "Banco (demo)", monto: calculo.esperado - falta }],
      ...(calculo.fondo ? { fondoContado: calculo.fondo.tieneQueHaber } : {}),
      nota: "Arqueo de la demo: faltan $1.500 en el banco.",
    },
    admin,
  );
  await anotar(
    "10. El admin hace el ARQUEO de esos días",
    `tendría que haber ${formatearPesos(calculo.esperado)}, cuenta ${formatearPesos(calculo.esperado - falta)} (faltan $1.500)` +
      (calculo.fondo
        ? `; Mercado Pago de extracciones: ${formatearPesos(calculo.fondo.tieneQueHaber)}, coincide`
        : "; sin fondo de extracciones configurado"),
  );

  // 11. Rendición a la plataforma hasta el último corte, por menos de lo que correspondía: la diferencia pasa a la siguiente.
  const { pendiente } = await caja.rendiciones();
  if (pendiente.disponible && pendiente.correspondia > 0) {
    // Se paga desde el banco: la demo rinde a lo sumo lo que hay en la caja (si hay datos reales, el resto pasa a la siguiente).
    const rendido = Math.max(
      Math.min(
        pendiente.correspondia -
          Math.min(pesos(10_000), Math.floor(pendiente.correspondia / 2)),
        await saldoCaja(prisma),
      ),
      0,
    );
    await caja.rendir(
      { monto: rendido, nota: "Rendición parcial (demo)" },
      admin,
    );
    await anotar(
      "11. El admin RINDE a la plataforma",
      `correspondía ${formatearPesos(pendiente.correspondia)}, rinde ${formatearPesos(rendido)} (sale de la caja): ${formatearPesos(pendiente.correspondia - rendido)} pasan a la siguiente`,
    );
  } else {
    const motivo = pendiente.disponible
      ? "no hay nada para rendir"
      : "ese corte ya estaba rendido";
    await anotar("11. Rendición a la plataforma", `no se rinde: ${motivo}`);
  }

  // 12. Liquidación de lo que quedó (cuando el dueño quiera).
  const queda = await saldoCaja(prisma);
  if (queda > 0) {
    await caja.liquidar(
      { monto: queda, nota: "Transferencia al dueño después de rendir (demo)" },
      admin,
    );
    await anotar(
      "12. El admin LIQUIDA lo que quedó",
      `se retiran ${formatearPesos(queda)}: la caja queda en cero`,
    );
  }

  // 13. Hoy: un turno que queda ABIERTO, para ver el balance en vivo.
  await turnoDe(sofia);
  await completar(sofia, "carga", "demo_juan", carga(10_000));
  await completar(sofia, "retiro", "demo_lucas", retiro(35_000));
  await nuevo(sofia, "carga", "demo_maria", carga(12_000));
  await anotar(
    "13. Sofía deja su turno ABIERTO (hoy)",
    "una carga y un retiro hechos (va en negativo) y una carga pendiente en la cola",
  );

  console.log(
    "\nListo. Miralo en el panel: Caja (turnos, movimientos, arqueo), Rendiciones, Reportes y la ficha de cada demo_.",
  );
  console.log(
    "Para borrar todo: node dist/demo-caja.js borrar (o volvé a cargarla: reemplaza la anterior)",
  );
  return pasos;
}

// Solo corre al ejecutarlo como script (las pruebas importan cargar y borrar).
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
