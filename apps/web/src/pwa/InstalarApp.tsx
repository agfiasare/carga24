import { Download, Share, X } from 'lucide-react';
import { useState } from 'react';
import { esAppInstalada, esIOS, instalar, usePuedeInstalar } from '../pwa';
import clases from './pwa.module.css';

const CLAVE = 'carga24.instalar.descartado';

function leerDescartado(): boolean {
  try {
    return localStorage.getItem(CLAVE) === 'si';
  } catch {
    return false;
  }
}

/** Invita a instalar la app: botón en Android/escritorio, instrucciones en iPhone. */
export function InstalarApp() {
  const puede = usePuedeInstalar();
  const [descartado, setDescartado] = useState(leerDescartado);
  if (descartado || esAppInstalada()) return null;
  const ios = esIOS();
  if (!puede && !ios) return null;

  function descartar() {
    setDescartado(true);
    try {
      localStorage.setItem(CLAVE, 'si');
    } catch {
      /* sin almacenamiento: vale solo para esta visita */
    }
  }

  return (
    <section className={clases.instalar} aria-label="Instalar la app">
      <img src="/iconos/icono-192.png" alt="" className={clases.icono} />
      <div className={clases.texto}>
        <strong>Instalá Carga24 en tu celular</strong>
        {puede ? (
          <span>Queda con su ícono, a pantalla completa, como una app.</span>
        ) : (
          <span>
            En iPhone: tocá <Share size={14} aria-label="Compartir" /> y después “Agregar a inicio”.
          </span>
        )}
      </div>
      {puede ? (
        <button type="button" className={clases.boton} onClick={() => void instalar()}>
          <Download size={16} aria-hidden="true" />
          Instalar
        </button>
      ) : null}
      <button type="button" className={clases.cerrar} onClick={descartar} aria-label="No mostrar más">
        <X size={16} aria-hidden="true" />
      </button>
    </section>
  );
}
