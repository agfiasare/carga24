import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VigilanciaInactividad } from './inactividad';

const avanzar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('Cierre por inactividad', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('un minuto antes pregunta "¿Seguís ahí?"; "Sigo acá" vuelve a contar', async () => {
    const avisar = vi.fn().mockResolvedValue({ limiteMinutos: 2 });
    const verificar = vi.fn().mockResolvedValue({});
    render(<VigilanciaInactividad avisar={avisar} verificar={verificar} />);
    await avanzar(0);
    expect(avisar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await avanzar(61_000);
    expect(screen.getByRole('dialog', { name: '¿Seguís ahí?' })).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('se cierra en 59 segundos');

    fireEvent.click(screen.getByRole('button', { name: 'Sigo acá' }));
    await avanzar(0);
    expect(avisar).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('al vencer le pregunta a la API (que lleva al ingreso con el motivo)', async () => {
    const avisar = vi.fn().mockResolvedValue({ limiteMinutos: 2 });
    const verificar = vi.fn().mockRejectedValue(new Error('401'));
    render(<VigilanciaInactividad avisar={avisar} verificar={verificar} />);
    await avanzar(0);
    await avanzar(121_000);
    expect(verificar).toHaveBeenCalledTimes(1);
  });

  it('usar la pantalla avisa a la API como mucho una vez por minuto; sin límite no pregunta nada', async () => {
    const avisar = vi.fn().mockResolvedValue({ limiteMinutos: null });
    render(<VigilanciaInactividad avisar={avisar} verificar={vi.fn()} />);
    await avanzar(0);
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.pointerDown(window);
    expect(avisar).toHaveBeenCalledTimes(1);
    await avanzar(61_000);
    fireEvent.keyDown(window, { key: 'a' });
    await avanzar(0);
    expect(avisar).toHaveBeenCalledTimes(2);
    await avanzar(10 * 60_000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
