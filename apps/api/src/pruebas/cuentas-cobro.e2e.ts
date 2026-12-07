import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { agente, CONTRASENA_ADMIN, crearAppDePrueba, primerIngresoStaff, type Agente } from './app-de-prueba.js';

const API = '/api/v1';

describe('Cuentas de cobro: varios alias, cada uno activo o no', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Agente;
  let supervisor: Agente;
  let operador: Agente;
  let jugador: Agente;
  let principal: string;
  let respaldo: string;
  let cuentaJugador: string;

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
    const perfiles = Object.fromEntries((await prisma.perfil.findMany()).map((p) => [p.nombre, p.id]));
    const alta = async (usuario: string, perfil: string) => {
      const { body } = await admin.post(`${API}/staff`).send({ nombreUsuario: usuario, nombreVisible: usuario, perfilId: perfiles[perfil] }).expect(201);
      const cliente = agente(app);
      await primerIngresoStaff(cliente, usuario, body.contrasenaTemporal, `${usuario}-clave-propia`);
      return cliente;
    };
    supervisor = await alta('sofi', 'Supervisor');
    operador = await alta('laura', 'Operador');
    jugador = agente(app);
    await jugador
      .post(`${API}/auth/jugador/registro`)
      .send({ usuarioPlataforma: 'ana_casino', telefono: '11 4444 1234', nombreUsuario: 'ana', contrasena: 'clave-segura-1', mayorDeEdad: true })
      .expect(201);
    cuentaJugador = (await jugador.post(`${API}/yo/cuentas`).send({ cbuCvu: '0000003100012345678901' }).expect(201)).body.id;
    principal = (await prisma.cuentaCobro.findFirstOrThrow()).id; // la que crea la app de prueba
  });
  afterAll(async () => {
    await app.close();
  });

  it('el supervisor agrega un alias de respaldo (inactivo); el operador no puede', async () => {
    await operador.get(`${API}/cuentas-cobro`).expect(403);
    await operador.post(`${API}/cuentas-cobro`).send({ alias: 'otro.alias' }).expect(403);
    const { body } = await supervisor.post(`${API}/cuentas-cobro`).send({ alias: 'carga24.respaldo', titular: 'Carga24 SRL', banco: 'Banco Nación', activa: false }).expect(201);
    expect(body).toMatchObject({ alias: 'carga24.respaldo', banco: 'Banco Nación', activa: false });
    respaldo = body.id;
    expect((await supervisor.post(`${API}/cuentas-cobro`).send({ alias: 'carga24.respaldo' }).expect(409)).body.mensaje).toBe('Ese alias ya está cargado');
    await supervisor.post(`${API}/cuentas-cobro`).send({ alias: 'x' }).expect(400);
    const lista = (await admin.get(`${API}/cuentas-cobro`).expect(200)).body;
    expect(lista.map((c: { alias: string }) => c.alias)).toEqual(['carga24.pagos', 'carga24.respaldo']); // activas primero
  });

  it('el jugador ve solo las activas', async () => {
    const { body } = await jugador.get(`${API}/yo/parametros`).expect(200);
    expect(body.cuentasCobro).toEqual([{ id: principal, alias: 'carga24.pagos', titular: 'Carga24 SRL', banco: 'Mercado Pago' }]);
  });

  it('Mercado Pago en mantenimiento: se desactiva el principal y se activa el de respaldo', async () => {
    await supervisor.patch(`${API}/cuentas-cobro/${principal}`).send({ activa: false }).expect(200);
    await supervisor.patch(`${API}/cuentas-cobro/${respaldo}`).send({ activa: true }).expect(200);
    const { body } = await jugador.get(`${API}/yo/parametros`).expect(200);
    expect(body.cuentasCobro.map((c: { alias: string }) => c.alias)).toEqual(['carga24.respaldo']);
    const acciones = (await prisma.auditoria.findMany({ where: { entidad: 'cuenta_cobro' }, orderBy: { creadoEn: 'asc' } })).map((a) => a.accion);
    expect(acciones).toEqual(['cuenta_cobro.crear', 'cuenta_cobro.desactivar', 'cuenta_cobro.activar']);
  });

  it('sin ninguna activa, el jugador no puede pedir cargas por la web', async () => {
    await supervisor.patch(`${API}/cuentas-cobro/${respaldo}`).send({ activa: false }).expect(200);
    expect((await jugador.get(`${API}/yo/parametros`)).body.cuentasCobro).toEqual([]);
    const intento = await jugador.post(`${API}/yo/pedidos`).field('tipo', 'carga').field('monto', '1000000').field('cuentaId', cuentaJugador).expect(409);
    expect(intento.body.mensaje).toMatch(/no estamos recibiendo transferencias/);
  });

  it('se edita y se borra', async () => {
    const editada = await admin.patch(`${API}/cuentas-cobro/${respaldo}`).send({ titular: 'Otra SRL', banco: '' }).expect(200);
    expect(editada.body).toMatchObject({ titular: 'Otra SRL', banco: null });
    await admin.delete(`${API}/cuentas-cobro/${respaldo}`).expect(204);
    await admin.delete(`${API}/cuentas-cobro/${respaldo}`).expect(404);
  });
});
