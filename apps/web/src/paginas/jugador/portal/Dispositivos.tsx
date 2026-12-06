import { useState } from 'react';
import { authJugador, type SesionPropia } from '../../../api/auth';
import { useAccion } from '../../../api/useAccion';
import { useConsulta } from '../../../api/useConsulta';
import { describirDispositivo } from '../../../comun/dispositivo';
import { formatearFecha, formatearHora } from '../../../comun/formato';
import { Aviso, Boton, Etiqueta, ModalConfirmacion } from '../../../componentes';
import { PaginaJugador } from './comun';
import clases from './portal.module.css';

/** Dónde está abierta la cuenta del jugador, con la opción de cerrar las que no reconozca. */
export function Dispositivos() {
  const { datos, setDatos, error } = useConsulta(authJugador.sesiones, []);
  const [confirmar, setConfirmar] = useState<SesionPropia | 'demas' | null>(null);
  const cerrar = useAccion((cual: SesionPropia | 'demas') => (cual === 'demas' ? authJugador.cerrarLasDemas() : authJugador.cerrarSesion(cual.id)));

  async function confirmarCierre(cual: SesionPropia | 'demas') {
    const resultado = await cerrar.ejecutar(cual);
    setConfirmar(null);
    if (resultado) setDatos(resultado.valor);
  }

  const sesiones = datos?.sesiones ?? [];
  const otras = sesiones.filter((s) => !s.actual).length;

  return (
    <PaginaJugador titulo="Dispositivos conectados">
      <p className={clases.secundario}>
        Dónde tenés abierta tu cuenta. Si ves uno que no reconocés, cerralo y cambiá tu contraseña.
      </p>
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {cerrar.error ? <Aviso tipo="error">{cerrar.error.message}</Aviso> : null}
      <div className={clases.lista}>
        {sesiones.map((s) => (
          <div key={s.id} className={clases.tarjeta}>
            <div className={clases.cuenta}>
              <span>
                <strong>{describirDispositivo(s.dispositivo)}</strong>
                <span className={clases.secundario}>
                  <br />
                  Desde el {formatearFecha(s.creadoEn)} a las {formatearHora(s.creadoEn)}
                  {s.ip ? ` · IP ${s.ip}` : ''}
                </span>
              </span>
              {s.actual ? <Etiqueta tono="ok">Este dispositivo</Etiqueta> : null}
            </div>
            {s.actual ? null : (
              <div className={clases.enlaces}>
                <button type="button" onClick={() => setConfirmar(s)} aria-label={`Cerrar la sesión en ${describirDispositivo(s.dispositivo)}`}>
                  Cerrar sesión
                </button>
              </div>
            )}
          </div>
        ))}
        {datos && otras === 0 ? <p className={clases.vacio}>Tu cuenta no está abierta en ningún otro dispositivo.</p> : null}
      </div>
      {otras > 1 ? (
        <Boton variante="peligro" anchoCompleto onClick={() => setConfirmar('demas')}>
          Cerrar las demás
        </Boton>
      ) : null}
      {confirmar ? (
        <ModalConfirmacion
          titulo={confirmar === 'demas' ? 'Cerrar las demás sesiones' : 'Cerrar sesión'}
          textoConfirmar={confirmar === 'demas' ? 'Cerrar las demás' : 'Cerrar sesión'}
          variante="peligro"
          cargando={cerrar.cargando}
          alConfirmar={() => void confirmarCierre(confirmar)}
          alCerrar={() => setConfirmar(null)}
        >
          <p>
            {confirmar === 'demas'
              ? 'Tu cuenta queda abierta solo en este dispositivo. En los otros vas a tener que volver a ingresar.'
              : `Tu cuenta se cierra en ${describirDispositivo(confirmar.dispositivo)}. Para usarla ahí, vas a tener que volver a ingresar.`}
          </p>
        </ModalConfirmacion>
      ) : null}
    </PaginaJugador>
  );
}
