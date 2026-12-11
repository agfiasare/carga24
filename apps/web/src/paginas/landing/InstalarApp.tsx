import { Download, MoreVertical, Share, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { esAppInstalada, esIOS, instalar, usePuedeInstalar } from '../../pwa';
import base from './landing.module.css';
import clases from './instalar.module.css';

/**
 * "Instalá la app" en la landing: una franja al final y, mientras no se llega a ella,
 * una barra flotante abajo que acompaña el scroll y desaparece cuando aparece la franja.
 */
export function InstalarApp() {
  const puede = usePuedeInstalar();
  const [pasos, setPasos] = useState(false);
  const [barraVisible, setBarraVisible] = useState(true);
  const franja = useRef<HTMLElement>(null);
  const instalada = esAppInstalada();

  useEffect(() => {
    const elemento = franja.current;
    if (!elemento || typeof IntersectionObserver === 'undefined') return;
    const observador = new IntersectionObserver(([entrada]) => {
      // Se oculta cuando la franja está a la vista o ya quedó arriba (se pasó de largo).
      if (entrada) setBarraVisible(!entrada.isIntersecting && entrada.boundingClientRect.top > 0);
    });
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [instalada]);

  if (instalada) return null;
  const ios = esIOS();

  async function alTocar() {
    // Si el navegador ofrece instalar, se abre su ventana; si no, mostramos cómo hacerlo.
    if (puede && (await instalar())) return;
    setPasos(true);
    franja.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }

  return (
    <>
      {barraVisible ? (
        <div className={clases.barra} role="region" aria-label="Instalar la app">
          <span className={clases.iconoChico} aria-hidden="true">
            <Smartphone size={20} />
          </span>
          <span className={clases.textoBarra}>
            <strong>
              Llevá Carga24 <span className={base.oro}>en tu celular</span>
            </strong>
            <span className={clases.detalleBarra}>Instalala como una app, con su ícono y a pantalla completa.</span>
          </span>
          <button type="button" className={`${base.botonOro} ${clases.botonBarra}`} onClick={() => void alTocar()}>
            <Download size={18} aria-hidden="true" />
            Instalar la app
          </button>
        </div>
      ) : null}
      <section ref={franja} className={clases.franja} aria-labelledby="titulo-instalar">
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
    </>
  );
}
