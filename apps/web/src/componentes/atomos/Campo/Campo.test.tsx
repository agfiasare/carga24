import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Campo } from './Campo';

describe('Campo', () => {
  it('las contraseñas se pueden ver y volver a ocultar con el ojito', async () => {
    render(<Campo type="password" aria-label="Contraseña" defaultValue="secreta" />);
    const campo = screen.getByLabelText('Contraseña');
    expect(campo).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));
    expect(campo).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Ocultar contraseña' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar contraseña' }));
    expect(campo).toHaveAttribute('type', 'password');
  });

  it('los demás campos no tienen ojito', () => {
    render(<Campo aria-label="Usuario" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
