import { ForbiddenException } from '@nestjs/common';
import { esPermiso, permisosEfectivos, type Permiso } from '@carga24/shared';
import type { UsuarioAutenticado } from './usuario-autenticado.js';

interface StaffConPermisos {
  perfil: { permisos: { permiso: string }[] } | null;
  ajustesPermisos: { permiso: string; tipo: 'agregar' | 'quitar' }[];
}

/** Permisos efectivos de una persona del staff (ignora claves que ya no estén en el catálogo). */
export function permisosDe(staff: StaffConPermisos): Set<Permiso> {
  return permisosEfectivos(
    (staff.perfil?.permisos ?? []).map((p) => p.permiso).filter(esPermiso),
    staff.ajustesPermisos.flatMap((a) => (esPermiso(a.permiso) ? [{ permiso: a.permiso, tipo: a.tipo }] : [])),
  );
}

/** Para los `include` de Prisma que necesitan calcular permisos. */
export const INCLUIR_PERMISOS = { perfil: { include: { permisos: true } }, ajustesPermisos: true } as const;

/**
 * Nadie da ni toca permisos que no tiene: crear o editar staff y perfiles con permisos
 * que el actor no tiene sería una forma de subirse de rango (crear un Admin, resetearle
 * la contraseña a alguien con más permisos y entrar como esa persona, etc.).
 */
export function exigirQueLosTenga(actor: UsuarioAutenticado, permisos: Iterable<Permiso>, mensaje: string): void {
  const faltan = [...new Set(permisos)].filter((p) => !actor.permisos.has(p)).sort();
  if (faltan.length > 0) throw new ForbiddenException(`${mensaje} (${faltan.join(', ')}).`);
}

export const NO_DAR = 'No podés dar permisos que vos no tenés';
export const NO_TOCAR = 'No podés modificar a alguien con permisos que vos no tenés';
