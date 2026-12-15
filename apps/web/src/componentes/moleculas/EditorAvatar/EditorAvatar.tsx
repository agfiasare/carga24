import { AVATAR_ICONOS, type Avatar as DatosAvatar, type IconoAvatar } from '@carga24/shared';
import { Camera, Check, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { AccionesAvatar } from '../../../api/avatar';
import { ErrorApi } from '../../../api/cliente';
import { prepararFotoPerfil } from '../../../comun/archivos';
import { Aviso } from '../../atomos/Aviso/Aviso';
import { Avatar, ICONOS_AVATAR, type AmbitoAvatar } from '../../atomos/Avatar/Avatar';
import { Boton } from '../../atomos/Boton/Boton';
import clases from './EditorAvatar.module.css';

export interface EditorAvatarProps {
  usuarioId: string;
  avatar: DatosAvatar;
  ambito: AmbitoAvatar;
  acciones: AccionesAvatar;
  /** Se llama con el avatar nuevo después de cada cambio (para actualizar la sesión). */
  alCambiar: (avatar: DatosAvatar) => void;
}

/** Foto de perfil: subir una (se recorta cuadrada), quitarla o elegir un ícono de la grilla. */
export function EditorAvatar({ usuarioId, avatar, ambito, acciones, alCambiar }: EditorAvatarProps) {
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState<'foto' | 'quitar' | IconoAvatar | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function hacer(cual: NonNullable<typeof ocupado>, accion: () => Promise<DatosAvatar>) {
    setOcupado(cual);
    setError(null);
    try {
      alCambiar(await accion());
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'Algo salió mal. Probá de nuevo.');
    } finally {
      setOcupado(null);
    }
  }

  function alElegirArchivo(archivo: File | undefined) {
    if (entrada.current) entrada.current.value = '';
    if (!archivo) return;
    void hacer('foto', async () => acciones.subirFoto(await prepararFotoPerfil(archivo)));
  }

  const elegido = avatar.foto ? null : avatar.icono;
  return (
    <div className={clases.editor}>
      <div className={clases.actual}>
        <Avatar usuarioId={usuarioId} avatar={avatar} ambito={ambito} tamano={88} etiqueta={avatar.foto ? 'Tu foto de perfil' : `Tu ícono: ${ICONOS_AVATAR[avatar.icono].nombre}`} />
        <div className={clases.botones}>
          <Boton type="button" variante="secundario" onClick={() => entrada.current?.click()} disabled={ocupado !== null}>
            <Camera size={18} aria-hidden="true" /> {ocupado === 'foto' ? 'Subiendo…' : avatar.foto ? 'Cambiar foto' : 'Subir foto'}
          </Boton>
          {avatar.foto ? (
            <Boton type="button" variante="fantasma" onClick={() => void hacer('quitar', acciones.quitarFoto)} disabled={ocupado !== null}>
              <Trash2 size={18} aria-hidden="true" /> {ocupado === 'quitar' ? 'Quitando…' : 'Quitar foto'}
            </Boton>
          ) : null}
          <input ref={entrada} type="file" accept="image/jpeg,image/png,image/webp" className={clases.oculto} aria-label="Elegir foto de perfil" onChange={(e) => alElegirArchivo(e.target.files?.[0])} tabIndex={-1} />
        </div>
      </div>
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      <fieldset className={clases.grilla}>
        <legend>O elegí un ícono{avatar.foto ? ' (reemplaza la foto)' : ''}</legend>
        {AVATAR_ICONOS.map((icono) => {
          const { Icono, nombre, color } = ICONOS_AVATAR[icono];
          const activo = elegido === icono;
          return (
            <button
              key={icono}
              type="button"
              className={`${clases.opcion} ${activo ? clases.activo : ''}`}
              aria-pressed={activo}
              aria-label={nombre}
              title={nombre}
              disabled={ocupado !== null}
              onClick={() => (activo ? undefined : void hacer(icono, () => acciones.elegirIcono(icono)))}
            >
              <span className={`${clases.circulo} ${clases[`color${color}`]}`}>
                <Icono size={22} aria-hidden="true" />
              </span>
              {activo ? (
                <span className={clases.tilde}>
                  <Check size={12} strokeWidth={3} aria-hidden="true" />
                </span>
              ) : null}
            </button>
          );
        })}
      </fieldset>
    </div>
  );
}
