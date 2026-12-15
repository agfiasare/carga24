/** Foto de perfil o ícono de cada usuario (jugadores y staff). */

/** Íconos para elegir si no se quiere subir una foto. Sin foto ni ícono elegido, se usa uno "al azar" (fijo por persona). */
export const AVATAR_ICONOS = [
  'gato', 'perro', 'conejo', 'pajaro', 'pez', 'tortuga', 'ardilla', 'panda',
  'cohete', 'corona', 'estrella', 'fuego', 'rayo', 'diamante', 'trebol', 'dados',
  'trofeo', 'fantasma', 'sonrisa', 'corazon', 'musica', 'ancla', 'cafe', 'luna',
] as const;

export type IconoAvatar = (typeof AVATAR_ICONOS)[number];

/** La foto se recorta cuadrada y se achica en el navegador (256×256): pesa unos 20 a 40 KB. Tope por las dudas. */
export const AVATAR_FOTO_TAMANO_MAXIMO = 1024 * 1024;
export const AVATAR_FOTO_LADO = 256;

export interface Avatar {
  /** El ícono elegido o, si no eligió, uno fijo según la persona. Se muestra si no hay foto. */
  icono: IconoAvatar;
  /** Si tiene foto: marca de la versión (cambia con cada foto nueva, para no mostrar una vieja guardada). */
  foto: string | null;
}

export function esIconoAvatar(valor: unknown): valor is IconoAvatar {
  return typeof valor === 'string' && (AVATAR_ICONOS as readonly string[]).includes(valor);
}

/** Ícono "al azar" pero siempre el mismo para la misma persona (sale de su id). */
export function iconoAlAzar(usuarioId: string): IconoAvatar {
  let h = 0;
  for (let i = 0; i < usuarioId.length; i++) h = (h * 31 + usuarioId.charCodeAt(i)) >>> 0;
  return AVATAR_ICONOS[h % AVATAR_ICONOS.length]!;
}

/** Arma el avatar a partir de lo guardado. */
export function avatarDe(u: { id: string; avatarIcono: string | null; avatarFotoEn: Date | string | null }): Avatar {
  return {
    icono: esIconoAvatar(u.avatarIcono) ? u.avatarIcono : iconoAlAzar(u.id),
    foto: u.avatarFotoEn ? String(new Date(u.avatarFotoEn).getTime()) : null,
  };
}
