import { avatarJugador } from '../../../api/avatar';
import { EditorAvatar } from '../../../componentes';
import { useSesionJugador } from '../../../sesion/sesion';
import { PaginaJugador } from './comun';
import clases from './portal.module.css';

/** Mi perfil: foto o ícono, y los datos de la cuenta. */
export function Perfil() {
  const { usuario, establecer } = useSesionJugador();
  if (!usuario) return null;
  return (
    <PaginaJugador titulo="Mi perfil" angosto>
      <section className={clases.tarjeta} aria-labelledby="titulo-foto">
        <h2 id="titulo-foto">Foto de perfil</h2>
        <p className={clases.secundario}>La ve el equipo de Carga24. Podés subir una foto o elegir un ícono.</p>
        <EditorAvatar usuarioId={usuario.id} avatar={usuario.avatar} ambito="jugador" acciones={avatarJugador} alCambiar={(avatar) => establecer({ ...usuario, avatar })} />
      </section>
      <section className={clases.tarjeta} aria-labelledby="titulo-datos">
        <h2 id="titulo-datos">Tus datos</h2>
        <dl className={clases.datos}>
          {usuario.nombreUsuario ? (
            <>
              <dt>Usuario</dt>
              <dd>{usuario.nombreUsuario}</dd>
            </>
          ) : null}
          {usuario.telefono ? (
            <>
              <dt>Teléfono</dt>
              <dd>{usuario.telefono}</dd>
            </>
          ) : null}
          {usuario.usuarioPlataforma ? (
            <>
              <dt>Usuario en la plataforma</dt>
              <dd>{usuario.usuarioPlataforma}</dd>
            </>
          ) : null}
        </dl>
      </section>
    </PaginaJugador>
  );
}
