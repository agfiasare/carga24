import { useState } from 'react';
import { staff, type SesionStaff, type StaffPanel } from '../../api/gestion';
import { useAccion } from '../../api/useAccion';
import { useConsulta } from '../../api/useConsulta';
import { describirDispositivo } from '../../comun/dispositivo';
import { formatearFecha, formatearHora } from '../../comun/formato';
import { Aviso, Boton, Etiqueta, ModalConfirmacion } from '../../componentes';
import clases from './panel.module.css';

/**
 * Dónde tiene abierto el panel una persona del staff, con la opción de cerrar una sesión o todas.
 * Se vuelve a pedir cuando cambia la persona (al bloquearla o resetearle el acceso se cierran todas).
 */
export function SesionesStaff({ persona, esUnoMismo }: { persona: StaffPanel; esUnoMismo: boolean }) {
  const { datos, setDatos, error } = useConsulta(() => staff.sesiones(persona.id), [persona]);
  const [confirmar, setConfirmar] = useState<SesionStaff | 'todas' | null>(null);
  const nombre = persona.nombreVisible ?? persona.nombreUsuario ?? '';
  const cerrar = useAccion((cual: SesionStaff | 'todas') =>
    cual === 'todas' ? staff.cerrarSesiones(persona.id) : staff.cerrarSesion(persona.id, cual.id),
  );

  async function confirmarCierre(cual: SesionStaff | 'todas') {
    const resultado = await cerrar.ejecutar(cual);
    setConfirmar(null);
    if (resultado) setDatos(resultado.valor);
  }

  const sesiones = datos?.sesiones ?? [];

  return (
    <section className={clases.tarjeta} aria-labelledby="titulo-sesiones">
      <h2 id="titulo-sesiones">Sesiones abiertas</h2>
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {cerrar.error ? <Aviso tipo="error">{cerrar.error.message}</Aviso> : null}
      {datos ? (
        <p className={clases.explicacion}>
          {datos.maximo === 1
            ? 'Puede tener el panel abierto en un solo dispositivo: si ingresa en otro, se cierra el anterior.'
            : `Puede tener el panel abierto en hasta ${datos.maximo} dispositivos a la vez: si ingresa en uno más, se cierra el más viejo.`}{' '}
          Se cambia en Configuración → Seguridad.
        </p>
      ) : null}
      {datos && sesiones.length === 0 ? <p className={clases.explicacion}>No tiene sesiones abiertas.</p> : null}
      {sesiones.map((s) => (
        <div key={s.id} className={clases.accion}>
          <p>
            <strong>
              {describirDispositivo(s.dispositivo)} {s.actual ? <Etiqueta tono="ok">Esta sesión</Etiqueta> : null}{' '}
              {s.completa ? null : <Etiqueta>Sin verificar 2FA</Etiqueta>}
            </strong>
            IP {s.ip ?? 'desconocida'} · desde el {cuando(s.creadoEn)} · vence el {cuando(s.venceEn)}
          </p>
          {esUnoMismo ? null : (
            <Boton variante="secundario" onClick={() => setConfirmar(s)} aria-label={`Cerrar la sesión de ${describirDispositivo(s.dispositivo)}`}>
              Cerrar
            </Boton>
          )}
        </div>
      ))}
      {esUnoMismo ? (
        <p className={clases.explicacion}>Para cerrar tu sesión usá “Salir”.</p>
      ) : sesiones.length > 1 ? (
        <div className={clases.accion}>
          <p>
            <strong>Cerrar todas</strong>
            Tiene que volver a ingresar en cada dispositivo.
          </p>
          <Boton variante="peligro" onClick={() => setConfirmar('todas')}>
            Cerrar todas
          </Boton>
        </div>
      ) : null}
      {confirmar ? (
        <ModalConfirmacion
          titulo={confirmar === 'todas' ? `Cerrar todas las sesiones de ${nombre}` : `Cerrar la sesión de ${nombre}`}
          textoConfirmar={confirmar === 'todas' ? 'Cerrar todas' : 'Cerrar sesión'}
          variante="peligro"
          cargando={cerrar.cargando}
          alConfirmar={() => void confirmarCierre(confirmar)}
          alCerrar={() => setConfirmar(null)}
        >
          <p>
            {confirmar === 'todas'
              ? 'Se le cierra el panel en todos los dispositivos y ve el aviso “Un administrador cerró tu sesión.”'
              : `Se le cierra el panel en ${describirDispositivo(confirmar.dispositivo)} y ve el aviso “Un administrador cerró tu sesión.”`}
          </p>
        </ModalConfirmacion>
      ) : null}
    </section>
  );
}

const cuando = (iso: string) => `${formatearFecha(iso)} a las ${formatearHora(iso)}`;
