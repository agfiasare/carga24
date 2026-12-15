import type { Avatar, EstadoPedido, Permiso, TipoPedido } from '@carga24/shared';
import { api } from './cliente';

export type EstadoUsuario = 'activo' | 'bloqueado';

export interface JugadorPanel {
  id: string;
  nombreUsuario: string | null;
  telefono: string | null;
  /** El staff confirmó que el teléfono es suyo: recién ahí se le vinculan los pedidos con ese número. */
  telefonoConfirmado: boolean;
  /** Pedidos cargados con su teléfono que esperan la confirmación (solo en la ficha). */
  pedidosPorVincular?: number;
  usuarioPlataforma: string | null;
  estado: EstadoUsuario;
  debeCambiarContrasena: boolean;
  creadoEn: string;
  notasInternas?: string | null;
  /** Sus usuarios en cada plataforma (los carga el jugador, opcional). */
  usuariosEnPlataformas?: { usuario: string; plataforma: { id: string; nombre: string } }[];
  avatar: Avatar;
}

export interface ListadoJugadores {
  total: number;
  pagina: number;
  porPagina: number;
  jugadores: JugadorPanel[];
}

export interface DatosJugador {
  usuarioPlataforma?: string;
  telefono?: string | null;
  nombreUsuario?: string | null;
  notasInternas?: string | null;
}

export interface AjustePermiso {
  permiso: Permiso;
  tipo: 'agregar' | 'quitar';
}

export interface StaffPanel {
  id: string;
  nombreUsuario: string | null;
  nombreVisible: string | null;
  estado: EstadoUsuario;
  perfil: { id: string; nombre: string } | null;
  ajustes: AjustePermiso[];
  permisos: Permiso[];
  tiene2fa: boolean;
  debeCambiarContrasena: boolean;
  comisionOperadorPb: number | null;
  creadoEn: string;
  avatar: Avatar;
}

export interface DatosStaff {
  nombreVisible?: string;
  perfilId?: string;
  comisionOperadorPb?: number | null;
  estado?: EstadoUsuario;
}

export interface Perfil {
  id: string;
  nombre: string;
  descripcion: string | null;
  permisos: Permiso[];
  cantidadUsuarios: number;
}

export interface DatosPerfil {
  nombre: string;
  descripcion?: string | null;
  permisos: Permiso[];
}

const id = encodeURIComponent;

export const jugadores = {
  listar: (buscar: string, pagina: number) =>
    api<ListadoJugadores>('GET', `/jugadores?${new URLSearchParams({ ...(buscar ? { buscar } : {}), pagina: String(pagina) }).toString()}`),
  obtener: (jugadorId: string) => api<JugadorPanel>('GET', `/jugadores/${id(jugadorId)}`),
  crear: (datos: DatosJugador & { usuarioPlataforma: string }) =>
    api<{ jugador: JugadorPanel; contrasenaTemporal: string }>('POST', '/jugadores', datos),
  editar: (jugadorId: string, datos: DatosJugador) => api<JugadorPanel>('PATCH', `/jugadores/${id(jugadorId)}`, datos),
  confirmarTelefono: (jugadorId: string) =>
    api<{ vinculados: number; jugador: JugadorPanel }>('POST', `/jugadores/${id(jugadorId)}/confirmar-telefono`),
  bloquear: (jugadorId: string) => api<JugadorPanel>('POST', `/jugadores/${id(jugadorId)}/bloquear`),
  desbloquear: (jugadorId: string) => api<JugadorPanel>('POST', `/jugadores/${id(jugadorId)}/desbloquear`),
  resetearContrasena: (jugadorId: string) => api<{ contrasenaTemporal: string }>('POST', `/jugadores/${id(jugadorId)}/resetear-contrasena`),
  cuentas: (jugadorId: string) => api<CuentaJugador[]>('GET', `/jugadores/${id(jugadorId)}/cuentas`),
  pedidos: (jugadorId: string) => api<PedidosJugador>('GET', `/jugadores/${id(jugadorId)}/pedidos`),
};

export interface PedidoJugador {
  id: number;
  tipo: TipoPedido;
  estado: EstadoPedido;
  canal: 'web' | 'manual';
  monto: number;
  montoPagado: number | null;
  ganancia: number;
  motivoRechazo: string | null;
  creadoEn: string;
  ejecutadoEn: string | null;
  operador: string | null;
}

/** Ficha del jugador: totales (solo cargas acreditadas y retiros pagados suman) y sus últimos 200 pedidos. */
export interface PedidosJugador {
  totales: {
    cargas: { cantidad: number; monto: number };
    retiros: { cantidad: number; monto: number };
    ganancia: number;
    rechazados: number;
    enCurso: number;
    pedidos: number;
  };
  pedidos: PedidoJugador[];
}

export interface CuentaJugador {
  id: string;
  cbuCvu: string;
  alias: string | null;
  banco: string | null;
  titular: string | null;
  estado: 'pendiente' | 'verificada' | 'rechazada';
}

export interface SesionStaff {
  id: string;
  /** false: ingresó la contraseña pero todavía no el código de verificación. */
  completa: boolean;
  ip: string | null;
  dispositivo: string | null;
  creadoEn: string;
  venceEn: string;
  /** Es la sesión desde la que se está mirando. */
  actual: boolean;
}

export interface SesionesStaff {
  /** Sesiones simultáneas permitidas por persona (Configuración → Seguridad). */
  maximo: number;
  sesiones: SesionStaff[];
}

export const staff = {
  listar: () => api<StaffPanel[]>('GET', '/staff'),
  obtener: (staffId: string) => api<StaffPanel>('GET', `/staff/${id(staffId)}`),
  crear: (datos: { nombreUsuario: string; nombreVisible: string; perfilId: string; ajustes?: AjustePermiso[] }) =>
    api<{ staff: StaffPanel; contrasenaTemporal: string }>('POST', '/staff', datos),
  editar: (staffId: string, datos: DatosStaff) => api<StaffPanel>('PATCH', `/staff/${id(staffId)}`, datos),
  ajustes: (staffId: string, ajustes: AjustePermiso[]) => api<StaffPanel>('PUT', `/staff/${id(staffId)}/ajustes`, { ajustes }),
  resetearContrasena: (staffId: string) => api<{ contrasenaTemporal: string }>('POST', `/staff/${id(staffId)}/resetear-contrasena`),
  resetear2fa: (staffId: string) => api<void>('POST', `/staff/${id(staffId)}/resetear-2fa`),
  sesiones: (staffId: string) => api<SesionesStaff>('GET', `/staff/${id(staffId)}/sesiones`),
  cerrarSesion: (staffId: string, sesionId: string) => api<SesionesStaff>('DELETE', `/staff/${id(staffId)}/sesiones/${id(sesionId)}`),
  cerrarSesiones: (staffId: string) => api<SesionesStaff>('DELETE', `/staff/${id(staffId)}/sesiones`),
};

export const perfiles = {
  listar: () => api<Perfil[]>('GET', '/perfiles'),
  crear: (datos: DatosPerfil) => api<Perfil>('POST', '/perfiles', datos),
  editar: (perfilId: string, datos: DatosPerfil) => api<Perfil>('PUT', `/perfiles/${id(perfilId)}`, datos),
  eliminar: (perfilId: string) => api<void>('DELETE', `/perfiles/${id(perfilId)}`),
};

/** Ajustes individuales = diferencia entre lo elegido y lo que da el perfil. */
export function calcularAjustes(elegidos: ReadonlySet<Permiso>, delPerfil: ReadonlySet<Permiso>): AjustePermiso[] {
  const ajustes: AjustePermiso[] = [];
  for (const p of elegidos) if (!delPerfil.has(p)) ajustes.push({ permiso: p, tipo: 'agregar' });
  for (const p of delPerfil) if (!elegidos.has(p)) ajustes.push({ permiso: p, tipo: 'quitar' });
  return ajustes;
}
