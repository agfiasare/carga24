import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { SoloStaff } from '../auth/acceso.decorator.js';
import { RequierePermisos } from '../auth/permisos.decorator.js';
import { Usuario } from '../auth/usuario.decorator.js';
import type { Peticion, UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import { traducirDuplicado } from '../comun/errores-prisma.js';
import { Validar } from '../comun/validacion.js';
import { PrismaService } from '../prisma/prisma.service.js';

const opcional = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo, 'Es demasiado largo')
    .transform((v) => v || null)
    .nullable()
    .optional();

const esquemaCuenta = z.object({
  alias: z.string().trim().min(3, 'Poné el alias, CBU o CVU').max(40, 'Es demasiado largo'),
  titular: opcional(80),
  banco: opcional(60),
  activa: z.boolean().default(true),
});
const esquemaEditar = esquemaCuenta
  .extend({ alias: esquemaCuenta.shape.alias.optional(), activa: z.boolean().optional() })
  .refine((d) => Object.keys(d).length > 0, { message: 'No hay cambios para guardar' });

type DatosCuenta = z.infer<typeof esquemaCuenta>;
type DatosEditar = z.infer<typeof esquemaEditar>;

const CAMPOS = { id: true, alias: true, titular: true, banco: true, activa: true, actualizadoEn: true } as const;

/**
 * Cuentas donde transfieren los jugadores para cargar. Puede haber varias y cada una se activa o
 * desactiva según la situación (por ejemplo, el alias de respaldo cuando Mercado Pago está en
 * mantenimiento). El jugador ve solo las activas; sin ninguna activa no puede pedir cargas por la web.
 */
@Injectable()
export class CuentasCobroService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  listar() {
    return this.prisma.cuentaCobro.findMany({ select: CAMPOS, orderBy: [{ activa: 'desc' }, { creadoEn: 'asc' }] });
  }

  /** Lo que ve el jugador al cargar. */
  activas() {
    return this.prisma.cuentaCobro.findMany({ where: { activa: true }, select: { id: true, alias: true, titular: true, banco: true }, orderBy: { creadoEn: 'asc' } });
  }

  async crear(datos: DatosCuenta, actor: UsuarioAutenticado, ip?: string) {
    return this.prisma
      .$transaction(async (tx) => {
        const cuenta = await tx.cuentaCobro.create({ data: { alias: datos.alias, titular: datos.titular ?? null, banco: datos.banco ?? null, activa: datos.activa }, select: CAMPOS });
        await this.auditoria.registrar({ actorId: actor.id, accion: 'cuenta_cobro.crear', entidad: 'cuenta_cobro', entidadId: cuenta.id, datos: { ...datos }, ip }, tx);
        return cuenta;
      })
      .catch(traducirDuplicado);
  }

  async editar(id: string, datos: DatosEditar, actor: UsuarioAutenticado, ip?: string) {
    const actual = await this.prisma.cuentaCobro.findUnique({ where: { id } });
    if (!actual) throw new NotFoundException('No existe esa cuenta de cobro');
    const accion = datos.activa === undefined || Object.keys(datos).length > 1 ? 'cuenta_cobro.editar' : datos.activa ? 'cuenta_cobro.activar' : 'cuenta_cobro.desactivar';
    return this.prisma
      .$transaction(async (tx) => {
        const cuenta = await tx.cuentaCobro.update({ where: { id }, data: datos, select: CAMPOS });
        await this.auditoria.registrar({ actorId: actor.id, accion, entidad: 'cuenta_cobro', entidadId: id, datos: { alias: cuenta.alias, ...datos }, ip }, tx);
        return cuenta;
      })
      .catch(traducirDuplicado);
  }

  async eliminar(id: string, actor: UsuarioAutenticado, ip?: string) {
    const actual = await this.prisma.cuentaCobro.findUnique({ where: { id } });
    if (!actual) throw new NotFoundException('No existe esa cuenta de cobro');
    await this.prisma.$transaction(async (tx) => {
      await tx.cuentaCobro.delete({ where: { id } });
      await this.auditoria.registrar({ actorId: actor.id, accion: 'cuenta_cobro.eliminar', entidad: 'cuenta_cobro', entidadId: id, datos: { alias: actual.alias }, ip }, tx);
    });
  }
}

@SoloStaff()
@Controller('cuentas-cobro')
@RequierePermisos('cuentas_cobro.gestionar')
export class CuentasCobroController {
  constructor(private readonly cuentas: CuentasCobroService) {}

  @Get()
  listar() {
    return this.cuentas.listar();
  }

  @Post()
  crear(@Body(new Validar(esquemaCuenta)) datos: DatosCuenta, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.cuentas.crear(datos, actor, peticion.ip);
  }

  @Patch(':id')
  editar(@Param('id', ParseUUIDPipe) id: string, @Body(new Validar(esquemaEditar)) datos: DatosEditar, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.cuentas.editar(id, datos, actor, peticion.ip);
  }

  @Delete(':id')
  @HttpCode(204)
  async eliminar(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion): Promise<void> {
    await this.cuentas.eliminar(id, actor, peticion.ip);
  }
}

@Module({ controllers: [CuentasCobroController], providers: [CuentasCobroService], exports: [CuentasCobroService] })
export class CuentasCobroModule {}
