import { avatarDe } from '@carga24/shared';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { esPermiso, type Permiso } from '@carga24/shared';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { SoloStaff } from '../auth/acceso.decorator.js';
import { hashear } from '../auth/contrasenas.js';
import { exigirQueLosTenga, INCLUIR_PERMISOS, NO_DAR, NO_TOCAR, permisosDe } from '../auth/permisos-usuario.js';
import { RequierePermisos } from '../auth/permisos.decorator.js';
import { SesionesService } from '../auth/sesiones.service.js';
import { Usuario } from '../auth/usuario.decorator.js';
import type { Peticion, UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import { generarContrasenaTemporal } from '../comun/cripto.js';
import { traducirDuplicado } from '../comun/errores-prisma.js';
import { esquemaNombreUsuario, Validar } from '../comun/validacion.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { verificarQueQuedaAdministrador } from './administracion.js';

const esquemaPermiso = z.string().refine(esPermiso, { message: 'Ese permiso no existe' }) as unknown as z.ZodType<Permiso>;

export const esquemaAjustes = z
  .array(z.object({ permiso: esquemaPermiso, tipo: z.enum(['agregar', 'quitar']) }))
  .max(100)
  .refine((lista) => new Set(lista.map((a) => a.permiso)).size === lista.length, { message: 'Hay permisos repetidos' });

const esquemaNombreVisible = z.string().trim().min(2, 'El nombre es muy corto').max(40, 'El nombre es muy largo');
const esquemaComision = z.number().int().min(0).max(10_000).nullable();

const esquemaCrear = z.object({
  nombreUsuario: esquemaNombreUsuario,
  nombreVisible: esquemaNombreVisible,
  perfilId: z.uuid('Elegí un perfil'),
  ajustes: esquemaAjustes.default([]),
  comisionOperadorPb: esquemaComision.optional(),
});

const esquemaEditar = z
  .object({
    nombreVisible: esquemaNombreVisible.optional(),
    perfilId: z.uuid('Elegí un perfil').optional(),
    comisionOperadorPb: esquemaComision.optional(),
    estado: z.enum(['activo', 'bloqueado']).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'No hay cambios para guardar' });

const esquemaReemplazarAjustes = z.object({ ajustes: esquemaAjustes });

type DatosCrear = z.infer<typeof esquemaCrear>;
type DatosEditar = z.infer<typeof esquemaEditar>;
type Ajuste = z.infer<typeof esquemaAjustes>[number];

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly sesiones: SesionesService,
  ) {}

  async listar() {
    const lista = await this.prisma.usuario.findMany({ where: { tipo: 'staff' }, include: INCLUIR_PERMISOS, orderBy: { creadoEn: 'asc' } });
    return lista.map((s) => this.presentar(s));
  }

  async obtener(id: string) {
    return this.presentar(await this.buscar(id));
  }

  private async buscar(id: string) {
    const staff = await this.prisma.usuario.findFirst({ where: { id, tipo: 'staff' }, include: INCLUIR_PERMISOS });
    if (!staff) throw new NotFoundException('No encontramos a esa persona del staff');
    return staff;
  }

  /** Busca a la persona y verifica que el actor tenga todos sus permisos (si no, no la puede tocar). */
  private async buscarParaTocar(id: string, actor: UsuarioAutenticado) {
    const staff = await this.buscar(id);
    exigirQueLosTenga(actor, permisosDe(staff), NO_TOCAR);
    return staff;
  }

  async crear(datos: DatosCrear, actor: UsuarioAutenticado, ip?: string) {
    const perfil = await this.verificarPerfil(datos.perfilId);
    exigirQueLosTenga(actor, permisosDe({ perfil, ajustesPermisos: datos.ajustes }), NO_DAR);
    const contrasenaTemporal = generarContrasenaTemporal();
    const creado = await this.prisma
      .$transaction(async (tx) => {
        const staff = await tx.usuario.create({
          data: {
            tipo: 'staff',
            nombreUsuario: datos.nombreUsuario,
            nombreVisible: datos.nombreVisible,
            perfilId: datos.perfilId,
            comisionOperadorPb: datos.comisionOperadorPb ?? null,
            contrasenaHash: await hashear(contrasenaTemporal),
            debeCambiarContrasena: true,
            creadoPorId: actor.id,
          },
        });
        await tx.ajustePermiso.createMany({ data: datos.ajustes.map((a) => ({ ...a, usuarioId: staff.id, otorgadoPorId: actor.id })) });
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'staff.crear', entidad: 'usuario', entidadId: staff.id, datos: { perfilId: datos.perfilId, ajustes: datos.ajustes }, ip },
          tx,
        );
        return staff;
      })
      .catch(traducirDuplicado);
    return { staff: await this.obtener(creado.id), contrasenaTemporal };
  }

  async editar(id: string, datos: DatosEditar, actor: UsuarioAutenticado, ip?: string) {
    const esUnoMismo = id === actor.id;
    if (esUnoMismo && Object.keys(datos).some((campo) => campo !== 'nombreVisible')) {
      throw new ForbiddenException('No podés cambiar tu propio perfil, estado ni comisión. Pedíselo a otra persona con el permiso.');
    }
    const staff = esUnoMismo ? await this.buscar(id) : await this.buscarParaTocar(id, actor);
    if (datos.perfilId) {
      const perfil = await this.verificarPerfil(datos.perfilId);
      exigirQueLosTenga(actor, permisosDe({ perfil, ajustesPermisos: staff.ajustesPermisos }), NO_DAR);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: { nombreVisible: datos.nombreVisible, perfilId: datos.perfilId, comisionOperadorPb: datos.comisionOperadorPb, estado: datos.estado },
      });
      await verificarQueQuedaAdministrador(tx);
      await this.auditoria.registrar({ actorId: actor.id, accion: 'staff.editar', entidad: 'usuario', entidadId: id, datos: { ...datos }, ip }, tx);
    });
    if (datos.estado === 'bloqueado') await this.sesiones.cerrarPorAdministrador(id);
    return this.obtener(id);
  }

  async reemplazarAjustes(id: string, ajustes: Ajuste[], actor: UsuarioAutenticado, ip?: string) {
    if (id === actor.id) throw new ForbiddenException('No podés cambiar tus propios permisos. Pedíselo a otra persona con el permiso.');
    const staff = await this.buscarParaTocar(id, actor);
    exigirQueLosTenga(actor, permisosDe({ perfil: staff.perfil, ajustesPermisos: ajustes }), NO_DAR);
    await this.prisma.$transaction(async (tx) => {
      await tx.ajustePermiso.deleteMany({ where: { usuarioId: id } });
      await tx.ajustePermiso.createMany({ data: ajustes.map((a) => ({ ...a, usuarioId: id, otorgadoPorId: actor.id })) });
      await verificarQueQuedaAdministrador(tx);
      await this.auditoria.registrar({ actorId: actor.id, accion: 'staff.ajustes', entidad: 'usuario', entidadId: id, datos: { ajustes }, ip }, tx);
    });
    return this.obtener(id);
  }

  async resetearContrasena(id: string, actor: UsuarioAutenticado, ip?: string) {
    this.noAUnoMismo(id, actor, 'Para cambiar tu contraseña usá "Mi cuenta".');
    await this.buscarParaTocar(id, actor);
    const contrasenaTemporal = generarContrasenaTemporal();
    await this.prisma.usuario.update({ where: { id }, data: { contrasenaHash: await hashear(contrasenaTemporal), debeCambiarContrasena: true } });
    await this.sesiones.cerrarPorAdministrador(id);
    await this.auditoria.registrar({ actorId: actor.id, accion: 'staff.resetear_contrasena', entidad: 'usuario', entidadId: id, ip });
    return { contrasenaTemporal };
  }

  /** Para cuando alguien pierde el celular: en su próximo ingreso vuelve a escanear el QR. */
  async resetear2fa(id: string, actor: UsuarioAutenticado, ip?: string) {
    this.noAUnoMismo(id, actor, 'Pedile a otra persona con el permiso que te resetee el 2FA.');
    await this.buscarParaTocar(id, actor);
    await this.prisma.usuario.update({ where: { id }, data: { dosFactoresSecreto: null } });
    await this.sesiones.cerrarPorAdministrador(id);
    await this.auditoria.registrar({ actorId: actor.id, accion: 'staff.resetear_2fa', entidad: 'usuario', entidadId: id, ip });
  }

  /** Sesiones abiertas de una persona del staff, para verlas y cerrarlas desde su ficha. */
  async sesionesDe(id: string, actor: UsuarioAutenticado) {
    await this.obtener(id);
    const [abiertas, maximo] = await Promise.all([this.sesiones.abiertas(id), this.sesiones.maximoStaff()]);
    return {
      maximo,
      sesiones: abiertas.map((s) => ({
        id: s.id,
        // "pendiente": ingresó la contraseña pero le falta el código de verificación.
        completa: s.nivel === 'completa',
        ip: s.ip,
        dispositivo: s.dispositivo,
        creadoEn: s.creadoEn,
        venceEn: s.venceEn,
        actual: s.id === actor.sesionId,
      })),
    };
  }

  /** Cierra una sesión (o todas, sin sesionId). La pantalla de esa persona ve que la cerró un administrador. */
  async cerrarSesiones(id: string, sesionId: string | null, actor: UsuarioAutenticado, ip?: string) {
    this.noAUnoMismo(id, actor, 'Para cerrar tu sesión usá "Salir".');
    await this.buscarParaTocar(id, actor);
    const cerradas = await this.sesiones.cerrarPorAdministrador(id, sesionId ?? undefined);
    if (sesionId && cerradas === 0) throw new NotFoundException('Esa sesión ya no está abierta');
    await this.auditoria.registrar({ actorId: actor.id, accion: 'staff.cerrar_sesiones', entidad: 'usuario', entidadId: id, datos: { cerradas, ...(sesionId ? { sesionId } : {}) }, ip });
    return this.sesionesDe(id, actor);
  }

  private noAUnoMismo(id: string, actor: UsuarioAutenticado, mensaje: string): void {
    if (id === actor.id) throw new ForbiddenException(mensaje);
  }

  private async verificarPerfil(perfilId: string) {
    const perfil = await this.prisma.perfil.findUnique({ where: { id: perfilId }, include: { permisos: true } });
    if (!perfil) throw new BadRequestException('Ese perfil no existe');
    return perfil;
  }

  private presentar(staff: Prisma.UsuarioGetPayload<{ include: typeof INCLUIR_PERMISOS }>) {
    return {
      id: staff.id,
      nombreUsuario: staff.nombreUsuario,
      nombreVisible: staff.nombreVisible,
      estado: staff.estado,
      perfil: staff.perfil ? { id: staff.perfil.id, nombre: staff.perfil.nombre } : null,
      ajustes: staff.ajustesPermisos.map((a) => ({ permiso: a.permiso, tipo: a.tipo })),
      permisos: [...permisosDe(staff)].sort(),
      tiene2fa: staff.dosFactoresSecreto !== null,
      debeCambiarContrasena: staff.debeCambiarContrasena,
      comisionOperadorPb: staff.comisionOperadorPb,
      creadoEn: staff.creadoEn,
      avatar: avatarDe(staff),
    };
  }
}

@SoloStaff()
@RequierePermisos('staff.gestionar')
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  listar() {
    return this.staff.listar();
  }

  @Get(':id')
  obtener(@Param('id', ParseUUIDPipe) id: string) {
    return this.staff.obtener(id);
  }

  @Post()
  crear(@Body(new Validar(esquemaCrear)) datos: DatosCrear, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.staff.crear(datos, actor, peticion.ip);
  }

  @Patch(':id')
  editar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Validar(esquemaEditar)) datos: DatosEditar,
    @Usuario() actor: UsuarioAutenticado,
    @Req() peticion: Peticion,
  ) {
    return this.staff.editar(id, datos, actor, peticion.ip);
  }

  @Put(':id/ajustes')
  reemplazarAjustes(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Validar(esquemaReemplazarAjustes)) datos: { ajustes: Ajuste[] },
    @Usuario() actor: UsuarioAutenticado,
    @Req() peticion: Peticion,
  ) {
    return this.staff.reemplazarAjustes(id, datos.ajustes, actor, peticion.ip);
  }

  @Post(':id/resetear-contrasena')
  @HttpCode(200)
  resetearContrasena(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.staff.resetearContrasena(id, actor, peticion.ip);
  }

  @Get(':id/sesiones')
  sesiones(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado) {
    return this.staff.sesionesDe(id, actor);
  }

  @Delete(':id/sesiones')
  cerrarTodas(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.staff.cerrarSesiones(id, null, actor, peticion.ip);
  }

  @Delete(':id/sesiones/:sesionId')
  cerrarUna(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sesionId', ParseUUIDPipe) sesionId: string,
    @Usuario() actor: UsuarioAutenticado,
    @Req() peticion: Peticion,
  ) {
    return this.staff.cerrarSesiones(id, sesionId, actor, peticion.ip);
  }

  @Post(':id/resetear-2fa')
  @HttpCode(204)
  async resetear2fa(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion): Promise<void> {
    await this.staff.resetear2fa(id, actor, peticion.ip);
  }
}
