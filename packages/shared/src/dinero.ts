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
   * Ticket: lo que se carga en la plataforma (la "venta de saldo virtual"), impuesto incluido.
   * Es el monto del pedido y el que se compara con el ticket de la plataforma.
   */
  ticket: Centavos;
  /** Fichas que le llegan al jugador: ticket − impuesto. */
  acreditado: Centavos;
  /** Ganancia de la agencia (el "Porcentaje" de la planilla): en recargo, % del ticket; en descuento, % de lo transferido. */
  ganancia: Centavos;
  /** Impuesto que retiene la plataforma (ley 27.346), incluido en el ticket. */
  impuesto: Centavos;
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
 * Calcula una carga como se lleva la caja en la agencia (planilla de turno):
 *
 *   Ticket       = lo que se carga en la plataforma (impuesto incluido)
 *   Porcentaje   = ganancia de la agencia
 *   Transferencia = ticket + porcentaje           → lo que paga el jugador
 *   Impuesto     = ticket − ticket ÷ (1 + impuesto) → lo retiene la plataforma
 *   Acreditado   = ticket − impuesto              → las fichas que le llegan
 *
 * - recargo: `monto` es el ticket (lo que pide cargar); porcentaje = ticket × %; paga ticket + porcentaje.
 * - descuento: `monto` es lo que transfiere; porcentaje = monto × % y el ticket es el resto
 *   (como lo hace la agencia: transfiere $100.000 con 3 % → se le cargan $97.000 y la ganancia es $3.000).
 *
 * Ejemplo (3 %, impuesto 2,5 %): ticket $10.000 → transfiere $10.300, ganancia $300,
 * impuesto $243,90, se acreditan $9.756,10. Con los totales de un turno real: ticket
 * $1.105.562 → porcentaje $33.166,86; acreditados $1.078.597 + impuesto $26.965.
 */
export function calcularCarga(monto: Centavos, porcentaje: PuntosBasicos, modo: ModoComision, impuesto: PuntosBasicos = 0): CalculoCarga {
  asegurarEntero(monto, 'monto');
  asegurarEntero(porcentaje, 'porcentaje');
  asegurarEntero(impuesto, 'impuesto');
  const ganancia = aplicarPorcentaje(monto, porcentaje);
  const ticket = modo === 'recargo' ? monto : monto - ganancia;
  const retenido = ticket - Math.round((ticket * 10_000) / (10_000 + impuesto));
  return { pagado: ticket + ganancia, ticket, acreditado: ticket - retenido, ganancia, impuesto: retenido };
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
