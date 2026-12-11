import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProveedorSesionStaff } from '../../sesion/sesion';
import { apiFalsa, respuesta } from '../../test/apiFalsa';
import { CuentasCobro } from './CuentasCobro';

const yo = { id: 'sup', nombreUsuario: 'sofi', nombreVisible: 'Sofi', perfil: { id: 'p', nombre: 'Supervisor' }, permisos: ['cuentas_cobro.gestionar'] };
const mp = { id: 'cc1', alias: 'carga24.mp', titular: 'Carga24 SRL', banco: 'Mercado Pago', activa: true, actualizadoEn: '2026-12-07T12:00:00Z' };
const respaldo = { id: 'cc2', alias: 'carga24.nacion', titular: null, banco: 'Banco Nación', activa: false, actualizadoEn: '2026-12-07T12:00:00Z' };

function montar() {
  render(
    <MemoryRouter>
      <ProveedorSesionStaff>
        <CuentasCobro />
      </ProveedorSesionStaff>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('Cuentas de cobro', () => {
  it('desactiva el de Mercado Pago (con confirmación) y activa el de respaldo', async () => {
    let lista = [mp, respaldo];
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo),
      'GET /cuentas-cobro': () => respuesta(200, lista),
      'PATCH /cuentas-cobro/cc1': (cuerpo) => {
        lista = lista.map((c) => (c.id === 'cc1' ? { ...c, ...(cuerpo as object) } : c));
        return respuesta(200, lista[0]);
      },
      'PATCH /cuentas-cobro/cc2': (cuerpo) => {
        lista = lista.map((c) => (c.id === 'cc2' ? { ...c, ...(cuerpo as object) } : c));
        return respuesta(200, lista[1]);
      },
    });
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Desactivar carga24.mp' }));
    const dialogo = screen.getByRole('dialog', { name: 'Desactivar carga24.mp' });
    expect(dialogo).toHaveTextContent('Es la única activa');
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Desactivar' }));
    expect(await screen.findByText(/No hay ninguna cuenta activa/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Activar carga24.nacion' }));
    await vi.waitFor(() => expect(screen.queryByText(/No hay ninguna cuenta activa/)).not.toBeInTheDocument());
    expect(api.enviado('PATCH /cuentas-cobro/cc1')).toEqual([{ activa: false }]);
    expect(api.enviado('PATCH /cuentas-cobro/cc2')).toEqual([{ activa: true }]);
  });

  it('agrega un alias de respaldo sin activarlo', async () => {
    const api = apiFalsa({
      'GET /auth/staff/yo': respuesta(200, yo),
      'GET /cuentas-cobro': respuesta(200, [mp]),
      'POST /cuentas-cobro': (cuerpo) => respuesta(201, { ...respaldo, ...(cuerpo as object) }),
    });
    montar();
    await userEvent.click(await screen.findByRole('button', { name: 'Agregar cuenta' }));
    const dialogo = screen.getByRole('dialog', { name: 'Nueva cuenta de cobro' });
    await userEvent.type(within(dialogo).getByLabelText('Alias, CBU o CVU'), 'carga24.nacion');
    await userEvent.type(within(dialogo).getByLabelText('Banco o billetera'), 'Banco Nación');
    await userEvent.click(within(dialogo).getByLabelText(/Activa desde ya/));
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => expect(api.enviado('POST /cuentas-cobro')).toEqual([{ alias: 'carga24.nacion', titular: null, banco: 'Banco Nación', activa: false }]));
  });
});
