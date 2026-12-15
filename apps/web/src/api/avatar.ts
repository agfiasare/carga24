import type { Avatar, IconoAvatar } from '@carga24/shared';
import { api, enviarFormulario } from './cliente';

/** Acciones sobre la foto o el ícono propio (las mismas para el jugador y el staff, en rutas distintas). */
export interface AccionesAvatar {
  subirFoto: (archivo: File) => Promise<Avatar>;
  quitarFoto: () => Promise<Avatar>;
  elegirIcono: (icono: IconoAvatar) => Promise<Avatar>;
}

function acciones(base: string): AccionesAvatar {
  return {
    subirFoto: (archivo) => {
      const formulario = new FormData();
      formulario.append('archivo', archivo);
      return enviarFormulario<Avatar>(`${base}/foto`, formulario, 'PUT');
    },
    quitarFoto: () => api<Avatar>('DELETE', `${base}/foto`),
    elegirIcono: (icono) => api<Avatar>('PUT', `${base}/icono`, { icono }),
  };
}

export const avatarJugador = acciones('/yo/avatar');
export const avatarStaff = acciones('/cuenta/avatar');

/** Moderación desde el panel. */
export const moderarAvatar = {
  jugador: (id: string) => api<Avatar>('DELETE', `/jugadores/${encodeURIComponent(id)}/avatar`),
  staff: (id: string) => api<Avatar>('DELETE', `/staff/${encodeURIComponent(id)}/avatar`),
};
