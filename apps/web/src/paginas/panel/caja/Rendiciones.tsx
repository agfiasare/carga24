import { formatearPesos } from '@carga24/shared';
import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { caja, type LiquidacionTurnos, type Rendicion } from '../../../api/caja';
import { useAccion } from '../../../api/useAccion';
import { useConsulta } from '../../../api/useConsulta';
import { formatearConSigno, formatearFecha, formatearHora, leerPesos } from '../../../comun/formato';
import { Aviso, Boton, BotonVer, CampoFormulario, ColumnaVer, ModalConfirmacion } from '../../../componentes';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import panel from '../panel.module.css';
import reportes from '../reportes.module.css';
import { DetalleLiquidacion } from './Caja';
import clases from './caja.module.css';

const momento = (iso: string) => `${formatearFecha(iso)} ${formatearHora(iso)}`;
const periodo = (desde: string, hasta: string) => `${momento(desde)} a ${momento(hasta)}`;
const cuantos = (l: Pick<LiquidacionTurnos, 'cantidadTurnos' | 'cantidadSinTurno'>) =>
  [l.cantidadTurnos ? `${l.cantidadTurnos} ${l.cantidadTurnos === 1 ? 'turno' : 'turnos'}` : '', l.cantidadSinTurno ? `${l.cantidadSinTurno} sin turno` : ''].filter(Boolean).join(' + ');

/**
 * Lo que se le rinde a la plataforma: se eligen liquidaciones de turnos sin rendir (cualquier día) y se rinde
 * lo cargado menos lo que volvió por extracciones, con lo que quedó de la vez anterior. Sale de la caja porque
 * se le transfiere desde el banco. Al rendir, la plataforma le paga a la agencia su comisión por esas cargas
 * (neto × %, menos los impuestos que le descuenta), que entra a la caja.
 */
export function Rendiciones() {
  const { tiene } = usePermisos();
  const { datos, setDatos, error } = useConsulta(caja.rendiciones, []);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [montoTexto, setMontoTexto] = useState('');
  const [nota, setNota] = useState('');
  const [comisionTexto, setComisionTexto] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [listo, setListo] = useState(false);
  const rendicion = useAccion(caja.rendir);

  // Al cargar (y después de rendir) quedan elegidas todas las pendientes.
  useEffect(() => {
    if (datos) setElegidas(datos.pendientes.map((l) => l.id));
  }, [datos]);

  const pendientes = datos?.pendientes ?? [];
  const arrastre = datos?.arrastre ?? 0;
  const seleccion = pendientes.filter((l) => elegidas.includes(l.id));
  const sumar = (f: (l: LiquidacionTurnos) => number) => seleccion.reduce((n, l) => n + f(l), 0);
  const cargasNetas = sumar((l) => l.cargasNetas);
  const premios = sumar((l) => l.retirosFichas);
  const correspondia = cargasNetas - premios + arrastre;
  const comisionNeta = sumar((l) => l.comisionNeta);
  // Por defecto se propone rendir exactamente lo que corresponde y cobrar la comisión neta (0 si dio negativa).
  const monto = montoTexto.trim() ? leerPesos(montoTexto.replace(/^-/, '')) : correspondia;
  const montoFinal = montoTexto.trim().startsWith('-') && monto !== null ? -monto : monto;
  const comisionCobrada = comisionTexto.trim() ? leerPesos(comisionTexto) : Math.max(comisionNeta, 0);

  async function rendir() {
    if (montoFinal === null || comisionCobrada === null || seleccion.length === 0) return;
    const r = await rendicion.ejecutar({ liquidaciones: seleccion.map((l) => l.id), monto: montoFinal, comisionCobrada, ...(nota.trim() ? { nota: nota.trim() } : {}) });
    if (r) {
      setDatos(r.valor);
      setConfirmando(false);
      setMontoTexto('');
      setNota('');
      setComisionTexto('');
      setListo(true);
    }
  }

  return (
    <PaginaPanel titulo="Rendiciones" requiere={['caja.ver', 'rendiciones.registrar']}>
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {listo ? <Aviso tipo="ok">Rendición registrada.</Aviso> : null}
      {datos ? (
        <>
          <section className={panel.tarjeta} aria-labelledby="titulo-pendientes">
            <h2 id="titulo-pendientes">Liquidaciones sin rendir</h2>
            <p className={panel.explicacion}>
              Se rinde cuando quieras, eligiendo las liquidaciones. Los turnos se liquidan en <Link to="/panel/caja">Caja</Link>.
            </p>
            <TablaPendientes pendientes={pendientes} elegidas={elegidas} alElegir={tiene('rendiciones.registrar') ? setElegidas : undefined} />
          </section>

          {pendientes.length > 0 || arrastre !== 0 ? (
            <div className={panel.columnas}>
              <section className={panel.tarjeta} aria-labelledby="titulo-a-rendir">
                <h2 id="titulo-a-rendir">
                  A rendir: {seleccion.length} {seleccion.length === 1 ? 'liquidación' : 'liquidaciones'}
                </h2>
                <dl className={clases.balance}>
                  <dt>Ticket (fichas cargadas)</dt>
                  <dd>{formatearPesos(cargasNetas)}</dd>
                  <dt>Extracciones (fichas que volvieron)</dt>
                  <dd className={premios > 0 ? clases.negativo : undefined}>{formatearConSigno(-premios)}</dd>
                  {arrastre !== 0 ? (
                    <>
                      <dt>Diferencia de la rendición anterior</dt>
                      <dd>{formatearConSigno(arrastre)}</dd>
                    </>
                  ) : null}
                  <dt className={clases.total}>A rendir</dt>
                  <dd className={clases.total}>{formatearPesos(correspondia)}</dd>
                </dl>
                <h3 className={clases.subtitulo}>Comisión de la plataforma</h3>
                <dl className={clases.balance} aria-label="Comisión de la plataforma">
                  {sumar((l) => l.retencion) > 0 ? (
                    <>
                      <dt>Retiene la plataforma</dt>
                      <dd className={clases.negativo}>{formatearConSigno(-sumar((l) => l.retencion))}</dd>
                    </>
                  ) : null}
                  <dt>Comisión</dt>
                  <dd>{formatearPesos(sumar((l) => l.comisionPlataforma))}</dd>
                  <dt>Impuestos que le descuenta</dt>
                  <dd className={sumar((l) => l.impuestosComision) > 0 ? clases.negativo : undefined}>{formatearConSigno(-sumar((l) => l.impuestosComision))}</dd>
                  <dt className={clases.total}>Ganancia de la agencia</dt>
                  <dd className={`${clases.total} ${comisionNeta > 0 ? clases.positivo : comisionNeta < 0 ? clases.negativo : ''}`}>{formatearPesos(comisionNeta)}</dd>
                </dl>
                <p className={panel.explicacion}>La plataforma la paga al rendir y entra a la caja. El porcentaje y los impuestos se configuran en Configuración → Plataformas.</p>
              </section>

              {tiene('rendiciones.registrar') ? (
                <section className={panel.tarjeta} aria-labelledby="titulo-registrar">
                  <h2 id="titulo-registrar">Registrar rendición</h2>
                  <CampoFormulario
                    etiqueta="Monto rendido"
                    ayuda="Si rendís más o menos, la diferencia pasa a la rendición siguiente."
                    inputMode="decimal"
                    placeholder={formatearPesos(correspondia)}
                    value={montoTexto}
                    onChange={(e) => setMontoTexto(e.target.value)}
                    error={montoTexto.trim() && monto === null ? 'Escribí un monto válido' : rendicion.error?.delCampo('monto')}
                  />
                  <CampoFormulario
                    etiqueta="Comisión que pagó la plataforma"
                    ayuda="Lo que entró de comisión, después de sus impuestos."
                    inputMode="decimal"
                    placeholder={formatearPesos(Math.max(comisionNeta, 0))}
                    value={comisionTexto}
                    onChange={(e) => setComisionTexto(e.target.value)}
                    error={comisionTexto.trim() && comisionCobrada === null ? 'Escribí un monto válido' : rendicion.error?.delCampo('comisionCobrada')}
                  />
                  <CampoFormulario etiqueta="Nota (opcional)" placeholder="Ej.: transferencia, operación 12345" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} />
                  <p className={panel.explicacion}>Lo rendido sale de la caja (se le transfiere a la plataforma desde el banco) y la comisión entra.</p>
                  <Boton onClick={() => setConfirmando(true)} disabled={seleccion.length === 0 || montoFinal === null || comisionCobrada === null}>
                    Registrar rendición
                  </Boton>
                  {seleccion.length === 0 ? <p className={panel.explicacion}>Elegí al menos una liquidación.</p> : null}
                </section>
              ) : null}
            </div>
          ) : null}

          <section className={panel.tarjeta} aria-labelledby="titulo-historial">
            <h2 id="titulo-historial">Historial</h2>
            <Historial historial={datos.historial} />
          </section>
        </>
      ) : null}

      {confirmando && montoFinal !== null && comisionCobrada !== null ? (
        <ModalConfirmacion titulo="Registrar rendición" textoConfirmar="Registrar" cargando={rendicion.cargando} alCerrar={() => setConfirmando(false)} alConfirmar={() => void rendir()}>
          <dl className={clases.recuadro}>
            <dt>Liquidaciones</dt>
            <dd>{seleccion.length}</dd>
            <dt>Correspondía</dt>
            <dd>{formatearPesos(correspondia)}</dd>
            <dt>Rendís (sale de la caja)</dt>
            <dd>{formatearPesos(montoFinal)}</dd>
            {correspondia !== montoFinal ? (
              <>
                <dt>Pasa a la siguiente</dt>
                <dd>{formatearConSigno(correspondia - montoFinal)}</dd>
              </>
            ) : null}
            <dt>Comisión (entra a la caja)</dt>
            <dd>{formatearPesos(comisionCobrada)}</dd>
          </dl>
          {rendicion.error ? <Aviso tipo="error">{rendicion.error.message}</Aviso> : null}
        </ModalConfirmacion>
      ) : null}
    </PaginaPanel>
  );
}

/** Liquidaciones sin rendir con una casilla cada una; el ojito despliega sus cierres. */
function TablaPendientes({ pendientes, elegidas, alElegir }: { pendientes: LiquidacionTurnos[]; elegidas: string[]; alElegir?: (ids: string[]) => void }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  if (pendientes.length === 0) return <p className={panel.vacio}>No hay liquidaciones sin rendir. Liquidá los turnos en Caja y acá vas a ver lo que hay que rendir y la comisión de la plataforma.</p>;
  return (
    <div className={panel.envoltorioTabla}>
      <table className={panel.tabla}>
        <thead>
          <tr>
            {alElegir ? (
              <th scope="col">
                <span className="visualmente-oculto">Rendir</span>
              </th>
            ) : null}
            <th scope="col">Liquidada</th>
            <th scope="col">Qué incluye</th>
            <th scope="col" className={reportes.numero}>Ticket</th>
            <th scope="col" className={reportes.numero}>Extracciones</th>
            <th scope="col" className={reportes.numero}>A rendir</th>
            <th scope="col" className={reportes.numero} title="Comisión de la plataforma antes de impuestos: los impuestos se descuentan al rendir">
              Comisión
            </th>
            <ColumnaVer />
          </tr>
        </thead>
        <tbody>
          {pendientes.map((l) => {
            const esta = abierta === l.id;
            const columnas = alElegir ? 8 : 7;
            return (
              <Fragment key={l.id}>
                <tr className={[esta ? panel.filaAbierta : '', alElegir ? (elegidas.includes(l.id) ? panel.filaElegida : panel.filaApagada) : ''].filter(Boolean).join(' ') || undefined}>
                  {alElegir ? (
                    <td>
                      <input
                        type="checkbox"
                        className={clases.casillaFila}
                        aria-label={`Rendir la liquidación del ${momento(l.creadoEn)}`}
                        checked={elegidas.includes(l.id)}
                        onChange={(e) => alElegir(e.target.checked ? [...elegidas, l.id] : elegidas.filter((x) => x !== l.id))}
                      />
                    </td>
                  ) : null}
                  <td>
                    {momento(l.creadoEn)}
                    <div className={clases.secundario}>{l.creadoPor ?? '—'}</div>
                  </td>
                  <td>
                    {cuantos(l)}
                    <div className={clases.secundario}>{periodo(l.desde, l.hasta)}</div>
                  </td>
                  <td className={reportes.numero}>{formatearPesos(l.cargasNetas)}</td>
                  <td className={reportes.numero}>{formatearPesos(l.retirosFichas)}</td>
                  <td className={reportes.numero}>
                    <strong>{formatearPesos(l.aRendir)}</strong>
                  </td>
                  <td className={reportes.numero}>{formatearPesos(l.comisionPlataforma)}</td>
                  <td>
                    <BotonVer que={`la liquidación del ${momento(l.creadoEn)}`} abierto={esta} onClick={() => setAbierta(esta ? null : l.id)} />
                  </td>
                </tr>
                {esta ? (
                  <tr className={panel.filaDetalle}>
                    <td colSpan={columnas}>
                      <DetalleLiquidacion liquidacion={l} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Rendiciones hechas; el ojito despliega las liquidaciones que se rindieron en cada una. */
function Historial({ historial }: { historial: Rendicion[] }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  if (historial.length === 0) return <p className={panel.vacio}>Todavía no hay rendiciones.</p>;
  return (
    <div className={panel.envoltorioTabla}>
      <table className={panel.tabla}>
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            <th scope="col">Liquidaciones</th>
            <th scope="col" className={reportes.numero}>Correspondía</th>
            <th scope="col" className={reportes.numero}>Rendido</th>
            <th scope="col" className={reportes.numero}>Diferencia</th>
            <th scope="col" className={reportes.numero}>Comisión</th>
            <ColumnaVer />
          </tr>
        </thead>
        <tbody>
          {historial.map((r) => {
            const diferencia = r.correspondia - r.rendido;
            const esta = abierta === r.id;
            const liquidaciones = r.liquidaciones ?? [];
            return (
              <Fragment key={r.id}>
                <tr className={esta ? panel.filaAbierta : undefined}>
                  <td>
                    {momento(r.creadoEn)}
                    {r.creadoPor ? <div className={clases.secundario}>{r.creadoPor}</div> : null}
                  </td>
                  <td>
                    {liquidaciones.length ? `${liquidaciones.length}` : '—'}
                    <div className={clases.secundario}>{periodo(r.desde, r.hasta)}</div>
                  </td>
                  <td className={reportes.numero}>{formatearPesos(r.correspondia)}</td>
                  <td className={reportes.numero}>
                    <strong>{formatearPesos(r.rendido)}</strong>
                  </td>
                  <td className={reportes.numero}>{diferencia === 0 ? '—' : `${formatearConSigno(diferencia)} a la siguiente`}</td>
                  <td className={reportes.numero}>{r.comisionCobrada ? formatearPesos(r.comisionCobrada) : '—'}</td>
                  <td>{liquidaciones.length || r.nota || r.comisionPlataforma || r.comisionCobrada ? <BotonVer que={`la rendición del ${momento(r.creadoEn)}`} abierto={esta} onClick={() => setAbierta(esta ? null : r.id)} /> : null}</td>
                </tr>
                {esta ? (
                  <tr className={panel.filaDetalle}>
                    <td colSpan={7}>
                      {liquidaciones.length ? <p className={panel.tituloDetalle}>Liquidaciones que se rindieron</p> : null}
                      {liquidaciones.length ? (
                      <table className={panel.tabla} aria-label={`Liquidaciones de la rendición del ${momento(r.creadoEn)}`}>
                        <thead>
                          <tr>
                            <th scope="col">Liquidada</th>
                            <th scope="col">Qué incluye</th>
                            <th scope="col" className={reportes.numero}>Ticket</th>
                            <th scope="col" className={reportes.numero}>Extracciones</th>
                            <th scope="col" className={reportes.numero}>A rendir</th>
                          </tr>
                        </thead>
                        <tbody>
                          {liquidaciones.map((l) => (
                            <tr key={l.id}>
                              <td>{momento(l.creadoEn)}</td>
                              <td>
                                {cuantos(l)}
                                <div className={clases.secundario}>{periodo(l.desde, l.hasta)}</div>
                              </td>
                              <td className={reportes.numero}>{formatearPesos(l.cargasNetas)}</td>
                              <td className={reportes.numero}>{formatearPesos(l.retirosFichas)}</td>
                              <td className={reportes.numero}>{formatearPesos(l.aRendir)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      ) : null}
                      <GananciaRendicion rendicion={r} />
                      {r.nota ? <p className={`${clases.secundario} ${clases.notaRendicion}`}>Nota: {r.nota}</p> : null}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Comisión de la plataforma de una rendición: bruta, impuestos que descontó y lo que entró a la caja. */
function GananciaRendicion({ rendicion: r }: { rendicion: Rendicion }) {
  if (!r.comisionPlataforma && !r.comisionCobrada) return null;
  const calculada = r.comisionPlataforma - r.impuestosComision;
  const diferencia = r.comisionCobrada - calculada;
  return (
    <dl className={`${clases.balance} ${clases.gananciaRendicion}`} aria-label={`Ganancia de la rendición del ${momento(r.creadoEn)}`}>
      <dt>Comisión de la plataforma</dt>
      <dd>{formatearPesos(r.comisionPlataforma)}</dd>
      <dt>Impuestos que le descontó</dt>
      <dd className={r.impuestosComision ? clases.negativo : undefined}>{r.impuestosComision ? `−${formatearPesos(r.impuestosComision)}` : formatearPesos(0)}</dd>
      <dt className={clases.total}>Ganancia de la agencia (entró a la caja)</dt>
      <dd className={`${clases.total} ${r.comisionCobrada > 0 ? clases.positivo : ''}`}>{formatearPesos(r.comisionCobrada)}</dd>
      {diferencia !== 0 ? (
        <>
          <dt className={clases.secundario}>Diferencia con lo calculado ({formatearPesos(calculada)})</dt>
          <dd className={clases.secundario}>{formatearConSigno(diferencia)}</dd>
        </>
      ) : null}
    </dl>
  );
}
