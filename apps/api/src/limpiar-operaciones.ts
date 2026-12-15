/**
 * Deja la base lista para empezar a operar de verdad: borra todo lo operado en las pruebas.
 *
 *   node dist/limpiar-operaciones.js contar    Muestra cuánto hay (no borra nada).
 *   node dist/limpiar-operaciones.js borrar    Borra (lo llama deploy/carga24.sh después de confirmar).
 *   Con `--dejar-jugadores` (en contar o borrar) no toca los jugadores ni sus cuentas: solo lo operado.
 *
 * Borra: pedidos (con sus eventos y comprobantes, también los archivos), turnos, movimientos de caja,
 * arqueos, rendiciones, liquidaciones, notificaciones, el chat (con sus adjuntos) y los jugadores (con sus cuentas y sesiones).
 * Deja: el staff y sus perfiles, plataformas, cuentas de cobro, configuración, promociones, novedades
 * y la auditoría (la base no deja borrarla). La numeración de pedidos vuelve a empezar en 1.
 */
import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { AlmacenArchivos } from './pedidos/archivos.js';
import { PrismaService } from './prisma/prisma.service.js';

export interface Conteo {
  jugadores: number;
  pedidos: number;
  turnos: number;
  movimientosCaja: number;
  arqueos: number;
  rendiciones: number;
  liquidaciones: number;
  mensajesChat: number;
}

export async function contar(prisma: PrismaService): Promise<Conteo> {
  const [jugadores, pedidos, turnos, movimientosCaja, arqueos, rendiciones, liquidaciones, mensajesChat] = await Promise.all([
    prisma.usuario.count({ where: { tipo: 'jugador' } }),
    prisma.pedido.count(),
    prisma.turno.count(),
    prisma.movimientoCaja.count(),
    prisma.arqueo.count(),
    prisma.rendicion.count(),
    // Liquidaciones de turnos y las de comisiones de operadores.
    Promise.all([prisma.liquidacionTurnos.count(), prisma.liquidacion.count()]).then(([a, b]) => a + b),
    prisma.mensajeChat.count(),
  ]);
  return { jugadores, pedidos, turnos, movimientosCaja, arqueos, rendiciones, liquidaciones, mensajesChat };
}

export async function limpiar(prisma: PrismaService, archivos: Pick<AlmacenArchivos, 'borrar'>, opciones: { dejarJugadores?: boolean } = {}): Promise<Conteo> {
  const antes = await contar(prisma);
  if (opciones.dejarJugadores) antes.jugadores = 0;
  const claves = [
    ...(await prisma.comprobante.findMany({ select: { claveAlmacenamiento: true } })).map((c) => c.claveAlmacenamiento),
    ...(await prisma.mensajeChat.findMany({ where: { adjuntoClave: { not: null } }, select: { adjuntoClave: true } })).map((m) => m.adjuntoClave!),
    // Las fotos de perfil de los jugadores que se borran.
    ...(opciones.dejarJugadores ? [] : await prisma.usuario.findMany({ where: { tipo: 'jugador', avatarClave: { not: null } }, select: { avatarClave: true } })).map((u) => u.avatarClave!),
  ];
  await prisma.$transaction(async (tx) => {
    await tx.movimientoCaja.deleteMany();
    await tx.arqueo.deleteMany();
    await tx.rendicion.deleteMany();
    await tx.notificacion.deleteMany();
    await tx.conversacion.deleteMany(); // los mensajes se van en cascada
    await tx.pedido.deleteMany(); // eventos y comprobantes se van en cascada
    await tx.liquidacion.deleteMany();
    await tx.turno.deleteMany();
    await tx.liquidacionTurnos.deleteMany();
    if (!opciones.dejarJugadores) {
      await tx.cuentaBancaria.deleteMany({ where: { usuario: { tipo: 'jugador' } } });
      await tx.usuario.deleteMany({ where: { tipo: 'jugador' } }); // sesiones y usuarios en plataformas en cascada
    }
    await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('pedidos', 'id'), 1, false)`);
  });
  for (const clave of claves) await archivos.borrar(clave);
  return antes;
}

const NOMBRES: Record<keyof Conteo, string> = {
  jugadores: 'Jugadores',
  pedidos: 'Pedidos',
  turnos: 'Turnos',
  movimientosCaja: 'Movimientos de caja',
  arqueos: 'Arqueos',
  rendiciones: 'Rendiciones',
  liquidaciones: 'Liquidaciones',
  mensajesChat: 'Mensajes del chat',
};

function mostrar(conteo: Conteo, dejarJugadores = false): void {
  for (const [clave, nombre] of Object.entries(NOMBRES)) {
    if (dejarJugadores && clave === 'jugadores') continue;
    console.log(`  ${nombre}: ${conteo[clave as keyof Conteo]}`);
  }
}

async function main(): Promise<void> {
  const orden = process.argv[2];
  const dejarJugadores = process.argv.includes('--dejar-jugadores');
  if (orden !== 'contar' && orden !== 'borrar') {
    console.error('Usá: node dist/limpiar-operaciones.js contar | borrar [--dejar-jugadores]');
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    if (orden === 'contar') {
      const conteo = await contar(prisma);
      if (dejarJugadores) conteo.jugadores = 0;
      mostrar(conteo, dejarJugadores);
    } else {
      const antes = await limpiar(prisma, app.get(AlmacenArchivos), { dejarJugadores });
      console.log('Borrado:');
      mostrar(antes, dejarJugadores);
      console.log(`Listo. El staff${dejarJugadores ? ', los jugadores' : ''}, la configuración y la auditoría quedaron como estaban. El próximo pedido es el #1.`);
    }
  } finally {
    await app.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
