import type { Avatar as DatosAvatar } from '@carga24/shared';
import { useState } from 'react';
import { moderarAvatar } from '../../api/avatar';
import { useAccion } from '../../api/useAccion';
import { Avatar, Aviso, Boton, ModalConfirmacion } from '../../componentes';
import clases from './panel.module.css';

interface FotoPerfilProps {
  tipo: 'jugador' | 'staff';
  usuarioId: string;
  nombre: string;
  avatar: DatosAvatar;
  /** Tiene permiso para quitarla (moderación). */
  puedeQuitar: boolean;
  alQuitar: (avatar: DatosAvatar) => void;
}

/** En la ficha: la foto (o el ícono) y, si corresponde, quitar una foto inapropiada. */
export function FotoPerfil({ tipo, usuarioId, nombre, avatar, puedeQuitar, alQuitar }: FotoPerfilProps) {
  const [confirmar, setConfirmar] = useState(false);
  const quitar = useAccion(() => moderarAvatar[tipo](usuarioId));

  async function confirmarQuitar() {
    const resultado = await quitar.ejecutar();
    setConfirmar(false);
    if (resultado) alQuitar(resultado.valor);
  }

  return (
    <section className={clases.tarjeta} aria-labelledby="titulo-foto-perfil">
      <h2 id="titulo-foto-perfil">Foto de perfil</h2>
      <div className={clases.fotoPerfil}>
        <Avatar usuarioId={usuarioId} avatar={avatar} ambito="staff" tamano={72} etiqueta={avatar.foto ? `Foto de ${nombre}` : `Ícono de ${nombre}`} />
        <div>
          <p className={clases.explicacion}>{avatar.foto ? 'Subió una foto.' : 'No subió foto: se muestra un ícono.'}</p>
          {avatar.foto && puedeQuitar ? (
            <Boton variante="secundario" onClick={() => setConfirmar(true)}>
              Quitar foto
            </Boton>
          ) : null}
        </div>
      </div>
      {quitar.error ? <Aviso tipo="error">{quitar.error.message}</Aviso> : null}
      {confirmar ? (
        <ModalConfirmacion titulo={`Quitar la foto de ${nombre}`} textoConfirmar="Quitar foto" variante="peligro" cargando={quitar.cargando} alConfirmar={() => void confirmarQuitar()} alCerrar={() => setConfirmar(false)}>
          <p>Se borra la foto y vuelve a mostrarse un ícono. Puede subir otra cuando quiera. Queda registrado en la auditoría.</p>
        </ModalConfirmacion>
      ) : null}
    </section>
  );
}
