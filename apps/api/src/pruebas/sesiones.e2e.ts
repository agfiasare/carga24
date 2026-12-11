import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { agente, CONTRASENA_ADMIN, crearAppDePrueba, ingresarStaff, primerIngresoStaff, type Agente } from './app-de-prueba.js';

const API = '/api/v1';

describe('Sesiones del staff', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Agente;
  let carlaId: string;
  let secretoCarla: string;
  const CLAVE_CARLA = 'carla-clave-propia';

  async function nuevaCarla(dispositivo: string): Promise<Agente> {
    const cliente = agente(app);
    cliente.set('User-Agent', dispositivo);
    await ingresarStaff(cliente, 'carla', CLAVE_CARLA, secretoCarla);
    return cliente;
  }

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
    const perfilId = (await prisma.perfil.findUniqueOrThrow({ where: { nombre: 'Operador' } })).id;
    const { body } = await admin.post(`${API}/staff`).send({ nombreUsuario: 'carla', nombreVisible: 'Carla', perfilId }).expect(201);
    carlaId = body.staff.id;
    secretoCarla = await primerIngresoStaff(agente(app), 'carla', body.contrasenaTemporal, CLAVE_CARLA);
  });
  afterAll(async () => {
    await app.close();
  });

  it('por defecto, ingresar en otro dispositivo cierra la sesión anterior y le dice por qué', async () => {
    const compu = await nuevaCarla('Mozilla/5.0 (Windows NT 10.0) Chrome/130');
    await compu.get(`${API}/auth/staff/yo`).expect(200);
    const celular = await nuevaCarla('Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile');
    await celular.get(`${API}/auth/staff/yo`).expect(200);
    const fuera = await compu.get(`${API}/auth/staff/yo`).expect(401);
    expect(fuera.body).toEqual({ mensaje: 'Tu sesión se cerró porque ingresaste desde otro dispositivo.', codigo: 'sesion_cerrada' });
  });

  it('con 2 sesiones permitidas, la tercera cierra la más vieja', async () => {
    await admin.put(`${API}/configuracion`).send({ seguridad: { sesionesStaff: 2 } }).expect(200);
    const a = await nuevaCarla('A');
    const b = await nuevaCarla('B');
    await a.get(`${API}/auth/staff/yo`).expect(200);
    await b.get(`${API}/auth/staff/yo`).expect(200);
    const c = await nuevaCarla('C');
    await a.get(`${API}/auth/staff/yo`).expect(401);
    await b.get(`${API}/auth/staff/yo`).expect(200);
    await c.get(`${API}/auth/staff/yo`).expect(200);
    await admin.put(`${API}/configuracion`).send({ seguridad: { sesionesStaff: 1 } }).expect(200);
    await admin.put(`${API}/configuracion`).send({ seguridad: { sesionesStaff: 5 } }).expect(400);
  });

  it('el admin ve las sesiones abiertas y las cierra; esa pantalla sabe que fue un administrador', async () => {
    const compu = await nuevaCarla('Mozilla/5.0 (Macintosh) Safari/605');
    const { body } = await admin.get(`${API}/staff/${carlaId}/sesiones`).expect(200);
    expect(body.maximo).toBe(1);
    expect(body.sesiones).toHaveLength(1);
    expect(body.sesiones[0]).toMatchObject({ completa: true, dispositivo: 'Mozilla/5.0 (Macintosh) Safari/605', actual: false });

    const cerrada = await admin.delete(`${API}/staff/${carlaId}/sesiones/${body.sesiones[0].id}`).expect(200);
    expect(cerrada.body.sesiones).toEqual([]);
    const fuera = await compu.get(`${API}/pedidos/cola`).expect(401);
    expect(fuera.body).toEqual({ mensaje: 'Un administrador cerró tu sesión.', codigo: 'sesion_cerrada' });
    await admin.delete(`${API}/staff/${carlaId}/sesiones/${body.sesiones[0].id}`).expect(404);

    // "Cerrar todas" y los ingresos/cierres quedan en la auditoría.
    await nuevaCarla('X');
    await admin.delete(`${API}/staff/${carlaId}/sesiones`).expect(200);
    expect((await admin.get(`${API}/staff/${carlaId}/sesiones`).expect(200)).body.sesiones).toEqual([]);
    expect(await prisma.auditoria.count({ where: { accion: 'staff.cerrar_sesiones', entidadId: carlaId } })).toBe(2);
  });

  it('nadie cierra sus propias sesiones desde la ficha ni sin el permiso', async () => {
    const yo = (await admin.get(`${API}/auth/staff/yo`).expect(200)).body.id;
    const propias = await admin.get(`${API}/staff/${yo}/sesiones`).expect(200);
    expect(propias.body.sesiones.find((s: { actual: boolean }) => s.actual)).toBeTruthy();
    await admin.delete(`${API}/staff/${yo}/sesiones`).expect(403);
    const carla = await nuevaCarla('Y');
    await carla.get(`${API}/staff/${carlaId}/sesiones`).expect(403);
  });

  it('al bloquear a alguien, su pantalla ve que lo cerró un administrador', async () => {
    const carla = await nuevaCarla('Z');
    await admin.patch(`${API}/staff/${carlaId}`).send({ estado: 'bloqueado' }).expect(200);
    const fuera = await carla.get(`${API}/auth/staff/yo`).expect(401);
    expect(fuera.body.codigo).toBe('sesion_cerrada');
  });
});
