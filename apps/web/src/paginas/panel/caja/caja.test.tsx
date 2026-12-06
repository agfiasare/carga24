import { TODOS_LOS_PERMISOS } from '@carga24/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EstadoCaja, EstadoRendiciones, ResumenTurno } from '../../../api/caja';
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
    expect(screen.getByText('Queda 1 pedido tomado')).toBeInTheDocument();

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

const estadoCaja: EstadoCaja = {
  saldo: 95_000_000,
  ultimaLiquidacion: null,
  gananciaSemana: 81_240_000,
  turnosAbiertos: [],
  turnosSinLiquidar: [{ ...turno, cerradoEn: ahora }],
  movimientos: [{ id: 'm1', tipo: 'cierre_turno', monto: 135_000_000, saldoPosterior: 95_000_000, nota: null, creadoEn: ahora, creadoPor: 'Laura', pedidoId: null, turno: { id: 't1', usuario: 'Laura', abiertoEn: ahora, cerradoEn: ahora } }],
};

describe('Caja', () => {
  it('muestra el saldo, los turnos y los movimientos; liquida con el saldo propuesto', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /caja': respuesta(200, estadoCaja),
      'POST /caja/liquidaciones': respuesta(201, { ...estadoCaja, saldo: 0, turnosSinLiquidar: [] }),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    expect(await screen.findByText('Caja sin liquidar')).toBeInTheDocument();
    const sinLiquidar = screen.getByRole('region', { name: 'Turnos sin liquidar' });
    expect(within(sinLiquidar).getAllByText('+$ 1.350.000')).toHaveLength(2);
    expect(within(screen.getByRole('region', { name: 'Movimientos de la caja' })).getByText('Cierre de turno')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Registrar liquidación' }));
    const modal = screen.getByRole('dialog', { name: 'Registrar liquidación' });
    const monto = within(modal).getByLabelText('Monto que se liquida');
    expect(monto).toHaveValue('950.000');
    await userEvent.clear(monto);
    await userEvent.type(monto, '1.000.000');
    expect(within(modal).getByText('No puede ser más que el saldo de la caja')).toBeInTheDocument();
    await userEvent.clear(monto);
    await userEvent.type(monto, '950.000');
    await userEvent.type(within(modal).getByLabelText('Nota (opcional)'), 'A caja de ahorro');
    await userEvent.click(within(modal).getByRole('button', { name: 'Registrar liquidación' }));
    expect(api.enviado('POST /caja/liquidaciones')).toEqual([{ monto: 95_000_000, nota: 'A caja de ahorro' }]);
    expect(await screen.findByText('No hay turnos cerrados sin liquidar.')).toBeInTheDocument();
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
    expect(api.enviado('POST /caja/ajustes')).toEqual([{ monto: -500_000, nota: 'Pedido #1180 mal cargado' }]);
  });

  it('sin caja.liquidar no ofrece liquidar', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['caja.ver'])),
      'GET /caja': respuesta(200, estadoCaja),
    });
    montar('/panel/caja', '/panel/caja', <Caja />);
    expect(await screen.findByText('Caja sin liquidar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar liquidación' })).not.toBeInTheDocument();
  });
});

describe('Rendiciones', () => {
  const estado: EstadoRendiciones = {
    pendiente: { desde: ahora, hasta: ahora, cargasNetas: 1_842_000_000, premios: 1_193_000_000, comision: 56_970_000, cantidadPedidos: 210, arrastre: 0, correspondia: 649_000_000 },
    historial: [{ id: 'r1', desde: ahora, hasta: ahora, cargasNetas: 0, premios: 0, arrastre: 0, correspondia: 573_000_000, rendido: 570_000_000, nota: null, creadoEn: ahora, creadoPor: 'Admin' }],
  };

  it('propone lo que corresponde y muestra cuánto pasa a la siguiente', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      'GET /rendiciones': respuesta(200, estado),
      'POST /rendiciones': respuesta(201, estado),
    });
    montar('/panel/rendiciones', '/panel/rendiciones', <Rendiciones />);
    const pendiente = await screen.findByRole('region', { name: 'A rendir desde la última rendición' });
    expect(within(pendiente).getByText('A rendir').nextSibling).toHaveTextContent('$ 6.490.000');
    expect(within(screen.getByRole('region', { name: 'Historial' })).getByText('+$ 30.000 a la siguiente')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Monto rendido'), '6.400.000');
    await userEvent.click(screen.getByRole('button', { name: 'Registrar rendición' }));
    const modal = screen.getByRole('dialog', { name: 'Registrar rendición' });
    expect(within(modal).getByText('Pasa a la siguiente').nextSibling).toHaveTextContent('+$ 90.000');
    await userEvent.click(within(modal).getByRole('button', { name: 'Registrar' }));
    expect(api.enviado('POST /rendiciones')).toEqual([{ monto: 640_000_000 }]);
    expect(await screen.findByText('Rendición registrada.')).toBeInTheDocument();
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
    expect(renglon('acreditados')).toHaveTextContent('$ 9.756,10');
    expect(renglon('impuesto ley 27.346')).toHaveTextContent('$ 243,90');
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

