import { Download, MoreVertical, Share, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { esAppInstalada, esIOS, instalar, usePuedeInstalar } from '../../pwa';
import base from './landing.module.css';
import clases from './instalar.module.css';

/** Franja central de la landing: "Instalá la app", con el botón del navegador o los pasos a mano. */
export function InstalarApp() {
  const puede = usePuedeInstalar();
  const [pasos, setPasos] = useState(false);
  if (esAppInstalada()) return null;
  const ios = esIOS();

  async function alTocar() {
    // Si el navegador ofrece instalar, se abre su ventana; si no, mostramos cómo hacerlo.
    if (puede && (await instalar())) return;
    setPasos(true);
  }

  return (
    <section className={clases.franja} aria-labelledby="titulo-instalar">
      <div className={`${base.contenedor} ${clases.contenido}`}>
        <span className={clases.icono} aria-hidden="true">
          <Smartphone size={34} />
        </span>
        <h2 id="titulo-instalar" className={`${base.tituloSeccion} ${clases.titulo}`}>
          Llevá Carga24 <span className={base.oro}>en tu celular</span>
        </h2>
        <p className={base.bajada}>Instalala como una app: con su ícono, a pantalla completa y siempre actualizada. Sin tiendas y sin ocupar lugar.</p>
        <button type="button" className={`${base.botonOro} ${base.grande} ${clases.boton}`} onClick={() => void alTocar()}>
          <Download size={22} aria-hidden="true" />
          Instalar la app
        </button>
        {pasos ? (
          <ol className={clases.pasos} aria-live="polite">
            {ios ? (
              <>
                <li>
                  Abrí <strong>carga24.bet</strong> en Safari.
                </li>
                <li>
                  Tocá <Share size={16} aria-label="Compartir" /> <strong>Compartir</strong>.
                </li>
                <li>
                  Elegí <strong>Agregar a inicio</strong>.
                </li>
              </>
            ) : (
              <>
                <li>
                  Abrí <strong>carga24.bet</strong> en Chrome, desde el celular.
                </li>
                <li>
                  Tocá el menú <MoreVertical size={16} aria-label="Menú" />.
                </li>
                <li>
                  Elegí <strong>Instalar app</strong> (o <strong>Agregar a la pantalla principal</strong>).
                </li>
              </>
            )}
          </ol>
        ) : null}
      </div>
    </section>
  );
}
