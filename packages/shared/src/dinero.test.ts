import { describe, expect, it } from 'vitest';
import { aplicarPorcentaje, calcularCarga, calcularCargaConTramos, calcularPlataforma, comisionOperador, formatearPesos, calcularImpuestos, liquidarComision, pesosACentavos } from './dinero.js';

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

  it('2,5 % del neto: transfieren $ 100.000 (neto $ 97.000) → $ 2.425, sin importar las extracciones', () => {
    const neto = calcularCarga(10_000_000, 300, 'descuento').ticket;
    expect(neto).toBe(9_700_000);
    expect(calcularPlataforma(neto, palpitos).comision).toBe(242_500);
  });

  it('impuestos sobre la comisión: queda la ganancia de la agencia', () => {
    const l = liquidarComision(242_500, impuestos);
    expect(l.impuestos.map((i) => i.monto)).toEqual([5_578, 15_763, 3_638]);
    expect(l.totalImpuestos).toBe(24_979);
    expect(l.neta).toBe(217_521);
  });

  it('sin comisión no hay impuestos', () => {
    expect(liquidarComision(0, impuestos)).toMatchObject({ totalImpuestos: 0, neta: 0 });
  });

  it('sin impuestos configurados, la neta es la bruta', () => {
    expect(liquidarComision(142_500).neta).toBe(142_500);
  });
});

describe('calcularImpuestos', () => {
  it('suma los impuestos del banco sobre lo transferido', () => {
    const r = calcularImpuestos(10_000_000, [
      { nombre: 'Impuesto 2,5 %', pb: 250 },
      { nombre: 'Impuesto 0,6 %', pb: 60 },
    ]);
    expect(r.impuestos.map((i) => i.monto)).toEqual([250_000, 60_000]);
    expect(r.total).toBe(310_000);
  });

  it('sin impuestos o sin importe no hay nada', () => {
    expect(calcularImpuestos(10_000_000).total).toBe(0);
    expect(calcularImpuestos(0, [{ nombre: 'X', pb: 250 }]).total).toBe(0);
  });
});

describe('calcularCargaConTramos', () => {
  const tramos = [
    { desde: 100_000, pb: 200 },
    { desde: 1_000_000, pb: 150 },
  ];
  it('descuento: el tramo sale de lo transferido y el % va sobre todo el monto', () => {
    const regla = { modo: 'descuento' as const, porcentajePb: 300, tramos };
    expect(calcularCargaConTramos(99_999, regla)).toMatchObject({ porcentaje: 300, ganancia: 3_000 });
    expect(calcularCargaConTramos(100_000, regla)).toMatchObject({ porcentaje: 200, ganancia: 2_000, ticket: 98_000 });
    expect(calcularCargaConTramos(500_000, regla)).toMatchObject({ porcentaje: 200, ganancia: 10_000 });
    expect(calcularCargaConTramos(2_000_000, regla)).toMatchObject({ porcentaje: 150, ganancia: 30_000 });
  });

  it('recargo: el tramo al que llega lo transferido con su %', () => {
    const regla = { modo: 'recargo' as const, porcentajePb: 300, tramos };
    // Ticket $ 980 → con 2 % transfiere $ 999,60 (no llega a $ 1.000) → 3 %.
    expect(calcularCargaConTramos(98_000, regla)).toMatchObject({ porcentaje: 300, pagado: 100_940 });
    // Ticket $ 990 → con 2 % transfiere $ 1.009,80 → 2 %.
    expect(calcularCargaConTramos(99_000, regla)).toMatchObject({ porcentaje: 200, pagado: 100_980 });
  });

  it('sin tramos es el porcentaje de siempre', () => {
    expect(calcularCargaConTramos(100_000, { modo: 'descuento', porcentajePb: 300 })).toEqual({ ...calcularCarga(100_000, 300, 'descuento'), porcentaje: 300 });
  });
});
