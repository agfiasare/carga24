import { Injectable, type MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { concatMap, interval, type Observable } from 'rxjs';
import type { Permiso } from '@carga24/shared';
import { generarToken, hashToken } from '../comun/cripto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AmbitoSesion, NivelSesion } from '../generated/prisma/client.js';
import { INCLUIR_PERMISOS, permisosDe } from './permisos-usuario.js';
import type { Peticion, UsuarioAutenticado } from './usuario-autenticado.js';

/** Por qué una sesión dejó de valer sin que la persona saliera. */
export type MotivoCierre = 'otro_dispositivo' | 'administrador' | 'desde_otro_dispositivo' | 'cambio_contrasena' | 'soporte' | 'inactividad';

export const MENSAJE_CIERRE: Record<MotivoCierre, string> = {
  /** Staff: ingresó en un dispositivo más de los permitidos. */
  otro_dispositivo: 'Tu sesión se cerró porque ingresaste desde otro dispositivo.',
  /** Staff: la cerró un admin desde la ficha (o lo bloqueó / le reseteó el acceso). */
  administrador: 'Un administrador cerró tu sesión.',
  /** La persona la cerró desde otro de sus dispositivos ("Dispositivos conectados"). */
  desde_otro_dispositivo: 'Cerraste esta sesión desde otro de tus dispositivos.',
  cambio_contrasena: 'Tu sesión se cerró porque cambiaste la contraseña.',
  /** Jugador: lo bloquearon o le resetearon la contraseña desde el panel. */
  soporte: 'Cerramos tu sesión por seguridad. Si tenés dudas, escribinos por WhatsApp.',
  /** Pasó el tiempo configurado sin que la persona use la pantalla. */
  inactividad: 'Tu sesión se cerró por inactividad.',
};

/** Minutos sin uso antes de cerrar la sesión, por ámbito (0 o ausente = sin límite). */
const CLAVE_INACTIVIDAD: Record<AmbitoSesion, string> = { jugador: 'seguridad.inactividad_jugador', staff: 'seguridad.inactividad_staff' };
/** Si no está configurado: el staff, 30 minutos; los jugadores, sin límite (su sesión ya dura 7 días). */
export const INACTIVIDAD_POR_DEFECTO: Record<AmbitoSesion, number> = { jugador: 0, staff: 30 };

/** Cada cuánto el canal en vivo manda un latido (y revisa que la sesión siga abierta). */
const LATIDO_MS = 25_000;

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
    if (!sesion.cerradaEn && (await this.vencidaPorInactividad(sesion))) {
      sesion.cerradaEn = new Date();
      sesion.motivoCierre = 'inactividad';
    }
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

  /** ¿La sesión sigue valiendo? (la usan los canales en vivo para cortar a quien quedó afuera). */
  async vigente(sesionId: string): Promise<boolean> {
    const sesion = await this.prisma.sesion.findFirst({
      where: { id: sesionId, cerradaEn: null, venceEn: { gt: new Date() } },
      select: { id: true, ambito: true, nivel: true, ultimaActividadEn: true },
    });
    return !!sesion && !(await this.vencidaPorInactividad(sesion));
  }

  /** Minutos sin uso antes de cerrar la sesión de ese ámbito, o null si no hay límite. */
  async limiteInactividad(ambito: AmbitoSesion): Promise<number | null> {
    const guardado = (await this.prisma.configuracion.findUnique({ where: { clave: CLAVE_INACTIVIDAD[ambito] } }))?.valor;
    const valor = typeof guardado === 'number' && Number.isInteger(guardado) && guardado >= 0 ? guardado : INACTIVIDAD_POR_DEFECTO[ambito];
    return valor > 0 ? valor : null;
  }

  /**
   * La persona está usando la pantalla (la web lo avisa al tocar, escribir o scrollear, como mucho
   * una vez por minuto). Las actualizaciones automáticas (cola en vivo, avisos) no cuentan.
   */
  async registrarActividad(sesionId: string, ambito: AmbitoSesion): Promise<{ limiteMinutos: number | null }> {
    await this.prisma.sesion.update({ where: { id: sesionId }, data: { ultimaActividadEn: new Date() } });
    return { limiteMinutos: await this.limiteInactividad(ambito) };
  }

  /** Si pasó el límite de inactividad, la cierra (con motivo) y devuelve true. */
  private async vencidaPorInactividad(sesion: { id: string; ambito: AmbitoSesion; nivel: NivelSesion; ultimaActividadEn: Date }): Promise<boolean> {
    // A mitad del ingreso del staff ya tiene su propio vencimiento corto.
    if (sesion.nivel !== 'completa') return false;
    const limite = await this.limiteInactividad(sesion.ambito);
    if (!limite || Date.now() - sesion.ultimaActividadEn.getTime() <= limite * MINUTO) return false;
    await this.marcarCerradas([sesion.id], 'inactividad');
    return true;
  }

  /**
   * Latido del canal en vivo (mantiene la conexión a través de proxies). En cada uno revisa la sesión:
   * si la cerraron desde otro lado, emite `sesion_cerrada` para que el canal se corte.
   */
  latido(sesionId: string): Observable<MessageEvent> {
    return interval(LATIDO_MS).pipe(
      concatMap(async (): Promise<MessageEvent> => ((await this.vigente(sesionId)) ? { type: 'latido', data: {} } : { type: 'sesion_cerrada', data: {} })),
    );
  }

  /**
   * Cierra las sesiones abiertas de alguien (todas, solo una o todas menos una). Esas pantallas
   * vuelven al ingreso con el motivo. Devuelve cuántas cerró.
   */
  async cerrarDe(usuarioId: string, motivo: MotivoCierre, opciones: { solo?: string; excepto?: string } = {}): Promise<number> {
    const ids = (await this.abiertas(usuarioId))
      .map((s) => s.id)
      .filter((id) => (!opciones.solo || id === opciones.solo) && id !== opciones.excepto);
    return ids.length ? this.marcarCerradas(ids, motivo) : 0;
  }

  /** Un admin cierra las sesiones de alguien del staff (todas o una). */
  cerrarPorAdministrador(usuarioId: string, soloId?: string): Promise<number> {
    return this.cerrarDe(usuarioId, 'administrador', { solo: soloId });
  }

  async limpiarVencidas(): Promise<void> {
    await this.prisma.sesion.deleteMany({ where: { venceEn: { lte: new Date() } } });
  }
}
