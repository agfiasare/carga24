import { RefreshCw } from 'lucide-react';
import { actualizarAhora, useVersionNueva } from '../pwa';
import clases from './pwa.module.css';

/** Aviso fijo abajo cuando se publicó una versión nueva mientras la app estaba abierta. */
export function AvisoVersionNueva() {
  const hay = useVersionNueva();
  if (!hay) return null;
  return (
    <div className={clases.aviso} role="status">
      <span>Hay una versión nueva de Carga24.</span>
      <button type="button" className={clases.boton} onClick={actualizarAhora}>
        <RefreshCw size={16} aria-hidden="true" />
        Actualizar
      </button>
    </div>
  );
}
