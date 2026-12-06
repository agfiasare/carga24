import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import type { Permiso } from '@carga24/shared';
import { generarToken, hashToken } from '../comun/cripto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AmbitoSesion, NivelSesion } from '../generated/prisma/client.js';
import { INCLUIR_PERMISOS, permisosDe } from './permisos-usuario.js';
import type { Peticion, UsuarioAutenticado } from './usuario-autenticado.js';

/** Por qué una sesión dejó de valer sin que la persona saliera. */
export type MotivoCierre = 'otro_dispositivo' | 'administrador';

export const MENSAJE_CIERRE: Record<MotivoCierre, string> = {
  otro_dispositivo: 'Tu sesión se cerró porque ingresaste desde otro dispositivo.',
  administrador: 'Un administrador cerró tu sesión.',
};

/** Una cookie por ámbito: jugador y staff nunca comparten sesión. */
export const COOKIE: Record<AmbitoSesion, string> = { jugador: 'c24_jugador', staff: 'c24_staff' };

const MINUTO = 60 * 1000;
const DURACION: Record<AmbitoSesion | 'pendiente', number> = {
  jugador: 7 * 24 * 60 * MINUTO,
  staff: 12 * 60 * MINUTO,
  /** Tiempo para terminar el ingreso del staff (contraseña nueva y 2FA). */
  pendiente: 15 * MINUTO,
};

@Injectable()
export class SesionesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Crea la sesión, deja la cookie en la respuesta y devuelve el id. */
  async crear(
    usuarioId: string,
    ambito: AmbitoSesion,
    nivel: NivelSesion,
    peticion: Peticion,
    respuesta: Response,
  ): Promise<string> {
    const token = generarToken();
    const duracion = nivel === 'pendiente' ? DURACION.pendiente : DURACION[ambito];
    const sesion = await this.prisma.sesion.create({
      data: {
        usuarioId,
        ambito,
        nivel,
        tokenHash: hashToken(token),
        venceEn: new Date(Date.now() + duracion),
        ip: peticion.ip ?? null,
        dispositivo: peticion.get('user-agent')?.slice(0, 300) ?? null,
      },
    });
    // Staff: ingresar en otro lado cierra las sesiones más viejas que pasen el límite.
    if (ambito === 'staff' && nivel === 'completa') await this.limitarStaff(usuarioId, sesion.id);
    respuesta.cookie(COOKIE[ambito], token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: duracion,
    });
    return sesion.id;
  }

  /**
   * Lee la cookie del ámbito y arma el usuario autenticado, o null si no hay
   * sesión válida (vencida, usuario bloqueado, etc.).
   */
  async autenticar(peticion: Peticion, ambito: AmbitoSesion): Promise<UsuarioAutenticado | null> {
    const token = (peticion.cookies as Record<string, string> | undefined)?.[COOKIE[ambito]];
    if (!token) return null;
    const sesion = await this.prisma.sesion.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { usuario: { include: INCLUIR_PERMISOS } },
    });
    if (!sesion || sesion.ambito !== ambito || sesion.venceEn <= new Date()) return null;
    if (sesion.cerradaEn) {
      // La guarda el AutenticacionGuard para explicar el 401.
      peticion.motivoCierre = (sesion.motivoCierre as MotivoCierre | null) ?? 'administrador';
      return null;
    }
    const { usuario } = sesion;
    if (usuario.estado !== 'activo' || usuario.tipo !== ambito) return null;

    let permisos: ReadonlySet<Permiso> = new Set();
    if (usuario.tipo === 'staff' && sesion.nivel === 'completa') permisos = permisosDe(usuario);
    return {
      id: usuario.id,
      tipo: usuario.tipo,
      permisos,
      sesionId: sesion.id,
      nivel: sesion.nivel,
      debeCambiarContrasena: usuario.debeCambiarContrasena,
    };
  }

  async cerrar(sesionId: string, ambito: AmbitoSesion, respuesta: Response): Promise<void> {
    await this.prisma.sesion.deleteMany({ where: { id: sesionId } });
    this.borrarCookie(ambito, respuesta);
  }

  borrarCookie(ambito: AmbitoSesion, respuesta: Response): void {
    respuesta.clearCookie(COOKIE[ambito], { path: '/' });
  }

  /** Sesiones simultáneas permitidas por persona del staff (configuración; 1 por defecto). */
  async maximoStaff(): Promise<number> {
    const fila = await this.prisma.configuracion.findUnique({ where: { clave: 'seguridad.sesiones_staff' } });
    const valor = fila?.valor;
    return typeof valor === 'number' && Number.isInteger(valor) && valor >= 1 ? valor : 1;
  }

  /** Deja abiertas solo las `maximo` sesiones completas más nuevas (siempre la recién creada). */
  private async limitarStaff(usuarioId: string, nueva: string): Promise<void> {
    const maximo = await this.maximoStaff();
    const otras = await this.prisma.sesion.findMany({
      where: { usuarioId, ambito: 'staff', nivel: 'completa', cerradaEn: null, venceEn: { gt: new Date() }, id: { not: nueva } },
      orderBy: { creadoEn: 'desc' },
      select: { id: true },
    });
    const sobran = otras.slice(maximo - 1).map((s) => s.id);
    if (sobran.length) await this.marcarCerradas(sobran, 'otro_dispositivo');
  }

  /** Cierra sesiones desde otro lado: dejan de valer, pero esa pantalla se entera del motivo. */
  async marcarCerradas(ids: string[], motivo: MotivoCierre): Promise<number> {
    const { count } = await this.prisma.sesion.updateMany({ where: { id: { in: ids }, cerradaEn: null }, data: { cerradaEn: new Date(), motivoCierre: motivo } });
    return count;
  }

  /** Sesiones abiertas de una persona (las completas y las que están a mitad del ingreso). */
  abiertas(usuarioId: string) {
    return this.prisma.sesion.findMany({
      where: { usuarioId, cerradaEn: null, venceEn: { gt: new Date() } },
      orderBy: { creadoEn: 'desc' },
      select: { id: true, ambito: true, nivel: true, ip: true, dispositivo: true, creadoEn: true, venceEn: true },
    });
  }

  /** ¿La sesión sigue valiendo? (la usa la cola en vivo para cortar a quien quedó afuera). */
  async vigente(sesionId: string): Promise<boolean> {
    return (await this.prisma.sesion.count({ where: { id: sesionId, cerradaEn: null, venceEn: { gt: new Date() } } })) === 1;
  }

  /** Un admin cierra todas las sesiones de alguien del staff: esas pantallas ven el motivo. */
  async cerrarPorAdministrador(usuarioId: string, soloId?: string): Promise<number> {
    const ids = (await this.abiertas(usuarioId)).map((s) => s.id).filter((id) => !soloId || id === soloId);
    return ids.length ? this.marcarCerradas(ids, 'administrador') : 0;
  }

  /** Cierra todas las sesiones de un usuario (menos una, si se indica). */
  async cerrarTodas(usuarioId: string, excepto?: string): Promise<void> {
    await this.prisma.sesion.deleteMany({ where: { usuarioId, ...(excepto ? { id: { not: excepto } } : {}) } });
  }

  async limpiarVencidas(): Promise<void> {
    await this.prisma.sesion.deleteMany({ where: { venceEn: { lte: new Date() } } });
  }
}
