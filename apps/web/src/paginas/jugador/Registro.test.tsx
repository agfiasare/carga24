import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProveedorSesionJugador } from '../../sesion/sesion';
import { apiFalsa, respuesta } from '../../test/apiFalsa';
import { Registro } from './Registro';

function montar() {
  render(
    <MemoryRouter initialEntries={['/registro']}>
      <ProveedorSesionJugador>
        <Routes>
          <Route path="/registro" element={<Registro />} />
          <Route path="/inicio" element={<p>Pantalla de inicio</p>} />
        </Routes>
      </ProveedorSesionJugador>
    </MemoryRouter>,
  );
}

const jugador = { id: 'j1', nombreUsuario: 'juanp', telefono: '5491155550001', usuarioPlataforma: 'juan', debeCambiarContrasena: false };

describe('Registro', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('después de crear la cuenta pide, opcional, el usuario en cada plataforma', async () => {
    const api = apiFalsa({
      'GET /yo': respuesta(401, {}),
      'POST /auth/jugador/registro': respuesta(201, jugador),
      'GET /yo/plataformas': respuesta(200, [
        { plataformaId: 'p1', plataforma: 'Casino Uno', usuario: null },
        { plataformaId: 'p2', plataforma: 'Casino Dos', usuario: null },
      ]),
      'PUT /yo/plataformas': respuesta(200, []),
    });
    montar();
    await userEvent.type(await screen.findByLabelText(/Tu usuario en la plataforma/), 'juan');
    await userEvent.type(screen.getByLabelText(/Teléfono/), '11 5555 0001');
    await userEvent.type(screen.getByLabelText(/Nombre de usuario/), 'juanp');
    await userEvent.type(screen.getByLabelText(/Contraseña/), 'clave-de-juan');
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByRole('heading', { name: '¿Cuál es tu usuario en cada plataforma?' })).toBeInTheDocument();
    await userEvent.type(await screen.findByLabelText('Tu usuario en Casino Dos'), 'juan_dos');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    expect(await screen.findByText('Pantalla de inicio')).toBeInTheDocument();
    expect(api.enviado('PUT /yo/plataformas')).toEqual([
      {
        usuarios: [
          { plataformaId: 'p1', usuario: '' },
          { plataformaId: 'p2', usuario: 'juan_dos' },
        ],
      },
    ]);
  });
});
