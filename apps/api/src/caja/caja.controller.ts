import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { SoloStaff } from '../auth/acceso.decorator.js';
import { RequiereAlgunPermiso, RequierePermisos } from '../auth/permisos.decorator.js';
import { Usuario } from '../auth/usuario.decorator.js';
import type { Peticion, UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import { Validar } from '../comun/validacion.js';
import { CajaService } from './caja.service.js';
import {
  esquemaAjuste,
  esquemaArqueo,
  esquemaCierre,
  esquemaLiquidacionTurnos,
  esquemaPeriodo,
  esquemaRendicion,
  esquemaRetiroDueno,
  type DatosAjuste,
  type DatosArqueo,
  type DatosCierre,
  type DatosLiquidacionTurnos,
  type DatosPeriodo,
  type DatosRendicion,
  type DatosRetiroDueno,
} from './esquemas.js';

/** Turnos (cualquiera del staff), caja y rendiciones (según permisos). */
@SoloStaff()
@Controller()
export class CajaController {
  constructor(private readonly caja: CajaService) {}

  @Get('turnos/actual')
  actual(@Usuario() actor: UsuarioAutenticado) {
    return this.caja.actual(actor);
  }

  @Post('turnos')
  abrir(@Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.caja.abrir(actor, peticion.ip);
  }

  @Get('turnos')
  @RequierePermisos('caja.ver')
  listar() {
    return this.caja.listarTurnos();
  }

  @Get('turnos/:id')
  resumen(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado) {
    return this.caja.resumen(id, actor);
  }

  @Get('turnos/:id/comprobante')
  comprobante(@Param('id', ParseUUIDPipe) id: string, @Usuario() actor: UsuarioAutenticado) {
    return this.caja.comprobante(id, actor);
  }

  @Post('turnos/:id/cierre')
  @HttpCode(200)
  cerrar(@Param('id', ParseUUIDPipe) id: string, @Body(new Validar(esquemaCierre)) datos: DatosCierre, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.caja.cerrar(id, datos, actor, peticion.ip);
  }

  @Get('caja')
  @RequierePermisos('caja.ver')
  verCaja() {
    return this.caja.caja();
  }

  /** Agrupa cierres de turno para rendirlos (no mueve plata). */
  @Post('caja/liquidaciones')
  @RequierePermisos('caja.liquidar')
  liquidarTurnos(@Body(new Validar(esquemaLiquidacionTurnos)) datos: DatosLiquidacionTurnos, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.caja.liquidarTurnos(datos, actor, peticion.ip);
  }

  /** Lo que se lleva el dueño de la caja. */
  @Post('caja/retiros')
  @RequierePermisos('caja.liquidar')
  retirarDueno(@Body(new Validar(esquemaRetiroDueno)) datos: DatosRetiroDueno, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.caja.retirarDueno(datos, actor, peticion.ip);
  }

  @Post('caja/ajustes')
  @RequierePermisos('caja.ajustar')
  ajustar(@Body(new Validar(esquemaAjuste)) datos: DatosAjuste, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.caja.ajustar(datos, actor, peticion.ip);
  }

  /** Lo que tendría que haber en la caja al final de un período (días de Argentina, inclusive), con su detalle. */
  @Get('caja/arqueo')
  @RequierePermisos('caja.ver')
  arqueo(@Query(new Validar(esquemaPeriodo)) periodo: DatosPeriodo) {
    return this.caja.arqueo(periodo);
  }

  @Post('caja/arqueos')
  @RequierePermisos('caja.arqueo')
  guardarArqueo(@Body(new Validar(esquemaArqueo)) datos: DatosArqueo, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.caja.guardarArqueo(datos, actor, peticion.ip);
  }

  @Get('rendiciones')
  @RequiereAlgunPermiso('caja.ver', 'rendiciones.registrar')
  rendiciones() {
    return this.caja.rendiciones();
  }

  @Post('rendiciones')
  @RequierePermisos('rendiciones.registrar')
  rendir(@Body(new Validar(esquemaRendicion)) datos: DatosRendicion, @Usuario() actor: UsuarioAutenticado, @Req() peticion: Peticion) {
    return this.caja.rendir(datos, actor, peticion.ip);
  }
}
