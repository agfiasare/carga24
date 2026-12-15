import { RefreshCw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { actualizarAhora, useVersionNueva } from '../pwa';
import clases from './pwa.module.css';

/** Páginas sin sesión: no hay nada que perder, así que no se bloquean. */
const PUBLICAS = new Set(['/', '/ingresar', '/registro', '/panel/ingresar']);

/**
 * Pantalla que tapa todo cuando se publicó una versión nueva mientras la app estaba abierta: no se puede cerrar
 * ni seguir usando la versión vieja (el servidor ya es el nuevo). Es un <dialog> modal, así lo de atrás no se
 * puede tocar ni alcanzar con el teclado.
 *
 * En las páginas públicas no se muestra: la landing se recarga sola enseguida, y en el ingreso o el registro
 * (donde puede haber algo escrito) se recarga al pasar a otra página o al irse a otra pestaña.
 */
export function AvisoVersionNueva() {
  const hay = useVersionNueva();
  const { pathname } = useLocation();
  const publica = PUBLICAS.has(pathname);
  const dialogo = useRef<HTMLDialogElement>(null);
  const rutaAlAvisar = useRef<string | null>(null);

  useEffect(() => {
    if (!hay) return;
    rutaAlAvisar.current ??= pathname;
    if (pathname === '/' || pathname !== rutaAlAvisar.current) actualizarAhora();
  }, [hay, pathname]);

  useEffect(() => {
    const d = dialogo.current;
    if (!hay || publica || !d || d.open) return;
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }, [hay, publica]);

  if (!hay || publica) return null;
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
