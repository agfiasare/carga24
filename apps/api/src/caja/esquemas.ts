import { z } from 'zod';

/** Lo que se valida en cada pedido a la API de caja. */
export const esquemaCierre = z.object({
  saldoInformado: z.number().int('El saldo va en centavos enteros').min(-100_000_000_000).max(100_000_000_000).optional(),
  nota: z.string().trim().max(500, 'La nota es muy larga').optional(),
  // Lo que informa el ticket de la plataforma al cerrar su caja (opcional, para comparar).
  ticketPlataforma: z.number().int('El monto va en centavos enteros').min(0).max(100_000_000_000).optional(),
  extraccionesPlataforma: z.number().int('El monto va en centavos enteros').min(0).max(100_000_000_000).optional(),
});
/** Liquidación de turnos: los cierres que agrupa y si entra lo operado sin turno. */
export const esquemaLiquidacionTurnos = z
  .object({
    turnos: z.array(z.uuid('Turno inválido')).max(500, 'Son demasiados turnos').default([]),
    incluirSinTurno: z.boolean().default(false),
    nota: z.string().trim().max(300, 'La nota es muy larga').optional(),
  })
  .refine((d) => d.turnos.length > 0 || d.incluirSinTurno, { message: 'Elegí al menos un turno', path: ['turnos'] });
/** Lo que se lleva el dueño de la caja. */
export const esquemaRetiroDueno = z.object({
  monto: z.number({ error: 'Escribí el monto' }).int('El monto va en centavos enteros').positive('El monto tiene que ser mayor a cero').max(100_000_000_000),
  nota: z.string().trim().max(300, 'La nota es muy larga').optional(),
});
export const esquemaAjuste = z
  .object({
    /** "impuestos": lo que descuenta el banco (siempre resta). */
    tipo: z.enum(['ajuste', 'impuestos']).default('ajuste'),
    monto: z.number({ error: 'Escribí el monto' }).int('El monto va en centavos enteros').min(-100_000_000_000).max(100_000_000_000).refine((m) => m !== 0, 'El ajuste no puede ser cero'),
    nota: z.string({ error: 'Explicá el motivo del ajuste' }).trim().min(3, 'Explicá el motivo del ajuste').max(300, 'La nota es muy larga'),
  })
  .refine((d) => d.tipo !== 'impuestos' || d.monto < 0, { message: 'Los impuestos restan: el monto va en negativo', path: ['monto'] });
export const esquemaRendicion = z.object({
  /** Liquidaciones de turnos que se rinden. */
  liquidaciones: z.array(z.uuid('Liquidación inválida'), { error: 'Elegí las liquidaciones' }).min(1, 'Elegí al menos una liquidación').max(200, 'Son demasiadas liquidaciones'),
  monto: z.number({ error: 'Escribí el monto' }).int('El monto va en centavos enteros').min(-100_000_000_000).max(100_000_000_000),
  /** Lo que pagó la plataforma de comisión (si no se manda, la comisión neta de esas liquidaciones; 0 si dio negativa). */
  comisionCobrada: z.number().int('El monto va en centavos enteros').min(0).max(100_000_000_000).optional(),
  nota: z.string().trim().max(300, 'La nota es muy larga').optional(),
});

const fecha = z.string({ error: 'Falta la fecha' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha va como AAAA-MM-DD');
const conPeriodoValido = <T extends { desde: string; hasta: string }>(d: T) => d.desde <= d.hasta;
const MENSAJE_PERIODO = { message: 'La fecha "desde" tiene que ser anterior o igual a "hasta"', path: ['hasta'] };
/** Período de un arqueo: días de Argentina, los dos inclusive. */
export const esquemaPeriodo = z.object({ desde: fecha, hasta: fecha }).refine(conPeriodoValido, MENSAJE_PERIODO);
export const esquemaArqueo = z
  .object({
    desde: fecha,
    hasta: fecha,
    cuentas: z
      .array(
        z.object({
          nombre: z.string({ error: 'Poné el nombre de la cuenta' }).trim().min(1, 'Poné el nombre de la cuenta').max(60, 'El nombre es muy largo'),
          monto: z.number({ error: 'Escribí el monto' }).int('El monto va en centavos enteros').min(-100_000_000_000).max(100_000_000_000),
        }),
      )
      .min(1, 'Cargá al menos una cuenta o el efectivo')
      .max(20, 'Son demasiadas cuentas'),
    /** Lo que hay en el Mercado Pago de extracciones (va aparte: no suma a la caja). */
    fondoContado: z.number().int('El monto va en centavos enteros').min(0).max(100_000_000_000).optional(),
    nota: z.string().trim().max(500, 'La nota es muy larga').optional(),
  })
  .refine(conPeriodoValido, MENSAJE_PERIODO);

export type DatosPeriodo = z.infer<typeof esquemaPeriodo>;
export type DatosArqueo = z.infer<typeof esquemaArqueo>;
export type DatosCierre = z.infer<typeof esquemaCierre>;
export type DatosLiquidacionTurnos = z.infer<typeof esquemaLiquidacionTurnos>;
export type DatosRetiroDueno = z.infer<typeof esquemaRetiroDueno>;
export type DatosAjuste = z.infer<typeof esquemaAjuste>;
export type DatosRendicion = z.infer<typeof esquemaRendicion>;
