import { describe, expect, it } from 'vitest';
import { aplicarPorcentaje, calcularCarga, calcularPlataforma, comisionOperador, comisionPorExtraccion, formatearPesos, liquidarComision, pesosACentavos } from './dinero.js';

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

describe('comisión de la plataforma (reunión con el cliente, 09/12)', () => {
  const palpitos = { retencionPb: 0, retencionIncluida: true, comisionPb: 250 };
  const impuestos = [
    { nombre: 'PyP', pb: 230 },
    { nombre: 'Ingresos Brutos', pb: 650 },
    { nombre: 'Provincia', pb: 150 },
  ];

  it('2,5 % de (neto − extracciones): transfieren $ 100.000 (neto $ 97.000), premios $ 40.000 → $ 1.425', () => {
    const neto = calcularCarga(10_000_000, 300, 'descuento').ticket;
    expect(neto).toBe(9_700_000);
    const bruta = calcularPlataforma(neto, palpitos).comision + comisionPorExtraccion(4_000_000, palpitos);
    expect(bruta).toBe(142_500);
  });

  it('impuestos sobre la comisión: queda la ganancia de la agencia', () => {
    const l = liquidarComision(142_500, impuestos);
    expect(l.impuestos.map((i) => i.monto)).toEqual([3_278, 9_263, 2_138]);
    expect(l.totalImpuestos).toBe(14_679);
    expect(l.neta).toBe(127_821);
  });

  it('si salió más de lo que entró, la comisión es negativa y sin impuestos', () => {
    const l = liquidarComision(-50_000, impuestos);
    expect(l.totalImpuestos).toBe(0);
    expect(l.neta).toBe(-50_000);
  });

  it('sin impuestos configurados, la neta es la bruta', () => {
    expect(liquidarComision(142_500).neta).toBe(142_500);
  });
});
