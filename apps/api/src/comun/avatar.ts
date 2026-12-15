import { avatarDe, type Avatar } from '@carga24/shared';

/** Campos que hacen falta para armar el avatar (sumarlos a un select de usuario). */
export const CAMPOS_AVATAR = { avatarIcono: true, avatarFotoEn: true } as const;

type ConCamposAvatar = { id: string; avatarIcono: string | null; avatarFotoEn: Date | null };

/** Reemplaza los campos internos por `avatar` (ícono y versión de la foto). */
export function conAvatar<T extends ConCamposAvatar>(u: T): Omit<T, 'avatarIcono' | 'avatarFotoEn'> & { avatar: Avatar } {
  const { avatarIcono: _icono, avatarFotoEn: _foto, ...resto } = u;
  return { ...resto, avatar: avatarDe(u) };
}
