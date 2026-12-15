import type { INestApplication } from '@nestjs/common';
import { AVATAR_FOTO_TAMANO_MAXIMO, AVATAR_ICONOS, iconoAlAzar } from '@carga24/shared';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { agente, CONTRASENA_ADMIN, crearAppDePrueba, primerIngresoStaff, type Agente } from './app-de-prueba.js';

const API = '/api/v1';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 2)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 3)]);
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(32, 1)]);

function existe(clave: string | null): boolean {
  return clave !== null && existsSync(join(resolve(process.env.DIRECTORIO_ARCHIVOS ?? 'archivos'), clave));
}

describe('Foto de perfil', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Agente;
  let operador: Agente;
  let ana: Agente;
  let pepe: Agente;
  let anaId: string;
  let pepeId: string;
  let adminId: string;
  let operadorId: string;

  async function registrar(cliente: Agente, nombre: string, telefono: string) {
    await cliente.post(`${API}/auth/jugador/registro`).send({ usuarioPlataforma: `${nombre}_casino`, telefono, nombreUsuario: nombre, contrasena: 'clave-segura-1', mayorDeEdad: true }).expect(201);
    return (await prisma.usuario.findFirstOrThrow({ where: { nombreUsuario: nombre } })).id;
  }
  const clave = async (id: string) => (await prisma.usuario.findUniqueOrThrow({ where: { id } })).avatarClave;

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    admin = agente(app);
    await primerIngresoStaff(admin, 'admin', CONTRASENA_ADMIN, 'admin-nueva-segura');
    adminId = (await prisma.usuario.findFirstOrThrow({ where: { nombreUsuario: 'admin' } })).id;
    const perfil = await prisma.perfil.findFirstOrThrow({ where: { nombre: 'Operador' } });
    const { body } = await admin.post(`${API}/staff`).send({ nombreUsuario: 'laura', nombreVisible: 'Laura', perfilId: perfil.id }).expect(201);
    operadorId = body.staff.id;
    operador = agente(app);
    await primerIngresoStaff(operador, 'laura', body.contrasenaTemporal, 'laura-clave-propia');
    ana = agente(app);
    pepe = agente(app);
    anaId = await registrar(ana, 'ana', '11 4444 1234');
    pepeId = await registrar(pepe, 'pepe', '11 4444 9999');
  });
  afterAll(async () => {
    await app.close();
  });

  it('sin foto ni ícono elegido, cada uno tiene un ícono fijo', async () => {
    const { body } = await ana.get(`${API}/yo`).expect(200);
    expect(body.avatar).toEqual({ icono: iconoAlAzar(anaId), foto: null });
    expect(body).not.toHaveProperty('avatarIcono');
    expect(AVATAR_ICONOS).toContain(body.avatar.icono);
    expect((await admin.get(`${API}/auth/staff/yo`).expect(200)).body.avatar).toEqual({ icono: iconoAlAzar(adminId), foto: null });
  });

  it('el jugador sube su foto, la cambia y la quita (los archivos viejos se borran)', async () => {
    await ana.put(`${API}/yo/avatar/foto`).attach('archivo', PDF, 'foto.pdf').expect(400);
    await ana.put(`${API}/yo/avatar/foto`).expect(400);
    await ana.put(`${API}/yo/avatar/foto`).attach('archivo', Buffer.concat([PNG, Buffer.alloc(AVATAR_FOTO_TAMANO_MAXIMO)]), 'grande.png').expect(400);

    const { body: primera } = await ana.put(`${API}/yo/avatar/foto`).attach('archivo', PNG, 'foto.png').expect(200);
    expect(primera.foto).toMatch(/^\d+$/);
    const clavePrimera = await clave(anaId);
    expect(existe(clavePrimera)).toBe(true);

    const foto = await ana.get(`${API}/yo/avatares/${anaId}?v=${primera.foto}`).expect(200);
    expect(foto.headers['content-type']).toBe('image/png');
    expect(foto.headers['cache-control']).toContain('immutable');

    const { body: segunda } = await ana.put(`${API}/yo/avatar/foto`).attach('archivo', JPG, 'foto.jpg').expect(200);
    expect(existe(clavePrimera)).toBe(false);
    expect((await ana.get(`${API}/yo/avatares/${anaId}`).expect(200)).headers['content-type']).toBe('image/jpeg');
    expect((await ana.get(`${API}/yo`).expect(200)).body.avatar.foto).toBe(segunda.foto);

    const claveSegunda = await clave(anaId);
    const { body: sinFoto } = await ana.delete(`${API}/yo/avatar/foto`).expect(200);
    expect(sinFoto).toEqual({ icono: iconoAlAzar(anaId), foto: null });
    expect(existe(claveSegunda)).toBe(false);
    await ana.get(`${API}/yo/avatares/${anaId}`).expect(404);
  });

  it('elegir un ícono quita la foto', async () => {
    await ana.put(`${API}/yo/avatar/foto`).attach('archivo', PNG, 'foto.png').expect(200);
    const anterior = await clave(anaId);
    await ana.put(`${API}/yo/avatar/icono`).send({ icono: 'no-existe' }).expect(400);
    const { body } = await ana.put(`${API}/yo/avatar/icono`).send({ icono: 'cohete' }).expect(200);
    expect(body).toEqual({ icono: 'cohete', foto: null });
    expect(existe(anterior)).toBe(false);
    expect((await ana.get(`${API}/yo`).expect(200)).body.avatar).toEqual({ icono: 'cohete', foto: null });
  });

  it('el staff cambia la suya; el jugador ve fotos del staff pero no las de otros jugadores', async () => {
    const { body } = await operador.put(`${API}/cuenta/avatar/foto`).attach('archivo', PNG, 'yo.png').expect(200);
    expect((await operador.get(`${API}/auth/staff/yo`).expect(200)).body.avatar.foto).toBe(body.foto);
    await pepe.put(`${API}/yo/avatar/foto`).attach('archivo', JPG, 'pepe.jpg').expect(200);

    await ana.get(`${API}/yo/avatares/${operadorId}`).expect(200);
    await ana.get(`${API}/yo/avatares/${pepeId}`).expect(404);
    // El staff ve todas.
    await operador.get(`${API}/avatares/${pepeId}`).expect(200);
    await admin.get(`${API}/avatares/${operadorId}`).expect(200);
    // Sin sesión, nada.
    await agente(app).get(`${API}/avatares/${pepeId}`).expect(401);
    // Las rutas de cada uno no se cruzan.
    await ana.put(`${API}/cuenta/avatar/icono`).send({ icono: 'gato' }).expect(401);
    await operador.put(`${API}/cuenta/avatar/icono`).send({ icono: 'gato' }).expect(200);
  });

  it('el avatar viaja en las listas del panel y en el chat', async () => {
    const jugadores = (await admin.get(`${API}/jugadores`).expect(200)).body.jugadores as { id: string; avatar: { foto: string | null } }[];
    expect(jugadores.find((j) => j.id === pepeId)?.avatar.foto).toMatch(/^\d+$/);
    expect((await admin.get(`${API}/jugadores/${anaId}`).expect(200)).body.avatar).toEqual({ icono: 'cohete', foto: null });
    const staff = (await admin.get(`${API}/staff`).expect(200)).body as { id: string; avatar: { icono: string } }[];
    expect(staff.find((s) => s.id === operadorId)?.avatar.icono).toBe('gato');

    await admin.post(`${API}/chat/jugadores/${anaId}/mensajes`).field('texto', 'Hola').expect(201);
    const { body: chat } = await ana.get(`${API}/yo/chat`).expect(200);
    expect(chat.mensajes[0].autorAvatar).toEqual({ id: adminId, avatar: { icono: iconoAlAzar(adminId), foto: null } });
    expect(JSON.stringify(chat)).not.toContain('admin');
    const { body: panel } = await admin.get(`${API}/chat/jugadores/${anaId}`).expect(200);
    expect(panel.jugador.avatar).toEqual({ icono: 'cohete', foto: null });
  });

  it('moderación: quien edita jugadores puede quitarles la foto, y queda auditado', async () => {
    const anterior = await clave(pepeId);
    await admin.delete(`${API}/jugadores/${operadorId}/avatar`).expect(404);
    const { body } = await operador.delete(`${API}/jugadores/${pepeId}/avatar`).expect(200);
    expect(body.foto).toBeNull();
    expect(existe(anterior)).toBe(false);
    expect(await prisma.auditoria.count({ where: { accion: 'jugador.quitar_foto', entidadId: pepeId } })).toBe(1);

    await operador.delete(`${API}/staff/${operadorId}/avatar`).expect(403);
    await admin.delete(`${API}/staff/${operadorId}/avatar`).expect(200);
    expect(await clave(operadorId)).toBeNull();
  });
});
