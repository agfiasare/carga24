import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { saldoCaja } from '../caja/balance.js';
import { CajaService } from '../caja/caja.service.js';
import { ConfiguracionService } from '../configuracion/configuracion.service.js';
import { cargar } from '../demo-caja.js';
import { contar, limpiar } from '../limpiar-operaciones.js';
import { PedidosService } from '../pedidos/pedidos.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { crearAppDePrueba } from './app-de-prueba.js';

describe('Limpiar lo operado antes de empezar (deploy/carga24.sh limpiar-operaciones)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await crearAppDePrueba());
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('borra pedidos, turnos, caja y jugadores; deja staff, configuración y auditoría', async () => {
    await cargar(prisma, app.get(PedidosService), app.get(CajaService), app.get(ConfiguracionService));
    await prisma.comprobante.create({
      data: {
        pedidoId: (await prisma.pedido.findFirstOrThrow()).id,
        tipo: 'pago',
        claveAlmacenamiento: 'comprobantes/00000000-0000-0000-0000-000000000000',
        mime: 'image/png',
        tamanoBytes: 1,
        subidoPorId: (await prisma.usuario.findFirstOrThrow({ where: { tipo: 'staff' } })).id,
      },
    });
    await prisma.conversacion.create({
      data: {
        jugadorId: (await prisma.usuario.findFirstOrThrow({ where: { tipo: 'jugador' } })).id,
        mensajes: { create: { autor: 'jugador', texto: 'hola', adjuntoClave: 'chat/11111111-1111-1111-1111-111111111111', adjuntoMime: 'image/png', adjuntoBytes: 1 } },
      },
    });
    // Una foto de perfil de jugador (se borra) y una del staff (queda).
    await prisma.usuario.updateMany({ where: { tipo: 'jugador' }, data: { avatarClave: 'avatares/22222222-2222-2222-2222-222222222222', avatarFotoEn: new Date() } });
    await prisma.usuario.updateMany({ where: { tipo: 'staff' }, data: { avatarClave: 'avatares/33333333-3333-3333-3333-333333333333', avatarFotoEn: new Date() } });
    const antes = await contar(prisma);
    expect(antes.mensajesChat).toBe(1);
    expect(antes.pedidos).toBeGreaterThan(0);
    expect(antes.jugadores).toBeGreaterThan(0);
    const staff = await prisma.usuario.count({ where: { tipo: 'staff' } });
    const configuracion = await prisma.configuracion.count();
    const auditoria = await prisma.auditoria.count();

    const borrados: string[] = [];
    const devuelto = await limpiar(prisma, { borrar: async (clave) => void borrados.push(clave) });

    expect(devuelto).toEqual(antes);
    expect(await contar(prisma)).toEqual({ jugadores: 0, pedidos: 0, turnos: 0, movimientosCaja: 0, arqueos: 0, rendiciones: 0, liquidaciones: 0, mensajesChat: 0 });
    expect(await prisma.comprobante.count()).toBe(0);
    expect(await prisma.notificacion.count()).toBe(0);
    expect(await prisma.conversacion.count()).toBe(0);
    expect(new Set(borrados)).toEqual(new Set(['comprobantes/00000000-0000-0000-0000-000000000000', 'chat/11111111-1111-1111-1111-111111111111', 'avatares/22222222-2222-2222-2222-222222222222']));
    expect(await saldoCaja(prisma)).toBe(0);
    expect(await prisma.usuario.count({ where: { tipo: 'staff' } })).toBe(staff);
    expect(await prisma.configuracion.count()).toBe(configuracion);
    expect(await prisma.auditoria.count()).toBe(auditoria);
    // La numeración de pedidos vuelve a empezar.
    const [secuencia] = await prisma.$queryRawUnsafe<{ siguiente: bigint }[]>(`SELECT nextval(pg_get_serial_sequence('pedidos', 'id')) AS siguiente`);
    expect(Number(secuencia!.siguiente)).toBe(1);
  });

  it('con dejarJugadores borra lo operado pero no los jugadores ni la configuración de las plataformas', async () => {
    await cargar(prisma, app.get(PedidosService), app.get(CajaService), app.get(ConfiguracionService));
    const antes = await contar(prisma);
    expect(antes.jugadores).toBeGreaterThan(0);
    const plataformas = await prisma.plataforma.findMany({ orderBy: { id: 'asc' } });

    const devuelto = await limpiar(prisma, { borrar: async () => undefined }, { dejarJugadores: true });

    expect(devuelto).toEqual({ ...antes, jugadores: 0 });
    expect(await contar(prisma)).toEqual({ jugadores: antes.jugadores, pedidos: 0, turnos: 0, movimientosCaja: 0, arqueos: 0, rendiciones: 0, liquidaciones: 0, mensajesChat: 0 });
    expect(await saldoCaja(prisma)).toBe(0);
    expect(await prisma.plataforma.findMany({ orderBy: { id: 'asc' } })).toEqual(plataformas);
  });
});
