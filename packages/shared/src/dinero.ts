/**
 * Reglas de dinero. Todos los montos son ENTEROS en centavos y todos los
 * porcentajes son enteros en puntos básicos (1 % = 100 pb), para evitar
 * errores de redondeo con decimales.
 */

export type Centavos = number;
export type PuntosBasicos = number;

/** Recargo: el jugador paga ticket + comisión. Descuento: la comisión sale de lo que transfiere y el resto es el ticket. */
export type ModoComision = 'recargo' | 'descuento';

export interface CalculoCarga {
  /** Lo que transfiere el jugador: ticket + comisión. */
  pagado: Centavos;
  /**
   * Ticket: lo que se carga en la plataforma, las fichas que recibe el jugador (la "venta de saldo virtual").
   * Es el monto del pedido y el que se compara con el ticket de la plataforma.
   */
  ticket: Centavos;
  /** Ganancia de la agencia por el jugador (el "Porcentaje" de la planilla): en recargo, % del ticket; en descuento, % de lo transferido. */
  ganancia: Centavos;
}

function asegurarEntero(valor: number, nombre: string): void {
  if (!Number.isInteger(valor) || valor < 0) {
    throw new RangeError(`${nombre} debe ser un entero mayor o igual a 0 (recibido: ${valor})`);
  }
}

/** Aplica un porcentaje en puntos básicos, redondeando al centavo más cercano. */
export function aplicarPorcentaje(monto: Centavos, porcentaje: PuntosBasicos): Centavos {
  asegurarEntero(monto, 'monto');
  asegurarEntero(porcentaje, 'porcentaje');
  return Math.round((monto * porcentaje) / 10_000);
}

/**
 * Lo que paga el jugador y lo que se carga en la plataforma:
 *
 * - recargo: `monto` es el ticket (lo que pide cargar); ganancia = ticket × %; transfiere ticket + ganancia.
 * - descuento: `monto` es lo que transfiere; ganancia = monto × % y el resto es el ticket
 *   (como lo hace la agencia: transfiere $100.000 con 3 % → se le cargan $97.000 y la ganancia es $3.000).
 *
 * El jugador recibe el ticket entero: la retención de la plataforma no le saca fichas (ver calcularPlataforma).
 */
export function calcularCarga(monto: Centavos, porcentaje: PuntosBasicos, modo: ModoComision): CalculoCarga {
  asegurarEntero(monto, 'monto');
  asegurarEntero(porcentaje, 'porcentaje');
  const ganancia = aplicarPorcentaje(monto, porcentaje);
  const ticket = modo === 'recargo' ? monto : monto - ganancia;
  return { pagado: ticket + ganancia, ticket, ganancia };
}

/** Tramo de la comisión a jugadores: desde este monto transferido (inclusive), este porcentaje. */
export interface TramoComision {
  desde: Centavos;
  pb: PuntosBasicos;
}

/** Comisión a jugadores: el porcentaje base (desde $ 0) y los tramos por monto transferido. */
export interface ReglaComision {
  modo: ModoComision;
  porcentajePb: PuntosBasicos;
  tramos?: readonly TramoComision[];
}

/**
 * Carga con la comisión por tramos: el porcentaje sale de lo que transfiere el jugador y se aplica a todo
 * el monto. Ej. (descuento, 3 % desde $ 0, 2 % desde $ 1.000): transfiere $ 5.000 → 2 % → ganancia $ 100.
 * En recargo lo transferido depende del porcentaje: se toma el tramo más alto al que llega lo transferido
 * con ese porcentaje (ante la duda, el más barato para el jugador).
 */
export function calcularCargaConTramos(monto: Centavos, regla: ReglaComision): CalculoCarga & { porcentaje: PuntosBasicos } {
  const tramos = [{ desde: 0, pb: regla.porcentajePb }, ...(regla.tramos ?? []).filter((t) => t.desde > 0)].sort((a, b) => b.desde - a.desde);
  for (const t of tramos) {
    const calculo = calcularCarga(monto, t.pb, regla.modo);
    if (calculo.pagado >= t.desde) return { ...calculo, porcentaje: t.pb };
  }
  return { ...calcularCarga(monto, regla.porcentajePb, regla.modo), porcentaje: regla.porcentajePb };
}

/** Cómo factura cada plataforma lo cargado (se configura por plataforma). */
export interface ReglaPlataforma {
  /** Lo que retiene la plataforma (en Palpitos, el 2,5 % de la ley 27.346). */
  retencionPb: PuntosBasicos;
  /** true: la retención está incluida en lo cargado (neto = cargado ÷ (1 + %), como Palpitos); false: se calcula sobre lo cargado (neto = cargado − cargado × %). */
  retencionIncluida: boolean;
  /** Comisión que la plataforma le paga a la agencia sobre el neto cargado (Palpitos: 2,5 %). Las extracciones no la cambian. */
  comisionPb: PuntosBasicos;
  /** Impuestos que la plataforma le descuenta a esa comisión (en Palpitos: PyP 2,3 %, Ingresos Brutos 6,5 %, Provincia 1,5 %). */
  impuestosComision?: readonly ImpuestoComision[];
}

export interface ImpuestoComision {
  nombre: string;
  pb: PuntosBasicos;
}

export interface CalculoPlataforma {
  /** Lo que retiene la plataforma. */
  retencion: Centavos;
  /** Neto a facturar: lo cargado − la retención. */
  neto: Centavos;
  /** Comisión de la plataforma para la agencia: neto × %. */
  comision: Centavos;
}

/**
 * Facturación con la plataforma: de lo cargado (los tickets) se resta lo que retiene y sobre ese neto
 * la plataforma le paga la comisión a la agencia. Ej. Palpitos (2,5 % incluido, 3 %): cargado $ 10.000 →
 * retiene $ 243,90, neto $ 9.756,10, comisión $ 292,68 (su ticket: ventas 1.105.562 → neto 1.078.597).
 */
export function calcularPlataforma(cargado: Centavos, regla: ReglaPlataforma): CalculoPlataforma {
  asegurarEntero(cargado, 'cargado');
  asegurarEntero(regla.retencionPb, 'retención');
  asegurarEntero(regla.comisionPb, 'comisión');
  const neto = regla.retencionIncluida ? Math.round((cargado * 10_000) / (10_000 + regla.retencionPb)) : cargado - aplicarPorcentaje(cargado, regla.retencionPb);
  return { retencion: cargado - neto, neto, comision: aplicarPorcentaje(neto, regla.comisionPb) };
}

export interface LiquidacionComision {
  /** Comisión antes de impuestos. */
  bruta: Centavos;
  impuestos: { nombre: string; pb: PuntosBasicos; monto: Centavos }[];
  totalImpuestos: Centavos;
  /** Lo que le queda a la agencia: bruta − impuestos. Es la ganancia de la agencia con la plataforma. */
  neta: Centavos;
}

/**
 * Impuestos sobre la comisión de la plataforma, cada uno sobre la comisión bruta (si es cero o menos, no hay).
 * Ej. Palpitos: neto $ 97.000 × 2,5 % = $ 2.425; PyP $ 55,78, IIBB $ 157,63, Provincia $ 36,38 → neta $ 2.175,21.
 */
export function liquidarComision(bruta: Centavos, impuestos: readonly ImpuestoComision[] = []): LiquidacionComision {
  if (!Number.isInteger(bruta)) throw new RangeError(`La comisión debe ser un entero (recibido: ${bruta})`);
  const detalle = impuestos.map((i) => ({ nombre: i.nombre, pb: i.pb, monto: bruta > 0 ? aplicarPorcentaje(bruta, i.pb) : 0 }));
  const totalImpuestos = detalle.reduce((n, i) => n + i.monto, 0);
  return { bruta, impuestos: detalle, totalImpuestos, neta: bruta - totalImpuestos };
}

/**
 * Impuestos de una etapa sobre un importe: los del banco sobre lo transferido en una carga o una extracción,
 * los de una liquidación. Cada impuesto se redondea por separado; sobre un importe ≤ 0 no hay impuestos.
 * Ej.: carga de $ 100.000 transferidos con 2,5 % y 0,6 % → $ 2.500 + $ 600 = $ 3.100.
 */
export function calcularImpuestos(base: Centavos, impuestos: readonly ImpuestoComision[] = []): { impuestos: { nombre: string; pb: PuntosBasicos; monto: Centavos }[]; total: Centavos } {
  const l = liquidarComision(base, impuestos);
  return { impuestos: l.impuestos, total: l.totalImpuestos };
}

/** Comisión del operador = ganancia del pedido × porcentaje del operador. */
export function comisionOperador(ganancia: Centavos, porcentaje: PuntosBasicos): Centavos {
  return aplicarPorcentaje(ganancia, porcentaje);
}

/** Pasa pesos (por ejemplo, lo que se escribe en un campo) a centavos. */
export function pesosACentavos(pesos: number): Centavos {
  return Math.round(pesos * 100);
}

const entero = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const conCentavos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Formatea centavos como pesos argentinos: 1050000 → "$ 10.500". */
export function formatearPesos(monto: Centavos): string {
  // Sin centavos si es redondo ($ 1.000); si no, siempre dos decimales ($ 9.756,10, nunca $ 9.756,1).
  return (monto % 100 === 0 ? entero : conCentavos).format(monto / 100);
}
