import { RefreshCw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { actualizarAhora, useVersionNueva } from '../pwa';
import clases from './pwa.module.css';

/**
 * Pantalla que tapa todo cuando se publicó una versión nueva mientras la app estaba abierta: no se puede cerrar
 * ni seguir usando la versión vieja (el servidor ya es el nuevo). Es un <dialog> modal, así lo de atrás no se
 * puede tocar ni alcanzar con el teclado.
 */
export function AvisoVersionNueva() {
  const hay = useVersionNueva();
  const dialogo = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialogo.current;
    if (!hay || !d || d.open) return;
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }, [hay]);

  if (!hay) return null;
  return (
    <dialog
      ref={dialogo}
      className={clases.bloqueo}
      aria-labelledby="version-nueva-titulo"
      aria-describedby="version-nueva-texto"
      // Escape no lo cierra: hay que actualizar.
      onCancel={(e) => e.preventDefault()}
    >
      <RefreshCw size={32} aria-hidden="true" className={clases.bloqueoIcono} />
      <h2 id="version-nueva-titulo">Se publicó una versión nueva de Carga24</h2>
      <p id="version-nueva-texto">Actualizá para seguir. Si estabas cargando algo sin guardar, vas a tener que volver a escribirlo.</p>
      <button type="button" className={clases.boton} onClick={actualizarAhora} autoFocus>
        <RefreshCw size={16} aria-hidden="true" />
        Actualizar
      </button>
    </dialog>
  );
}
