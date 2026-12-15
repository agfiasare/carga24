import {
  Body,
  Controller,
  Get,
  HttpCode,
  type MessageEvent,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  Sse,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CHAT_TEXTO_MAXIMO, COMPROBANTE_TAMANO_MAXIMO } from '@carga24/shared';
import type { Response } from 'express';
import { map, merge, takeWhile, type Observable } from 'rxjs';
import { z } from 'zod';
import { SoloJugador, SoloStaff } from '../auth/acceso.decorator.js';
import { RequierePermisos } from '../auth/permisos.decorator.js';
import { SesionesService } from '../auth/sesiones.service.js';
import { Usuario } from '../auth/usuario.decorator.js';
import type { UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import { Validar } from '../comun/validacion.js';
import { ChatService } from './chat.service.js';
import { EventosChat } from './eventos-chat.js';

// Llega como formulario (multipart) para poder adjuntar: los números vienen como texto.
const esquemaMensaje = z.object({
  texto: z.string().max(CHAT_TEXTO_MAXIMO, `El mensaje puede tener hasta ${CHAT_TEXTO_MAXIMO} letras`).optional(),
  pedidoId: z.coerce.number().int().positive().optional().or(z.literal('').transform(() => undefined)),
});

const esquemaPagina = z.object({ antes: z.coerce.date().optional() });
const esquemaBandeja = z.object({ estado: z.enum(['abierta', 'resuelta']).optional(), buscar: z.string().max(60).optional() });
const esquemaEstado = z.object({ estado: z.enum(['abierta', 'resuelta'], { error: 'Estado inválido' }) });

// Tope duro de la subida (el de los comprobantes); el límite del chat (más chico) lo controla el servicio con un mensaje claro.
const subida = FileInterceptor('archivo', { limits: { fileSize: COMPROBANTE_TAMANO_MAXIMO, files: 1 } });

function enviarAdjunto(respuesta: Response, adjunto: { mime: string; bytes: number; id: string; flujo: NodeJS.ReadableStream & { destroy(): void } }): void {
  const extension = adjunto.mime === 'application/pdf' ? 'pdf' : adjunto.mime.split('/')[1];
  respuesta.set({
    'Content-Type': adjunto.mime,
    'Content-Length': String(adjunto.bytes),
    'Content-Disposition': `inline; filename="adjunto-${adjunto.id.slice(0, 8)}.${extension}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(adjunto.mime.startsWith('image/') ? { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" } : {}),
  });
  adjunto.flujo.on('error', () => respuesta.destroy());
  adjunto.flujo.pipe(respuesta);
}

/** Chat del jugador con la agencia (los avisos en vivo llegan por /yo/eventos). */
@SoloJugador()
@Controller('yo/chat')
export class ChatJugadorController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  conversacion(@Usuario() jugador: UsuarioAutenticado, @Query(new Validar(esquemaPagina)) q: z.infer<typeof esquemaPagina>) {
    return this.chat.conversacionJugador(jugador.id, q.antes);
  }

  @Get('no-leidos')
  async noLeidos(@Usuario() jugador: UsuarioAutenticado) {
    return { noLeidos: await this.chat.noLeidosJugador(jugador.id) };
  }

  @Post('mensajes')
  @UseInterceptors(subida)
  enviar(@Usuario() jugador: UsuarioAutenticado, @Body(new Validar(esquemaMensaje)) datos: z.infer<typeof esquemaMensaje>, @UploadedFile() archivo: Express.Multer.File | undefined) {
    return this.chat.enviarJugador(jugador, datos, archivo);
  }

  @Post('leida')
  @HttpCode(204)
  async leida(@Usuario() jugador: UsuarioAutenticado): Promise<void> {
    await this.chat.marcarLeidaJugador(jugador.id);
  }

  @Get('adjuntos/:id')
  async adjunto(@Usuario() jugador: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string, @Res() respuesta: Response): Promise<void> {
    enviarAdjunto(respuesta, await this.chat.adjuntoJugador(jugador.id, id));
  }
}

/** Bandeja de mensajes del panel: todas las conversaciones, para quien tiene chat.ver. */
@SoloStaff()
@Controller('chat')
export class ChatStaffController {
  constructor(
    private readonly chat: ChatService,
    private readonly eventos: EventosChat,
    private readonly sesiones: SesionesService,
  ) {}

  @Get('conversaciones')
  @RequierePermisos('chat.ver')
  bandeja(@Query(new Validar(esquemaBandeja)) filtro: z.infer<typeof esquemaBandeja>) {
    return this.chat.bandeja(filtro);
  }

  @Get('sin-leer')
  @RequierePermisos('chat.ver')
  async sinLeer() {
    return { conversaciones: await this.chat.conversacionesSinLeer() };
  }

  /** Avisos en vivo: mensaje nuevo, leída o resuelta en cualquier conversación. */
  @Sse('eventos')
  @RequierePermisos('chat.ver')
  eventosEnVivo(@Usuario() usuario: UsuarioAutenticado): Observable<MessageEvent> {
    const avisos = this.eventos.flujo().pipe(map((e): MessageEvent => ({ type: 'chat', data: e })));
    return merge(avisos, this.sesiones.latido(usuario.sesionId)).pipe(takeWhile((e) => e.type !== 'sesion_cerrada', true));
  }

  @Get('jugadores/:jugadorId')
  @RequierePermisos('chat.ver')
  conversacion(@Param('jugadorId', ParseUUIDPipe) jugadorId: string, @Query(new Validar(esquemaPagina)) q: z.infer<typeof esquemaPagina>) {
    return this.chat.conversacionStaff(jugadorId, q.antes);
  }

  @Post('jugadores/:jugadorId/mensajes')
  @RequierePermisos('chat.ver', 'chat.responder')
  @UseInterceptors(subida)
  enviar(
    @Usuario() staff: UsuarioAutenticado,
    @Param('jugadorId', ParseUUIDPipe) jugadorId: string,
    @Body(new Validar(esquemaMensaje)) datos: z.infer<typeof esquemaMensaje>,
    @UploadedFile() archivo: Express.Multer.File | undefined,
  ) {
    return this.chat.enviarStaff(staff, jugadorId, { texto: datos.texto }, archivo);
  }

  @Post('jugadores/:jugadorId/leida')
  @HttpCode(204)
  @RequierePermisos('chat.ver')
  async leida(@Param('jugadorId', ParseUUIDPipe) jugadorId: string): Promise<void> {
    await this.chat.marcarLeidaStaff(jugadorId);
  }

  @Put('jugadores/:jugadorId/estado')
  @HttpCode(204)
  @RequierePermisos('chat.ver', 'chat.responder')
  async estado(@Param('jugadorId', ParseUUIDPipe) jugadorId: string, @Body(new Validar(esquemaEstado)) datos: z.infer<typeof esquemaEstado>): Promise<void> {
    await this.chat.cambiarEstado(jugadorId, datos.estado);
  }

  @Get('adjuntos/:id')
  @RequierePermisos('chat.ver')
  async adjunto(@Param('id', ParseUUIDPipe) id: string, @Res() respuesta: Response): Promise<void> {
    enviarAdjunto(respuesta, await this.chat.adjuntoStaff(id));
  }
}
