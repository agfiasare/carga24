import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { agente, CONTRASENA_ADMIN, crearAppDePrueba, primerIngresoStaff, type Agente } from './app-de-prueba.js';

const API = '/api/v1';
const CLAVE = 'clave-de-lucia';

describe('Dispositivos conectados del jugador', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jugadorId: string;
  let admin: Agente;

  async function ingresar(dispositivo: string, clave = CLAVE): Promise<Agente> {
    const cliente = agente(app);
    cliente.set('User-Agent', dispositivo);
    await cliente.post(`${API}/auth/jugador/ingreso`).send({ identificador: 'lucia', contrasena: clave }).expect(200);
    return cliente;
  }

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    const { body } = await agente(app)
      .post(`${API}/auth/jugador/registro`)
      .send({ usuarioPlataforma: 'lucia_casino', nombreUsuario: 'lucia', telefono: '11 5555-0077', contrasena: CLAVE, mayorDeEdad: true })
      .expect(201);
    jugadorId = body.id;
    admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
  });
  afterAll(async () => {
    await app.close();
  });

  it('puede tener varias sesiones, las ve y cierra una; esa pantalla sabe por qué', async () => {
    await prisma.sesion.deleteMany({ where: { usuarioId: jugadorId } });
    const celular = await ingresar('Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile');
    const compu = await ingresar('Mozilla/5.0 (Windows NT 10.0) Chrome/130');
    await celular.get(`${API}/yo`).expect(200);

    const { body } = await compu.get(`${API}/yo/sesiones`).expect(200);
    expect(body.sesiones).toHaveLength(2);
    expect(body.sesiones[0]).toMatchObject({ actual: true, dispositivo: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130' });
    const otra = body.sesiones[1];

    // La actual no se cierra desde acá ("Salir").
    await compu.delete(`${API}/yo/sesiones/${body.sesiones[0].id}`).expect(400);

    const despues = await compu.delete(`${API}/yo/sesiones/${otra.id}`).expect(200);
    expect(despues.body.sesiones).toHaveLength(1);
    const fuera = await celular.get(`${API}/yo`).expect(401);
    expect(fuera.body).toEqual({ mensaje: 'Cerraste esta sesión desde otro de tus dispositivos.', codigo: 'sesion_cerrada' });
    await compu.delete(`${API}/yo/sesiones/${otra.id}`).expect(404);
  });

  it('"Cerrar las demás" deja solo la actual y queda en la auditoría', async () => {
    await prisma.sesion.deleteMany({ where: { usuarioId: jugadorId } });
    const a = await ingresar('A');
    const b = await ingresar('B');
    const c = await ingresar('C');
    const { body } = await c.delete(`${API}/yo/sesiones`).expect(200);
    expect(body.sesiones).toEqual([expect.objectContaining({ actual: true })]);
    await a.get(`${API}/yo`).expect(401);
    await b.get(`${API}/yo`).expect(401);
    await c.get(`${API}/yo`).expect(200);
    const registro = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'jugador.cerrar_sesiones', entidadId: jugadorId }, orderBy: { creadoEn: 'desc' } });
    expect(registro.datos).toEqual({ cantidad: 2 });
  });

  it('cambiar la contraseña cierra las demás con aviso; el staff no ve las sesiones de un jugador por esta ruta', async () => {
    await prisma.sesion.deleteMany({ where: { usuarioId: jugadorId } });
    const vieja = await ingresar('vieja');
    const actual = await ingresar('actual');
    await actual.post(`${API}/yo/contrasena`).send({ actual: CLAVE, nueva: 'clave-nueva-lucia' }).expect(204);
    expect((await vieja.get(`${API}/yo`).expect(401)).body.mensaje).toBe('Tu sesión se cerró porque cambiaste la contraseña.');
    await actual.post(`${API}/yo/contrasena`).send({ actual: 'clave-nueva-lucia', nueva: CLAVE }).expect(204);

    await admin.get(`${API}/yo/sesiones`).expect(401);
  });

  it('si lo bloquean desde el panel, la pantalla del jugador muestra un aviso', async () => {
    await prisma.sesion.deleteMany({ where: { usuarioId: jugadorId } });
    const celular = await ingresar('celular');
    await admin.post(`${API}/jugadores/${jugadorId}/bloquear`).expect(200);
    const fuera = await celular.get(`${API}/yo`).expect(401);
    expect(fuera.body).toEqual({ mensaje: 'Cerramos tu sesión por seguridad. Si tenés dudas, escribinos por WhatsApp.', codigo: 'sesion_cerrada' });
  });
});
