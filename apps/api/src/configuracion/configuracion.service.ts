import { Global, Injectable, Module } from '@nestjs/common';
import type { ModoComision, TramoComision } from '@carga24/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdministracionController, AdministracionService } from './configuracion.controller.js';

export interface ParametrosPedidos {
  /** Porcentaje base (desde $ 0) y tramos por monto transferido (cada uno, desde su monto inclusive). */
  comision: { modo: ModoComision; porcentajePb: number; tramos: TramoComision[] };
  montos: { cargaMinima: number; cargaMaxima: number; retiroMinimo: number; retiroConAprobacionDesde: number };
  cuentasPendientesMaximas: number;
}

/** Tramos guardados (JSON [{ desde, pb }]): solo los válidos, ordenados por monto. */
export function leerTramos(valor: unknown): TramoComision[] {
  if (!Array.isArray(valor)) return [];
  const entero = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  return valor.filter((t): t is TramoComision => entero(t?.desde) && t.desde > 0 && entero(t?.pb)).sort((a, b) => a.desde - b.desde);
}

/** Lee la configuración del negocio (tabla configuracion), con valores por defecto seguros. */
@Injectable()
export class ConfiguracionService {
  constructor(private readonly prisma: PrismaService) {}

  async parametrosPedidos(): Promise<ParametrosPedidos> {
    const filas = await this.prisma.configuracion.findMany({
      where: { clave: { in: ['comision.modo', 'comision.porcentaje_pb', 'comision.tramos', 'montos.carga_minima', 'montos.carga_maxima', 'montos.retiro_minimo', 'montos.retiro_con_aprobacion_desde', 'cuentas.pendientes_maximas'] } },
    });
    const valor = new Map(filas.map((f) => [f.clave, f.valor as unknown]));
    const numero = (clave: string, defecto: number) => {
      const v = valor.get(clave);
      return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : defecto;
    };
    return {
      comision: {
        modo: valor.get('comision.modo') === 'descuento' ? 'descuento' : 'recargo',
        porcentajePb: numero('comision.porcentaje_pb', 0),
        tramos: leerTramos(valor.get('comision.tramos')),
      },
      montos: {
        cargaMinima: numero('montos.carga_minima', 0),
        cargaMaxima: numero('montos.carga_maxima', Number.MAX_SAFE_INTEGER),
        retiroMinimo: numero('montos.retiro_minimo', 0),
        retiroConAprobacionDesde: numero('montos.retiro_con_aprobacion_desde', Number.MAX_SAFE_INTEGER),
      },
      cuentasPendientesMaximas: numero('cuentas.pendientes_maximas', 3),
    };
  }
}

@Global()
@Module({ controllers: [AdministracionController], providers: [ConfiguracionService, AdministracionService], exports: [ConfiguracionService] })
export class ConfiguracionModule {}
