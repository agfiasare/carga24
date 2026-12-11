import clases from './FranjaPrueba.module.css';

export interface FranjaPruebaProps {
  /** Entorno del build ("prueba" en el servidor de prueba; vacío en producción). */
  entorno?: string;
}

/**
 * Aviso fijo arriba de todo en el servidor de prueba, para no confundir una carga de prueba con una real.
 * No tapa clics (pointer-events: none) ni mueve el resto de la pantalla.
 */
export function FranjaPrueba({ entorno = __ENTORNO__ }: FranjaPruebaProps) {
  if (entorno !== 'prueba') return null;
  return (
    <div className={clases.franja} role="note" aria-label="Entorno de prueba: nada de lo que hagas acá es real">
      <span className={clases.etiqueta} aria-hidden="true">
        Entorno de prueba
      </span>
    </div>
  );
}
