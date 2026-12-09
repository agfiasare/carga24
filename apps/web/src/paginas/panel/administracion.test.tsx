import { TODOS_LOS_PERMISOS } from '@carga24/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fechaRelativa, type Configuracion as Config, type Resumen } from '../../api/administracion';
import { ProveedorSesionStaff } from '../../sesion/sesion';
import { apiFalsa, respuesta } from '../../test/apiFalsa';
import { Configuracion } from './Configuracion';
import { Reportes } from './Reportes';

const yo = (permisos: string[] = TODOS_LOS_PERMISOS) => ({ id: 'a', nombreUsuario: 'admin', nombreVisible: 'Admin', perfil: { id: 'p', nombre: 'Admin' }, permisos });
const hoy = fechaRelativa();

function montar(ruta: string, elemento: React.ReactNode) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorSesionStaff>
        <Routes>
          <Route path={ruta.split('?')[0]} element={elemento} />
        </Routes>
      </ProveedorSesionStaff>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const resumen: Resumen = {
  desde: hoy,
  hasta: hoy,
  totales: { pedidos: 7, cargas: { cantidad: 3, acreditado: 3_500_000, transferido: 3_675_000 }, retiros: { cantidad: 1, pagado: 800_000 }, ganancia: 175_000, descuentoCargas: 175_000, impuestosCargas: 175_000, diferenciaCargas: 0, impuestosExtracciones: 0, comisionRetiros: 0, comisionPlataformas: 2_500, impuestosComision: 259, comisionPlataformasNeta: 2_241, gananciaAgencia: 2_241, rechazados: 2, enCurso: 1 },
  porPlataforma: [{ id: 'p1', nombre: 'Palpitos', cargado: 1_000_000, extracciones: 900_000, retencion: 0, neto: 1_000_000, comision: 2_500, impuestos: 259, comisionNeta: 2_241 }],
  porMedio: [{ medio: 'efectivo', cargas: 0, transferido: 0, retiros: 0, ganancia: 0, pedidos: 0, rechazados: 0 }],
  porCanal: [{ canal: 'manual', cargas: 3_500_000, retiros: 800_000, ganancia: 175_000, pedidos: 4, rechazados: 2 }],
  porOperador: [{ id: 'l', nombre: 'Laura', pedidos: 4, acreditado: 3_500_000, pagado: 800_000, ganancia: 175_000, rechazados: 1 }],
  porJugador: [{ id: 'j1', telefono: null, jugador: 'ana', pedidos: 4, cargado: 3_500_000, retirado: 800_000, rechazados: 2 }],
  porDia: [{ fecha: hoy, pedidos: 4, cargas: 3_500_000, retiros: 800_000, ganancia: 175_000, rechazados: 2 }],
};

describe('Reportes', () => {
  it('muestra los totales y desgloses del período, y exporta con los filtros', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo()),
      [`GET /reportes/resumen?desde=${hoy}&hasta=${hoy}`]: respuesta(200, resumen),
      [`GET /reportes/pedidos?desde=${hoy}&hasta=${hoy}&pagina=1`]: respuesta(200, { total: 0, pagina: 1, porPagina: 50, pedidos: [] }),
      [`GET /reportes/pedidos?desde=${hoy}&hasta=${hoy}&estado=acreditado&pagina=1`]: respuesta(200, { total: 0, pagina: 1, porPagina: 50, pedidos: [] }),
      [`GET /reportes/pedidos?desde=${hoy}&hasta=${hoy}&operadorId=l&pagina=1`]: respuesta(200, {
        total: 1,
        pagina: 1,
        porPagina: 50,
        pedidos: [{ id: 31, tipo: 'carga', estado: 'rechazado', canal: 'manual', monto: 500_000, montoPagado: 525_000, ganancia: 0, creadoEn: new Date().toISOString(), jugador: 'ana', operador: 'Laura', referenciaMovimiento: null }],
      }),
    });
    montar('/panel/reportes', <Reportes />);
    expect(await screen.findByText('Ganancia de la agencia', { selector: 'span' })).toBeInTheDocument();
    // La ganancia es la comisión de la plataforma menos sus impuestos; el descuento a jugadores cubre impuestos.
    expect(screen.getByText('Ganancia de la agencia', { selector: 'span' }).nextSibling).toHaveTextContent('22,41');
    expect(screen.getByText('Comisión de plataformas', { selector: 'span' }).nextSibling).toHaveTextContent('25');
    expect(screen.getByText('Descuento a jugadores', { selector: 'span' }).nextSibling).toHaveTextContent('1.750');
    // Los desgloses están plegados; una fila abierta trae sus pedidos.
    await userEvent.click(screen.getByText('Por operador'));
    await userEvent.click(screen.getByRole('button', { name: /Laura/ }));
    expect(await screen.findByText('Carga #31')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Laura/ })).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByText('Por canal'));
    expect(screen.getByRole('button', { name: /WhatsApp/ })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'acreditado');
    expect(screen.getByRole('link', { name: /Exportar a Excel/ })).toHaveAttribute('href', `/api/v1/reportes/pedidos.xlsx?desde=${hoy}&hasta=${hoy}&estado=acreditado`);
    expect(api.llamadas.some((l) => l.clave.includes('estado=acreditado'))).toBe(true);
  });

  it('sin permiso de exportar no ofrece el botón', async () => {
    apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['reportes.ver'])),
      [`GET /reportes/resumen?desde=${hoy}&hasta=${hoy}`]: respuesta(200, resumen),
      [`GET /reportes/pedidos?desde=${hoy}&hasta=${hoy}&pagina=1`]: respuesta(200, { total: 0, pagina: 1, porPagina: 50, pedidos: [] }),
    });
    montar('/panel/reportes', <Reportes />);
    await screen.findByText('Ganancia de la agencia', { selector: 'span' });
    expect(screen.queryByRole('link', { name: /Exportar/ })).not.toBeInTheDocument();
  });
});

const config: Config = {
  comision: { modo: 'recargo', porcentajePb: 500 },
  montos: { cargaMinima: 100_000, cargaMaxima: 50_000_000, retiroMinimo: 200_000, retiroConAprobacionDesde: 10_000_000 },
  cuentasPendientesMaximas: 3,
  liquidacion: { impuestos: [] },
  horario: '',
  whatsapp: '',
  seguridad: { sesionesStaff: 1, inactividadStaff: 30, inactividadJugador: 0 },
  actualizadoEn: null,
};

describe('Configuración', () => {
  it('la comisión a jugadores puede ir por tramos de monto transferido', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['configuracion.editar'])),
      'GET /configuracion': respuesta(200, { ...config, comision: { modo: 'descuento', porcentajePb: 300, tramos: [] } }),
      'PUT /configuracion': (cuerpo) => respuesta(200, { ...config, ...(cuerpo as object), actualizadoEn: '2026-11-20T12:00:00Z' }),
    });
    montar('/panel/configuracion', <Configuracion />);
    await userEvent.click(await screen.findByRole('button', { name: 'Agregar tramo' }));
    await userEvent.type(screen.getByLabelText('Desde ($)'), '10.000');
    await userEvent.clear(screen.getByLabelText('%'));
    await userEvent.type(screen.getByLabelText('%'), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Agregar tramo' }));
    await userEvent.type(screen.getAllByLabelText('Desde ($)')[1]!, '10.000');
    expect(await screen.findAllByText(/Ya hay un tramo/)).toHaveLength(2);
    await userEvent.clear(screen.getAllByLabelText('Desde ($)')[1]!);
    await userEvent.type(screen.getAllByLabelText('Desde ($)')[1]!, '1.000');
    expect(screen.queryByText(/Ya hay un tramo/)).not.toBeInTheDocument();
    // $ 10.000 transferidos caen en el tramo de $ 1.000 (3 % por defecto en la fila nueva).
    expect(screen.getByText(/menos de \$\s1\.000: 3 % · desde \$\s1\.000: 3 % · desde \$\s10\.000: 2 %/)).toBeInTheDocument();
    expect(screen.getByText(/Ejemplo con/)).toHaveTextContent('(2 %)');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sí, cambiar' }));
    expect(await screen.findByText(/Configuración guardada/)).toBeInTheDocument();
    expect(api.enviado('PUT /configuracion')[0]).toMatchObject({
      comision: {
        modo: 'descuento',
        porcentajePb: 300,
        tramos: [
          { desde: 100_000, pb: 300 },
          { desde: 1_000_000, pb: 200 },
        ],
      },
    });
  });

  it('cada plataforma tiene sus impuestos y comisiones por etapa, en pestañas', async () => {
    const plataforma = {
      id: 'pl1',
      nombre: 'Palpitos',
      activa: true,
      impuestosCarga: [{ nombre: 'Impuesto 2,5 %', pb: 250 }],
      comisionRetiroPb: 0,
      retiroDiasSinCarga: 0,
      impuestosExtraccion: [],
      retencionPb: 0,
      retencionIncluida: true,
      comisionPb: 250,
      impuestosComision: [],
      _count: { pedidos: 3 },
    };
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['configuracion.editar', 'plataformas.gestionar'])),
      'GET /configuracion': respuesta(200, config),
      'GET /plataformas': respuesta(200, [plataforma]),
      'PATCH /plataformas/pl1': (cuerpo) => respuesta(200, { ...plataforma, ...(cuerpo as object) }),
    });
    montar('/panel/configuracion?seccion=plataformas', <Configuracion />);
    expect(await screen.findByText(/carga: Impuesto 2,5 % 2,5 %/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Impuestos y comisiones' }));
    const modal = screen.getByRole('dialog');
    // Carga: se agrega el 0,6 % y el ejemplo muestra lo que descuenta el banco.
    await userEvent.click(within(modal).getByRole('button', { name: 'Agregar impuesto' }));
    await userEvent.type(within(modal).getAllByRole('textbox', { name: 'Impuesto' })[1]!, 'Impuesto 0,6 %');
    const pct = within(modal).getAllByRole('textbox', { name: '%' })[1]!;
    await userEvent.clear(pct);
    await userEvent.type(pct, '0,6');
    expect(within(modal).getByText(/el banco descuenta/)).toHaveTextContent('$ 3.100');
    // Extracción: la comisión de retiro (antes estaba en Comisiones).
    await userEvent.click(within(modal).getByRole('tab', { name: 'Extracción' }));
    expect(within(modal).queryByText(/el banco descuenta/)).not.toBeInTheDocument();
    await userEvent.clear(within(modal).getByLabelText(/Comisión de retiro/));
    await userEvent.type(within(modal).getByLabelText(/Comisión de retiro/), '1,5');
    await userEvent.click(within(modal).getByRole('tab', { name: 'Rendición' }));
    expect(within(modal).getByLabelText(/Comisión que le paga/)).toHaveValue('2,5');
    await userEvent.click(within(modal).getByRole('button', { name: 'Guardar' }));
    expect(api.enviado('PATCH /plataformas/pl1')[0]).toMatchObject({
      impuestosCarga: [
        { nombre: 'Impuesto 2,5 %', pb: 250 },
        { nombre: 'Impuesto 0,6 %', pb: 60 },
      ],
      comisionRetiroPb: 150,
      impuestosExtraccion: [],
      comisionPb: 250,
    });
  });

  it('cambiar la comisión pide confirmación y guarda los valores en centavos y puntos básicos', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['configuracion.editar'])),
      'GET /configuracion': respuesta(200, config),
      'PUT /configuracion': (cuerpo) => respuesta(200, { ...config, ...(cuerpo as object), actualizadoEn: '2026-11-20T12:00:00Z' }),
    });
    montar('/panel/configuracion', <Configuracion />);
    const pct = await screen.findByLabelText('Porcentaje');
    await userEvent.clear(pct);
    await userEvent.type(pct, '7,5');
    expect(screen.getByText(/Ejemplo con/)).toHaveTextContent('transfiere $ 10.750');
    // Cada parte está en su submenú; lo escrito no se pierde al cambiar.
    await userEvent.click(screen.getByRole('button', { name: 'Montos y cuentas' }));
    expect(screen.queryByLabelText('Porcentaje')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Carga mínima'));
    await userEvent.type(screen.getByLabelText('Carga mínima'), '2.000');
    await userEvent.click(screen.getByRole('button', { name: 'Atención' }));
    await userEvent.type(screen.getByLabelText('Horario de atención'), 'De 9 a 22');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    const modal = screen.getByRole('dialog', { name: '¿Cambiás la comisión?' });
    expect(api.enviado('PUT /configuracion')).toHaveLength(0);
    await userEvent.click(within(modal).getByRole('button', { name: 'Sí, cambiar' }));
    expect(await screen.findByText(/Configuración guardada/)).toBeInTheDocument();
    expect(api.enviado('PUT /configuracion')[0]).toMatchObject({
      comision: { modo: 'recargo', porcentajePb: 750 },
      montos: { cargaMinima: 200_000, cargaMaxima: 50_000_000 },
      horario: 'De 9 a 22',
    });
  });

  it('en Seguridad elige las sesiones simultáneas del staff y el cierre por inactividad', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo(['configuracion.editar'])),
      'GET /configuracion': respuesta(200, config),
      'PUT /configuracion': (cuerpo) => respuesta(200, { ...config, ...(cuerpo as object), actualizadoEn: '2026-11-20T12:00:00Z' }),
    });
    montar('/panel/configuracion?seccion=seguridad', <Configuracion />);
    const selector = await screen.findByLabelText('Sesiones simultáneas por persona');
    expect(selector).toHaveValue('1');
    await userEvent.selectOptions(selector, '2');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(await screen.findByText(/Configuración guardada/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Staff'), '60');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    expect(api.enviado('PUT /configuracion')[1]).toMatchObject({ seguridad: { sesionesStaff: 2, inactividadStaff: 60, inactividadJugador: 0 } });
    expect(screen.getByLabelText('Jugadores')).toHaveDisplayValue('Sin límite');
  });

  it('no deja guardar un porcentaje inválido', async () => {
    apiFalsa({ 'GET /auth/staff/yo': respuesta(200, yo(['configuracion.editar'])), 'GET /configuracion': respuesta(200, config) });
    montar('/panel/configuracion', <Configuracion />);
    const pct = await screen.findByLabelText('Porcentaje');
    await userEvent.clear(pct);
    await userEvent.type(pct, '80');
    expect(screen.getByText('Entre 0 y 50')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  });
});
