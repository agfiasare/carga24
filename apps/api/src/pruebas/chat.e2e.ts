import type { INestApplication } from '@nestjs/common';
import { CHAT_ADJUNTO_TAMANO_MAXIMO, CHAT_MENSAJES_POR_MINUTO } from '@carga24/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { abrirTurno, agente, CONTRASENA_ADMIN, crearAppDePrueba, primerIngresoStaff, type Agente } from './app-de-prueba.js';

const API = '/api/v1';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 2)]);

describe('Chat con la agencia', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ana: Agente;
  let pepe: Agente;
  let operador: Agente;
  let supervisor: Agente;
  let pagos: Agente;
  let anaId: string;
  let pepeId: string;

  async function registrar(cliente: Agente, nombre: string, telefono: string) {
    await cliente.post(`${API}/auth/jugador/registro`).send({ usuarioPlataforma: `${nombre}_casino`, telefono, nombreUsuario: nombre, contrasena: 'clave-segura-1', mayorDeEdad: true }).expect(201);
    return (await prisma.usuario.findFirstOrThrow({ where: { nombreUsuario: nombre } })).id;
  }

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    const admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
    const perfiles = Object.fromEntries((await prisma.perfil.findMany()).map((p) => [p.nombre, p.id]));
    const alta = async (usuario: string, perfil: string) => {
      const { body } = await admin.post(`${API}/staff`).send({ nombreUsuario: usuario, nombreVisible: usuario, perfilId: perfiles[perfil] }).expect(201);
      const cliente = agente(app);
      await primerIngresoStaff(cliente, usuario, body.contrasenaTemporal, `${usuario}-clave-propia`);
      return cliente;
    };
    operador = await alta('laura', 'Operador');
    supervisor = await alta('sofi', 'Supervisor');
    pagos = await alta('caja', 'Pagos');
    ana = agente(app);
    pepe = agente(app);
    anaId = await registrar(ana, 'ana', '11 4444 1234');
    pepeId = await registrar(pepe, 'pepe', '11 4444 9999');
  });
  afterAll(async () => {
    await app.close();
  });

  it('el jugador sin conversación ve el chat vacío', async () => {
    const { body } = await ana.get(`${API}/yo/chat`).expect(200);
    expect(body).toEqual({ estado: 'abierta', noLeidos: 0, mensajes: [], hayMas: false });
  });

  it('el jugador escribe y todo el staff con permiso lo ve en la bandeja, sin leer', async () => {
    await ana.post(`${API}/yo/chat/mensajes`).field('texto', '   ').expect(400);
    const { body: mensaje } = await ana.post(`${API}/yo/chat/mensajes`).field('texto', 'Hola, no me llegó la carga').expect(201);
    expect(mensaje).toMatchObject({ autor: 'jugador', texto: 'Hola, no me llegó la carga', adjunto: null });
    expect(mensaje).not.toHaveProperty('staff');

    for (const staff of [operador, supervisor]) {
      const { body } = await staff.get(`${API}/chat/conversaciones`).expect(200);
      expect(body).toHaveLength(1);
      expect(body[0]).toMatchObject({ estado: 'abierta', noLeidos: 1, jugador: { id: anaId, nombre: 'ana' }, ultimoMensaje: { texto: 'Hola, no me llegó la carga' } });
      expect((await staff.get(`${API}/chat/sin-leer`).expect(200)).body).toEqual({ conversaciones: 1 });
    }
    // Sin el permiso no ve nada.
    await pagos.get(`${API}/chat/conversaciones`).expect(403);
    await pagos.get(`${API}/chat/jugadores/${anaId}`).expect(403);
  });

  it('el staff contesta: el jugador ve "Carga24" (sin el nombre) y el staff ve quién fue', async () => {
    await operador.post(`${API}/chat/jugadores/${anaId}/leida`).expect(204);
    expect((await supervisor.get(`${API}/chat/sin-leer`).expect(200)).body).toEqual({ conversaciones: 0 });

    await operador.post(`${API}/chat/jugadores/${anaId}/mensajes`).field('texto', 'Hola Ana, ya la revisamos').expect(201);

    const delJugador = await ana.get(`${API}/yo/chat`).expect(200);
    expect(delJugador.body.noLeidos).toBe(1);
    expect(delJugador.body.mensajes.map((m: { autor: string }) => m.autor)).toEqual(['jugador', 'staff']);
    expect(JSON.stringify(delJugador.body)).not.toContain('laura');
    expect((await ana.get(`${API}/yo/chat/no-leidos`).expect(200)).body).toEqual({ noLeidos: 1 });

    const delStaff = await supervisor.get(`${API}/chat/jugadores/${anaId}`).expect(200);
    expect(delStaff.body.mensajes[1]).toMatchObject({ autor: 'staff', staff: { nombre: 'laura' } });
    expect(delStaff.body.conversacion.leidaJugadorEn).not.toBeNull();

    await ana.post(`${API}/yo/chat/leida`).expect(204);
    expect((await ana.get(`${API}/yo/chat/no-leidos`).expect(200)).body).toEqual({ noLeidos: 0 });
  });

  it('el staff puede empezar una conversación con un jugador', async () => {
    const vacia = await operador.get(`${API}/chat/jugadores/${pepeId}`).expect(200);
    expect(vacia.body).toMatchObject({ conversacion: null, mensajes: [], jugador: { nombre: 'pepe' } });
    await operador.post(`${API}/chat/jugadores/${pepeId}/mensajes`).field('texto', 'Pepe, te falta un dato para el retiro').expect(201);
    const { body } = await pepe.get(`${API}/yo/chat`).expect(200);
    expect(body).toMatchObject({ noLeidos: 1, mensajes: [{ autor: 'staff', texto: 'Pepe, te falta un dato para el retiro' }] });
    // El jugador solo ve su conversación.
    expect(JSON.stringify(body)).not.toContain('no me llegó');
  });

  it('adjuntos: fotos o PDF de hasta 5 MB, que solo ven el dueño y el staff', async () => {
    await ana.post(`${API}/yo/chat/mensajes`).attach('archivo', Buffer.from('no es una foto'), 'x.txt').expect(400);
    const grande = Buffer.concat([PNG, Buffer.alloc(CHAT_ADJUNTO_TAMANO_MAXIMO)]);
    expect((await ana.post(`${API}/yo/chat/mensajes`).attach('archivo', grande, 'grande.png').expect(400)).body.mensaje).toBe('El archivo supera los 5 MB');

    const { body: mensaje } = await ana.post(`${API}/yo/chat/mensajes`).attach('archivo', PNG, 'pago.png').expect(201);
    expect(mensaje).toMatchObject({ texto: null, adjunto: { mime: 'image/png', bytes: PNG.length } });

    const propio = await ana.get(`${API}/yo/chat/adjuntos/${mensaje.id}`).expect(200);
    expect(propio.headers['content-type']).toBe('image/png');
    expect(Buffer.from(propio.body as Buffer).equals(PNG)).toBe(true);
    await pepe.get(`${API}/yo/chat/adjuntos/${mensaje.id}`).expect(404);
    await supervisor.get(`${API}/chat/adjuntos/${mensaje.id}`).expect(200);
    await pagos.get(`${API}/chat/adjuntos/${mensaje.id}`).expect(403);
  });

  it('el jugador puede consultar por un pedido suyo, no por uno ajeno', async () => {
    await abrirTurno(operador);
    const plataforma = await prisma.plataforma.findFirstOrThrow();
    const { body: pedido } = await operador
      .post(`${API}/pedidos`)
      .send({ tipo: 'carga', jugadorId: anaId, plataformaId: plataforma.id, monto: 100_000, medioPago: 'efectivo' })
      .expect(201);
    await pepe.post(`${API}/yo/chat/mensajes`).field('texto', '¿y este?').field('pedidoId', String(pedido.id)).expect(400);
    const { body } = await ana.post(`${API}/yo/chat/mensajes`).field('texto', '¿Cómo va este pedido?').field('pedidoId', String(pedido.id)).expect(201);
    expect(body.pedidoId).toBe(pedido.id);
  });

  it('resuelta: la marca el staff y se reabre si el jugador vuelve a escribir', async () => {
    await pagos.put(`${API}/chat/jugadores/${anaId}/estado`).send({ estado: 'resuelta' }).expect(403);
    await operador.put(`${API}/chat/jugadores/${anaId}/estado`).send({ estado: 'resuelta' }).expect(204);
    expect((await operador.get(`${API}/chat/conversaciones?estado=resuelta`).expect(200)).body.map((c: { jugador: { nombre: string } }) => c.jugador.nombre)).toEqual(['ana']);
    expect((await ana.get(`${API}/yo/chat`).expect(200)).body.estado).toBe('resuelta');

    await ana.post(`${API}/yo/chat/mensajes`).field('texto', 'Una cosa más').expect(201);
    expect((await operador.get(`${API}/chat/conversaciones?estado=resuelta`).expect(200)).body).toEqual([]);
    expect((await operador.get(`${API}/chat/conversaciones?buscar=ANA`).expect(200)).body[0]).toMatchObject({ estado: 'abierta', jugador: { nombre: 'ana' } });
  });

  it('no deja mandar más de 15 mensajes por minuto', async () => {
    const nuevo = agente(app);
    await registrar(nuevo, 'rapido', '11 4444 5555');
    for (let i = 0; i < CHAT_MENSAJES_POR_MINUTO; i++) await nuevo.post(`${API}/yo/chat/mensajes`).field('texto', `mensaje ${i}`).expect(201);
    const { body } = await nuevo.post(`${API}/yo/chat/mensajes`).field('texto', 'uno más').expect(429);
    expect(body.mensaje).toMatch(/Esperá un minuto/);
  });

  it('el staff no puede escribirle a alguien que no es jugador', async () => {
    const staffId = (await prisma.usuario.findFirstOrThrow({ where: { nombreUsuario: 'sofi' } })).id;
    await operador.post(`${API}/chat/jugadores/${staffId}/mensajes`).field('texto', 'hola').expect(404);
  });

  it('los emojis se guardan y se devuelven tal cual', async () => {
    const texto = 'Gracias!! 🙌🔥 Ya me llegó 💰 👍🏽 ❤️';
    const { body } = await pepe.post(`${API}/yo/chat/mensajes`).field('texto', texto).expect(201);
    expect(body.texto).toBe(texto);
    expect((await operador.get(`${API}/chat/jugadores/${pepeId}`).expect(200)).body.mensajes.at(-1).texto).toBe(texto);
    await pepe.post(`${API}/yo/chat/mensajes`).field('texto', '😀').expect(201);
  });
});
