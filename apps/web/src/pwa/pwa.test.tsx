import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navegador, notificarVersionNueva, olvidarVersionNueva } from '../pwa';
import { AvisoVersionNueva } from './AvisoVersionNueva';

let visibilidad: DocumentVisibilityState = 'visible';
function cambiarVisibilidad(estado: DocumentVisibilityState) {
  visibilidad = estado;
  document.dispatchEvent(new Event('visibilitychange'));
}

let irA: (ruta: string) => void = () => undefined;
function Navegar() {
  irA = useNavigate();
  return null;
}
function montar(ruta = '/inicio') {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <Navegar />
      <AvisoVersionNueva />
    </MemoryRouter>,
  );
}

describe('Versión nueva publicada', () => {
  let recargar: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibilidad });
    recargar = vi.spyOn(navegador, 'recargar').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    visibilidad = 'visible';
  });

  it('si la app no se está mirando, se recarga sola sin mostrar nada', () => {
    visibilidad = 'hidden';
    montar();
    act(() => notificarVersionNueva());
    expect(recargar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('si se está usando, bloquea con una pantalla que no se cierra hasta tocar Actualizar', async () => {
    montar();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => notificarVersionNueva());
    const dialogo = screen.getByRole('dialog', { name: 'Se publicó una versión nueva de Carga24' });
    expect(dialogo).toHaveTextContent('Actualizá para seguir');
    expect(recargar).not.toHaveBeenCalled();

    // Escape no la cierra.
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(recargar).toHaveBeenCalledTimes(1);
  });

  it('con la pantalla puesta, si se va a otra pestaña o app, se recarga sola', () => {
    // Sigue la pantalla de la prueba anterior (la versión nueva ya se notificó).
    montar();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => cambiarVisibilidad('hidden'));
    expect(recargar).toHaveBeenCalled();
  });

  describe('en las páginas públicas no se bloquea', () => {
    beforeEach(() => act(() => olvidarVersionNueva()));

    it('la landing se recarga sola enseguida', () => {
      montar('/');
      act(() => notificarVersionNueva());
      expect(recargar).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('en el ingreso no muestra nada y se recarga al pasar a otra página', () => {
      montar('/ingresar');
      act(() => notificarVersionNueva());
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(recargar).not.toHaveBeenCalled();
      act(() => irA('/inicio'));
      expect(recargar).toHaveBeenCalledTimes(1);
    });
  });
});
