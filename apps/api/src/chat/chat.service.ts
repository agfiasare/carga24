import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { CHAT_ADJUNTO_TAMANO_MAXIMO, CHAT_MENSAJES_POR_MINUTO, avatarDe, megas, type EstadoConversacion, type MensajeChat } from '@carga24/shared';
import type { UsuarioAutenticado } from '../auth/usuario-autenticado.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AlmacenArchivos } from '../pedidos/archivos.js';
import { CAMPOS_AVATAR, conAvatar } from '../comun/avatar.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EventosChat } from './eventos-chat.js';

/** Mensajes por página al abrir una conversación (los anteriores se piden con `antes`). */
const POR_PAGINA = 50;
const MINUTO = 60 * 1000;

export interface DatosMensaje {
  texto?: string;
  pedidoId?: number;
}

export interface Archivo {
  buffer: Buffer;
  size: number;
}

const CON_STAFF = { staff: { select: { id: true, nombreVisible: true, nombreUsuario: true, ...CAMPOS_AVATAR } } } satisfies Prisma.MensajeChatInclude;
type MensajeConStaff = Prisma.MensajeChatGetPayload<{ include: typeof CON_STAFF }>;

const DATOS_JUGADOR = { id: true, nombreUsuario: true, telefono: true, usuarioPlataforma: true, estado: true, ...CAMPOS_AVATAR } satisfies Prisma.UsuarioSelect;
type JugadorChat = Prisma.UsuarioGetPayload<{ select: typeof DATOS_JUGADOR }>;

function nombreJugador(j: Pick<JugadorChat, 'nombreUsuario' | 'telefono'>): string {
  return j.nombreUsuario ?? j.telefono ?? 'Jugador';
}

/** Lo que ve el jugador: nunca el nombre de quién del staff escribió (para él contesta "Carga24"), sí su foto. */
function paraJugador(m: MensajeConStaff): MensajeChat {
  return {
    id: m.id,
    autor: m.autor,
    texto: m.texto,
    pedidoId: m.pedidoId,
    adjunto: m.adjuntoMime ? { mime: m.adjuntoMime, bytes: m.adjuntoBytes ?? 0 } : null,
    creadoEn: m.creadoEn.toISOString(),
    autorAvatar: m.staff ? { id: m.staff.id, avatar: avatarDe(m.staff) } : null,
  };
}

function paraStaff(m: MensajeConStaff): MensajeChat {
  return { ...paraJugador(m), staff: m.staff ? { id: m.staff.id, nombre: m.staff.nombreVisible ?? m.staff.nombreUsuario ?? 'Staff' } : null };
}

/**
 * Chat entre cada jugador y la agencia. Una conversación por jugador, que ve todo el staff con
 * `chat.ver` (transparente). Los mensajes no se editan ni se borran.
 */
@Injectable()
export class ChatService {
  /** Momentos de los últimos envíos por persona, para el límite por minuto. Vive en memoria. */
  private readonly envios = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly archivos: AlmacenArchivos,
    private readonly eventos: EventosChat,
  ) {}

  // ---------- Jugador ----------

  async conversacionJugador(jugadorId: string, antes?: Date) {
    const conversacion = await this.prisma.conversacion.findUnique({ where: { jugadorId } });
    if (!conversacion) return { estado: 'abierta' as EstadoConversacion, noLeidos: 0, mensajes: [], hayMas: false };
    const { mensajes, hayMas } = await this.pagina(conversacion.id, antes, CON_STAFF);
    return { estado: conversacion.estado, noLeidos: await this.noLeidosJugador(jugadorId), mensajes: (mensajes as MensajeConStaff[]).map(paraJugador), hayMas };
  }

  async noLeidosJugador(jugadorId: string): Promise<number> {
    const conversacion = await this.prisma.conversacion.findUnique({ where: { jugadorId }, select: { id: true, leidaJugadorEn: true } });
    if (!conversacion) return 0;
    return this.prisma.mensajeChat.count({
      where: { conversacionId: conversacion.id, autor: 'staff', ...(conversacion.leidaJugadorEn ? { creadoEn: { gt: conversacion.leidaJugadorEn } } : {}) },
    });
  }

  async enviarJugador(jugador: UsuarioAutenticado, datos: DatosMensaje, archivo?: Archivo): Promise<MensajeChat> {
    if (datos.pedidoId !== undefined) {
      const pedido = await this.prisma.pedido.findFirst({ where: { id: datos.pedidoId, jugadorId: jugador.id }, select: { id: true } });
      if (!pedido) throw new BadRequestException('Ese pedido no es tuyo');
    }
    const mensaje = await this.guardar({ jugadorId: jugador.id, autor: 'jugador', actorId: jugador.id, datos, archivo });
    return paraJugador(mensaje);
  }

  async marcarLeidaJugador(jugadorId: string): Promise<void> {
    const conversacion = await this.prisma.conversacion.findUnique({ where: { jugadorId }, select: { id: true } });
    if (!conversacion) return;
    await this.prisma.conversacion.update({ where: { id: conversacion.id }, data: { leidaJugadorEn: new Date() } });
    this.eventos.emitir({ conversacionId: conversacion.id, jugadorId, tipo: 'leida' });
  }

  async adjuntoJugador(jugadorId: string, mensajeId: string) {
    const mensaje = await this.prisma.mensajeChat.findFirst({ where: { id: mensajeId, conversacion: { jugadorId } } });
    return this.abrirAdjunto(mensaje);
  }

  // ---------- Staff ----------

  /** Bandeja: conversaciones con el último mensaje y cuántos del jugador falta leer. */
  async bandeja(filtro: { estado?: EstadoConversacion; buscar?: string }) {
    const buscar = filtro.buscar?.trim();
    const conversaciones = await this.prisma.conversacion.findMany({
      where: {
        ...(filtro.estado ? { estado: filtro.estado } : {}),
        ...(buscar
          ? {
              jugador: {
                OR: [
                  { nombreUsuario: { contains: buscar, mode: 'insensitive' } },
                  { telefono: { contains: buscar.replace(/\D/g, '') || buscar } },
                  { usuarioPlataforma: { contains: buscar, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
      },
      orderBy: { ultimoMensajeEn: 'desc' },
      take: 100,
      include: { jugador: { select: DATOS_JUGADOR }, mensajes: { orderBy: { creadoEn: 'desc' }, take: 1, include: CON_STAFF } },
    });
    const noLeidos = await this.noLeidosPorConversacion(conversaciones.map((c) => c.id));
    return conversaciones.map((c) => ({
      id: c.id,
      estado: c.estado,
      ultimoMensajeEn: c.ultimoMensajeEn.toISOString(),
      jugador: { ...conAvatar(c.jugador), nombre: nombreJugador(c.jugador) },
      ultimoMensaje: c.mensajes[0] ? paraStaff(c.mensajes[0]) : null,
      noLeidos: noLeidos.get(c.id) ?? 0,
    }));
  }

  /** Cuántas conversaciones tienen mensajes del jugador sin leer (para el globo del menú). */
  async conversacionesSinLeer(): Promise<number> {
    const [fila] = await this.prisma.$queryRaw<{ cantidad: bigint }[]>`
      SELECT count(DISTINCT c.id) AS cantidad
      FROM conversaciones c
      JOIN mensajes_chat m ON m.conversacion_id = c.id
      WHERE m.autor = 'jugador' AND m.creado_en > COALESCE(c.leida_staff_en, '-infinity'::timestamp)`;
    return Number(fila?.cantidad ?? 0);
  }

  async conversacionStaff(jugadorId: string, antes?: Date) {
    const jugador = await this.prisma.usuario.findFirst({ where: { id: jugadorId, tipo: 'jugador' }, select: DATOS_JUGADOR });
    if (!jugador) throw new NotFoundException('No existe ese jugador');
    const conversacion = await this.prisma.conversacion.findUnique({ where: { jugadorId } });
    const { mensajes, hayMas } = conversacion ? await this.pagina(conversacion.id, antes, CON_STAFF) : { mensajes: [], hayMas: false };
    return {
      jugador: { ...conAvatar(jugador), nombre: nombreJugador(jugador) },
      conversacion: conversacion
        ? {
            id: conversacion.id,
            estado: conversacion.estado,
            leidaJugadorEn: conversacion.leidaJugadorEn?.toISOString() ?? null,
            leidaStaffEn: conversacion.leidaStaffEn?.toISOString() ?? null,
          }
        : null,
      mensajes: (mensajes as MensajeConStaff[]).map(paraStaff),
      hayMas,
    };
  }

  /** El staff escribe (también puede empezar la conversación). */
  async enviarStaff(staff: UsuarioAutenticado, jugadorId: string, datos: DatosMensaje, archivo?: Archivo): Promise<MensajeChat> {
    const jugador = await this.prisma.usuario.findFirst({ where: { id: jugadorId, tipo: 'jugador' }, select: { id: true } });
    if (!jugador) throw new NotFoundException('No existe ese jugador');
    const mensaje = await this.guardar({ jugadorId, autor: 'staff', actorId: staff.id, datos: { texto: datos.texto }, archivo });
    return paraStaff(mensaje);
  }

  async marcarLeidaStaff(jugadorId: string): Promise<void> {
    const conversacion = await this.prisma.conversacion.findUnique({ where: { jugadorId }, select: { id: true } });
    if (!conversacion) return;
    await this.prisma.conversacion.update({ where: { id: conversacion.id }, data: { leidaStaffEn: new Date() } });
    this.eventos.emitir({ conversacionId: conversacion.id, jugadorId, tipo: 'leida' });
  }

  async cambiarEstado(jugadorId: string, estado: EstadoConversacion): Promise<void> {
    const conversacion = await this.prisma.conversacion.findUnique({ where: { jugadorId }, select: { id: true } });
    if (!conversacion) throw new NotFoundException('Ese jugador todavía no tiene conversación');
    await this.prisma.conversacion.update({ where: { id: conversacion.id }, data: { estado } });
    this.eventos.emitir({ conversacionId: conversacion.id, jugadorId, tipo: 'estado' });
  }

  async adjuntoStaff(mensajeId: string) {
    return this.abrirAdjunto(await this.prisma.mensajeChat.findUnique({ where: { id: mensajeId } }));
  }

  // ---------- Común ----------

  private async guardar(opciones: { jugadorId: string; autor: 'jugador' | 'staff'; actorId: string; datos: DatosMensaje; archivo?: Archivo }) {
    const { jugadorId, autor, actorId, datos, archivo } = opciones;
    const texto = datos.texto?.trim() || null;
    if (!texto && !archivo) throw new BadRequestException('Escribí un mensaje o adjuntá un archivo');
    if (archivo && archivo.size > CHAT_ADJUNTO_TAMANO_MAXIMO) {
      throw new BadRequestException(`El archivo supera los ${megas(CHAT_ADJUNTO_TAMANO_MAXIMO)}`);
    }
    this.controlarRitmo(actorId);

    const guardado = archivo ? await this.archivos.guardar(archivo.buffer, 'chat') : null;
    try {
      const ahora = new Date();
      const mensaje = await this.prisma.$transaction(async (tx) => {
        const conversacion = await tx.conversacion.upsert({
          where: { jugadorId },
          create: { jugadorId, ultimoMensajeEn: ahora, ...(autor === 'jugador' ? { leidaJugadorEn: ahora } : { leidaStaffEn: ahora }) },
          update: {
            ultimoMensajeEn: ahora,
            // Si el jugador vuelve a escribir, la conversación se reabre.
            ...(autor === 'jugador' ? { leidaJugadorEn: ahora, estado: 'abierta' } : { leidaStaffEn: ahora }),
          },
        });
        return tx.mensajeChat.create({
          data: {
            conversacionId: conversacion.id,
            autor,
            staffId: autor === 'staff' ? actorId : null,
            texto,
            pedidoId: datos.pedidoId ?? null,
            creadoEn: ahora,
            ...(guardado ? { adjuntoClave: guardado.clave, adjuntoMime: guardado.mime, adjuntoBytes: archivo!.size } : {}),
          },
          include: CON_STAFF,
        });
      });
      this.eventos.emitir({ conversacionId: mensaje.conversacionId, jugadorId, tipo: 'mensaje' });
      return mensaje;
    } catch (error) {
      if (guardado) await this.archivos.borrar(guardado.clave);
      throw error;
    }
  }

  /** Hasta CHAT_MENSAJES_POR_MINUTO mensajes por minuto por persona. */
  private controlarRitmo(actorId: string, ahora = Date.now()): void {
    const recientes = (this.envios.get(actorId) ?? []).filter((t) => ahora - t < MINUTO);
    if (recientes.length >= CHAT_MENSAJES_POR_MINUTO) {
      throw new HttpException({ mensaje: 'Estás mandando muchos mensajes seguidos. Esperá un minuto y volvé a probar.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    recientes.push(ahora);
    this.envios.set(actorId, recientes);
    if (this.envios.size > 10_000) {
      for (const [clave, lista] of this.envios) if (lista.every((t) => ahora - t >= MINUTO)) this.envios.delete(clave);
    }
  }

  private async pagina<I extends Prisma.MensajeChatInclude>(conversacionId: string, antes: Date | undefined, include: I) {
    const filas = await this.prisma.mensajeChat.findMany({
      where: { conversacionId, ...(antes ? { creadoEn: { lt: antes } } : {}) },
      orderBy: { creadoEn: 'desc' },
      take: POR_PAGINA + 1,
      include,
    });
    const hayMas = filas.length > POR_PAGINA;
    return { mensajes: filas.slice(0, POR_PAGINA).reverse(), hayMas };
  }

  private async noLeidosPorConversacion(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma.$queryRaw<{ id: string; cantidad: bigint }[]>`
      SELECT c.id, count(m.id) AS cantidad
      FROM conversaciones c
      JOIN mensajes_chat m ON m.conversacion_id = c.id
      WHERE c.id = ANY(${ids}) AND m.autor = 'jugador' AND m.creado_en > COALESCE(c.leida_staff_en, '-infinity'::timestamp)
      GROUP BY c.id`;
    return new Map(filas.map((f) => [f.id, Number(f.cantidad)]));
  }

  private abrirAdjunto(mensaje: { adjuntoClave: string | null; adjuntoMime: string | null; adjuntoBytes: number | null; id: string } | null) {
    if (!mensaje?.adjuntoClave || !mensaje.adjuntoMime) throw new NotFoundException('No existe ese archivo');
    return { mime: mensaje.adjuntoMime, bytes: mensaje.adjuntoBytes ?? 0, id: mensaje.id, flujo: this.archivos.leer(mensaje.adjuntoClave) };
  }
}
