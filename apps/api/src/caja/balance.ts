import { liquidarComision, type ImpuestoComision } from '@carga24/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { fechaArgentina, inicioDeFecha } from '../reportes/fechas.js';

type Tx = Prisma.TransactionClient;

export interface Balance {
  cantidadCargas: number;
  cantidadRetiros: number;
  /** Lo que transfirieron los jugadores: Ticket + Porcentaje. */
  ingresos: number;
  /** Ganancia: el porcentaje de las cargas + la comisión de retiros. */
  comision: number;
  /** Ticket: lo cargado en la plataforma (impuesto incluido); el "Ticket" de la planilla. */
  cargasNetas: number;
  /** Lo que se les transfirió a los jugadores por retiros: la "Dev. extracción" de la planilla. */
  premios: number;
  /** Fichas que salieron por retiros: las "Extracciones" de la planilla y de la plataforma. */
  retirosFichas: number;
  /** Lo que retiene la plataforma al facturar (no le saca fichas al jugador). */
  impuesto: number;
  /** Comisión de la plataforma para la agencia, antes de impuestos: neto × %. */
  comisionPlataforma: number;
  /** Impuestos del banco sobre lo que transfirieron los jugadores (salen de la caja aparte del resultado). */
  impuestosCargas: number;
  /** Impuestos del banco sobre lo que se les transfirió por retiros. */
  impuestosExtracciones: number;
  /** ingresos − premios. */
  resultado: number;
}

/** Suma los pedidos cerrados (acreditados o pagados) que cumplen el filtro. */
export async function balance(tx: Pick<Tx, 'pedido'>, donde: Prisma.PedidoWhereInput): Promise<Balance> {
  const grupos = await tx.pedido.groupBy({
    by: ['tipo'],
    where: { ...donde, estado: { in: ['acreditado', 'pagado'] } },
    _count: { _all: true },
    _sum: { monto: true, montoPagado: true, ganancia: true, impuesto: true, comisionPlataforma: true, impuestosOperacion: true },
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
    comisionPlataforma: (carga?._sum.comisionPlataforma ?? 0) + (retiro?._sum.comisionPlataforma ?? 0),
    impuestosCargas: carga?._sum.impuestosOperacion ?? 0,
    impuestosExtracciones: retiro?._sum.impuestosOperacion ?? 0,
    resultado: ingresos - premios,
  };
}

/** Lee los impuestos sobre la comisión guardados en una plataforma (JSON [{ nombre, pb }]). */
export function impuestosDe(valor: unknown): ImpuestoComision[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter((i): i is ImpuestoComision => typeof i?.nombre === 'string' && Number.isInteger(i?.pb) && i.pb >= 0);
}

export interface ComisionPeriodo {
  /** Neto × % de cada plataforma, antes de impuestos. */
  bruta: number;
  /** Impuestos sobre la comisión, sumados por nombre entre plataformas. */
  impuestos: { nombre: string; monto: number }[];
  totalImpuestos: number;
  /** Ganancia de la agencia con las plataformas: bruta − impuestos. */
  neta: number;
}

/** Comisión de las plataformas por los pedidos cerrados que cumplen el filtro, con los impuestos de cada una. */
export async function comisionDelPeriodo(tx: Pick<Tx, 'pedido' | 'plataforma'>, donde: Prisma.PedidoWhereInput): Promise<ComisionPeriodo> {
  const grupos = await tx.pedido.groupBy({ by: ['plataformaId'], where: { ...donde, estado: { in: ['acreditado', 'pagado'] } }, _sum: { comisionPlataforma: true } });
  const plataformas = await tx.plataforma.findMany({ where: { id: { in: grupos.map((g) => g.plataformaId) } }, select: { id: true, impuestosComision: true } });
  const total: ComisionPeriodo = { bruta: 0, impuestos: [], totalImpuestos: 0, neta: 0 };
  for (const g of grupos) {
    const l = liquidarComision(g._sum.comisionPlataforma ?? 0, impuestosDe(plataformas.find((p) => p.id === g.plataformaId)?.impuestosComision));
    total.bruta += l.bruta;
    total.totalImpuestos += l.totalImpuestos;
    total.neta += l.neta;
    for (const i of l.impuestos) {
      const previo = total.impuestos.find((x) => x.nombre === i.nombre);
      if (previo) previo.monto += i.monto;
      else total.impuestos.push({ nombre: i.nombre, monto: i.monto });
    }
  }
  return total;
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
/** Martes y viernes: el martes se rinde hasta el lunes 23:59 y el viernes, hasta el jueves 23:59. */
export const DIAS_CORTE_POR_DEFECTO = [2, 5];

/**
 * Cortes de la rendición a la plataforma (hora de Argentina), en los días de la semana configurados
 * (0 = domingo … 6 = sábado, a las 00:00, exclusivo). Devuelve el último corte ya pasado y el próximo.
 * Sin días configurados la rendición es libre: se rinde hasta este momento y no hay próximo corte.
 */
export function cortesRendicion(ahora = new Date(), dias: readonly number[] = DIAS_CORTE_POR_DEFECTO): { ultimo: Date; siguiente: Date | null } {
  if (dias.length === 0) return { ultimo: ahora, siguiente: null };
  const esCorte = (d: Date) => dias.includes(diaDeSemana(d));
  const hoy = inicioDeFecha(fechaArgentina(ahora));
  let ultimo = hoy;
  while (!esCorte(ultimo)) ultimo = new Date(ultimo.getTime() - DIA_MS);
  let siguiente = new Date(hoy.getTime() + DIA_MS);
  while (!esCorte(siguiente)) siguiente = new Date(siguiente.getTime() + DIA_MS);
  return { ultimo, siguiente };
}

/** Impuestos del banco de las transferencias de un turno (o de un balance): cargas + extracciones. */
export const impuestosDelTurno = (b: { impuestosCargas: number; impuestosExtracciones: number }) => b.impuestosCargas + b.impuestosExtracciones;
