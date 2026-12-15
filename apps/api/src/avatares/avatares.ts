import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AVATAR_FOTO_TAMANO_MAXIMO, AVATAR_ICONOS, COMPROBANTE_TAMANO_MAXIMO, avatarDe, megas, type Avatar } from '@carga24/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { SoloJugador, SoloStaff } from '../auth/acceso.decorator.js';
import { RequierePermisos } from '../auth/permisos.decorator.js';
import { Usuario } from '../auth/usuario.decorator.js';
import type { Peticion, UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { Validar } from '../comun/validacion.js';
import { AlmacenArchivos, detectarTipo } from '../pedidos/archivos.js';
import { PedidosModule } from '../pedidos/pedidos.module.js';
import { PrismaService } from '../prisma/prisma.service.js';

const esquemaIcono = z.object({ icono: z.enum(AVATAR_ICONOS, { error: 'Ícono inválido' }) });

// Tope duro de la subida; el de la foto (más chico) lo controla el servicio con un mensaje claro.
const subida = FileInterceptor('archivo', { limits: { fileSize: COMPROBANTE_TAMANO_MAXIMO, files: 1 } });

/** Foto de perfil o ícono de cada usuario. Cada uno cambia el suyo; el staff puede quitar fotos (moderación). */
@Injectable()
export class AvataresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly archivos: AlmacenArchivos,
    private readonly auditoria: AuditoriaService,
  ) {}

  async subirFoto(usuarioId: string, archivo: Express.Multer.File | undefined): Promise<Avatar> {
    if (!archivo) throw new BadRequestException('Elegí una foto');
    if (archivo.size > AVATAR_FOTO_TAMANO_MAXIMO) throw new BadRequestException(`La foto pesa más de ${megas(AVATAR_FOTO_TAMANO_MAXIMO)}. Probá con otra`);
    const { clave } = await this.archivos.guardar(archivo.buffer, 'avatares');
    try {
      const anterior = await this.prisma.usuario.findUniqueOrThrow({ where: { id: usuarioId }, select: { avatarClave: true } });
      const usuario = await this.prisma.usuario.update({ where: { id: usuarioId }, data: { avatarClave: clave, avatarFotoEn: new Date() } });
      if (anterior.avatarClave) await this.archivos.borrar(anterior.avatarClave);
      return avatarDe(usuario);
    } catch (error) {
      await this.archivos.borrar(clave);
      throw error;
    }
  }

  /** Elige un ícono: también quita la foto, porque si no el ícono no se vería. */
  async elegirIcono(usuarioId: string, icono: string): Promise<Avatar> {
    return this.quitar(usuarioId, { avatarIcono: icono });
  }

  async quitarFoto(usuarioId: string): Promise<Avatar> {
    return this.quitar(usuarioId);
  }

  /** Moderación: el staff quita la foto de otro usuario (queda en la auditoría). */
  async quitarFotoDe(usuarioId: string, tipo: 'jugador' | 'staff', actor: UsuarioAutenticado, ip?: string): Promise<Avatar> {
    const usuario = await this.prisma.usuario.findFirst({ where: { id: usuarioId, tipo }, select: { id: true } });
    if (!usuario) throw new NotFoundException(tipo === 'jugador' ? 'No encontramos ese jugador' : 'No encontramos a esa persona del staff');
    const avatar = await this.quitar(usuarioId);
    await this.auditoria.registrar({ actorId: actor.id, accion: `${tipo}.quitar_foto`, entidad: 'usuario', entidadId: usuarioId, ip });
    return avatar;
  }

  private async quitar(usuarioId: string, cambios: { avatarIcono?: string } = {}): Promise<Avatar> {
    const anterior = await this.prisma.usuario.findUniqueOrThrow({ where: { id: usuarioId }, select: { avatarClave: true } });
    const usuario = await this.prisma.usuario.update({ where: { id: usuarioId }, data: { ...cambios, avatarClave: null, avatarFotoEn: null } });
    if (anterior.avatarClave) await this.archivos.borrar(anterior.avatarClave);
    return avatarDe(usuario);
  }

  /** Abre la foto. El jugador solo ve la suya y las del staff; nunca la de otro jugador. */
  async abrir(usuarioId: string, quienPide: UsuarioAutenticado) {
    const usuario = await this.prisma.usuario.findUnique({ where: { id: usuarioId }, select: { tipo: true, avatarClave: true } });
    const puedeVer = usuario && (quienPide.tipo === 'staff' || usuarioId === quienPide.id || usuario.tipo === 'staff');
    if (!usuario?.avatarClave || !puedeVer) throw new NotFoundException('No hay foto');
    const datos = await this.archivos.leerTodo(usuario.avatarClave).catch(() => null);
    if (!datos) throw new NotFoundException('No hay foto');
    return { datos, mime: detectarTipo(datos) ?? 'application/octet-stream' };
  }
}

function enviarFoto(respuesta: Response, foto: { datos: Buffer; mime: string }, version: unknown): void {
  // La URL lleva la versión (?v=): con una foto nueva cambia, así que se puede guardar mucho tiempo.
  respuesta.set({
    'Content-Type': foto.mime,
    'Cache-Control': typeof version === 'string' && version ? 'private, max-age=31536000, immutable' : 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  });
  respuesta.send(foto.datos);
}

/** El jugador: su foto o ícono, y ver fotos (la suya y las del staff). */
@SoloJugador()
@Controller('yo')
export class AvatarJugadorController {
  constructor(private readonly avatares: AvataresService) {}

  @Put('avatar/foto')
  @UseInterceptors(subida)
  subir(@Usuario() yo: UsuarioAutenticado, @UploadedFile() archivo: Express.Multer.File | undefined) {
    return this.avatares.subirFoto(yo.id, archivo);
  }

  @Delete('avatar/foto')
  quitar(@Usuario() yo: UsuarioAutenticado) {
    return this.avatares.quitarFoto(yo.id);
  }

  @Put('avatar/icono')
  icono(@Usuario() yo: UsuarioAutenticado, @Body(new Validar(esquemaIcono)) datos: z.infer<typeof esquemaIcono>) {
    return this.avatares.elegirIcono(yo.id, datos.icono);
  }

  @Get('avatares/:usuarioId')
  async ver(@Usuario() yo: UsuarioAutenticado, @Param('usuarioId', ParseUUIDPipe) id: string, @Req() peticion: Peticion, @Res() respuesta: Response) {
    enviarFoto(respuesta, await this.avatares.abrir(id, yo), peticion.query.v);
  }
}

/** El staff: su propia foto o ícono, y ver la de cualquiera. */
@SoloStaff()
@Controller()
export class AvatarStaffController {
  constructor(private readonly avatares: AvataresService) {}

  @Put('cuenta/avatar/foto')
  @UseInterceptors(subida)
  subir(@Usuario() yo: UsuarioAutenticado, @UploadedFile() archivo: Express.Multer.File | undefined) {
    return this.avatares.subirFoto(yo.id, archivo);
  }

  @Delete('cuenta/avatar/foto')
  quitar(@Usuario() yo: UsuarioAutenticado) {
    return this.avatares.quitarFoto(yo.id);
  }

  @Put('cuenta/avatar/icono')
  icono(@Usuario() yo: UsuarioAutenticado, @Body(new Validar(esquemaIcono)) datos: z.infer<typeof esquemaIcono>) {
    return this.avatares.elegirIcono(yo.id, datos.icono);
  }

  @Get('avatares/:usuarioId')
  async ver(@Usuario() yo: UsuarioAutenticado, @Param('usuarioId', ParseUUIDPipe) id: string, @Req() peticion: Peticion, @Res() respuesta: Response) {
    enviarFoto(respuesta, await this.avatares.abrir(id, yo), peticion.query.v);
  }

  @Delete('jugadores/:id/avatar')
  @RequierePermisos('jugadores.editar')
  @HttpCode(200)
  moderarJugador(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.avatares.quitarFotoDe(id, 'jugador', actor, peticion.ip);
  }

  @Delete('staff/:id/avatar')
  @RequierePermisos('staff.gestionar')
  @HttpCode(200)
  moderarStaff(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.avatares.quitarFotoDe(id, 'staff', actor, peticion.ip);
  }
}

@Module({
  imports: [PedidosModule],
  controllers: [AvatarJugadorController, AvatarStaffController],
  providers: [AvataresService],
})
export class AvataresModule {}
