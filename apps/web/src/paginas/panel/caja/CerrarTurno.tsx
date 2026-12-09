import { formatearPesos } from '@carga24/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { caja } from '../../../api/caja';
import { useAccion } from '../../../api/useAccion';
import { useConsulta } from '../../../api/useConsulta';
import { formatearConSigno, formatearDuracion, formatearFecha, formatearHora, leerPesos } from '../../../comun/formato';
import { Aviso, Boton, CampoFormulario, ModalConfirmacion } from '../../../componentes';
import { useSesionStaff } from '../../../sesion/sesion';
import { ControlPlataforma, cuentasDelTurno, MedioTurno, PlanillaTurno, textoSobraFalta } from './planilla';
import { useTurno } from './turno';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import panel from '../panel.module.css';
import clases from './caja.module.css';

const signo = (monto: number) => (monto > 0 ? clases.positivo : monto < 0 ? clases.negativo : undefined);

/** Revisar y cerrar un turno: congela el balance y lo suma a la caja. */
export function CerrarTurno() {
  const { id = '' } = useParams();
  const { usuario } = useSesionStaff();
  const { tiene } = usePermisos();
  const { datos: turno, setDatos, error } = useConsulta(() => caja.turno(id), [id]);
  const [saldoTexto, setSaldoTexto] = useState('');
  const [ticketTexto, setTicketTexto] = useState('');
  const [extraccionesTexto, setExtraccionesTexto] = useState('');
  const [nota, setNota] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [recienCerrado, setRecienCerrado] = useState(false);
  const cierre = useAccion(caja.cerrarTurno);
  const turnoActual = useTurno();

  const saldoInformado = saldoTexto.trim() ? leerPesos(saldoTexto) : null;
  const saldoInvalido = Boolean(saldoTexto.trim()) && saldoInformado === null;
  const ticketPlataforma = ticketTexto.trim() ? leerPesos(ticketTexto) : null;
  const extraccionesPlataforma = extraccionesTexto.trim() ? leerPesos(extraccionesTexto) : null;
  const ticketInvalido = Boolean(ticketTexto.trim()) && ticketPlataforma === null;
  // "0" es válido (un turno sin extracciones); leerPesos devuelve null para vacío o inválido.
  const extraccionesInvalidas = Boolean(extraccionesTexto.trim()) && extraccionesPlataforma === null && extraccionesTexto.trim() !== '0';
  const extraccionesValor = extraccionesTexto.trim() === '0' ? 0 : extraccionesPlataforma;
  const propio = turno?.usuario.id === usuario?.id;
  const puedeCerrar = Boolean(turno && !turno.cerradoEn && (propio || tiene('turnos.cerrar_ajenos')));
  const diferencia = turno && saldoInformado !== null ? saldoInformado - (turno.cajaAlCerrar ?? 0) : null;

  async function cerrar() {
    const resultado = await cierre.ejecutar(id, {
      ...(saldoInformado !== null ? { saldoInformado } : {}),
      ...(ticketPlataforma !== null ? { ticketPlataforma } : {}),
      ...(extraccionesValor !== null ? { extraccionesPlataforma: extraccionesValor } : {}),
      ...(nota.trim() ? { nota: nota.trim() } : {}),
    });
    if (resultado) {
      setDatos(resultado.valor);
      setConfirmando(false);
      setRecienCerrado(true);
      turnoActual?.recargar();
    }
  }

  const titulo = turno ? (turno.cerradoEn ? 'Turno cerrado' : 'Cerrar turno') : 'Turno';
  return (
    <PaginaPanel titulo={titulo} volver={<Link to={tiene('caja.ver') && !propio ? '/panel/caja' : '/panel/cola'}>← {tiene('caja.ver') && !propio ? 'Caja' : 'Cola'}</Link>}>
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {recienCerrado ? (
        <Aviso tipo="ok">
          Turno cerrado. <Link to="/panel/cola">Volver a la cola</Link>
        </Aviso>
      ) : null}
      {turno ? (
        <>
          <p className={panel.explicacion}>
            {turno.usuario.nombre} · {formatearFecha(turno.abiertoEn)} de {formatearHora(turno.abiertoEn)} a {turno.cerradoEn ? formatearHora(turno.cerradoEn) : 'ahora'} ({formatearDuracion(turno.abiertoEn, turno.cerradoEn ?? Date.now())})
            {turno.cerradoPor && turno.cerradoPor.id !== turno.usuario.id ? ` · lo cerró ${turno.cerradoPor.nombre}` : ''} ·{' '}
            <Link to={`/panel/turnos/${turno.id}/comprobante`}>Ver comprobante con el detalle de movimientos</Link>
          </p>
          <div className={panel.columnas}>
            <section className={panel.tarjeta} aria-labelledby="titulo-balance">
              <h2 id="titulo-balance">Planilla del turno</h2>
              <PlanillaTurno turno={turno} />
              <dl className={clases.recuadro}>
                <dt>Ganancia del turno</dt>
                <dd>{formatearPesos(turno.comision)}</dd>
                <dt>RDO neto (Ticket − Extracciones)</dt>
                <dd className={signo(cuentasDelTurno(turno).rdoNeto)}>{formatearConSigno(cuentasDelTurno(turno).rdoNeto)}</dd>
              </dl>
              <h3 className={clases.subtitulo}>Efectivo y transferencia</h3>
              <MedioTurno turno={turno} />
              <p className={panel.explicacion}>
                Inicio es la caja sin liquidar antes de este turno. El Saldo cierre queda para el turno siguiente; la liquidación la registra quien administra la caja. El
                RDO neto es el mismo cálculo que el ticket de la plataforma.
              </p>
            </section>

            <div className={panel.pila}>
              {turno.tomados.length > 0 ? (
                <section className={clases.pendientes} aria-labelledby="titulo-tomados">
                  <h2 id="titulo-tomados">
                    {turno.tomados.length === 1 ? 'Queda 1 pedido tomado' : `Quedan ${turno.tomados.length} pedidos tomados`}
                  </h2>
                  <ul>
                    {turno.tomados.map((p) => (
                      <li key={p.id}>
                        #{p.id} · {p.tipo === 'carga' ? 'Carga' : 'Retiro'} {formatearPesos(p.monto)}
                      </li>
                    ))}
                  </ul>
                  <p>Al cerrar se liberan y los termina el turno siguiente. Cuentan en el turno donde se acrediten o paguen.</p>
                </section>
              ) : null}

              {puedeCerrar ? (
                <section className={panel.tarjeta} aria-labelledby="titulo-control">
                  <h2 id="titulo-control">Control (opcional)</h2>
                  <CampoFormulario
                    etiqueta="Contado: lo que hay realmente"
                    ayuda="Si lo cargás, queda registrada la sobra o la falta contra el Saldo cierre."
                    inputMode="decimal"
                    placeholder={formatearPesos(turno.cajaAlCerrar ?? 0)}
                    value={saldoTexto}
                    onChange={(e) => setSaldoTexto(e.target.value)}
                    error={saldoInvalido ? 'Escribí un monto válido, por ejemplo 950.000' : undefined}
                  />
                  {diferencia !== null ? (
                    <Aviso tipo={diferencia === 0 ? 'ok' : 'error'}>
                      {textoSobraFalta(diferencia)}.{diferencia !== 0 ? ' Explicalo en la nota.' : ''}
                    </Aviso>
                  ) : null}
                  <h3 className={clases.subtitulo}>Ticket de la plataforma</h3>
                  <p className={panel.explicacion}>Copiá del ticket que da la plataforma al cerrar su caja las ventas de saldo y las extracciones: se comparan con las del turno.</p>
                  <div className={panel.dosCampos}>
                    <CampoFormulario
                      etiqueta="Ventas de saldo virtual"
                      inputMode="decimal"
                      placeholder={formatearPesos(turno.cargasNetas)}
                      value={ticketTexto}
                      onChange={(e) => setTicketTexto(e.target.value)}
                      error={ticketInvalido ? 'Monto inválido' : undefined}
                    />
                    <CampoFormulario
                      etiqueta="Extracciones"
                      inputMode="decimal"
                      placeholder={formatearPesos(turno.retirosFichas)}
                      value={extraccionesTexto}
                      onChange={(e) => setExtraccionesTexto(e.target.value)}
                      error={extraccionesInvalidas ? 'Monto inválido' : undefined}
                    />
                  </div>
                  {ticketPlataforma !== null || extraccionesValor !== null ? (
                    <ControlPlataforma turno={turno} ticket={ticketPlataforma} extracciones={extraccionesValor} />
                  ) : null}
                  <label className={panel.campoLibre}>
                    <span className={panel.etiquetaCampo}>Nota para el turno siguiente</span>
                    <textarea className={panel.areaTexto} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} />
                  </label>
                  <Boton onClick={() => setConfirmando(true)} disabled={saldoInvalido || ticketInvalido || extraccionesInvalidas}>
                    Cerrar turno
                  </Boton>
                </section>
              ) : turno.cerradoEn ? (
                <section className={panel.tarjeta} aria-labelledby="titulo-cierre">
                  <h2 id="titulo-cierre">Cierre</h2>
                  <dl className={panel.datos}>
                    <dt>Cerrado</dt>
                    <dd>
                      {formatearFecha(turno.cerradoEn)} {formatearHora(turno.cerradoEn)}
                    </dd>
                    {turno.saldoInformado !== null ? (
                      <>
                        <dt>Contado</dt>
                        <dd>
                          {formatearPesos(turno.saldoInformado)} ({textoSobraFalta(turno.saldoInformado - (turno.cajaAlCerrar ?? 0)).toLowerCase()})
                        </dd>
                      </>
                    ) : null}
                    {turno.nota ? (
                      <>
                        <dt>Nota</dt>
                        <dd>{turno.nota}</dd>
                      </>
                    ) : null}
                  </dl>
                  {turno.ticketPlataforma !== null || turno.extraccionesPlataforma !== null ? (
                    <ControlPlataforma turno={turno} ticket={turno.ticketPlataforma} extracciones={turno.extraccionesPlataforma} />
                  ) : (
                    <p className={panel.explicacion}>No se cargó el ticket de la plataforma.</p>
                  )}
                </section>
              ) : (
                <Aviso tipo="info">Este turno sigue abierto. Lo cierra {turno.usuario.nombre} o alguien con permiso para cerrar turnos ajenos.</Aviso>
              )}
            </div>
          </div>
        </>
      ) : null}

      {confirmando && turno ? (
        <ModalConfirmacion titulo="¿Cerrar el turno?" textoConfirmar="Cerrar turno" cargando={cierre.cargando} alCerrar={() => setConfirmando(false)} alConfirmar={() => void cerrar()}>
          <p>
            Saldo cierre: {formatearPesos(turno.cajaAlCerrar ?? 0)} (el turno suma {formatearConSigno(turno.resultado - turno.impuestosCargas - turno.impuestosExtracciones)} a la caja
            {turno.impuestosCargas + turno.impuestosExtracciones > 0 ? `, después de ${formatearPesos(turno.impuestosCargas + turno.impuestosExtracciones)} de impuestos del banco` : ''}).
            {diferencia !== null ? ` Contado: ${textoSobraFalta(diferencia).toLowerCase()}.` : ''}
            {turno.tomados.length === 1 ? ' Se libera el pedido tomado.' : turno.tomados.length > 1 ? ` Se liberan los ${turno.tomados.length} pedidos tomados.` : ''}
          </p>
          <p className={panel.explicacion}>Un turno cerrado no se modifica: si después aparece un error, se corrige con un ajuste en la caja.</p>
          {cierre.error ? <Aviso tipo="error">{cierre.error.message}</Aviso> : null}
        </ModalConfirmacion>
      ) : null}
    </PaginaPanel>
  );
}
