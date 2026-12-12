import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { saldoCaja } from '../caja/balance.js';
import { CajaService } from '../caja/caja.service.js';
import { ConfiguracionService } from '../configuracion/configuracion.service.js';
import { borrar, cargar } from '../demo-caja.js';
import { PedidosService } from '../pedidos/pedidos.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { fechaArgentina, inicioDeFecha } from '../reportes/fechas.js';
import { crearAppDePrueba } from './app-de-prueba.js';

describe('Datos de demo de la caja (deploy/carga24.sh demo-caja)', () => {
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

  const correr = () => cargar(prisma, app.get(PedidosService), app.get(CajaService), app.get(ConfiguracionService));

  it('recorre el circuito en orden: cierres, impuestos, arqueo, liquidaciones, rendición y retiro del dueño', async () => {
    const pasos = await correr();
    const paso = (n: string) => pasos.find((p) => p.paso.startsWith(`${n}.`))!;
    expect(paso('1').resultado).toBeGreaterThan(0);
    expect(paso('2').resultado).toBeLessThan(0);
    expect(paso('4').resultado).toBe(0);
    expect(paso('5').resultado).toBe(0);
    expect(paso('7').resultado).toBeGreaterThan(0);
    // Liquidar no mueve plata.
    expect(paso('10').caja).toBe(paso('9').caja);
    expect(paso('11').caja).toBe(paso('9').caja);
    expect(pasos.at(-1)!.caja).toBe(0); // rinde y el dueño retira lo que quedó: la caja termina en cero
    expect(await prisma.turno.count({ where: { cerradoEn: null } })).toBe(1);

    // Los turnos cerrados quedaron antes de hoy, liquidados por día; el abierto, hoy.
    const hoy = inicioDeFecha(fechaArgentina(new Date()));
    const cerrados = await prisma.turno.findMany({ where: { cerradoEn: { not: null } }, orderBy: { abiertoEn: 'asc' } });
    expect(cerrados).toHaveLength(5);
    for (const t of cerrados) {
      expect(t.cerradoEn!.getTime()).toBeLessThan(hoy.getTime());
      expect(t.cerradoEn!.getTime() - t.abiertoEn.getTime()).toBeGreaterThan(7 * 3600_000); // duran un turno
      expect(t.liquidacionId).not.toBeNull();
    }
    expect(new Set(cerrados.map((t) => t.liquidacionId)).size).toBe(2);
    const abierto = await prisma.turno.findFirstOrThrow({ where: { cerradoEn: null } });
    expect(abierto.abiertoEn.getTime()).toBeGreaterThan(Date.now() - 60_000);

    // Impuestos dentro del arqueo; la rendición sale de la caja.
    const arqueo = await prisma.arqueo.findFirstOrThrow();
    expect(arqueo.impuestos).toBe(-180_000);
    expect(arqueo.diferencia).toBe(-150_000);
    const rendicion = await prisma.rendicion.findFirstOrThrow({ include: { liquidaciones: true } });
    expect(rendicion.liquidaciones).toHaveLength(2);
    expect(rendicion.rendido).toBeGreaterThan(0);
    expect(rendicion.correspondia - rendicion.rendido).toBeGreaterThan(0); // arrastre a la siguiente
    expect(await prisma.movimientoCaja.count({ where: { tipo: 'rendicion', monto: -rendicion.rendido } })).toBe(1);
  });

  it('volver a cargarla reemplaza la anterior', async () => {
    await correr();
    expect(await prisma.usuario.count({ where: { nombreUsuario: 'demo_carla' } })).toBe(1);
    expect(await prisma.arqueo.count()).toBe(1);
    expect(await prisma.rendicion.count()).toBe(1);
    expect(await prisma.turno.count()).toBe(6);
    expect(await saldoCaja(prisma)).toBe(0); // el turno abierto de hoy todavía no pasó a la caja
  });

  it('al borrarla, la caja vuelve a como estaba y no quedan personas demo', async () => {
    await borrar(prisma);
    expect(await saldoCaja(prisma)).toBe(0);
    expect(await prisma.usuario.count({ where: { nombreUsuario: { startsWith: 'demo_' } } })).toBe(0);
    expect(await prisma.turno.count()).toBe(0);
    expect(await prisma.pedido.count()).toBe(0);
    expect(await prisma.arqueo.count()).toBe(0);
    expect(await prisma.rendicion.count()).toBe(0);
    expect(await prisma.liquidacionTurnos.count()).toBe(0);
  });
});
