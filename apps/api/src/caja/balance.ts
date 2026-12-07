import type { Prisma } from '../generated/prisma/client.js';
import { fechaArgentina, inicioDeFecha } from '../reportes/fechas.js';

type Tx = Prisma.TransactionClient;

export interface Balance {
  cantidadCargas: number;
  cantidadRetiros: number;
  /** Lo que transfirieron los jugadores: Ticket + Porcentaje. */
  ingresos: number;
  /** Ganancia: el porcentaje de las cargas (sobre el ticket) + la comisión de retiros. */
  comision: number;
  /** Ticket: lo cargado en la plataforma (impuesto incluido); el "Ticket" de la planilla. */
  cargasNetas: number;
  /** Lo que se les transfirió a los jugadores por retiros: la "Dev. extracción" de la planilla. */
  premios: number;
  /** Fichas que salieron por retiros: las "Extracciones" de la planilla y de la plataforma. */
  retirosFichas: number;
  /** Impuesto de la plataforma, incluido en el ticket (acreditado = ticket − impuesto). */
  impuesto: number;
  /** ingresos − premios. */
  resultado: number;
}

/** Suma los pedidos cerrados (acreditados o pagados) que cumplen el filtro. */
export async function balance(tx: Pick<Tx, 'pedido'>, donde: Prisma.PedidoWhereInput): Promise<Balance> {
  const grupos = await tx.pedido.groupBy({
    by: ['tipo'],
    where: { ...donde, estado: { in: ['acreditado', 'pagado'] } },
    _count: { _all: true },
    _sum: { monto: true, montoPagado: true, ganancia: true, impuesto: true },
  });
  const carga = grupos.find((g) => g.tipo === 'carga');
  const retiro = grupos.find((g) => g.tipo === 'retiro');
  const ingresos = carga?._sum.montoPagado ?? 0;
  const premios = retiro?._sum.monto ?? 0;
  return {
    cantidadCargas: carga?._count._all ?? 0,
    cantidadRetiros: retiro?._count._all ?? 0,
    ingresos,
    comision: (carga?._sum.ganancia ?? 0) + (retiro?._sum.ganancia ?? 0),
    cargasNetas: carga?._sum.monto ?? 0,
    premios,
    // En un retiro, lo pedido = lo transferido + la comisión de retiro.
    retirosFichas: premios + (retiro?._sum.ganancia ?? 0),
    impuesto: carga?._sum.impuesto ?? 0,
    resultado: ingresos - premios,
  };
}

/**
 * Lo que se movió en efectivo (en persona): cargas cobradas en efectivo (lo que pagó el jugador) y retiros
 * pagados en efectivo (lo que se le dio). El resto se movió por transferencia.
 */
export async function efectivo(tx: Pick<Tx, 'pedido'>, donde: Prisma.PedidoWhereInput): Promise<{ efectivoCobrado: number; efectivoPagado: number }> {
  const grupos = await tx.pedido.groupBy({
    by: ['tipo'],
    where: { ...donde, medioPago: 'efectivo', estado: { in: ['acreditado', 'pagado'] } },
    _sum: { monto: true, montoPagado: true },
  });
  const carga = grupos.find((g) => g.tipo === 'carga');
  const retiro = grupos.find((g) => g.tipo === 'retiro');
  return { efectivoCobrado: carga?._sum.montoPagado ?? carga?._sum.monto ?? 0, efectivoPagado: retiro?._sum.monto ?? 0 };
}

export async function saldoCaja(tx: Pick<Tx, 'movimientoCaja'>): Promise<number> {
  const { _sum } = await tx.movimientoCaja.aggregate({ _sum: { monto: true } });
  return _sum.monto ?? 0;
}

/** Lunes de esta semana, 00:00 en Argentina. */
export function inicioDeSemana(ahora = new Date()): Date {
  const hoy = inicioDeFecha(fechaArgentina(ahora));
  const diaSemana = new Date(hoy.getTime() + 3 * 3600_000).getUTCDay(); // 0 = domingo
  return new Date(hoy.getTime() - ((diaSemana + 6) % 7) * 24 * 3600_000);
}

const DIA_MS = 24 * 3600_000;
/** Día de la semana (0 = domingo) de una medianoche de Argentina. */
const diaDeSemana = (medianoche: Date) => new Date(medianoche.getTime() + 3 * 3600_000).getUTCDay();
const ES_CORTE = (d: Date) => diaDeSemana(d) === 2 || diaDeSemana(d) === 5;

/**
 * Cortes de la rendición a Palpitos (hora de Argentina): el martes se rinde hasta el lunes 23:59
 * y el viernes, hasta el jueves 23:59. Devuelve el último corte ya pasado (martes o viernes 00:00,
 * exclusivo) y el próximo.
 */
export function cortesRendicion(ahora = new Date()): { ultimo: Date; siguiente: Date } {
  const hoy = inicioDeFecha(fechaArgentina(ahora));
  let ultimo = hoy;
  while (!ES_CORTE(ultimo)) ultimo = new Date(ultimo.getTime() - DIA_MS);
  let siguiente = new Date(hoy.getTime() + DIA_MS);
  while (!ES_CORTE(siguiente)) siguiente = new Date(siguiente.getTime() + DIA_MS);
  return { ultimo, siguiente };
}
