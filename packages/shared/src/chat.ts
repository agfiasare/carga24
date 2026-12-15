import type { Avatar } from './avatar.js';

/** Chat entre el jugador y la agencia. */

/** Largo máximo de un mensaje de texto. */
export const CHAT_TEXTO_MAXIMO = 2000;
/** Adjuntos del chat: fotos o PDF de hasta 5 MB (las fotos grandes se achican en el navegador antes de subir). */
export const CHAT_ADJUNTO_TAMANO_MAXIMO = 5 * 1024 * 1024;
/** Cuántos mensajes puede mandar una persona por minuto (para que no se use para spam). */
export const CHAT_MENSAJES_POR_MINUTO = 15;

export type AutorMensaje = 'jugador' | 'staff';
export type EstadoConversacion = 'abierta' | 'resuelta';

export interface MensajeChat {
  id: string;
  autor: AutorMensaje;
  texto: string | null;
  pedidoId: number | null;
  adjunto: { mime: string; bytes: number } | null;
  creadoEn: string;
  /** Solo en el panel: quién del staff lo escribió. Al jugador nunca le llega el nombre. */
  staff?: { id: string; nombre: string } | null;
  /** Mensajes del staff: la foto o el ícono de quien lo escribió (lo ven el panel y el jugador). */
  autorAvatar?: { id: string; avatar: Avatar } | null;
}

/** Aviso en vivo: hubo un mensaje nuevo o cambió algo de una conversación. */
export interface EventoChat {
  conversacionId: string;
  jugadorId: string;
  tipo: 'mensaje' | 'leida' | 'estado';
}

/** Megabytes para mostrar en los mensajes de error ("5 MB"). */
export function megas(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}
