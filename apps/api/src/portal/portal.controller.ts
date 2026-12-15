import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  type MessageEvent,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  Sse,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { COMPROBANTE_TAMANO_MAXIMO } from '@carga24/shared';
import type { Response } from 'express';
import { filter, map, merge, takeWhile, type Observable } from 'rxjs';
import { z } from 'zod';
import { SoloJugador } from '../auth/acceso.decorator.js';
import { SesionesService } from '../auth/sesiones.service.js';
import { Usuario } from '../auth/usuario.decorator.js';
import type { Peticion, UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import { Validar } from '../comun/validacion.js';
import { EventosChat } from '../chat/eventos-chat.js';
import { EventosPedidos } from '../pedidos/eventos.service.js';
import { PortalService, type DatosCuenta, type DatosPedidoWeb } from './portal.service.js';

const esquemaUsuariosPlataformas = z.object({
  usuarios: z
    .array(z.object({ plataformaId: z.uuid('Plataforma inválida'), usuario: z.string().trim().max(60, 'El usuario es muy largo') }))
    .max(50),
});

const esquemaCuenta = z.object({
  cbuCvu: z
    .string({ error: 'Falta el CBU o CVU' })
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{22}$/, 'El CBU o CVU tiene 22 números')),
  alias: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9.-]{6,20}$/, 'El alias tiene de 6 a 20 letras, números, puntos o guiones')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  banco: z.string().trim().max(60).optional(),
  titular: z.string().trim().max(80).optional(),
});

// Llega como formulario (multipart), así que los números vienen como texto.
const esquemaPedido = z.object({
  tipo: z.enum(['carga', 'retiro'], { error: 'Elegí carga o retiro' }),
  monto: z.coerce.number({ error: 'Escribí el monto' }).int('El monto va en centavos').positive('El monto tiene que ser mayor a cero').max(100_000_000_000),
  cuentaId: z.uuid('Elegí una cuenta'),
  codigoPromo: z.string().trim().max(20).optional().transform((v) => v || undefined),
  plataformaId: z.uuid('Elegí una plataforma').optional().or(z.literal('').transform(() => undefined)),
});

const esquemaListado = z.object({
  estado: z.enum(['en_curso', 'cerrados']).optional(),
  tipo: z.enum(['carga', 'retiro']).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
});

const esquemaLeidas = z.object({ ids: z.array(z.uuid()).max(100).optional() });

const subida = FileInterceptor('archivo', { limits: { fileSize: COMPROBANTE_TAMANO_MAXIMO, files: 1 } });

@SoloJugador()
@Controller('yo')
export class PortalController {
  constructor(
    private readonly portal: PortalService,
    private readonly eventos: EventosPedidos,
    private readonly sesiones: SesionesService,
    private readonly eventosChat: EventosChat,
  ) {}

  @Get('parametros')
  parametros(@Usuario() usuario: UsuarioAutenticado) {
    return this.portal.parametros(usuario.id);
  }

  /** Usuario del jugador en cada plataforma activa (opcional: lo usa la operadora). */
  @Get('plataformas')
  plataformas(@Usuario() jugador: UsuarioAutenticado) {
    return this.portal.usuariosEnPlataformas(jugador.id);
  }

  @Put('plataformas')
  guardarPlataformas(@Usuario() jugador: UsuarioAutenticado, @Body(new Validar(esquemaUsuariosPlataformas)) datos: z.infer<typeof esquemaUsuariosPlataformas>, @Req() peticion: Peticion) {
    return this.portal.guardarUsuariosEnPlataformas(jugador, datos.usuarios, peticion.ip);
  }

  @Get('cuentas')
  cuentas(@Usuario() jugador: UsuarioAutenticado) {
    return this.portal.cuentas(jugador.id);
  }

  @Post('cuentas')
  agregarCuenta(@Usuario() jugador: UsuarioAutenticado, @Body(new Validar(esquemaCuenta)) datos: DatosCuenta, @Req() peticion: Peticion) {
    return this.portal.agregarCuenta(jugador, datos, peticion.ip);
  }

  @Delete('cuentas/:id')
  @HttpCode(204)
  async quitarCuenta(@Usuario() jugador: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.portal.quitarCuenta(jugador.id, id);
  }

  @Get('pedidos')
  misPedidos(@Usuario() jugador: UsuarioAutenticado, @Query(new Validar(esquemaListado)) filtro: z.infer<typeof esquemaListado>) {
    return this.portal.misPedidos(jugador.id, filtro);
  }

  /** Carga (con el comprobante en el mismo envío) o retiro. */
  @Post('pedidos')
  @UseInterceptors(subida)
  crearPedido(
    @Usuario() jugador: UsuarioAutenticado,
    @Body(new Validar(esquemaPedido)) datos: DatosPedidoWeb,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @Req() peticion: Peticion,
  ) {
    return this.portal.crearPedido(jugador, datos, archivo, peticion.ip);
  }

  /** Avisos en vivo de los pedidos propios y del chat (Server-Sent Events). */
  @Sse('eventos')
  eventosEnVivo(@Usuario() jugador: UsuarioAutenticado): Observable<MessageEvent> {
    const propios = this.eventos.flujo().pipe(
      filter((e) => e.jugadorId === jugador.id),
      map((e): MessageEvent => ({ type: 'pedido.actualizado', data: { pedidoId: e.pedidoId, estado: e.estado } })),
    );
    // Del chat solo se avisa que hubo un cambio (mensaje nuevo, leída, resuelta): el widget vuelve a consultar.
    const chat = this.eventosChat.flujo().pipe(
      filter((e) => e.jugadorId === jugador.id),
      map((e): MessageEvent => ({ type: 'chat', data: { tipo: e.tipo } })),
    );
    // Si la sesión se cierra desde otro lado (otro dispositivo, cambio de contraseña), se avisa y se corta el canal.
    return merge(propios, chat, this.sesiones.latido(jugador.sesionId)).pipe(takeWhile((e) => e.type !== 'sesion_cerrada', true));
  }

  @Get('pedidos/:id')
  miPedido(@Usuario() jugador: UsuarioAutenticado, @Param('id', ParseIntPipe) id: number) {
    return this.portal.miPedido(jugador.id, id);
  }

  @Post('pedidos/:id/comprobantes')
  @UseInterceptors(subida)
  adjuntar(@Usuario() jugador: UsuarioAutenticado, @Param('id', ParseIntPipe) id: number, @UploadedFile() archivo: Express.Multer.File | undefined, @Req() peticion: Peticion) {
    if (!archivo) throw new BadRequestException('Adjuntá el archivo del comprobante');
    return this.portal.adjuntar(jugador, id, archivo, peticion.ip);
  }

  @Get('comprobantes/:id')
  async comprobante(@Usuario() jugador: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string, @Res() respuesta: Response): Promise<void> {
    const { comprobante, flujo } = await this.portal.comprobante(jugador.id, id);
    respuesta.set({
      'Content-Type': comprobante.mime,
      'Content-Length': String(comprobante.tamanoBytes),
      'Content-Disposition': `inline; filename="comprobante-${comprobante.pedidoId}.${comprobante.mime === 'application/pdf' ? 'pdf' : comprobante.mime.split('/')[1]}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    flujo.on('error', () => respuesta.destroy());
    flujo.pipe(respuesta);
  }

  @Get('notificaciones')
  notificaciones(@Usuario() jugador: UsuarioAutenticado) {
    return this.portal.notificaciones(jugador.id);
  }

  @Post('notificaciones/leidas')
  @HttpCode(200)
  marcarLeidas(@Usuario() jugador: UsuarioAutenticado, @Body(new Validar(esquemaLeidas)) datos: z.infer<typeof esquemaLeidas>) {
    return this.portal.marcarLeidas(jugador.id, datos.ids);
  }

  @Get('novedades')
  novedades() {
    return this.portal.novedades();
  }
}
