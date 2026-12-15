import { AVATAR_ICONOS, type Avatar as DatosAvatar } from '@carga24/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AccionesAvatar } from '../../../api/avatar';
import { ErrorApi } from '../../../api/cliente';
import { Avatar } from '../../atomos/Avatar/Avatar';
import { EditorAvatar } from './EditorAvatar';

function Probar({ inicial, acciones }: { inicial: DatosAvatar; acciones: AccionesAvatar }) {
  const [avatar, setAvatar] = useState(inicial);
  return <EditorAvatar usuarioId="u1" avatar={avatar} ambito="jugador" acciones={acciones} alCambiar={setAvatar} />;
}

describe('Avatar', () => {
  it('con foto muestra la imagen (con la versión en la URL); si no carga, el ícono', () => {
    const { container } = render(<Avatar usuarioId="u1" avatar={{ icono: 'gato', foto: '99' }} ambito="jugador" etiqueta="Foto de Ana" />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/api/v1/yo/avatares/u1?v=99');
    fireEvent.error(img);
    expect(screen.getByRole('img', { name: 'Foto de Ana' }).querySelector('img')).toBeNull();
  });

  it('en el panel la pide por /avatares', () => {
    const { container } = render(<Avatar usuarioId="u1" avatar={{ icono: 'gato', foto: '5' }} ambito="staff" />);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/api/v1/avatares/u1?v=5');
  });
});

describe('EditorAvatar', () => {
  it('muestra la grilla de íconos y elegir uno lo guarda', async () => {
    const elegirIcono = vi.fn(async (icono: string) => ({ icono, foto: null }) as DatosAvatar);
    render(<Probar inicial={{ icono: 'gato', foto: null }} acciones={{ subirFoto: vi.fn(), quitarFoto: vi.fn(), elegirIcono }} />);
    expect(screen.getAllByRole('button', { pressed: false }).length + screen.getAllByRole('button', { pressed: true }).length).toBe(AVATAR_ICONOS.length);
    expect(screen.getByRole('button', { name: 'Gato' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /quitar foto/i })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Cohete' }));
    expect(elegirIcono).toHaveBeenCalledWith('cohete');
    expect(screen.getByRole('button', { name: 'Cohete' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sube una foto y la puede quitar', async () => {
    const subirFoto = vi.fn(async () => ({ icono: 'gato', foto: '1' }) as DatosAvatar);
    const quitarFoto = vi.fn(async () => ({ icono: 'gato', foto: null }) as DatosAvatar);
    render(<Probar inicial={{ icono: 'gato', foto: null }} acciones={{ subirFoto, quitarFoto, elegirIcono: vi.fn() }} />);

    await userEvent.upload(screen.getByLabelText('Elegir foto de perfil'), new File(['x'], 'yo.png', { type: 'image/png' }));
    expect(subirFoto).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /cambiar foto/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /quitar foto/i }));
    expect(quitarFoto).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /subir foto/i })).toBeInTheDocument();
  });

  it('rechaza archivos que no son fotos y muestra los errores de la API', async () => {
    const subirFoto = vi.fn(async (): Promise<DatosAvatar> => {
      throw new ErrorApi(400, 'La foto pesa más de 1 MB. Probá con otra');
    });
    render(<Probar inicial={{ icono: 'gato', foto: null }} acciones={{ subirFoto, quitarFoto: vi.fn(), elegirIcono: vi.fn() }} />);
    await userEvent.upload(screen.getByLabelText('Elegir foto de perfil'), new File(['x'], 'doc.pdf', { type: 'application/pdf' }), { applyAccept: false });
    expect(await screen.findByText('La foto tiene que ser JPG, PNG o WEBP.')).toBeInTheDocument();
    expect(subirFoto).not.toHaveBeenCalled();

    await userEvent.upload(screen.getByLabelText('Elegir foto de perfil'), new File(['x'], 'yo.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText('La foto pesa más de 1 MB. Probá con otra')).toBeInTheDocument();
  });
});
