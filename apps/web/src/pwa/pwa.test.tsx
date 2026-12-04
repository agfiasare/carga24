import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { notificarVersionNueva } from '../pwa';
import { AvisoVersionNueva } from './AvisoVersionNueva';

describe('Aviso de versión nueva', () => {
  it('aparece cuando hay una versión nueva y al tocar Actualizar le pide al service worker que pase a ella', async () => {
    render(<AvisoVersionNueva />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    const trabajador = { postMessage: vi.fn() } as unknown as ServiceWorker;
    act(() => notificarVersionNueva(trabajador));
    expect(screen.getByRole('status')).toHaveTextContent('Hay una versión nueva de Carga24.');
    await userEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(trabajador.postMessage).toHaveBeenCalledWith('actualizar');
  });
});
