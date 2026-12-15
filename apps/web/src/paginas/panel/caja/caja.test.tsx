import { TODOS_LOS_PERMISOS } from '@carga24/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Arqueo as DatosArqueo, EstadoCaja, EstadoRendiciones, LiquidacionTurnos, ResumenTurno } from '../../../api/caja';
import { Arqueo } from './Arqueo';
import { ProveedorSesionStaff } from '../../../sesion/sesion';
import { apiFalsa, respuesta } from '../../../test/apiFalsa';
import { Caja } from './Caja';
import { CerrarTurno } from './CerrarTurno';
import { ComprobanteTurno } from './ComprobanteTurno';
import { Rendiciones } from './Rendiciones';

const yo = (permisos: readonly string[] = TODOS_LOS_PERMISOS, id = 'laura') => ({ id, nombreUsuario: id, nombreVisible: 'Laura', perfil: { id: 'p', nombre: 'Admin' }, permisos });
const ahora = new Date().toISOString();

function montar(ruta: string, patron: string, elemento: React.ReactNode) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorSesionStaff>
        <Routes>
          <Route path={patron} element={elemento} />
        </Routes>
      </ProveedorSesionStaff>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const turno: ResumenTurno = {
  id: 't1',
  comisionPlataforma: 0,
  impuestosComision: 0,
  comisionNeta: 0,
  impuestosCargas: 0,
  impuestosExtracciones: 0,
  usuario: { id: 'laura', nombre: 'Laura' },
  abiertoEn: ahora,
  cerradoEn: null,
  cerradoPor: null,
  cajaAlAbrir: -40_000_000,
  cajaAlCerrar: 95_000_000,
  saldoInformado: null,
  ticketPlataforma: null,
  extraccionesPlataforma: null,
  nota: null,
  cantidadCargas: 38,
  cantidadRetiros: 12,
  ingresos: 345_000_000,
  comision: 10_350_000,
  cargasNetas: 334_650_000,
  premios: 210_000_000,
  retirosFichas: 210_000_000,
  impuesto: 0,
  resultado: 135_000_000,
  efectivoCobrado: 45_000_000,
  efectivoPagado: 10_000_000,
  cajaAntes: -40_000_000,
  tomados: [{ id: 1291, tipo: 'carga', monto: 2_500_000 }],
  pedidosAbiertos: 2,
};

describe('Cerrar turno', () => {
  it('muestra el balance, avisa lo tomado y cierra con el control y la nota', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['pedidos.ver'])),
      'GET /turnos/t1': respuesta(200, turno),
      'POST /turnos/t1/cierre': respuesta(200, { ...turno, cerradoEn: ahora, cerradoPor: { id: 'laura', nombre: 'Laura' }, saldoInformado: 94_000_000, nota: 'Faltan 10.000', tomados: [] }),
    });
    montar('/panel/turnos/t1', '/panel/turnos/:id', <CerrarTurno />);

    const seccion = await screen.findByRole('region', { name: 'Planilla del turno' });
    const dl = within(seccion).getAllByLabelText('Planilla del turno').find((e) => e.tagName === 'DL')!;
    expect(within(dl).getByText('Inicio').nextSibling).toHaveTextContent('-$ 400.000');
    expect(within(dl).getByText('Ticket (38 cargas)').nextSibling).toHaveTextContent('$ 3.346.500');
    expect(within(dl).getByText('Porcentaje').nextSibling).toHaveTextContent('$ 103.500');
    expect(within(dl).getByText('Saldo Cte').nextSibling).toHaveTextContent('$ 3.050.000');
    expect(within(dl).getByText('Extracciones (12 retiros)').nextSibling).toHaveTextContent('$ 2.100.000');
    expect(within(dl).getByText('Saldo cierre').nextSibling).toHaveTextContent('$ 950.000');
    // Cómo se movió: en efectivo (en mano) y por transferencia (en las cuentas).
    const medio = screen.getByLabelText('Efectivo y transferencia');
    expect(within(medio).getByText('En efectivo').nextSibling).toHaveTextContent('+$ 350.000');
    expect(within(medio).getByText('Por transferencia').nextSibling).toHaveTextContent('+$ 1.000.000');
    expect(screen.getByText('Queda 1 pedido tomado')).toBeInTheDocument();
    // El descuento cubre los impuestos del banco (no es ganancia); la ganancia es la comisión de la plataforma.
    const descuento = screen.getByLabelText('Descuento e impuestos del banco');
    expect(within(descuento).getByText('Descuento a jugadores y comisión de retiros').nextSibling).toHaveTextContent('$ 103.500');
    const comision = screen.getByLabelText('Comisión de la plataforma y lo que se rinde');
    expect(within(comision).getByText(/A rendir a la plataforma/).nextSibling).toHaveTextContent('+$ 1.246.500');
    expect(screen.getByText(/no tiene comisión de rendición configurada/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/lo que hay realmente/), '940.000');
    expect(screen.getByText(/Falta \$ 10.000/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Ventas de saldo virtual'), '3.346.500');
    await userEvent.type(screen.getByLabelText('Extracciones'), '2.000.000');
    const control = screen.getByRole('table');
    expect(within(control).getByRole('row', { name: /Ticket/ })).toHaveTextContent('Coincide');
    expect(within(control).getByRole('row', { name: /^Extracciones/ })).toHaveTextContent('−$ 100.000');
    await userEvent.type(screen.getByLabelText('Nota para el turno siguiente'), 'Faltan 10.000');
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar turno' }));
    const modal = screen.getByRole('dialog', { name: '¿Cerrar el turno?' });
    expect(within(modal).getByText(/Se libera el pedido tomado/)).toBeInTheDocument();
    await userEvent.click(within(modal).getByRole('button', { name: 'Cerrar turno' }));

    expect(await screen.findByText(/Turno cerrado\./)).toBeInTheDocument();
    expect(api.enviado('POST /turnos/t1/cierre')).toEqual([{ saldoInformado: 94_000_000, ticketPlataforma: 334_650_000, extraccionesPlataforma: 200_000_000, nota: 'Faltan 10.000' }]);
    expect(screen.queryByLabelText(/lo que hay realmente/)).not.toBeInTheDocument();
  });

  it('un turno ajeno sin permiso se ve pero no se cierra', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['caja.ver'], 'otra')),
      'GET /turnos/t1': respuesta(200, turno),
    });
    montar('/panel/turnos/t1', '/panel/turnos/:id', <CerrarTurno />);
    expect(await screen.findByText(/Este turno sigue abierto/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cerrar turno' })).not.toBeInTheDocument();
  });
});

const liquidacion: LiquidacionTurnos = {
  id: 'l1',
  desde: '2026-12-07T09:00:00.000Z',
  hasta: '2026-12-08T01:00:00.000Z',
  cantidadTurnos: 2,
  cantidadSinTurno: 0,
  resultado: 135_000_000,
  cargasNetas: 1_842_000_000,
  retirosFichas: 1_193_000_000,
  aRendir: 649_000_000,
  retencion: 0,
  comisionPlataforma: 46_050_000,
  impuestosComision: 4_743_150,
  comisionNeta: 41_306_850,
  nota: null,
  creadoEn: '2026-12-08T12:00:00.000Z',
  creadoPor: 'Admin',
  rendicion: null,
  turnos: [
    { id: 't1', usuario: 'Laura', abiertoEn: '2026-12-07T09:00:00.000Z', cerradoEn: '2026-12-07T17:00:00.000Z', resultado: 100_000_000, cargasNetas: 1_000_000_000, retirosFichas: 700_000_000 },
    { id: 't2', usuario: 'Martín', abiertoEn: '2026-12-07T17:00:00.000Z', cerradoEn: '2026-12-08T01:00:00.000Z', resultado: 35_000_000, cargasNetas: 842_000_000, retirosFichas: 493_000_000 },
  ],
};

const estadoCaja: EstadoCaja = {
  saldo: 95_000_000,
  impuestosRetiro: [],
  comisionSemana: { bruta: 8_366_250, impuestos: 861_724, neta: 7_504_526 },
  turnosAbiertos: [],
  turnosSinLiquidar: [{ ...turno, cerradoEn: ahora }],
  sinTurnoSinLiquidar: { cantidad: 0, desde: null, resultado: 0, cargasNetas: 0, retirosFichas: 0 },
  liquidaciones: [liquidacion],
  movimientos: [{ id: 'm1', tipo: 'cierre_turno', monto: 135_000_000, saldoPosterior: 95_000_000, nota: null, creadoEn: ahora, creadoPor: 'Laura', pedidoId: null, turno: { id: 't1', usuario: 'Laura', abiertoEn: ahora, cerradoEn: ahora } }],
};

describe('Caja', () => {
  it('muestra el saldo, los turnos sin liquidar, las liquidaciones con sus cierres y los movimientos', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja': respuesta(200, estadoCaja),
      'GET /turnos/t1/comprobante': respuesta(200, {
        ...turno,
        cerradoEn: ahora,
        pedidos: [{ id: 7, tipo: 'carga', canal: 'manual', medioPago: 'otra_cuenta', monto: 776_000, montoPagado: 800_000, ganancia: 24_000, impuesto: 0, impuestosOperacion: 24_800, ejecutadoEn: ahora, jugador: 'ana' }],
      }),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    expect(await screen.findByText('Saldo de la caja')).toBeInTheDocument();
    const sinLiquidar = screen.getByRole('region', { name: 'Turnos sin liquidar' });
    expect(within(sinLiquidar).getAllByText('+$ 1.350.000')).toHaveLength(2);
    expect(within(screen.getByRole('region', { name: 'Movimientos de la caja' })).getByText('Cierre de turno')).toBeInTheDocument();
    expect(screen.getByText('Comisión de la plataforma de la semana').nextSibling).toHaveTextContent('$ 75.045,26');
    // El ojito de un cierre despliega los pedidos del turno.
    const movimientos = screen.getByRole('region', { name: 'Movimientos de la caja' });
    await userEvent.click(within(movimientos).getByRole('button', { name: /Ver detalle de Turno de Laura/ }));
    const pedidos = await within(movimientos).findByRole('table', { name: 'Pedidos del turno' });
    expect(within(pedidos).getByRole('row', { name: /Carga #7/ })).toHaveTextContent('+$ 8.000');
    expect(within(pedidos).getByRole('row', { name: /Carga #7/ })).toHaveTextContent('−$ 248');

    const liquidaciones = screen.getByRole('region', { name: 'Liquidaciones' });
    expect(within(liquidaciones).getByText('2 turnos')).toBeInTheDocument();
    expect(within(liquidaciones).getByText('$ 6.490.000')).toBeInTheDocument();
    // Comisión de la plataforma (bruta) en su columna.
    expect(within(liquidaciones).getByRole('columnheader', { name: 'Comisión' })).toBeInTheDocument();
    expect(within(liquidaciones).getAllByText('$ 460.500').length).toBeGreaterThan(0);
    expect(within(liquidaciones).getByText('Sin rendir')).toBeInTheDocument();
    // El ojito despliega los cierres que agrupa.
    await userEvent.click(within(liquidaciones).getByRole('button', { name: /Ver detalle de la liquidación/ }));
    const cierres = within(liquidaciones).getByRole('table', { name: /Cierres de la liquidación/ });
    expect(within(cierres).getByText('Laura')).toBeInTheDocument();
    expect(within(cierres).getByText('Martín')).toBeInTheDocument();
    expect(within(cierres).getByRole('link', { name: /Ver detalle de el turno de Laura/ })).toHaveAttribute('href', '/panel/turnos/t1');
    // La comisión va bruta: los impuestos se descuentan al rendir.
    expect(within(liquidaciones).getAllByText('$ 460.500')).toHaveLength(2);
    expect(within(liquidaciones).getByText(/los impuestos se descuentan al rendir/)).toBeInTheDocument();
  });

  it('liquida los turnos elegidos sin mover plata', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja': respuesta(200, estadoCaja),
      'POST /caja/liquidaciones': respuesta(201, { ...estadoCaja, turnosSinLiquidar: [] }),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    await userEvent.click(await screen.findByRole('button', { name: 'Liquidar turnos' }));
    const modal = screen.getByRole('dialog', { name: 'Liquidar turnos' });
    expect(within(modal).getByText(/No mueve plata/)).toBeInTheDocument();
    const casilla = within(modal).getByRole('checkbox', { name: /Laura/ });
    expect(casilla).toBeChecked();
    expect(within(modal).getByText('A rendir a la plataforma (fichas)').nextSibling).toHaveTextContent('$ 1.246.500');
    await userEvent.click(casilla);
    expect(within(modal).getByRole('button', { name: 'Liquidar' })).toBeDisabled();
    await userEvent.click(casilla);
    await userEvent.type(within(modal).getByLabelText('Nota (opcional)'), 'Turnos del lunes');
    await userEvent.click(within(modal).getByRole('button', { name: 'Liquidar' }));
    expect(api.enviado('POST /caja/liquidaciones')).toEqual([{ turnos: ['t1'], incluirSinTurno: false, nota: 'Turnos del lunes' }]);
    expect(await screen.findByText('No hay turnos cerrados sin liquidar.')).toBeInTheDocument();
  });

  it('el retiro del dueño propone todo el saldo y no deja sacar de más', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja': respuesta(200, estadoCaja),
      'POST /caja/retiros': respuesta(201, { ...estadoCaja, saldo: 0 }),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    await userEvent.click(await screen.findByRole('button', { name: 'Retiro del dueño' }));
    const modal = screen.getByRole('dialog', { name: 'Retiro del dueño' });
    const monto = within(modal).getByLabelText('Monto que se retira');
    expect(monto).toHaveValue('950.000');
    await userEvent.clear(monto);
    await userEvent.type(monto, '1.000.000');
    expect(within(modal).getByText('No puede ser más que el saldo de la caja')).toBeInTheDocument();
    await userEvent.clear(monto);
    await userEvent.type(monto, '950.000');
    await userEvent.type(within(modal).getByLabelText('Nota (opcional)'), 'A caja de ahorro');
    await userEvent.click(within(modal).getByRole('button', { name: 'Registrar retiro' }));
    expect(api.enviado('POST /caja/retiros')).toEqual([{ monto: 95_000_000, nota: 'A caja de ahorro' }]);
  });

  it('el ajuste pide motivo y manda el monto con signo', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja': respuesta(200, estadoCaja),
      'POST /caja/ajustes': respuesta(201, { ...estadoCaja, saldo: 94_500_000 }),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ajuste manual' }));
    const modal = screen.getByRole('dialog', { name: 'Ajuste manual' });
    await userEvent.type(within(modal).getByLabelText('Monto'), '5.000');
    expect(within(modal).getByRole('button', { name: 'Registrar ajuste' })).toBeDisabled();
    await userEvent.type(within(modal).getByLabelText('Motivo'), 'Pedido #1180 mal cargado');
    await userEvent.click(within(modal).getByRole('button', { name: 'Registrar ajuste' }));
    expect(api.enviado('POST /caja/ajustes')).toEqual([{ tipo: 'ajuste', monto: -500_000, nota: 'Pedido #1180 mal cargado' }]);
  });

  it('los impuestos del banco van como ajuste que resta, con su tipo', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja': respuesta(200, estadoCaja),
      'POST /caja/ajustes': respuesta(201, estadoCaja),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ajuste manual' }));
    const modal = screen.getByRole('dialog', { name: 'Ajuste manual' });
    await userEvent.click(within(modal).getByRole('button', { name: 'Impuestos del banco' }));
    await userEvent.type(within(modal).getByLabelText('Monto'), '12.000');
    await userEvent.type(within(modal).getByLabelText('Motivo'), 'Impuesto al cheque semana 49');
    await userEvent.click(within(modal).getByRole('button', { name: 'Registrar ajuste' }));
    expect(api.enviado('POST /caja/ajustes')).toEqual([{ tipo: 'impuestos', monto: -1_200_000, nota: 'Impuesto al cheque semana 49' }]);
  });

  it('sin caja.liquidar no ofrece liquidar ni retirar', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['caja.ver'])),
      'GET /caja': respuesta(200, estadoCaja),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    expect(await screen.findByText('Saldo de la caja')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Liquidar turnos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retiro del dueño' })).not.toBeInTheDocument();
  });
});

describe('Rendiciones', () => {
  const otra: LiquidacionTurnos = { ...liquidacion, id: 'l2', cantidadTurnos: 1, cargasNetas: 100_000_000, retirosFichas: 0, aRendir: 100_000_000, comisionPlataforma: 2_500_000, impuestosComision: 257_500, comisionNeta: 2_242_500, creadoEn: '2026-12-09T12:00:00.000Z', turnos: [] };
  const estado: EstadoRendiciones = {
    pendientes: [liquidacion, otra],
    arrastre: 0,
    historial: [
      {
        id: 'r1', desde: '2026-12-01T09:00:00.000Z', hasta: '2026-12-04T03:00:00.000Z', cargasNetas: 0, premios: 0, arrastre: 0, correspondia: 573_000_000, retencion: 0, comisionPlataforma: 4_500_000, impuestosComision: 463_500, comisionCobrada: 4_036_500, rendido: 570_000_000, nota: null, creadoEn: ahora, creadoPor: 'Admin',
        liquidaciones: [{ id: 'l0', desde: '2026-12-01T09:00:00.000Z', hasta: '2026-12-04T03:00:00.000Z', cantidadTurnos: 3, cantidadSinTurno: 0, cargasNetas: 600_000_000, retirosFichas: 27_000_000, aRendir: 573_000_000, creadoEn: '2026-12-04T12:00:00.000Z' }],
      },
    ],
  };

  it('suma las liquidaciones elegidas, propone lo que corresponde y muestra cuánto pasa a la siguiente', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /rendiciones': respuesta(200, estado),
      'POST /rendiciones': respuesta(201, { ...estado, pendientes: [otra], historial: estado.historial }),
    });
    montar('/panel/rendiciones', '/panel/rendiciones', <Rendiciones />);
    const aRendir = await screen.findByRole('region', { name: 'A rendir: 2 liquidaciones' });
    expect(within(aRendir).getByText('A rendir').nextSibling).toHaveTextContent('$ 7.490.000');
    // Se destilda una: queda solo la primera.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Rendir la liquidación del 09/12/2026 09:00' }));
    const una = screen.getByRole('region', { name: 'A rendir: 1 liquidación' });
    expect(within(una).getByText('A rendir').nextSibling).toHaveTextContent('$ 6.490.000');
    const comision = within(una).getByLabelText('Comisión de la plataforma');
    expect(within(comision).getByText('Comisión').nextSibling).toHaveTextContent('$ 460.500');
    expect(within(comision).getByText('Impuestos que le descuenta').nextSibling).toHaveTextContent('−$ 47.431,50');
    expect(within(comision).getByText('Ganancia de la agencia').nextSibling).toHaveTextContent('$ 413.068,50');
    expect(within(comision).queryByText('Retiene la plataforma')).not.toBeInTheDocument();

    const historial = screen.getByRole('region', { name: 'Historial' });
    expect(within(historial).getByText('+$ 30.000 a la siguiente')).toBeInTheDocument();
    expect(within(historial).getByText('$ 40.365')).toBeInTheDocument();
    await userEvent.click(within(historial).getByRole('button', { name: /Ver detalle de la rendición/ }));
    expect(within(historial).getByRole('table', { name: /Liquidaciones de la rendición/ })).toHaveTextContent('3 turnos');
    const ganancia = within(historial).getByLabelText(/Ganancia de la rendición/);
    expect(ganancia).toHaveTextContent('Comisión de la plataforma$ 45.000');
    expect(ganancia).toHaveTextContent('−$ 4.635');
    expect(ganancia).toHaveTextContent('Ganancia de la agencia (entró a la caja)$ 40.365');
    expect(ganancia).not.toHaveTextContent('Diferencia con lo calculado');

    await userEvent.type(screen.getByLabelText('Monto rendido'), '6.400.000');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar rendición' }));
    const modal = screen.getByRole('dialog', { name: 'Registrar rendición' });
    expect(within(modal).getByText('Pasa a la siguiente').nextSibling).toHaveTextContent('+$ 90.000');
    expect(within(modal).getByText('Comisión (entra a la caja)').nextSibling).toHaveTextContent('$ 413.068,50');
    await userEvent.click(within(modal).getByRole('button', { name: 'Registrar' }));
    expect(api.enviado('POST /rendiciones')).toEqual([{ liquidaciones: ['l1'], monto: 640_000_000, comisionCobrada: 41_306_850 }]);
    expect(await screen.findByText('Rendición registrada.')).toBeInTheDocument();
  });

  it('sin liquidaciones elegidas no deja registrar', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /rendiciones': respuesta(200, { ...estado, pendientes: [liquidacion] }),
    });
    montar('/panel/rendiciones', '/panel/rendiciones', <Rendiciones />);
    await userEvent.click(await screen.findByRole('checkbox', { name: /Rendir la liquidación/ }));
    expect(screen.getByRole('button', { name: 'Registrar rendición' })).toBeDisabled();
    expect(screen.getByText('Elegí al menos una liquidación.')).toBeInTheDocument();
  });

  it('sin nada pendiente lo dice y manda a liquidar en Caja', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /rendiciones': respuesta(200, { ...estado, pendientes: [] }),
    });
    montar('/panel/rendiciones', '/panel/rendiciones', <Rendiciones />);
    expect(await screen.findByText(/No hay liquidaciones sin rendir/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Liquidaciones sin rendir' })).getByRole('link', { name: 'Caja' })).toHaveAttribute('href', '/panel/caja');
    expect(screen.queryByLabelText('Monto rendido')).not.toBeInTheDocument();
  });
});

describe('Comprobante de turno', () => {
  it('muestra el resumen como ticket y cada movimiento con su detalle', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /turnos/t1/comprobante': respuesta(200, {
        ...turno,
        cerradoEn: ahora,
        cantidadCargas: 1,
        cantidadRetiros: 1,
        ingresos: 1_030_000,
        cargasNetas: 1_000_000,
        impuesto: 24_390,
        comisionPlataforma: 29_268,
        comision: 45_000,
        premios: 985_000,
        retirosFichas: 1_000_000,
        resultado: 45_000,
        cajaAntes: 0,
        cajaAlCerrar: 45_000,
        saldoInformado: 50_000,
        ticketPlataforma: 1_000_000,
        extraccionesPlataforma: 1_010_000,
        pedidos: [
          { id: 11, tipo: 'carga', canal: 'web', monto: 1_000_000, montoPagado: 1_030_000, ganancia: 30_000, impuesto: 24_390, ejecutadoEn: ahora, jugador: 'ana' },
          { id: 12, tipo: 'retiro', canal: 'manual', monto: 985_000, montoPagado: 1_000_000, ganancia: 15_000, impuesto: 0, ejecutadoEn: ahora, jugador: 'nuevo' },
        ],
      }),
    });
    montar('/panel/turnos/t1/comprobante', '/panel/turnos/:id/comprobante', <ComprobanteTurno />);
    const ticket = await screen.findByRole('article', { name: 'Comprobante' });
    const renglon = (texto: string) => within(ticket).getByText(texto).nextSibling;
    // Los renglones de la planilla: Inicio + Ticket + Porcentaje = Saldo Cte; Saldo Cte − Dev. extracción = Saldo cierre.
    expect(renglon('INICIO:')).toHaveTextContent('$ 0');
    expect(renglon('TICKET (1):')).toHaveTextContent('$ 10.000');
    // Facturación con la plataforma: el jugador recibe los $ 10.000; Palpitos retiene $ 243,90 y paga el 3 % del neto.
    expect(renglon('retiene la plataforma')).toHaveTextContent('$ 243,90');
    expect(renglon('neto a facturar')).toHaveTextContent('$ 9.756,10');
    expect(renglon('comisión plataforma (antes de impuestos)')).toHaveTextContent('$ 292,68');
    expect(renglon('PORCENTAJE:')).toHaveTextContent('$ 300');
    expect(renglon('SALDO CTE:')).toHaveTextContent('$ 10.300');
    expect(renglon('EXTRACCIONES (1):')).toHaveTextContent('$ 10.000');
    expect(renglon('DEV. EXTRACCIÓN:')).toHaveTextContent('−$ 9.850');
    expect(renglon('SALDO CIERRE:')).toHaveTextContent('$ 450');
    expect(renglon('SOBRA:')).toHaveTextContent('$ 50');
    expect(renglon('RDO NETO:')).toHaveTextContent('$ 0');
    expect(renglon('TICKET PLATAFORMA:')).toHaveTextContent('$ 10.000');
    expect(renglon('EXTRACCIONES PLAT.:')).toHaveTextContent('$ 10.100');
    expect(renglon('MOVIMIENTOS:')).toHaveTextContent('2');
    // El detalle de cada movimiento va al lado, en una tabla; el ojito abre el pedido.
    const tabla = screen.getByRole('region', { name: 'Movimientos del turno (2)' });
    const fila = within(tabla).getByRole('button', { name: 'Ver detalle de Retiro #12' }).closest('tr')!;
    expect(within(fila).getByText('Retiro #12')).toBeInTheDocument();
    expect(within(fila).getByText('nuevo')).toBeInTheDocument();
    expect(within(fila).getByText('−$ 9.850')).toBeInTheDocument();
    expect(within(fila).getByText('−$ 10.000')).toBeInTheDocument();
    expect(within(fila).getByText('$ 150')).toBeInTheDocument();
  });
});


describe('Arqueo', () => {
  const arqueo: DatosArqueo = {
    desde: '2026-11-30T03:00:00.000Z',
    hasta: '2026-12-07T03:00:00.000Z',
    saldoInicial: 50_000_000,
    cierres: 30_000_000,
    sinTurno: 0,
    ajustes: -1_000_000,
    retirosDueno: -20_000_000,
    rendiciones: 0,
    impuestos: 0,
    comisiones: 0,
    cantidades: { cierres: 2, sinTurno: 0, ajustes: 1, retirosDueno: 1, rendiciones: 0, impuestos: 0, comisiones: 0 },
    esperado: 59_000_000,
    plataforma: { ticket: 110_556_200, extracciones: 89_400_000, rdoNeto: 21_156_200, ganancia: 3_316_686, ticketInformado: null, extraccionesInformadas: null },
    diferenciaTurnos: null,
    efectivo: { cobrado: 5_000_000, pagado: 2_000_000, neto: 3_000_000 },
    fondo: null,
    turnos: [],
    turnosAbiertos: [],
    movimientos: [],
    guardados: [],
  };
  afterEach(() => vi.useRealTimers());

  it('arranca en la semana pasada (lunes a domingo), calcula lo que tiene que haber y guarda lo contado', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T15:00:00-03:00')); // jueves
    const guardado = { ...arqueo, guardados: [{ id: 'a1', desde: arqueo.desde, hasta: arqueo.hasta, saldoInicial: 50_000_000, cierres: 30_000_000, sinTurno: 0, ajustes: -1_000_000, liquidaciones: -20_000_000, rendiciones: 0, impuestos: 0, esperado: 59_000_000, contado: 58_900_000, fondo: null, fondoContado: null, cuentas: [{ nombre: 'Banco', monto: 50_000_000 }, { nombre: 'Efectivo', monto: 8_900_000 }], diferencia: -100_000, nota: 'Falta un vuelto', creadoEn: new Date().toISOString(), creadoPor: 'Admin' }] };
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja/arqueo?desde=2026-11-30&hasta=2026-12-06': respuesta(200, arqueo),
      'GET /caja/arqueo?desde=2026-12-10&hasta=2026-12-10': respuesta(200, { ...arqueo, saldoInicial: 59_000_000, cierres: 0, ajustes: 0, liquidaciones: 0, esperado: 59_000_000 }),
      'POST /caja/arqueos': respuesta(201, guardado),
    });
    montar('/panel/arqueo', '/panel/arqueo', <Arqueo />);

    const cuenta = await screen.findByLabelText('Cuenta del período');
    expect(screen.getByRole('button', { name: 'Semana pasada' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(cuenta).getByText('Saldo al empezar').nextSibling).toHaveTextContent('$ 500.000');
    expect(within(cuenta).getByText('Cierres de turno (2 turnos)').nextSibling).toHaveTextContent('+$ 300.000');
    expect(within(cuenta).getByText('Retiros del dueño (1 retiro)').nextSibling).toHaveTextContent('−$ 200.000');
    expect(within(cuenta).getByText('Tiene que haber').nextSibling).toHaveTextContent('$ 590.000');
    expect(screen.getByText('RDO neto (Ticket − Extracciones)').nextSibling).toHaveTextContent('+$ 211.562');

    await userEvent.type(screen.getByLabelText('Monto en Banco'), '500.000');
    await userEvent.type(screen.getByLabelText('Monto en Efectivo'), '89.000');
    expect(screen.getByText(/Falta \$ 1.000/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Nota'), 'Falta un vuelto');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar arqueo' }));
    expect(await screen.findByText('Arqueo guardado.')).toBeInTheDocument();
    expect(api.enviado('POST /caja/arqueos')).toEqual([
      { desde: '2026-11-30', hasta: '2026-12-06', cuentas: [{ nombre: 'Banco', monto: 50_000_000 }, { nombre: 'Efectivo', monto: 8_900_000 }], nota: 'Falta un vuelto' },
    ]);

    // El guardado se ve con el ojito.
    await userEvent.click(screen.getByRole('button', { name: /Ver detalle de el arqueo/ }));
    const modal = screen.getByRole('dialog');
    expect(within(modal).getByText('Efectivo').nextSibling).toHaveTextContent('$ 89.000');
    expect(within(modal).getByText('Falta $ 1.000')).toBeInTheDocument();
    await userEvent.click(within(modal).getByRole('button', { name: /Cerrar/ }));

    // Un día suelto.
    await userEvent.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await screen.findByText(/jue 10\/12/)).toBeInTheDocument();
  });

  it('sin el permiso de arqueo se ve la cuenta pero no se guarda', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['caja.ver'])),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => Promise.resolve(url.includes('/caja/arqueo') ? respuesta(200, arqueo) : respuesta(200, yo(['caja.ver'])))),
    );
    montar('/panel/arqueo', '/panel/arqueo', <Arqueo />);
    expect(await screen.findByLabelText('Cuenta del período')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar arqueo' })).not.toBeInTheDocument();
    expect(screen.getByText(/hace falta el permiso/)).toBeInTheDocument();
  });

  it('suma rendiciones e impuestos y controla aparte el Mercado Pago de extracciones', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T15:00:00-03:00'));
    const conTodo: DatosArqueo = {
      ...arqueo,
      rendiciones: -15_000_000,
      impuestos: -300_000,
      cantidades: { ...arqueo.cantidades, rendiciones: 1, impuestos: 2 },
      esperado: 43_700_000,
      fondo: { monto: 600_000_000, sinDevolver: 5_000_000, tieneQueHaber: 595_000_000 },
    };
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja/arqueo?desde=2026-11-30&hasta=2026-12-06': respuesta(200, conTodo),
      'POST /caja/arqueos': respuesta(201, conTodo),
    });
    montar('/panel/arqueo', '/panel/arqueo', <Arqueo />);
    const cuenta = await screen.findByLabelText('Cuenta del período');
    expect(within(cuenta).getByText('Rendiciones a la plataforma (1 rendición)').nextSibling).toHaveTextContent('−$ 150.000');
    expect(within(cuenta).getByText('Impuestos del banco').nextSibling).toHaveTextContent('−$ 3.000');
    expect(screen.getByText(/No sumes acá el Mercado Pago/)).toBeInTheDocument();

    const fondo = screen.getByRole('group', { name: 'Mercado Pago de extracciones' });
    expect(within(fondo).getByText('Tiene que haber ahora').nextSibling).toHaveTextContent('$ 5.950.000');
    await userEvent.type(within(fondo).getByLabelText(/Hay en Mercado Pago/), '5.940.000');
    expect(within(fondo).getByText('Mercado Pago: falta $ 10.000.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Monto en Banco'), '437.000');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar arqueo' }));
    expect(await screen.findByText('Arqueo guardado.')).toBeInTheDocument();
    expect(api.enviado('POST /caja/arqueos')).toEqual([{ desde: '2026-11-30', hasta: '2026-12-06', cuentas: [{ nombre: 'Banco', monto: 43_700_000 }], fondoContado: 594_000_000 }]);
  });
});
