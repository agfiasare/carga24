import { CHAT_ADJUNTO_TAMANO_MAXIMO, type Avatar, type EstadoConversacion, type MensajeChat } from '@carga24/shared';
import { prepararArchivo } from '../comun/archivos';
import { api, enviarFormulario } from './cliente';

export interface ConversacionJugador {
  estado: EstadoConversacion;
  noLeidos: number;
  mensajes: MensajeChat[];
  hayMas: boolean;
}

export interface JugadorChat {
  id: string;
  nombre: string;
  nombreUsuario: string | null;
  telefono: string | null;
  usuarioPlataforma: string | null;
  estado: 'activo' | 'bloqueado';
  avatar: Avatar;
}

export interface ItemBandeja {
  id: string;
  estado: EstadoConversacion;
  ultimoMensajeEn: string;
  jugador: JugadorChat;
  ultimoMensaje: MensajeChat | null;
  noLeidos: number;
}

export interface ConversacionStaff {
  jugador: JugadorChat;
  conversacion: { id: string; estado: EstadoConversacion; leidaJugadorEn: string | null; leidaStaffEn: string | null } | null;
  mensajes: MensajeChat[];
  hayMas: boolean;
}

export interface NuevoMensaje {
  texto?: string;
  archivo?: File | null;
  pedidoId?: number | null;
}

async function formulario(datos: NuevoMensaje): Promise<FormData> {
  const f = new FormData();
  if (datos.texto?.trim()) f.append('texto', datos.texto.trim());
  if (datos.pedidoId) f.append('pedidoId', String(datos.pedidoId));
  if (datos.archivo) f.append('archivo', await prepararArchivo(datos.archivo, CHAT_ADJUNTO_TAMANO_MAXIMO));
  return f;
}

const conAntes = (ruta: string, antes?: string) => (antes ? `${ruta}?antes=${encodeURIComponent(antes)}` : ruta);

/** Chat del jugador con la agencia. */
export const chatJugador = {
  conversacion: (antes?: string) => api<ConversacionJugador>('GET', conAntes('/yo/chat', antes)),
  noLeidos: () => api<{ noLeidos: number }>('GET', '/yo/chat/no-leidos'),
  enviar: async (datos: NuevoMensaje) => enviarFormulario<MensajeChat>('/yo/chat/mensajes', await formulario(datos)),
  marcarLeida: () => api<void>('POST', '/yo/chat/leida'),
  urlAdjunto: (id: string) => `/api/v1/yo/chat/adjuntos/${encodeURIComponent(id)}`,
};

/** Bandeja de mensajes del panel. */
export const chatStaff = {
  bandeja: (filtro: { estado?: EstadoConversacion; buscar?: string } = {}) => {
    const q = new URLSearchParams(Object.entries(filtro).flatMap(([k, v]) => (v ? [[k, v]] : [])));
    return api<ItemBandeja[]>('GET', `/chat/conversaciones?${q.toString()}`);
  },
  sinLeer: () => api<{ conversaciones: number }>('GET', '/chat/sin-leer'),
  conversacion: (jugadorId: string, antes?: string) => api<ConversacionStaff>('GET', conAntes(`/chat/jugadores/${encodeURIComponent(jugadorId)}`, antes)),
  enviar: async (jugadorId: string, datos: NuevoMensaje) => enviarFormulario<MensajeChat>(`/chat/jugadores/${encodeURIComponent(jugadorId)}/mensajes`, await formulario(datos)),
  marcarLeida: (jugadorId: string) => api<void>('POST', `/chat/jugadores/${encodeURIComponent(jugadorId)}/leida`),
  cambiarEstado: (jugadorId: string, estado: EstadoConversacion) => api<void>('PUT', `/chat/jugadores/${encodeURIComponent(jugadorId)}/estado`, { estado }),
  urlAdjunto: (id: string) => `/api/v1/chat/adjuntos/${encodeURIComponent(id)}`,
};
