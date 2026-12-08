import { describe, expect, it } from 'vitest';
import { aplicarPorcentaje, calcularCarga, calcularPlataforma, comisionOperador, formatearPesos, pesosACentavos } from './dinero.js';

describe('calcularCarga', () => {
  it('recargo: carga $10.000, paga $10.500 con 5 %', () => {
    expect(calcularCarga(1_000_000, 500, 'recargo')).toEqual({ pagado: 1_050_000, ticket: 1_000_000, ganancia: 50_000 });
  });

  it('descuento: transfiere $100.000 con 3 %: se le cargan $97.000 y la ganancia es $3.000 (como la agencia)', () => {
    expect(calcularCarga(10_000_000, 300, 'descuento')).toEqual({ pagado: 10_000_000, ticket: 9_700_000, ganancia: 300_000 });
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

describe('calcularPlataforma', () => {
  const palpitos = { retencionPb: 250, retencionIncluida: true, comisionPb: 300 };

  it('Palpitos: retiene el 2,5 % incluido y paga el 3 % del neto', () => {
    expect(calcularPlataforma(1_000_000, palpitos)).toEqual({ retencion: 24_390, neto: 975_610, comision: 29_268 });
  });

  it('coincide con el ticket de Palpitos del 02/12: ventas $1.105.562 → neto $1.078.597', () => {
    const c = calcularPlataforma(110_556_200, palpitos);
    expect(c.neto).toBe(107_859_707);
    expect(c.retencion).toBe(2_696_493);
  });

  it('otra plataforma: retención calculada sobre lo cargado', () => {
    expect(calcularPlataforma(1_000_000, { retencionPb: 250, retencionIncluida: false, comisionPb: 300 })).toEqual({ retencion: 25_000, neto: 975_000, comision: 29_250 });
  });

  it('sin retención ni comisión', () => {
    expect(calcularPlataforma(1_000_000, { retencionPb: 0, retencionIncluida: true, comisionPb: 0 })).toEqual({ retencion: 0, neto: 1_000_000, comision: 0 });
  });
});
