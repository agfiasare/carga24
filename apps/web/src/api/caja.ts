import type { PersonaBreve } from './pedidos';
import { api } from './cliente';

export interface Turno {
  id: string;
  usuario: PersonaBreve;
  abiertoEn: string;
  cerradoEn: string | null;
  cerradoPor: PersonaBreve | null;
  cajaAlAbrir: number;
  cajaAlCerrar: number | null;
  /** Lo que contó quien cerró (la sobra o falta sale de acá). */
  saldoInformado: number | null;
  /** Lo que informó el ticket de la plataforma al cerrar (opcional). */
  ticketPlataforma: number | null;
  extraccionesPlataforma: number | null;
  nota: string | null;
  cantidadCargas: number;
  cantidadRetiros: number;
  /** Lo que transfirieron los jugadores: Ticket + Porcentaje. */
  ingresos: number;
  /** Ganancia: el porcentaje de las cargas + la comisión de retiros. */
  comision: number;
  /** Ticket: lo cargado en la plataforma (impuesto incluido). */
  cargasNetas: number;
  /** Dev. extracción: lo transferido a los jugadores por retiros. */
  premios: number;
  /** Extracciones: fichas que salieron de la plataforma por retiros. */
  retirosFichas: number;
  /** Lo que retiene la plataforma al facturar (no le saca fichas al jugador). */
  impuesto: number;
  /** Comisión que la plataforma le paga a la agencia sobre el neto, antes de sus impuestos (estimada: se cobra al rendir). */
  comisionPlataforma: number;
  /** Impuestos que la plataforma le descuenta a esa comisión y lo que queda (estimado). */
  impuestosComision: number;
  comisionNeta: number;
  /** Impuestos del banco sobre las transferencias del turno: salen de la caja al cerrarlo, aparte del resultado. */
  impuestosCargas: number;
  impuestosExtracciones: number;
  /** ingresos − premios. */
  resultado: number;
  /** Lo que se cobró en efectivo por cargas y lo que se pagó en efectivo por retiros; el resto fue por transferencia. */
  efectivoCobrado: number;
  efectivoPagado: number;
}

export interface TurnoActual {
  turno: Turno | null;
  /** false para quien tiene turnos.opcional: opera sin turno (puede abrir uno igual). */
  requiereTurno: boolean;
  /** Saldo de la caja. */
  caja: number;
  ultimoCierre: { usuario: string | null; cerradoEn: string } | null;
}

export interface ResumenTurno extends Turno {
  /** Caja antes de sumar este turno. */
  cajaAntes: number;
  /** Pedidos que la persona tiene tomados: se liberan al cerrar. */
  tomados: { id: number; tipo: 'carga' | 'retiro'; monto: number }[];
  pedidosAbiertos: number;
}

/** Comprobante del turno (estilo ticket): el resumen y cada pedido acreditado o pagado. */
export interface ComprobanteTurno extends ResumenTurno {
  pedidos: { id: number; tipo: 'carga' | 'retiro'; canal: 'web' | 'manual'; medioPago: 'cuenta_registrada' | 'otra_cuenta' | 'efectivo' | null; monto: number; montoPagado: number | null; ganancia: number; impuesto: number; impuestosOperacion: number; ejecutadoEn: string; jugador: string | null }[];
}

export interface MovimientoCaja {
  id: string;
  tipo: 'cierre_turno' | 'retiro_dueno' | 'ajuste' | 'pedido_sin_turno' | 'rendicion' | 'impuestos' | 'comision_plataforma';
  monto: number;
  saldoPosterior: number;
  nota: string | null;
  creadoEn: string;
  creadoPor: string | null;
  pedidoId: number | null;
  turno: { id: string; usuario: string | null; abiertoEn: string; cerradoEn: string | null } | null;
}

/** Un turno dentro de una liquidación: su cierre (pesos) y sus fichas. */
export interface TurnoLiquidado {
  id: string;
  usuario: string | null;
  abiertoEn: string;
  cerradoEn: string | null;
  /** Lo que sumó a la caja: resultado menos los impuestos del banco. */
  resultado: number;
  cargasNetas: number;
  retirosFichas: number;
}

/** Liquidación de turnos: agrupa cierres para rendirlos a la plataforma (no mueve plata). */
export interface LiquidacionTurnos {
  id: string;
  desde: string;
  hasta: string;
  cantidadTurnos: number;
  cantidadSinTurno: number;
  /** Lo que sumaron a la caja esos cierres (pesos). */
  resultado: number;
  /** Ticket y fichas que volvieron por extracciones; aRendir = cargasNetas − retirosFichas. */
  cargasNetas: number;
  retirosFichas: number;
  aRendir: number;
  retencion: number;
  comisionPlataforma: number;
  impuestosComision: number;
  /** Lo que la plataforma le paga a la agencia por estas cargas (comisión − impuestos). */
  comisionNeta: number;
  nota: string | null;
  creadoEn: string;
  creadoPor: string | null;
  /** null = sin rendir. */
  rendicion: { id: string; creadoEn: string } | null;
  turnos: TurnoLiquidado[];
}

export interface EstadoCaja {
  saldo: number;
  /** Impuestos del retiro del dueño (sobre lo que se saca). */
  impuestosRetiro: { nombre: string; pb: number }[];
  /** Comisión de la plataforma por lo operado desde el lunes: bruta, sus impuestos y neta (se cobra al rendir). */
  comisionSemana: { bruta: number; impuestos: number; neta: number };
  turnosAbiertos: Turno[];
  /** Turnos cerrados que todavía no entraron en una liquidación. */
  turnosSinLiquidar: Turno[];
  /** Lo operado sin turno que falta liquidar. */
  sinTurnoSinLiquidar: { cantidad: number; desde: string | null; resultado: number; cargasNetas: number; retirosFichas: number };
  /** Las últimas 30, la más nueva primero. */
  liquidaciones: LiquidacionTurnos[];
  movimientos: MovimientoCaja[];
}

export interface Rendicion {
  id: string;
  desde: string;
  hasta: string;
  cargasNetas: number;
  premios: number;
  arrastre: number;
  correspondia: number;
  retencion: number;
  /** Comisión de la plataforma antes de impuestos, sus impuestos y lo que pagó. */
  comisionPlataforma: number;
  impuestosComision: number;
  comisionCobrada: number;
  rendido: number;
  nota: string | null;
  creadoEn: string;
  creadoPor: string | null;
  /** Las liquidaciones que se rindieron. */
  liquidaciones: { id: string; desde: string; hasta: string; cantidadTurnos: number; cantidadSinTurno: number; cargasNetas: number; retirosFichas: number; aRendir: number; creadoEn: string }[];
}

export interface EstadoRendiciones {
  /** Liquidaciones sin rendir, la más vieja primero: se eligen al rendir. */
  pendientes: LiquidacionTurnos[];
  /** Lo que quedó de la rendición anterior (correspondía − rendido): se suma a la próxima. */
  arrastre: number;
  historial: Rendicion[];
}

export interface CuentaContada {
  nombre: string;
  monto: number;
}

export interface ArqueoGuardado {
  id: string;
  desde: string;
  /** Fin exclusivo: 00:00 del día siguiente al último. */
  hasta: string;
  saldoInicial: number;
  cierres: number;
  sinTurno: number;
  ajustes: number;
  retirosDueno: number;
  rendiciones: number;
  impuestos: number;
  comisiones: number;
  esperado: number;
  contado: number;
  /** Lo que tenía que haber en el Mercado Pago de extracciones y lo que se contó (null si no se usa). */
  fondo: number | null;
  fondoContado: number | null;
  cuentas: CuentaContada[];
  /** contado − esperado: + sobra, − falta. */
  diferencia: number;
  nota: string | null;
  creadoEn: string;
  creadoPor: string | null;
}

/** Lo que tendría que haber en la caja al final de un período, con su detalle (como la planilla). */
export interface Arqueo {
  desde: string;
  hasta: string;
  saldoInicial: number;
  cierres: number;
  sinTurno: number;
  ajustes: number;
  /** Lo que se llevó el dueño. */
  retirosDueno: number;
  /** Rendiciones a Palpitos (salen del banco). */
  rendiciones: number;
  /** Impuestos del banco. */
  impuestos: number;
  /** Comisiones que pagaron las plataformas al rendir (entran al banco). */
  comisiones: number;
  cantidades: { cierres: number; sinTurno: number; ajustes: number; retirosDueno: number; rendiciones: number; impuestos: number; comisiones: number };
  esperado: number;
  plataforma: { ticket: number; extracciones: number; rdoNeto: number; ganancia: number; ticketInformado: number | null; extraccionesInformadas: number | null };
  /** Sobra/falta que anotaron al cerrar los turnos del período (null si nadie anotó). */
  diferenciaTurnos: number | null;
  /** Lo movido en efectivo en el período (cargas cobradas y retiros pagados en mano). */
  efectivo: { cobrado: number; pagado: number; neto: number };
  /**
   * Mercado Pago de extracciones: un fondo fijo aparte de la caja, que se repone desde el banco al cerrar cada turno.
   * sinDevolver: lo pagado por transferencia en turnos todavía abiertos. null si no está configurado.
   */
  fondo: { monto: number; sinDevolver: number; tieneQueHaber: number } | null;
  turnos: Turno[];
  turnosAbiertos: { id: string; usuario: string | null; abiertoEn: string }[];
  movimientos: MovimientoCaja[];
  guardados: ArqueoGuardado[];
}

export const caja = {
  turnoActual: () => api<TurnoActual>('GET', '/turnos/actual'),
  abrirTurno: () => api<TurnoActual>('POST', '/turnos'),
  turno: (id: string) => api<ResumenTurno>('GET', `/turnos/${id}`),
  comprobante: (id: string) => api<ComprobanteTurno>('GET', `/turnos/${id}/comprobante`),
  cerrarTurno: (id: string, datos: { saldoInformado?: number; ticketPlataforma?: number; extraccionesPlataforma?: number; nota?: string }) => api<ResumenTurno>('POST', `/turnos/${id}/cierre`, datos),
  estado: () => api<EstadoCaja>('GET', '/caja'),
  liquidarTurnos: (datos: { turnos: string[]; incluirSinTurno: boolean; nota?: string }) => api<EstadoCaja>('POST', '/caja/liquidaciones', datos),
  retirarDueno: (datos: { monto: number; nota?: string }) => api<EstadoCaja>('POST', '/caja/retiros', datos),
  ajustar: (datos: { tipo: 'ajuste' | 'impuestos'; monto: number; nota: string }) => api<EstadoCaja>('POST', '/caja/ajustes', datos),
  arqueo: (desde: string, hasta: string) => api<Arqueo>('GET', `/caja/arqueo?desde=${desde}&hasta=${hasta}`),
  guardarArqueo: (datos: { desde: string; hasta: string; cuentas: CuentaContada[]; fondoContado?: number; nota?: string }) => api<Arqueo>('POST', '/caja/arqueos', datos),
  rendiciones: () => api<EstadoRendiciones>('GET', '/rendiciones'),
  rendir: (datos: { liquidaciones: string[]; monto: number; comisionCobrada?: number; nota?: string }) => api<EstadoRendiciones>('POST', '/rendiciones', datos),
};
