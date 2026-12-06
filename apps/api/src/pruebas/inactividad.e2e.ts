import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SesionesService } from '../auth/sesiones.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { agente, CONTRASENA_ADMIN, crearAppDePrueba, primerIngresoStaff, type Agente } from './app-de-prueba.js';

const API = '/api/v1';
const MINUTO = 60_000;

describe('Cierre por inactividad', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Agente;

  /** Simula que la última actividad de esas sesiones fue hace `minutos`. */
  async function inactivo(usuarioId: string, minutos: number) {
    await prisma.sesion.updateMany({ where: { usuarioId }, data: { ultimaActividadEn: new Date(Date.now() - minutos * MINUTO) } });
  }

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
  });
  afterAll(async () => {
    await app.close();
  });

  it('por defecto el staff tiene 30 minutos y los jugadores no tienen límite', async () => {
    expect((await admin.post(`${API}/auth/staff/actividad`).expect(200)).body).toEqual({ limiteMinutos: 30 });
  });

  it('el staff que no usa el panel más que el límite queda afuera con el motivo; usarlo lo mantiene', async () => {
    const operador = agente(app);
    const perfilId = (await prisma.perfil.findUniqueOrThrow({ where: { nombre: 'Operador' } })).id;
    const { body } = await admin.post(`${API}/staff`).send({ nombreUsuario: 'olga', nombreVisible: 'Olga', perfilId }).expect(201);
    await primerIngresoStaff(operador, 'olga', body.contrasenaTemporal, 'clave-de-olga');
    const id = body.staff.id as string;

    await inactivo(id, 29);
    await operador.post(`${API}/auth/staff/actividad`).expect(200);
    await inactivo(id, 20);
    await operador.get(`${API}/auth/staff/yo`).expect(200);
    // Consultas automáticas (como la cola) no cuentan como actividad.
    await inactivo(id, 31);
    expect(await app.get(SesionesService).vigente((await prisma.sesion.findFirstOrThrow({ where: { usuarioId: id } })).id)).toBe(false);
    const fuera = await operador.get(`${API}/auth/staff/yo`).expect(401);
    expect(fuera.body).toEqual({ mensaje: 'Tu sesión se cerró por inactividad.', codigo: 'sesion_cerrada' });
    await operador.post(`${API}/auth/staff/actividad`).expect(401);
  });

  it('el límite se cambia en Configuración; 0 es sin límite', async () => {
    await admin.put(`${API}/configuracion`).send({ seguridad: { inactividadStaff: 0, inactividadJugador: 60 } }).expect(200);
    const adminId = (await admin.get(`${API}/auth/staff/yo`).expect(200)).body.id;
    await inactivo(adminId, 600);
    await admin.get(`${API}/auth/staff/yo`).expect(200);
    expect((await admin.post(`${API}/auth/staff/actividad`).expect(200)).body).toEqual({ limiteMinutos: null });

    const jugador = agente(app);
    const registro = await jugador
      .post(`${API}/auth/jugador/registro`)
      .send({ usuarioPlataforma: 'rita_casino', nombreUsuario: 'rita', telefono: '11 5555-0088', contrasena: 'clave-de-rita', mayorDeEdad: true })
      .expect(201);
    expect((await jugador.post(`${API}/yo/actividad`).expect(200)).body).toEqual({ limiteMinutos: 60 });
    await inactivo(registro.body.id, 61);
    expect((await jugador.get(`${API}/yo`).expect(401)).body.mensaje).toBe('Tu sesión se cerró por inactividad.');

    await admin.put(`${API}/configuracion`).send({ seguridad: { inactividadStaff: 30, inactividadJugador: 0 } }).expect(200);
    await admin.put(`${API}/configuracion`).send({ seguridad: { inactividadStaff: 2000 } }).expect(400);
  });
});
