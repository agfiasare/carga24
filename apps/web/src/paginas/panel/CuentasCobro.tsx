import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { cuentasCobro, type CuentaCobro } from '../../api/cobro';
import { useAccion } from '../../api/useAccion';
import { useConsulta } from '../../api/useConsulta';
import { formatearFecha, formatearHora } from '../../comun/formato';
import { Aviso, Boton, CampoFormulario, Casilla, Etiqueta, Modal, ModalConfirmacion } from '../../componentes';
import { PaginaPanel } from './PaginaPanel';
import clases from './panel.module.css';

/**
 * Alias o CBU donde transfieren los jugadores. Puede haber varios, cada uno activo o no: por
 * ejemplo, el de Mercado Pago y uno de respaldo para cuando MP está en mantenimiento.
 */
export function CuentasCobro() {
  const { datos, error, recargar } = useConsulta(cuentasCobro.listar, []);
  const cambio = useAccion(cuentasCobro.editar);
  const baja = useAccion(cuentasCobro.eliminar);
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<CuentaCobro | null>(null);
  const [desactivar, setDesactivar] = useState<CuentaCobro | null>(null);
  const [borrar, setBorrar] = useState<CuentaCobro | null>(null);
  const activas = datos?.filter((c) => c.activa) ?? [];

  async function cambiarEstado(cuenta: CuentaCobro) {
    const resultado = await cambio.ejecutar(cuenta.id, { activa: !cuenta.activa });
    setDesactivar(null);
    if (resultado) recargar();
  }

  async function eliminar(cuenta: CuentaCobro) {
    const resultado = await baja.ejecutar(cuenta.id);
    setBorrar(null);
    if (resultado) recargar();
  }

  const fallo = error ?? cambio.error ?? baja.error;
  return (
    <PaginaPanel
      titulo="Cuentas de cobro"
      requiere={['cuentas_cobro.gestionar']}
      acciones={
        <Boton icono={<Plus size={18} aria-hidden="true" />} onClick={() => setCreando(true)}>
          Agregar cuenta
        </Boton>
      }
    >
      <p className={clases.explicacion}>
        Los alias o CBU donde transfieren los jugadores para cargar. El jugador ve solo los activos. Si Mercado Pago entra en mantenimiento,
        desactivá ese y activá el de respaldo; cuando vuelva, al revés.
      </p>
      {fallo ? <Aviso tipo="error">{fallo.message}</Aviso> : null}
      {datos && activas.length === 0 ? (
        <Aviso tipo="error">No hay ninguna cuenta activa: los jugadores no pueden pedir cargas desde la web hasta que actives una.</Aviso>
      ) : null}
      {datos && activas.length > 1 ? <Aviso tipo="info">Hay {activas.length} cuentas activas: el jugador las ve todas y puede transferir a cualquiera.</Aviso> : null}

      <section className={clases.tarjeta} aria-label="Cuentas">
        {datos?.length === 0 ? <p className={clases.vacio}>Todavía no hay cuentas de cobro. Agregá la primera.</p> : null}
        {datos?.map((cuenta) => (
          <div key={cuenta.id} className={clases.accion}>
            <p>
              <strong>{cuenta.alias}</strong>
              {[cuenta.titular, cuenta.banco].filter(Boolean).join(' · ') || 'Sin titular ni banco'}
              <small className={clases.secundario}>
                {' '}
                · cambió el {formatearFecha(cuenta.actualizadoEn)} a las {formatearHora(cuenta.actualizadoEn)}
              </small>
            </p>
            <span className={clases.filaBotones}>
              {cuenta.activa ? <Etiqueta tono="ok">Activa</Etiqueta> : <Etiqueta>Inactiva</Etiqueta>}
              <Boton
                variante={cuenta.activa ? 'secundario' : 'primario'}
                aria-label={`${cuenta.activa ? 'Desactivar' : 'Activar'} ${cuenta.alias}`}
                onClick={() => (cuenta.activa ? setDesactivar(cuenta) : void cambiarEstado(cuenta))}
                cargando={cambio.cargando && !desactivar}
              >
                {cuenta.activa ? 'Desactivar' : 'Activar'}
              </Boton>
              <Boton variante="fantasma" aria-label={`Editar ${cuenta.alias}`} onClick={() => setEditando(cuenta)}>
                Editar
              </Boton>
              {!cuenta.activa ? (
                <Boton variante="fantasma" aria-label={`Borrar ${cuenta.alias}`} onClick={() => setBorrar(cuenta)}>
                  Borrar
                </Boton>
              ) : null}
            </span>
          </div>
        ))}
      </section>

      {creando || editando ? (
        <FormularioCuenta
          cuenta={editando}
          alCerrar={() => {
            setCreando(false);
            setEditando(null);
          }}
          alGuardar={() => {
            setCreando(false);
            setEditando(null);
            recargar();
          }}
        />
      ) : null}
      {desactivar ? (
        <ModalConfirmacion
          titulo={`Desactivar ${desactivar.alias}`}
          textoConfirmar="Desactivar"
          variante="peligro"
          cargando={cambio.cargando}
          alConfirmar={() => void cambiarEstado(desactivar)}
          alCerrar={() => setDesactivar(null)}
        >
          <p>
            Los jugadores dejan de verla para transferir.
            {activas.length === 1 ? ' Es la única activa: hasta que actives otra, no van a poder pedir cargas desde la web.' : ''}
          </p>
        </ModalConfirmacion>
      ) : null}
      {borrar ? (
        <ModalConfirmacion titulo={`Borrar ${borrar.alias}`} textoConfirmar="Borrar" variante="peligro" cargando={baja.cargando} alConfirmar={() => void eliminar(borrar)} alCerrar={() => setBorrar(null)}>
          <p>Se borra de la lista. Queda registrado en la auditoría.</p>
        </ModalConfirmacion>
      ) : null}
    </PaginaPanel>
  );
}

function FormularioCuenta({ cuenta, alCerrar, alGuardar }: { cuenta: CuentaCobro | null; alCerrar: () => void; alGuardar: () => void }) {
  const [datos, setDatos] = useState({ alias: cuenta?.alias ?? '', titular: cuenta?.titular ?? '', banco: cuenta?.banco ?? '' });
  const [activa, setActiva] = useState(true);
  const alta = useAccion(cuentasCobro.crear);
  const cambio = useAccion(cuentasCobro.editar);
  const accion = cuenta ? cambio : alta;
  const cambiar = (campo: keyof typeof datos) => (e: { target: { value: string } }) => setDatos({ ...datos, [campo]: e.target.value });

  async function enviar(evento?: FormEvent) {
    evento?.preventDefault();
    const cuerpo = { alias: datos.alias.trim(), titular: datos.titular.trim() || null, banco: datos.banco.trim() || null };
    const resultado = cuenta ? await cambio.ejecutar(cuenta.id, cuerpo) : await alta.ejecutar({ ...cuerpo, activa });
    if (resultado) alGuardar();
  }

  const errorGeneral = accion.error && accion.error.errores.length === 0 ? accion.error.message : null;
  return (
    <Modal
      titulo={cuenta ? `Editar ${cuenta.alias}` : 'Nueva cuenta de cobro'}
      alCerrar={alCerrar}
      acciones={
        <>
          <Boton variante="secundario" onClick={alCerrar}>
            Cancelar
          </Boton>
          <Boton onClick={() => void enviar()} cargando={accion.cargando} disabled={datos.alias.trim().length < 3}>
            Guardar
          </Boton>
        </>
      }
    >
      <form className={clases.formulario} onSubmit={enviar} noValidate>
        {errorGeneral ? <Aviso tipo="error">{errorGeneral}</Aviso> : null}
        <CampoFormulario etiqueta="Alias, CBU o CVU" value={datos.alias} onChange={cambiar('alias')} autoCapitalize="none" error={accion.error?.delCampo('alias')} />
        <CampoFormulario etiqueta="Titular" value={datos.titular} onChange={cambiar('titular')} placeholder="Carga24 SRL" error={accion.error?.delCampo('titular')} />
        <CampoFormulario etiqueta="Banco o billetera" value={datos.banco} onChange={cambiar('banco')} placeholder="Mercado Pago" error={accion.error?.delCampo('banco')} />
        {!cuenta ? (
          <Casilla
            etiqueta="Activa desde ya"
            detalle="Si es de respaldo, dejala sin tildar y activala cuando haga falta."
            checked={activa}
            onChange={(e) => setActiva(e.target.checked)}
          />
        ) : null}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
