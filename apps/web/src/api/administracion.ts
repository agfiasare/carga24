import type { EstadoPedido, ModoComision, TramoComision, TipoPedido } from '@carga24/shared';
import { api } from './cliente';

export interface Configuracion {
  /** Porcentaje desde $ 0 y tramos por monto transferido (el % va sobre todo el monto). */
  comision: { modo: ModoComision; porcentajePb: number; tramos?: TramoComision[] | null };
  montos: { cargaMinima: number; cargaMaxima: number; retiroMinimo: number; retiroConAprobacionDesde: number };
  cuentasPendientesMaximas: number;
  /** Sesiones simultáneas por persona del staff (1 a 3). */
  seguridad: {
    sesionesStaff: number | null;
    /** Minutos sin uso antes de cerrar la sesión (0: sin límite; null: el valor por defecto). */
    inactividadStaff: number | null;
    inactividadJugador: number | null;
  } | null;
  /** Impuestos al liquidar la caja (sobre lo que se saca). */
  liquidacion?: { impuestos?: ImpuestoComision[] | null } | null;
  /** Fondo fijo del Mercado Pago con el que se pagan las extracciones (0: no se usa). */
  caja?: { fondoExtracciones?: number } | null;
  /** Días de corte de la rendición (0 = domingo … 6 = sábado, a las 00:00). Vacío: libre. */
  rendicion?: { diasCorte?: number[] | null } | null;
  horario: string;
  whatsapp: string;
  actualizadoEn: string | null;
}

export interface Plataforma {
  id: string;
  nombre: string;
  activa: boolean;
  /** Carga: impuestos del banco sobre lo que transfiere el jugador. */
  impuestosCarga: ImpuestoComision[];
  /** Extracción: comisión de retiro (ingreso de la agencia) e impuestos del banco sobre lo que se transfiere. */
  comisionRetiroPb: number;
  retiroDiasSinCarga: number;
  impuestosExtraccion: ImpuestoComision[];
  /**
   * Rendición: lo que retiene (incluido en lo cargado o calculado sobre lo cargado), la comisión que le paga
   * a la agencia sobre el neto cargado y los impuestos que le descuenta a esa comisión.
   */
  retencionPb: number;
  retencionIncluida: boolean;
  comisionPb: number;
  impuestosComision: ImpuestoComision[];
  _count: { pedidos: number };
}

export interface ImpuestoComision {
  nombre: string;
  pb: number;
}

export interface Resumen {
  desde: string;
  hasta: string;
  totales: {
    pedidos: number;
    cargas: { cantidad: number; acreditado: number; transferido: number };
    retiros: { cantidad: number; pagado: number };
    /** Lo que se les cobra a los jugadores: descuento de las cargas + comisión de retiros. */
    ganancia: number;
    /** Descuento de las cargas: cubre los impuestos del banco sobre lo transferido. */
    descuentoCargas: number;
    /** Impuestos del banco sobre lo transferido por los jugadores. */
    impuestosCargas: number;
    /** Descuento − impuestos de las cargas: negativo es lo que pone la agencia. */
    diferenciaCargas: number;
    /** Impuestos del banco sobre lo transferido por retiros. */
    impuestosExtracciones: number;
    comisionRetiros: number;
    /** Comisión de las plataformas sobre el neto, sus impuestos y lo que queda. */
    comisionPlataformas: number;
    impuestosComision: number;
    comisionPlataformasNeta: number;
    /** Comisión neta de las plataformas + comisión de retiros + (descuento − impuestos de las cargas) − impuestos de las extracciones. */
    gananciaAgencia: number;
    rechazados: number;
    enCurso: number;
  };
  /** Facturación con cada plataforma: lo cargado, lo que retiene, el neto y la comisión para la agencia. */
  porPlataforma: { id: string; nombre: string; cargado: number; extracciones: number; retencion: number; neto: number; comision: number; impuestos: number; comisionNeta: number }[];
  /** En cada desglose, `pedidos` y los montos cuentan solo los cerrados con éxito; `rechazados` va aparte. */
  porCanal: { canal: 'web' | 'manual'; cargas: number; retiros: number; ganancia: number; pedidos: number; rechazados: number }[];
  porOperador: { id: string | null; nombre: string; pedidos: number; acreditado: number; pagado: number; ganancia: number; rechazados: number }[];
  porJugador: { id: string | null; telefono: string | null; jugador: string; pedidos: number; cargado: number; retirado: number; rechazados: number }[];
  /** Transferencia = todo lo que no es efectivo. `transferido` = lo que entró por cargas (Ticket + Porcentaje). */
  porMedio: { medio: MedioReporte; cargas: number; transferido: number; retiros: number; ganancia: number; pedidos: number; rechazados: number }[];
  porDia: { fecha: string; pedidos: number; cargas: number; retiros: number; ganancia: number; rechazados: number }[];
}

export type MedioReporte = 'transferencia' | 'efectivo';

export interface FiltrosPedidos {
  desde: string;
  hasta: string;
  estado?: EstadoPedido | '';
  tipo?: TipoPedido | '';
  canal?: 'web' | 'manual' | '';
  medio?: MedioReporte | '';
  operadorId?: string;
  jugadorId?: string;
  buscar?: string;
  pagina?: number;
}

export interface FilaReporte {
  id: number;
  tipo: TipoPedido;
  estado: EstadoPedido;
  canal: 'web' | 'manual';
  monto: number;
  montoPagado: number | null;
  ganancia: number;
  creadoEn: string;
  jugador: string | null;
  operador: string | null;
  referenciaMovimiento: string | null;
}

export interface RegistroAuditoria {
  id: string;
  accion: string;
  entidad: string;
  entidadId: string | null;
  datos: unknown;
  ip: string | null;
  creadoEn: string;
  actor: { id: string; nombre: string; tipo: 'jugador' | 'staff' } | null;
}

export const consulta = (filtros: object) =>
  new URLSearchParams(Object.entries(filtros).flatMap(([k, v]) => (v === undefined || v === '' ? [] : [[k, String(v)]]))).toString();

export const administracion = {
  configuracion: () => api<Configuracion>('GET', '/configuracion'),
  guardarConfiguracion: (cambios: Partial<Omit<Configuracion, 'actualizadoEn'>>) => api<Configuracion>('PUT', '/configuracion', cambios),
  plataformas: () => api<Plataforma[]>('GET', '/plataformas'),
  crearPlataforma: (nombre: string) => api<Plataforma>('POST', '/plataformas', { nombre }),
  editarPlataforma: (id: string, datos: Partial<Omit<Plataforma, 'id' | '_count'>>) => api<Plataforma>('PATCH', `/plataformas/${encodeURIComponent(id)}`, datos),
  resumen: (desde: string, hasta: string) => api<Resumen>('GET', `/reportes/resumen?${consulta({ desde, hasta })}`),
  pedidos: (filtros: FiltrosPedidos) => api<{ total: number; pagina: number; porPagina: number; pedidos: FilaReporte[] }>('GET', `/reportes/pedidos?${consulta(filtros)}`),
  urlExcel: (filtros: FiltrosPedidos) => `/api/v1/reportes/pedidos.xlsx?${consulta({ ...filtros, pagina: undefined })}`,
  auditoria: (filtros: { actorId?: string; accion?: string; desde?: string; hasta?: string; pagina?: number }) =>
    api<{ total: number; pagina: number; porPagina: number; registros: RegistroAuditoria[] }>('GET', `/auditoria?${consulta(filtros)}`),
  opcionesAuditoria: () => api<{ acciones: string[]; personas: { id: string; nombre: string }[] }>('GET', '/auditoria/opciones'),
};

/** Fecha de hoy en Argentina, desplazada `dias` días (AAAA-MM-DD). */
export function fechaRelativa(dias = 0, desde = new Date()): string {
  const momento = new Date(desde.getTime() + dias * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(momento);
}
