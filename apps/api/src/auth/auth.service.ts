import { avatarDe } from '@carga24/shared';
import { CAMPOS_AVATAR, conAvatar } from '../comun/avatar.js';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { cifrar, descifrar } from '../comun/cripto.js';
import { traducirDuplicado } from '../comun/errores-prisma.js';
import { LimitadorIntentos } from '../comun/limitador.js';
import { normalizarTelefono, pareceTelefono } from '../comun/telefono.js';
import { generarSecreto, uriOtpauth, verificarCodigo } from '../comun/totp.js';
import type { Usuario } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashear, verificarContrasena } from './contrasenas.js';
import { INCLUIR_PERMISOS, permisosDe } from './permisos-usuario.js';
import type { DatosCambioContrasena, DatosIngreso, DatosRegistro } from './esquemas.js';
import { SesionesService } from './sesiones.service.js';
import type { UsuarioAutenticado } from './usuario-autenticado.js';

export type PasoIngresoStaff = 'cambiar_contrasena' | 'configurar_2fa' | 'verificar_2fa' | 'listo';

/**
 * DOS_FACTORES=no desactiva el código de la app de autenticación para el staff
 * (solo para pruebas: el ingreso queda con usuario y contraseña). Por defecto está activo.
 */
export function dosFactoresActivo(): boolean {
  return process.env.DOS_FACTORES?.trim().toLowerCase() !== 'no';
}

const CREDENCIALES_INVALIDAS = 'Usuario o contraseña incorrectos';
/** Altas de jugadores desde una misma IP cada 15 minutos. */
const MAXIMO_REGISTROS_POR_IP = 10;
/** Ingresos fallidos desde una misma IP cada 15 minutos (sumando todos los usuarios). */
const MAXIMO_FALLOS_POR_IP = 30;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sesiones: SesionesService,
    private readonly auditoria: AuditoriaService,
    private readonly limitador: LimitadorIntentos,
  ) {}

  // ---------- Jugadores ----------

  async registrarJugador(datos: DatosRegistro, ip?: string) {
    // Freno a las altas masivas: cuenta todos los intentos de una misma IP.
    if (ip) {
      const claveIp = `registro:${ip}`;
      this.limitador.verificar(claveIp, undefined, MAXIMO_REGISTROS_POR_IP);
      this.limitador.registrarFallo(claveIp);
    }
    const jugador = await this.prisma
      .$transaction(async (tx) => {
        const creado = await tx.usuario.create({
          data: {
            tipo: 'jugador',
            usuarioPlataforma: datos.usuarioPlataforma,
            telefono: datos.telefono,
            nombreUsuario: datos.nombreUsuario,
            contrasenaHash: await hashear(datos.contrasena),
          },
        });
        // Los pedidos que se cargaron con su teléfono NO pasan a su cuenta todavía: el teléfono
        // no está verificado y cualquiera podría registrarse con el número de otro. Se vinculan
        // cuando el staff lo confirma desde la ficha del jugador.
        const porVincular = await tx.pedido.count({ where: { telefono: datos.telefono, jugadorId: null } });
        await this.auditoria.registrar(
          { actorId: creado.id, accion: 'jugador.registro', entidad: 'usuario', entidadId: creado.id, datos: { pedidosPorVincular: porVincular }, ip },
          tx,
        );
        return creado;
      })
      .catch(traducirDuplicado);
    return jugador;
  }

  async perfilJugador(id: string) {
    const jugador = await this.prisma.usuario.findUniqueOrThrow({
      where: { id },
      select: { id: true, nombreUsuario: true, telefono: true, usuarioPlataforma: true, debeCambiarContrasena: true, creadoEn: true, ...CAMPOS_AVATAR },
    });
    return conAvatar(jugador);
  }

  // ---------- Ingreso (jugador y staff) ----------

  /** Valida usuario y contraseña. Lanza 401 genérico, 403 si está bloqueado y 429 si hubo demasiados intentos. */
  async validarIngreso(tipo: 'jugador' | 'staff', datos: DatosIngreso, ip?: string): Promise<Usuario> {
    const identificador = datos.identificador.toLowerCase();
    const claveLimite = `ingreso:${tipo}:${identificador}:${ip ?? ''}`;
    // Además, una sola IP probando muchos usuarios distintos. No se limpia al acertar.
    const claveIp = `ingreso:${tipo}:ip:${ip ?? ''}`;
    this.limitador.verificar(claveLimite);
    this.limitador.verificar(claveIp, undefined, MAXIMO_FALLOS_POR_IP);

    const telefono = pareceTelefono(identificador) ? normalizarTelefono(identificador) : null;
    const usuario = await this.prisma.usuario.findFirst({
      where: { tipo, ...(telefono ? { telefono } : { nombreUsuario: identificador }) },
    });
    const correcta = await verificarContrasena(usuario?.contrasenaHash, datos.contrasena);
    if (!usuario || !correcta) {
      this.limitador.registrarFallo(claveLimite);
      this.limitador.registrarFallo(claveIp);
      await this.auditoria.registrar({ actorId: usuario?.id ?? null, accion: `${tipo}.ingreso_fallido`, entidad: 'usuario', entidadId: usuario?.id, datos: { identificador }, ip });
      throw new UnauthorizedException(CREDENCIALES_INVALIDAS);
    }
    if (usuario.estado !== 'activo') {
      throw new ForbiddenException('Tu cuenta está bloqueada. Escribinos por WhatsApp para resolverlo.');
    }
    this.limitador.limpiar(claveLimite);
    await this.auditoria.registrar({ actorId: usuario.id, accion: `${tipo}.ingreso`, entidad: 'usuario', entidadId: usuario.id, ip });
    return usuario;
  }

  async cambiarContrasena(usuario: UsuarioAutenticado, datos: DatosCambioContrasena, ip?: string): Promise<void> {
    const guardado = await this.prisma.usuario.findUniqueOrThrow({ where: { id: usuario.id } });
    const claveLimite = `contrasena:${usuario.id}`;
    this.limitador.verificar(claveLimite);
    if (!(await verificarContrasena(guardado.contrasenaHash, datos.actual))) {
      this.limitador.registrarFallo(claveLimite);
      throw new BadRequestException('La contraseña actual no es correcta');
    }
    if (datos.actual === datos.nueva) throw new BadRequestException('La contraseña nueva tiene que ser distinta');
    this.limitador.limpiar(claveLimite);
    await this.prisma.usuario.update({
      where: { id: usuario.id },
      data: { contrasenaHash: await hashear(datos.nueva), debeCambiarContrasena: false },
    });
    // Las otras sesiones (otro celular, otra compu) se cierran.
    await this.sesiones.cerrarDe(usuario.id, 'cambio_contrasena', { excepto: usuario.sesionId });
    await this.auditoria.registrar({ actorId: usuario.id, accion: `${usuario.tipo}.cambio_contrasena`, entidad: 'usuario', entidadId: usuario.id, ip });
  }

  // ---------- Dispositivos conectados (sesiones propias) ----------

  /** Dónde tiene abierta la cuenta la persona, con la sesión actual primero. */
  async sesionesPropias(usuario: UsuarioAutenticado) {
    const abiertas = await this.sesiones.abiertas(usuario.id);
    const sesiones = abiertas.map((s) => ({ id: s.id, ip: s.ip, dispositivo: s.dispositivo, creadoEn: s.creadoEn, venceEn: s.venceEn, actual: s.id === usuario.sesionId }));
    return { sesiones: sesiones.sort((a, b) => Number(b.actual) - Number(a.actual)) };
  }

  /** Cierra una de sus otras sesiones, o todas las demás (sin sesionId). La actual se cierra con "Salir". */
  async cerrarSesionesPropias(usuario: UsuarioAutenticado, sesionId: string | null, ip?: string) {
    if (sesionId === usuario.sesionId) throw new BadRequestException('Esta es la sesión que estás usando: para cerrarla tocá "Salir".');
    const cerradas = await this.sesiones.cerrarDe(usuario.id, 'desde_otro_dispositivo', sesionId ? { solo: sesionId } : { excepto: usuario.sesionId });
    if (sesionId && !cerradas) throw new NotFoundException('Esa sesión ya no está abierta');
    if (cerradas) {
      await this.auditoria.registrar({ actorId: usuario.id, accion: `${usuario.tipo}.cerrar_sesiones`, entidad: 'usuario', entidadId: usuario.id, datos: { cantidad: cerradas }, ip });
    }
    return this.sesionesPropias(usuario);
  }

  // ---------- Staff: contraseña inicial y 2FA ----------

  buscarStaff(id: string): Promise<Usuario> {
    return this.prisma.usuario.findUniqueOrThrow({ where: { id } });
  }

  siguientePasoStaff(staff: Pick<Usuario, 'debeCambiarContrasena' | 'dosFactoresSecreto'>): PasoIngresoStaff {
    if (staff.debeCambiarContrasena) return 'cambiar_contrasena';
    if (!dosFactoresActivo()) return 'listo';
    return staff.dosFactoresSecreto ? 'verificar_2fa' : 'configurar_2fa';
  }

  async elegirContrasenaInicial(usuario: UsuarioAutenticado, nueva: string, ip?: string): Promise<Usuario> {
    const staff = await this.buscarStaff(usuario.id);
    if (!staff.debeCambiarContrasena) throw new BadRequestException('Tu contraseña ya está elegida');
    if (await verificarContrasena(staff.contrasenaHash, nueva)) {
      throw new BadRequestException('Elegí una contraseña distinta a la temporal');
    }
    const actualizado = await this.prisma.usuario.update({
      where: { id: staff.id },
      data: { contrasenaHash: await hashear(nueva), debeCambiarContrasena: false },
    });
    await this.auditoria.registrar({ actorId: staff.id, accion: 'staff.cambio_contrasena', entidad: 'usuario', entidadId: staff.id, ip });
    return actualizado;
  }

  async configurar2fa(usuario: UsuarioAutenticado): Promise<{ secreto: string; uri: string }> {
    const staff = await this.buscarStaff(usuario.id);
    if (this.siguientePasoStaff(staff) !== 'configurar_2fa') throw new BadRequestException('Este paso no corresponde');
    // Si ya se generó en esta sesión, se devuelve el mismo: recargar la página o un pedido
    // repetido no cambian el QR que la persona quizás ya escaneó.
    const sesion = await this.prisma.sesion.findUniqueOrThrow({ where: { id: usuario.sesionId } });
    let secreto = sesion.secretoPendiente ? descifrar(sesion.secretoPendiente) : null;
    if (!secreto) {
      secreto = generarSecreto();
      const { count } = await this.prisma.sesion.updateMany({
        where: { id: usuario.sesionId, secretoPendiente: null },
        data: { secretoPendiente: cifrar(secreto) },
      });
      // Otro pedido simultáneo lo guardó primero: se usa ese.
      if (count === 0) secreto = descifrar((await this.prisma.sesion.findUniqueOrThrow({ where: { id: usuario.sesionId } })).secretoPendiente!);
    }
    return { secreto, uri: uriOtpauth(secreto, staff.nombreUsuario ?? staff.id) };
  }

  async activar2fa(usuario: UsuarioAutenticado, codigo: string, ip?: string): Promise<void> {
    const staff = await this.buscarStaff(usuario.id);
    if (this.siguientePasoStaff(staff) !== 'configurar_2fa') throw new BadRequestException('Este paso no corresponde');
    const sesion = await this.prisma.sesion.findUniqueOrThrow({ where: { id: usuario.sesionId } });
    if (!sesion.secretoPendiente) throw new BadRequestException('Primero generá el código QR');
    const secreto = descifrar(sesion.secretoPendiente);
    this.comprobarCodigo(staff.id, secreto, codigo);
    await this.prisma.usuario.update({ where: { id: staff.id }, data: { dosFactoresSecreto: sesion.secretoPendiente } });
    await this.auditoria.registrar({ actorId: staff.id, accion: 'staff.2fa_activado', entidad: 'usuario', entidadId: staff.id, ip });
  }

  async verificar2fa(usuario: UsuarioAutenticado, codigo: string, ip?: string): Promise<void> {
    const staff = await this.buscarStaff(usuario.id);
    if (this.siguientePasoStaff(staff) !== 'verificar_2fa' || !staff.dosFactoresSecreto) {
      throw new BadRequestException('Este paso no corresponde');
    }
    this.comprobarCodigo(staff.id, descifrar(staff.dosFactoresSecreto), codigo);
    await this.auditoria.registrar({ actorId: staff.id, accion: 'staff.2fa_verificado', entidad: 'usuario', entidadId: staff.id, ip });
  }

  private comprobarCodigo(usuarioId: string, secreto: string, codigo: string): void {
    const claveLimite = `2fa:${usuarioId}`;
    this.limitador.verificar(claveLimite);
    if (!verificarCodigo(secreto, codigo)) {
      this.limitador.registrarFallo(claveLimite);
      throw new BadRequestException('El código no es correcto. Fijate la hora del celular y probá con el siguiente.');
    }
    this.limitador.limpiar(claveLimite);
  }

  async perfilStaff(id: string) {
    const staff = await this.prisma.usuario.findUniqueOrThrow({
      where: { id },
      include: INCLUIR_PERMISOS,
    });
    const permisos = permisosDe(staff);
    return {
      id: staff.id,
      nombreUsuario: staff.nombreUsuario,
      nombreVisible: staff.nombreVisible,
      perfil: staff.perfil ? { id: staff.perfil.id, nombre: staff.perfil.nombre } : null,
      permisos: [...permisos].sort(),
      avatar: avatarDe(staff),
    };
  }
}
