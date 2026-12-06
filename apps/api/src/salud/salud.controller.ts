import { Controller, Get } from '@nestjs/common';
import { Publico } from '../auth/acceso.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { COMMIT_APP, VERSION_APP } from '../version.js';

export interface EstadoSalud {
  estado: 'ok';
  baseDeDatos: 'ok' | 'sin conexion';
  hora: string;
  version: string;
}

export interface VersionApp {
  version: string;
  commit: string;
}

/** GET /api/v1/salud: lo usa Docker y el monitoreo para saber si la API está viva. */
@Publico()
@Controller('salud')
export class SaludController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async verificar(): Promise<EstadoSalud> {
    const baseOk = await this.prisma.estaDisponible();
    return { estado: 'ok', baseDeDatos: baseOk ? 'ok' : 'sin conexion', hora: new Date().toISOString(), version: VERSION_APP };
  }
}

/** GET /api/v1/version: qué versión de la API está corriendo (para confirmar un deploy). */
@Publico()
@Controller('version')
export class VersionController {
  @Get()
  ver(): VersionApp {
    return { version: VERSION_APP, commit: COMMIT_APP };
  }
}
