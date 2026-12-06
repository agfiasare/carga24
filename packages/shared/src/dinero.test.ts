import { describe, expect, it } from 'vitest';
import { aplicarPorcentaje, calcularCarga, comisionOperador, formatearPesos, pesosACentavos } from './dinero.js';

describe('calcularCarga', () => {
  it('recargo: carga $10.000, paga $10.500 con 5 % (sin impuesto)', () => {
    expect(calcularCarga(1_000_000, 500, 'recargo')).toEqual({ pagado: 1_050_000, ticket: 1_000_000, acreditado: 1_000_000, ganancia: 50_000, impuesto: 0 });
  });

  it('como la planilla: el porcentaje va sobre el ticket y el impuesto está incluido en el ticket', () => {
    // 3 % y ley 27.346 (2,5 %): ticket $10.000 → transfiere $10.300; se acreditan $9.756,10 + $243,90 de impuesto.
    expect(calcularCarga(1_000_000, 300, 'recargo', 250)).toEqual({ pagado: 1_030_000, ticket: 1_000_000, acreditado: 975_610, ganancia: 30_000, impuesto: 24_390 });
  });

  it('totales de un turno real (planilla y ticket de la plataforma del 02/12)', () => {
    const c = calcularCarga(110_556_200, 300, 'recargo', 250);
    expect(c.ganancia).toBe(3_316_686); // Porcentaje: $33.166,86 (la planilla anota 33.166)
    expect(c.pagado).toBe(110_556_200 + 3_316_686); // Saldo Cte − Inicio
    expect(c.acreditado).toBe(107_859_707); // la plataforma informa $1.078.597,04 sumando ticket por ticket
    expect(c.impuesto).toBe(2_696_493); // y $26.964,96 de impuesto
  });

  it('descuento: transfiere $1.030 con 3 %: ticket $1.000 y ganancia $30', () => {
    expect(calcularCarga(103_000, 300, 'descuento')).toEqual({ pagado: 103_000, ticket: 100_000, acreditado: 100_000, ganancia: 3_000, impuesto: 0 });
  });

  it('con 0 % no hay ganancia', () => {
    expect(calcularCarga(100_000, 0, 'recargo').ganancia).toBe(0);
  });
});

describe('aplicarPorcentaje', () => {
  it('redondea al centavo', () => {
    expect(aplicarPorcentaje(333, 500)).toBe(17);
  });

  it('rechaza montos con decimales o negativos', () => {
    expect(() => aplicarPorcentaje(10.5, 500)).toThrow(RangeError);
    expect(() => aplicarPorcentaje(-1, 500)).toThrow(RangeError);
  });
});

describe('comisionOperador', () => {
  it('20 % de una ganancia de $500 son $100', () => {
    expect(comisionOperador(50_000, 2_000)).toBe(10_000);
  });
});

describe('formato', () => {
  it('pasa pesos a centavos y los formatea', () => {
    const centavos = pesosACentavos(10_500);
    expect(centavos).toBe(1_050_000);
    expect(formatearPesos(centavos)).toContain('10.500');
  });
});
