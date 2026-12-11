import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { agente, CONTRASENA_ADMIN, crearAppDePrueba, primerIngresoStaff } from './app-de-prueba.js';

const API = '/api/v1';
const registro = {
  usuarioPlataforma: 'juan_casino',
  telefono: '11 5555-0001',
  nombreUsuario: 'JuanP',
  contrasena: 'clave-segura-1',
  mayorDeEdad: true,
};

describe('Jugador: registro, ingreso y cuenta', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
  });
  afterAll(async () => {
    await app.close();
  });

  it('se registra, queda con sesión y ve sus datos; los pedidos previos por WhatsApp esperan que el staff confirme el teléfono', async () => {
    const plataforma = await prisma.plataforma.findFirstOrThrow();
    const previo = await prisma.pedido.create({
      data: { tipo: 'carga', canal: 'manual', telefono: '5491155550001', plataformaId: plataforma.id, monto: 100_000, comisionPb: 500, modoComision: 'recargo' },
    });

    const cliente = agente(app);
    const respuesta = await cliente.post(`${API}/auth/jugador/registro`).send(registro).expect(201);
    expect(respuesta.headers['set-cookie']?.[0]).toMatch(/^c24_jugador=.+HttpOnly; SameSite=Strict/);
    expect(respuesta.body).toMatchObject({ nombreUsuario: 'juanp', telefono: '5491155550001', usuarioPlataforma: 'juan_casino' });
    expect(respuesta.body).not.toHaveProperty('contrasenaHash');

    const yo = await cliente.get(`${API}/yo`).expect(200);
    expect(yo.body.id).toBe(respuesta.body.id);
    // Cualquiera podría registrarse con el número de otro: no se lleva sus pedidos.
    expect((await prisma.pedido.findUniqueOrThrow({ where: { id: previo.id } })).jugadorId).toBeNull();

    // El staff carga otro pedido con ese teléfono: tampoco se vincula mientras no esté confirmado.
    const admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
    const nuevo = await admin
      .post(`${API}/pedidos`)
      .send({ tipo: 'carga', monto: 200_000, plataformaId: plataforma.id, telefono: '11 5555 0001', medioPago: 'efectivo' })
      .expect(201);
    expect(nuevo.body.jugador).toBeNull();

    const ficha = await admin.get(`${API}/jugadores/${respuesta.body.id}`).expect(200);
    expect(ficha.body).toMatchObject({ telefonoConfirmado: false, pedidosPorVincular: 2 });

    // Confirma (le escribió a ese número): se vinculan los dos y los que vengan.
    const confirmado = await admin.post(`${API}/jugadores/${respuesta.body.id}/confirmar-telefono`).expect(200);
    expect(confirmado.body).toMatchObject({ vinculados: 2, jugador: { telefonoConfirmado: true, pedidosPorVincular: 0 } });
    expect((await prisma.pedido.findUniqueOrThrow({ where: { id: previo.id } })).jugadorId).toBe(respuesta.body.id);
    await admin.post(`${API}/jugadores/${respuesta.body.id}/confirmar-telefono`).expect(409);
    const otro = await admin
      .post(`${API}/pedidos`)
      .send({ tipo: 'carga', monto: 200_000, plataformaId: plataforma.id, telefono: '11 5555 0001', medioPago: 'efectivo' })
      .expect(201);
    expect(otro.body.jugador?.id).toBe(respuesta.body.id);
    expect(await prisma.auditoria.count({ where: { accion: 'jugador.confirmar_telefono' } })).toBe(1);
  });

  it('no deja registrar el mismo teléfono ni nombre de usuario dos veces', async () => {
    const telefono = await request(app.getHttpServer())
      .post(`${API}/auth/jugador/registro`)
      .send({ ...registro, nombreUsuario: 'otro', telefono: '+54 9 11 5555 0001' })
      .expect(409);
    expect(telefono.body.mensaje).toBe('Ese teléfono ya tiene una cuenta');
    const nombre = await request(app.getHttpServer())
      .post(`${API}/auth/jugador/registro`)
      .send({ ...registro, telefono: '11 5555 0002' })
      .expect(409);
    expect(nombre.body.mensaje).toBe('Ese nombre de usuario ya está en uso');
  });

  it('valida los datos del registro', async () => {
    const sinEdad = await request(app.getHttpServer())
      .post(`${API}/auth/jugador/registro`)
      .send({ ...registro, telefono: '11 5555 0003', nombreUsuario: 'nuevo', mayorDeEdad: false })
      .expect(400);
    expect(sinEdad.body.mensaje).toMatch(/mayor de 18/);
    const corta = await request(app.getHttpServer())
      .post(`${API}/auth/jugador/registro`)
      .send({ ...registro, telefono: '11 5555 0003', nombreUsuario: 'nuevo', contrasena: '123' })
      .expect(400);
    expect(corta.body.errores[0].campo).toBe('contrasena');
  });

  it('ingresa con teléfono (en cualquier formato) o con nombre de usuario', async () => {
    for (const identificador of ['011 5555 0001', 'JUANP']) {
      const cliente = agente(app);
      await cliente.post(`${API}/auth/jugador/ingreso`).send({ identificador, contrasena: registro.contrasena }).expect(200);
      await cliente.get(`${API}/yo`).expect(200);
    }
  });

  it('con contraseña incorrecta responde lo mismo exista o no el usuario, y bloquea tras 8 intentos', async () => {
    const mal = await request(app.getHttpServer()).post(`${API}/auth/jugador/ingreso`).send({ identificador: 'juanp', contrasena: 'nop' }).expect(401);
    const inexistente = await request(app.getHttpServer()).post(`${API}/auth/jugador/ingreso`).send({ identificador: 'nadie', contrasena: 'nop' }).expect(401);
    expect(mal.body).toEqual(inexistente.body);

    for (let i = 0; i < 7; i++) {
      await request(app.getHttpServer()).post(`${API}/auth/jugador/ingreso`).send({ identificador: 'nadie', contrasena: 'nop' });
    }
    const bloqueado = await request(app.getHttpServer())
      .post(`${API}/auth/jugador/ingreso`)
      .send({ identificador: 'nadie', contrasena: 'nop' })
      .expect(429);
    expect(bloqueado.body.mensaje).toMatch(/Demasiados intentos/);
  });

  it('cambia la contraseña: pide la actual y cierra las otras sesiones', async () => {
    const celular = agente(app);
    const compu = agente(app);
    for (const cliente of [celular, compu]) {
      await cliente.post(`${API}/auth/jugador/ingreso`).send({ identificador: 'juanp', contrasena: registro.contrasena }).expect(200);
    }
    await celular.post(`${API}/yo/contrasena`).send({ actual: 'otra-cosa', nueva: 'clave-nueva-22' }).expect(400);
    await celular.post(`${API}/yo/contrasena`).send({ actual: registro.contrasena, nueva: 'clave-nueva-22' }).expect(204);

    await celular.get(`${API}/yo`).expect(200);
    await compu.get(`${API}/yo`).expect(401);
    await request(app.getHttpServer()).post(`${API}/auth/jugador/ingreso`).send({ identificador: 'juanp', contrasena: registro.contrasena }).expect(401);
    await request(app.getHttpServer()).post(`${API}/auth/jugador/ingreso`).send({ identificador: 'juanp', contrasena: 'clave-nueva-22' }).expect(200);
  });

  it('al salir, la sesión deja de valer', async () => {
    const cliente = agente(app);
    await cliente.post(`${API}/auth/jugador/ingreso`).send({ identificador: 'juanp', contrasena: 'clave-nueva-22' }).expect(200);
    await cliente.post(`${API}/auth/jugador/salir`).expect(204);
    await cliente.get(`${API}/yo`).expect(401);
  });

  it('un jugador no entra a rutas del panel', async () => {
    const cliente = agente(app);
    await cliente.post(`${API}/auth/jugador/ingreso`).send({ identificador: 'juanp', contrasena: 'clave-nueva-22' }).expect(200);
    await cliente.get(`${API}/jugadores`).expect(401);
    await cliente.get(`${API}/auth/staff/yo`).expect(401);
  });

  it('rechaza peticiones que cambian datos desde otro sitio', async () => {
    const respuesta = await request(app.getHttpServer())
      .post(`${API}/auth/jugador/ingreso`)
      .set('Origin', 'https://sitio-malicioso.com')
      .send({ identificador: 'juanp', contrasena: 'clave-nueva-22' })
      .expect(403);
    expect(respuesta.body.mensaje).toBe('Origen no permitido');
  });

  it('la ruta de salud sigue siendo pública', async () => {
    const salud = await request(app.getHttpServer()).get(`${API}/salud`).expect(200);
    expect(salud.body.baseDeDatos).toBe('ok');
    // No contamos con qué está hecha la API.
    expect(salud.headers['x-powered-by']).toBeUndefined();
  });

  it('informa la versión de la app (la del package.json raíz) sin sesión', async () => {
    const { version: esperada } = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as { version: string };
    const respuesta = await request(app.getHttpServer()).get(`${API}/version`).expect(200);
    expect(respuesta.body).toEqual({ version: esperada, commit: expect.any(String) });
    expect(esperada).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
