import { COMPROBANTE_TAMANO_MAXIMO, type EstadoPedido, type ModoComision, type TramoComision, type TipoPedido } from '@carga24/shared';
import { prepararArchivo } from '../comun/archivos';
import { api, enviarFormulario } from './cliente';

export interface CuentaPropia {
  id: string;
  cbuCvu: string;
  alias: string | null;
  banco: string | null;
  titular: string | null;
  estado: 'pendiente' | 'verificada' | 'rechazada';
  creadoEn: string;
}

export interface PedidoJugador {
  id: number;
  tipo: TipoPedido;
  estado: EstadoPedido;
  canal: 'web' | 'manual';
  monto: number;
  montoPagado: number | null;
  comision: number;
  comisionPb: number;
  modoComision: ModoComision;
  motivoRechazo: string | null;
  cuenta: { id: string; cbuCvu: string; alias: string | null; estado: CuentaPropia['estado'] } | null;
  plataforma: { id: string; nombre: string };
  comprobantes: { id: string; tipo: 'pago' | 'retiro'; mime: string; tamanoBytes: number; creadoEn: string }[];
  promo: { codigo: string; titulo: string; condiciones: string } | null;
  creadoEn: string;
  actualizadoEn: string;
}

export type PedidoJugadorDetalle = PedidoJugador & { historial: { a: EstadoPedido; creadoEn: string }[] };

export interface PlataformaPortal {
  id: string;
  nombre: string;
  retiro?: { comisionPb: number; aplica: boolean };
}

export interface ParametrosPortal {
  /** Porcentaje desde $ 0 y tramos por monto transferido (el % va sobre todo el monto). */
  comision: { modo: ModoComision; porcentajePb: number; tramos?: TramoComision[] | null };
  montos: { cargaMinima: number; cargaMaxima: number; retiroMinimo: number; retiroConAprobacionDesde: number };
  cuentasPendientesMaximas: number;
  /** Dónde transferir: las cuentas de cobro activas (puede haber una de respaldo). Vacío = hoy no se reciben transferencias. */
  cuentasCobro: { id: string; alias: string; titular: string | null; banco: string | null }[];
  horario: string;
  whatsapp: string;
  /** Cada una con su comisión de retiro y si le corresponde a este jugador (no cargó con nosotros). */
  plataformas: PlataformaPortal[];
  plataforma: PlataformaPortal | null;
}

export interface Avisos {
  noLeidas: number;
  avisos: { id: string; titulo: string; texto: string | null; pedidoId: number | null; leidaEn: string | null; creadoEn: string }[];
}

export interface Novedad {
  id: string;
  titulo: string;
  texto: string;
  fijada: boolean;
  publicadaEn: string | null;
}

export const portal = {
  parametros: () => api<ParametrosPortal>('GET', '/yo/parametros'),
  cuentas: () => api<CuentaPropia[]>('GET', '/yo/cuentas'),
  usuariosEnPlataformas: () => api<UsuarioEnPlataforma[]>('GET', '/yo/plataformas'),
  guardarUsuariosEnPlataformas: (usuarios: { plataformaId: string; usuario: string }[]) => api<UsuarioEnPlataforma[]>('PUT', '/yo/plataformas', { usuarios }),
  agregarCuenta: (datos: { cbuCvu: string; alias?: string; banco?: string; titular?: string }) => api<CuentaPropia>('POST', '/yo/cuentas', datos),
  quitarCuenta: (id: string) => api<void>('DELETE', `/yo/cuentas/${encodeURIComponent(id)}`),
  pedidos: (filtro: { estado?: string; tipo?: string; pagina?: number } = {}) => {
    const q = new URLSearchParams(Object.entries(filtro).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])));
    return api<{ total: number; pagina: number; porPagina: number; pedidos: PedidoJugador[] }>('GET', `/yo/pedidos?${q.toString()}`);
  },
  pedido: (id: number) => api<PedidoJugadorDetalle>('GET', `/yo/pedidos/${id}`),
  pedir: async (datos: { tipo: TipoPedido; monto: number; cuentaId: string; archivo?: File; codigoPromo?: string; plataformaId?: string }) => {
    const f = new FormData();
    f.append('tipo', datos.tipo);
    f.append('monto', String(datos.monto));
    f.append('cuentaId', datos.cuentaId);
    if (datos.codigoPromo) f.append('codigoPromo', datos.codigoPromo);
    if (datos.plataformaId) f.append('plataformaId', datos.plataformaId);
    if (datos.archivo) f.append('archivo', await prepararArchivo(datos.archivo, COMPROBANTE_TAMANO_MAXIMO));
    return enviarFormulario<PedidoJugadorDetalle>('/yo/pedidos', f);
  },
  adjuntar: async (id: number, archivo: File) => {
    const f = new FormData();
    f.append('archivo', await prepararArchivo(archivo, COMPROBANTE_TAMANO_MAXIMO));
    return enviarFormulario<unknown>(`/yo/pedidos/${id}/comprobantes`, f);
  },
  urlComprobante: (id: string) => `/api/v1/yo/comprobantes/${encodeURIComponent(id)}`,
  avisos: () => api<Avisos>('GET', '/yo/notificaciones'),
  marcarLeidas: () => api<Avisos>('POST', '/yo/notificaciones/leidas', {}),
  novedades: () => api<Novedad[]>('GET', '/yo/novedades'),
};

export const ESTADOS_ABIERTOS: EstadoPedido[] = ['pendiente', 'en_proceso', 'espera_aprobacion', 'verificado'];

/** Usuario del jugador en una plataforma activa (null si no lo cargó). */
export interface UsuarioEnPlataforma {
  plataformaId: string;
  plataforma: string;
  usuario: string | null;
}
