import { describe, expect, it } from 'vitest';
import { AVATAR_ICONOS, avatarDe, esIconoAvatar, iconoAlAzar } from './avatar.js';

describe('avatar', () => {
  it('el ícono al azar es siempre el mismo para la misma persona y está en la lista', () => {
    const id = '3f1c2b9e-1111-4a2b-9c3d-123456789abc';
    expect(iconoAlAzar(id)).toBe(iconoAlAzar(id));
    expect(AVATAR_ICONOS).toContain(iconoAlAzar(id));
    const distintos = new Set(Array.from({ length: 50 }, (_, i) => iconoAlAzar(`usuario-${i}`)));
    expect(distintos.size).toBeGreaterThan(10);
  });

  it('arma el avatar: ícono elegido (o al azar si no es válido) y la versión de la foto', () => {
    const fecha = new Date('2026-12-15T10:00:00Z');
    expect(avatarDe({ id: 'u1', avatarIcono: 'gato', avatarFotoEn: fecha })).toEqual({ icono: 'gato', foto: String(fecha.getTime()) });
    expect(avatarDe({ id: 'u1', avatarIcono: 'inventado', avatarFotoEn: null })).toEqual({ icono: iconoAlAzar('u1'), foto: null });
    expect(esIconoAvatar('cohete')).toBe(true);
    expect(esIconoAvatar('x')).toBe(false);
  });
});
