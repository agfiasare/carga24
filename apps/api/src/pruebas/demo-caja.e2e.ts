import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { saldoCaja } from '../caja/balance.js';
import { CajaService } from '../caja/caja.service.js';
import { ConfiguracionService } from '../configuracion/configuracion.service.js';
import { borrar, cargar } from '../demo-caja.js';
import { PedidosService } from '../pedidos/pedidos.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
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

  it('recorre cierres positivo, negativo y en cero, y la caja pasa por cero y por negativo', async () => {
    const pasos = await correr();
    const paso = (n: string) => pasos.find((p) => p.paso.startsWith(`${n}.`))!;
    expect(paso('1').resultado).toBeGreaterThan(0);
    expect(paso('2').caja).toBe(0); // liquidación de todo
    expect(paso('3').resultado).toBeLessThan(0);
    expect(paso('3').caja).toBeLessThan(0);
    expect(paso('4').caja).toBe(0); // aporte que la cubre
    expect(paso('5').resultado).toBe(0);
    expect(paso('6').resultado).toBe(0);
    expect(paso('8').resultado).toBeGreaterThan(0);
    expect(await prisma.turno.count({ where: { cerradoEn: null } })).toBe(1);
    // Lo de la demo es de hoy: entra en la próxima rendición (cortes de lunes y jueves 23:59).
    expect(await prisma.rendicion.count()).toBe(0);
    await expect(correr()).rejects.toThrow('Ya hay datos de demo');
  });

  it('al borrarla, la caja vuelve a como estaba y no quedan personas demo', async () => {
    await borrar(prisma);
    expect(await saldoCaja(prisma)).toBe(0);
    expect(await prisma.usuario.count({ where: { nombreUsuario: { startsWith: 'demo_' } } })).toBe(0);
    expect(await prisma.turno.count()).toBe(0);
    expect(await prisma.pedido.count()).toBe(0);
  });
});
