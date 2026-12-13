import { calcularImpuestos, formatearPesos } from '@carga24/shared';
import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { caja, type EstadoCaja, type LiquidacionTurnos, type MovimientoCaja, type Turno } from '../../../api/caja';
import { useAccion } from '../../../api/useAccion';
import { useConsulta } from '../../../api/useConsulta';
import { formatearConSigno, formatearFecha, formatearHora, leerPesos } from '../../../comun/formato';
import { Aviso, Boton, CampoFormulario, Casilla, ModalConfirmacion, BotonVer, ColumnaVer } from '../../../componentes';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import panel from '../panel.module.css';
import reportes from '../reportes.module.css';
import clases from './caja.module.css';

const signo = (monto: number) => (monto > 0 ? clases.positivo : monto < 0 ? clases.negativo : undefined);
const momento = (iso: string) => `${formatearFecha(iso)} ${formatearHora(iso)}`;

const TIPOS: Record<MovimientoCaja['tipo'], string> = {
  cierre_turno: 'Cierre de turno',
  retiro_dueno: 'Retiro del dueño',
  ajuste: 'Ajuste',
  pedido_sin_turno: 'Sin turno',
  rendicion: 'Rendición a la plataforma',
  impuestos: 'Impuestos del banco',
  comision_plataforma: 'Comisión de la plataforma',
};

function detalleMovimiento(m: MovimientoCaja): string {
  if (m.tipo === 'cierre_turno' && m.turno) return `Turno de ${m.turno.usuario ?? '—'} (desde las ${formatearHora(m.turno.abiertoEn)})`;
  return m.nota ?? '—';
}

/**
 * Saldo de la caja, turnos sin liquidar, liquidaciones de turnos (con los cierres que agrupa cada una), retiros del
 * dueño y ajustes. Circuito: los operadores cierran su turno → se liquidan los turnos (no mueve plata) → se rinden
 * las liquidaciones a la plataforma (sale de la caja) → el dueño retira lo que queda.
 */
export function Caja() {
  const { tiene } = usePermisos();
  const { datos, setDatos, error } = useConsulta(caja.estado, []);
  const [modal, setModal] = useState<'liquidar' | 'retirar' | 'ajustar' | null>(null);
  const hayParaLiquidar = Boolean(datos && (datos.turnosSinLiquidar.length > 0 || datos.sinTurnoSinLiquidar.cantidad > 0));
  const terminar = (e: EstadoCaja) => {
    setDatos(e);
    setModal(null);
  };

  return (
    <PaginaPanel
      titulo="Caja"
      requiere={['caja.ver']}
      acciones={
        <>
          {tiene('caja.ajustar') ? (
            <Boton variante="secundario" onClick={() => setModal('ajustar')}>
              Ajuste manual
            </Boton>
          ) : null}
          {tiene('caja.liquidar') ? (
            <>
              <Boton variante="secundario" onClick={() => setModal('retirar')} disabled={!datos || datos.saldo <= 0}>
                Retiro del dueño
              </Boton>
              <Boton onClick={() => setModal('liquidar')} disabled={!hayParaLiquidar}>
                Liquidar turnos
              </Boton>
            </>
          ) : null}
        </>
      }
    >
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {datos ? (
        <>
          <div className={reportes.indicadores}>
            <div className={`${reportes.indicador} ${reportes.destacado}`}>
              <span className={reportes.indicadorTitulo}>Saldo de la caja</span>
              <span className={reportes.indicadorValor}>{formatearPesos(datos.saldo)}</span>
              <span className={reportes.indicadorDetalle}>
                {datos.turnosSinLiquidar.length} {datos.turnosSinLiquidar.length === 1 ? 'turno cerrado' : 'turnos cerrados'} sin liquidar
              </span>
            </div>
            <div className={reportes.indicador}>
              <span className={reportes.indicadorTitulo}>Turnos abiertos ahora</span>
              {datos.turnosAbiertos.length === 0 ? <span className={reportes.indicadorValor}>Ninguno</span> : null}
              {datos.turnosAbiertos.map((t) => (
                <span key={t.id}>
                  {t.usuario.nombre} · desde las {formatearHora(t.abiertoEn)} ·{' '}
                  <span className={signo(t.resultado)}>{formatearConSigno(t.resultado)}</span>{' '}
                  <BotonVer que={`el turno de ${t.usuario.nombre}`} a={`/panel/turnos/${t.id}`} />
                </span>
              ))}
            </div>
            <div className={reportes.indicador}>
              <span className={reportes.indicadorTitulo}>Comisión de la plataforma de la semana</span>
              <span className={`${reportes.indicadorValor} ${clases.positivo}`}>{formatearPesos(datos.comisionSemana.neta)}</span>
              <span className={reportes.indicadorDetalle}>
                Desde el lunes: {formatearPesos(datos.comisionSemana.bruta)} menos impuestos {formatearPesos(datos.comisionSemana.impuestos)}. Estimada: se cobra al rendir.
              </span>
            </div>
          </div>

          <section className={panel.tarjeta} aria-labelledby="titulo-sin-liquidar">
            <h2 id="titulo-sin-liquidar">Turnos sin liquidar</h2>
            <TablaTurnos turnos={datos.turnosSinLiquidar} />
            {datos.sinTurnoSinLiquidar.cantidad > 0 ? (
              <p className={panel.explicacion}>
                Además, {datos.sinTurnoSinLiquidar.cantidad} {datos.sinTurnoSinLiquidar.cantidad === 1 ? 'pedido operado' : 'pedidos operados'} sin turno (
                {formatearConSigno(datos.sinTurnoSinLiquidar.resultado)} en la caja): se pueden sumar a la liquidación.
              </p>
            ) : null}
          </section>

          <section className={panel.tarjeta} aria-labelledby="titulo-liquidaciones">
            <h2 id="titulo-liquidaciones">Liquidaciones</h2>
            <p className={panel.explicacion}>
              Cada liquidación agrupa cierres de turno; no mueve plata. Lo que se le rinde a la plataforma sale de las liquidaciones, en{' '}
              <Link to="/panel/rendiciones">Rendiciones</Link>.
            </p>
            <TablaLiquidaciones liquidaciones={datos.liquidaciones} />
          </section>

          <section className={panel.tarjeta} aria-labelledby="titulo-movimientos">
            <h2 id="titulo-movimientos">Movimientos de la caja</h2>
            <p className={panel.explicacion}>
              Los últimos 50. Para ver un período (un día, una semana) y controlarlo contra lo que hay en las cuentas, usá el <Link to="/panel/arqueo">Arqueo</Link>.
            </p>
            <TablaMovimientos movimientos={datos.movimientos} vacio="Todavía no hay movimientos." />
          </section>
        </>
      ) : null}

      {modal === 'liquidar' && datos ? <ModalLiquidarTurnos estado={datos} alCerrar={() => setModal(null)} alTerminar={terminar} /> : null}
      {modal === 'retirar' && datos ? <ModalRetiroDueno saldo={datos.saldo} impuestos={datos.impuestosRetiro ?? []} alCerrar={() => setModal(null)} alTerminar={terminar} /> : null}
      {modal === 'ajustar' && datos ? <ModalAjuste saldo={datos.saldo} alCerrar={() => setModal(null)} alTerminar={terminar} /> : null}
    </PaginaPanel>
  );
}

const periodo = (desde: string, hasta: string) => `${momento(desde)} a ${momento(hasta)}`;
const cuantos = (l: Pick<LiquidacionTurnos, 'cantidadTurnos' | 'cantidadSinTurno'>) =>
  [l.cantidadTurnos ? `${l.cantidadTurnos} ${l.cantidadTurnos === 1 ? 'turno' : 'turnos'}` : '', l.cantidadSinTurno ? `${l.cantidadSinTurno} sin turno` : ''].filter(Boolean).join(' + ');

/** Liquidaciones de turnos; el ojito despliega los cierres que agrupa cada una. */
export function TablaLiquidaciones({ liquidaciones }: { liquidaciones: LiquidacionTurnos[] }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  if (liquidaciones.length === 0) return <p className={panel.vacio}>Todavía no hay liquidaciones. Con "Liquidar turnos" se agrupan los turnos cerrados; cada liquidación muestra lo que hay que rendir y la comisión de la plataforma.</p>;
  return (
    <div className={panel.envoltorioTabla}>
      <table className={panel.tabla}>
        <thead>
          <tr>
            <th scope="col">Liquidada</th>
            <th scope="col">Qué incluye</th>
            <th scope="col" className={reportes.numero}>En la caja</th>
            <th scope="col" className={reportes.numero}>A rendir (fichas)</th>
            <th scope="col" className={reportes.numero} title="Comisión de la plataforma antes de impuestos: los impuestos se descuentan al rendir">
              Comisión
            </th>
            <th scope="col">Rendición</th>
            <ColumnaVer />
          </tr>
        </thead>
        <tbody>
          {liquidaciones.map((l) => {
            const esta = abierta === l.id;
            return (
              <Fragment key={l.id}>
                <tr className={esta ? panel.filaAbierta : undefined}>
                  <td>
                    {momento(l.creadoEn)}
                    <div className={clases.secundario}>{l.creadoPor ?? '—'}</div>
                  </td>
                  <td>
                    {cuantos(l)}
                    <div className={clases.secundario}>{periodo(l.desde, l.hasta)}</div>
                  </td>
                  <td className={`${reportes.numero} ${signo(l.resultado) ?? ''}`}>{formatearConSigno(l.resultado)}</td>
                  <td className={reportes.numero}>
                    <strong>{formatearPesos(l.aRendir)}</strong>
                  </td>
                  <td className={reportes.numero}>{formatearPesos(l.comisionPlataforma)}</td>
                  <td>{l.rendicion ? <>Rendida<div className={clases.secundario}>{momento(l.rendicion.creadoEn)}</div></> : <span className={`${clases.insignia} ${clases.liquidacion_pendiente}`}>Sin rendir</span>}</td>
                  <td>
                    <BotonVer que={`la liquidación del ${momento(l.creadoEn)}`} abierto={esta} onClick={() => setAbierta(esta ? null : l.id)} />
                  </td>
                </tr>
                {esta ? (
                  <tr className={panel.filaDetalle}>
                    <td colSpan={7}>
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

/** Los cierres que agrupa una liquidación, con lo que se rinde de cada uno. */
export function DetalleLiquidacion({ liquidacion: l }: { liquidacion: LiquidacionTurnos }) {
  const sinTurno = l.cantidadSinTurno;
  const deTurnos = (f: (t: LiquidacionTurnos['turnos'][number]) => number) => l.turnos.reduce((n, t) => n + f(t), 0);
  return (
    <div className={clases.detalleLiquidacion}>
      <p className={panel.tituloDetalle}>Cierres que incluye</p>
      <table className={panel.tabla} aria-label={`Cierres de la liquidación del ${momento(l.creadoEn)}`}>
        <thead>
          <tr>
            <th scope="col">Turno</th>
            <th scope="col">Quién</th>
            <th scope="col" className={reportes.numero}>En la caja</th>
            <th scope="col" className={reportes.numero}>Ticket</th>
            <th scope="col" className={reportes.numero}>Extracciones</th>
            <ColumnaVer />
          </tr>
        </thead>
        <tbody>
          {l.turnos.map((t) => (
            <tr key={t.id}>
              <td>
                {formatearFecha(t.abiertoEn)} · {formatearHora(t.abiertoEn)} a {t.cerradoEn ? formatearHora(t.cerradoEn) : '…'}
              </td>
              <td>{t.usuario ?? '—'}</td>
              <td className={`${reportes.numero} ${signo(t.resultado) ?? ''}`}>{formatearConSigno(t.resultado)}</td>
              <td className={reportes.numero}>{formatearPesos(t.cargasNetas)}</td>
              <td className={reportes.numero}>{formatearPesos(t.retirosFichas)}</td>
              <td>
                <BotonVer que={`el turno de ${t.usuario ?? '—'} del ${formatearFecha(t.abiertoEn)}`} a={`/panel/turnos/${t.id}`} />
              </td>
            </tr>
          ))}
          {sinTurno ? (
            <tr>
              <td colSpan={2}>
                {sinTurno} {sinTurno === 1 ? 'pedido operado' : 'pedidos operados'} sin turno
              </td>
              <td className={`${reportes.numero} ${signo(l.resultado - deTurnos((t) => t.resultado)) ?? ''}`}>{formatearConSigno(l.resultado - deTurnos((t) => t.resultado))}</td>
              <td className={reportes.numero}>{formatearPesos(l.cargasNetas - deTurnos((t) => t.cargasNetas))}</td>
              <td className={reportes.numero}>{formatearPesos(l.retirosFichas - deTurnos((t) => t.retirosFichas))}</td>
              <td />
            </tr>
          ) : null}
        </tbody>
      </table>
      <p className={panel.explicacion}>
        A rendir: ticket {formatearPesos(l.cargasNetas)} − extracciones {formatearPesos(l.retirosFichas)} = <strong>{formatearPesos(l.aRendir)}</strong>. Comisión de la
        plataforma por estas cargas: <strong>{formatearPesos(l.comisionPlataforma)}</strong> (antes de impuestos: los impuestos se descuentan al rendir).
        {l.nota ? ` Nota: ${l.nota}` : ''}
      </p>
    </div>
  );
}

/** Movimientos de la caja con el saldo después de cada uno; el ojito de un cierre despliega los pedidos del turno. */
export function TablaMovimientos({ movimientos, vacio }: { movimientos: MovimientoCaja[]; vacio: string }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  if (movimientos.length === 0) return <p className={panel.vacio}>{vacio}</p>;
  return (
    <div className={panel.envoltorioTabla}>
      <table className={panel.tabla}>
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            <th scope="col">Tipo</th>
            <th scope="col">Detalle</th>
            <th scope="col">Quién</th>
            <th scope="col" className={reportes.numero}>Monto</th>
            <th scope="col" className={reportes.numero}>Saldo</th>
            <ColumnaVer />
          </tr>
        </thead>
        <tbody>
          {movimientos.map((m) => {
            const esta = abierto === m.id;
            return (
            <Fragment key={m.id}>
            <tr className={esta ? panel.filaAbierta : undefined}>
              <td>{momento(m.creadoEn)}</td>
              <td>
                <span className={`${clases.insignia} ${clases[m.tipo] ?? ''}`}>{TIPOS[m.tipo]}</span>
              </td>
              <td>{detalleMovimiento(m)}</td>
              <td>{m.creadoPor ?? '—'}</td>
              <td className={`${reportes.numero} ${signo(m.monto) ?? ''}`}>{formatearConSigno(m.monto)}</td>
              <td className={reportes.numero}>
                <strong>{formatearPesos(m.saldoPosterior)}</strong>
              </td>
              <td>{m.tipo === 'cierre_turno' && m.turno ? <BotonVer que={detalleMovimiento(m)} abierto={esta} onClick={() => setAbierto(esta ? null : m.id)} /> : null}</td>
            </tr>
            {esta && m.turno ? (
              <tr className={panel.filaDetalle}>
                <td colSpan={7}>
                  <PedidosDelTurno turnoId={m.turno.id} />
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

/** Las cargas y retiros que se cerraron en un turno, con link al turno y a su comprobante. */
function PedidosDelTurno({ turnoId }: { turnoId: string }) {
  const { datos, error } = useConsulta(() => caja.comprobante(turnoId), [turnoId]);
  if (error) return <Aviso tipo="error">{error.message}</Aviso>;
  if (!datos) return <p className={panel.explicacion}>Cargando los pedidos del turno…</p>;
  return (
    <div className={clases.detalleLiquidacion}>
      <p className={panel.tituloDetalle}>
        Pedidos del turno ({datos.cantidadCargas} {datos.cantidadCargas === 1 ? 'carga' : 'cargas'}, {datos.cantidadRetiros} {datos.cantidadRetiros === 1 ? 'retiro' : 'retiros'})
      </p>
      {datos.pedidos.length === 0 ? (
        <p className={panel.explicacion}>No se acreditó ni pagó ningún pedido en este turno.</p>
      ) : (
        <table className={`${panel.tabla} ${clases.tablaAjustada}`} aria-label="Pedidos del turno">
          <thead>
            <tr>
              <th scope="col">Pedido</th>
              <th scope="col">Hora</th>
              <th scope="col">Jugador</th>
              <th scope="col">Medio</th>
              <th scope="col" className={reportes.numero}>Dinero</th>
              <th scope="col" className={reportes.numero}>Fichas</th>
              <th scope="col" className={reportes.numero}>Impuestos banco</th>
            </tr>
          </thead>
          <tbody>
            {datos.pedidos.map((p) => {
              const dinero = p.tipo === 'carga' ? (p.montoPagado ?? p.monto) : -p.monto;
              const fichas = p.tipo === 'carga' ? p.monto : -(p.montoPagado ?? p.monto);
              return (
                <tr key={p.id}>
                  <td>
                    {p.tipo === 'carga' ? 'Carga' : 'Retiro'} #{p.id}
                  </td>
                  <td>{formatearHora(p.ejecutadoEn)}</td>
                  <td>{p.jugador ?? '—'}</td>
                  <td>{p.medioPago === 'efectivo' ? 'Efectivo' : 'Transferencia'}</td>
                  <td className={`${reportes.numero} ${signo(dinero) ?? ''}`}>{formatearConSigno(dinero)}</td>
                  <td className={reportes.numero}>{formatearConSigno(fichas)}</td>
                  <td className={reportes.numero}>{p.impuestosOperacion ? formatearConSigno(-p.impuestosOperacion) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className={panel.explicacion}>
        <Link to={`/panel/turnos/${turnoId}`}>Ver el turno</Link> · <Link to={`/panel/turnos/${turnoId}/comprobante`}>Ver el comprobante</Link>
      </p>
    </div>
  );
}

export function TablaTurnos({ turnos, vacio = 'No hay turnos cerrados sin liquidar.' }: { turnos: Turno[]; vacio?: string }) {
  if (turnos.length === 0) return <p className={panel.vacio}>{vacio}</p>;
  const total = turnos.reduce((suma, t) => suma + t.resultado, 0);
  // Impuestos del banco de las transferencias: salen de la caja con cada turno.
  const impuestos = (t: Turno) => t.impuestosCargas + t.impuestosExtracciones;
  const conImpuestos = turnos.some((t) => impuestos(t) > 0);
  const totalImpuestos = turnos.reduce((suma, t) => suma + impuestos(t), 0);
  return (
    <div className={panel.envoltorioTabla}>
      <table className={panel.tabla}>
        <thead>
          <tr>
            <th scope="col">Turno</th>
            <th scope="col">Quién</th>
            <th scope="col" className={reportes.numero}>Ticket</th>
            <th scope="col" className={reportes.numero}>Ganancia</th>
            <th scope="col" className={reportes.numero}>Dev. extracción</th>
            <th scope="col" className={reportes.numero}>Resultado</th>
            {conImpuestos ? (
              <th scope="col" className={reportes.numero}>
                Impuestos banco
              </th>
            ) : null}
            <ColumnaVer />
          </tr>
        </thead>
        <tbody>
          {turnos.map((t) => (
            <tr key={t.id}>
              <td>
                {formatearFecha(t.abiertoEn)} · {formatearHora(t.abiertoEn)} a {t.cerradoEn ? formatearHora(t.cerradoEn) : '…'}
              </td>
              <td>{t.usuario.nombre}</td>
              <td className={reportes.numero}>{formatearPesos(t.cargasNetas)}</td>
              <td className={reportes.numero}>{formatearPesos(t.comision)}</td>
              <td className={reportes.numero}>{formatearPesos(t.premios)}</td>
              <td className={`${reportes.numero} ${signo(t.resultado) ?? ''}`}>
                <strong>{formatearConSigno(t.resultado)}</strong>
              </td>
              {conImpuestos ? <td className={reportes.numero}>{impuestos(t) ? formatearConSigno(-impuestos(t)) : '—'}</td> : null}
              <td>
                <BotonVer que={`el turno de ${t.usuario.nombre} del ${formatearFecha(t.abiertoEn)}`} a={`/panel/turnos/${t.id}`} />
              </td>
            </tr>
          ))}
          <tr className={panel.filaTotal}>
            <td colSpan={5}>
              <strong>Total</strong>
            </td>
            <td className={reportes.numero}>
              <strong>{formatearConSigno(total)}</strong>
            </td>
            {conImpuestos ? (
              <td className={reportes.numero}>
                <strong>{formatearConSigno(-totalImpuestos)}</strong>
              </td>
            ) : null}
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

interface ModalCajaProps {
  saldo: number;
  alCerrar: () => void;
  alTerminar: (estado: EstadoCaja) => void;
}

/** Elige qué turnos cerrados (y si entra lo operado sin turno) se liquidan. Por defecto, todo lo que falta. */
function ModalLiquidarTurnos({ estado, alCerrar, alTerminar }: { estado: EstadoCaja; alCerrar: () => void; alTerminar: (estado: EstadoCaja) => void }) {
  const [elegidos, setElegidos] = useState<string[]>(estado.turnosSinLiquidar.map((t) => t.id));
  const sinTurno = estado.sinTurnoSinLiquidar;
  const [conSinTurno, setConSinTurno] = useState(sinTurno.cantidad > 0);
  const [nota, setNota] = useState('');
  const liquidacion = useAccion(caja.liquidarTurnos);
  const turnos = estado.turnosSinLiquidar.filter((t) => elegidos.includes(t.id));
  const sumar = (f: (t: Turno) => number, extra: number) => turnos.reduce((n, t) => n + f(t), 0) + (conSinTurno ? extra : 0);
  const enCaja = sumar((t) => t.resultado - t.impuestosCargas - t.impuestosExtracciones, sinTurno.resultado);
  const aRendir = sumar((t) => t.cargasNetas - t.retirosFichas, sinTurno.cargasNetas - sinTurno.retirosFichas);
  const nada = turnos.length === 0 && !conSinTurno;

  async function confirmar() {
    const r = await liquidacion.ejecutar({ turnos: elegidos, incluirSinTurno: conSinTurno, ...(nota.trim() ? { nota: nota.trim() } : {}) });
    if (r) alTerminar(r.valor);
  }

  return (
    <ModalConfirmacion titulo="Liquidar turnos" textoConfirmar="Liquidar" cargando={liquidacion.cargando} confirmarDeshabilitado={nada} alCerrar={alCerrar} alConfirmar={() => void confirmar()}>
      <p className={panel.explicacion}>Agrupa los cierres que elijas para rendirlos después a la plataforma. No mueve plata de la caja.</p>
      <fieldset className={clases.eleccion}>
        <legend>Turnos cerrados</legend>
        {estado.turnosSinLiquidar.map((t) => (
          <Casilla
            key={t.id}
            etiqueta={`${t.usuario.nombre} · ${formatearFecha(t.abiertoEn)} ${formatearHora(t.abiertoEn)} a ${t.cerradoEn ? formatearHora(t.cerradoEn) : '…'}`}
            detalle={`En la caja ${formatearConSigno(t.resultado - t.impuestosCargas - t.impuestosExtracciones)} · a rendir ${formatearPesos(t.cargasNetas - t.retirosFichas)}`}
            checked={elegidos.includes(t.id)}
            onChange={(e) => setElegidos(e.target.checked ? [...elegidos, t.id] : elegidos.filter((x) => x !== t.id))}
          />
        ))}
        {estado.turnosSinLiquidar.length === 0 ? <p className={panel.vacio}>No hay turnos cerrados sin liquidar.</p> : null}
        {sinTurno.cantidad > 0 ? (
          <Casilla
            etiqueta={`Lo operado sin turno (${sinTurno.cantidad} ${sinTurno.cantidad === 1 ? 'pedido' : 'pedidos'})`}
            detalle={`En la caja ${formatearConSigno(sinTurno.resultado)} · a rendir ${formatearPesos(sinTurno.cargasNetas - sinTurno.retirosFichas)}`}
            checked={conSinTurno}
            onChange={(e) => setConSinTurno(e.target.checked)}
          />
        ) : null}
      </fieldset>
      <dl className={clases.recuadro}>
        <dt>Sumaron a la caja</dt>
        <dd>{formatearConSigno(enCaja)}</dd>
        <dt>A rendir a la plataforma (fichas)</dt>
        <dd>{formatearPesos(aRendir)}</dd>
      </dl>
      <CampoFormulario etiqueta="Nota (opcional)" placeholder="Ej.: turnos del lunes" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} />
      {liquidacion.error ? <Aviso tipo="error">{liquidacion.error.message}</Aviso> : null}
    </ModalConfirmacion>
  );
}

function ModalRetiroDueno({ saldo, impuestos, alCerrar, alTerminar }: ModalCajaProps & { impuestos: { nombre: string; pb: number }[] }) {
  // Con impuestos del retiro, lo propuesto es lo máximo que se puede sacar pagándolos.
  const tasa = impuestos.reduce((n, i) => n + i.pb, 0);
  const maximo = Math.floor((saldo * 10_000) / (10_000 + tasa));
  const [montoTexto, setMontoTexto] = useState(formatearPesos(maximo).replace(/\$\s?/, ''));
  const [nota, setNota] = useState('');
  const retiro = useAccion(caja.retirarDueno);
  const monto = leerPesos(montoTexto);
  const deImpuestos = monto ? calcularImpuestos(monto, impuestos).total : 0;
  const excede = monto !== null && monto + deImpuestos > saldo;

  async function confirmar() {
    if (!monto) return;
    const r = await retiro.ejecutar({ monto, ...(nota.trim() ? { nota: nota.trim() } : {}) });
    if (r) alTerminar(r.valor);
  }

  return (
    <ModalConfirmacion titulo="Retiro del dueño" textoConfirmar="Registrar retiro" cargando={retiro.cargando} confirmarDeshabilitado={!monto || excede} alCerrar={alCerrar} alConfirmar={() => void confirmar()}>
      <p className={panel.explicacion}>Lo que se lleva el dueño de la caja: la ganancia que queda después de rendir a la plataforma.</p>
      <dl className={clases.recuadro}>
        <dt>Saldo de la caja</dt>
        <dd>{formatearPesos(saldo)}</dd>
      </dl>
      <CampoFormulario
        etiqueta="Monto que se retira"
        ayuda="Propuesto: todo el saldo. Si retirás una parte, el resto queda en la caja."
        inputMode="decimal"
        value={montoTexto}
        onChange={(e) => setMontoTexto(e.target.value)}
        error={montoTexto && !monto ? 'Escribí un monto válido' : excede ? (deImpuestos ? 'Con los impuestos supera el saldo de la caja' : 'No puede ser más que el saldo de la caja') : retiro.error?.delCampo('monto')}
      />
      <CampoFormulario etiqueta="Nota (opcional)" placeholder="Ej.: a caja de ahorro, operación 90127" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} />
      {monto && !excede ? (
        <p className={panel.explicacion}>
          {deImpuestos ? (
            <>
              Impuestos del retiro ({impuestos.map((i) => i.nombre).join(', ')}): <strong>{formatearPesos(deImpuestos)}</strong>.{' '}
            </>
          ) : null}
          Queda en la caja: <strong>{formatearPesos(saldo - monto - deImpuestos)}</strong>
        </p>
      ) : null}
      {retiro.error && !retiro.error.delCampo('monto') ? <Aviso tipo="error">{retiro.error.message}</Aviso> : null}
    </ModalConfirmacion>
  );
}

function ModalAjuste({ saldo, alCerrar, alTerminar }: ModalCajaProps) {
  // Los impuestos del banco son un ajuste que siempre resta, con su propio renglón en el arqueo.
  const [sentido, setSentido] = useState<'suma' | 'resta' | 'impuestos'>('resta');
  const [montoTexto, setMontoTexto] = useState('');
  const [nota, setNota] = useState('');
  const ajuste = useAccion(caja.ajustar);
  const monto = leerPesos(montoTexto);
  const conSigno = monto ? (sentido === 'suma' ? monto : -monto) : 0;

  async function confirmar() {
    if (!monto) return;
    const r = await ajuste.ejecutar({ tipo: sentido === 'impuestos' ? 'impuestos' : 'ajuste', monto: conSigno, nota: nota.trim() });
    if (r) alTerminar(r.valor);
  }

  return (
    <ModalConfirmacion titulo="Ajuste manual" textoConfirmar="Registrar ajuste" cargando={ajuste.cargando} confirmarDeshabilitado={!monto || nota.trim().length < 3} alCerrar={alCerrar} alConfirmar={() => void confirmar()}>
      <p className={panel.explicacion}>Para corregir la caja: un error en un turno ya cerrado, un gasto, un aporte o los impuestos que cobra el banco. Queda en la auditoría.</p>
      <fieldset className={clases.segmentos} aria-label="Sentido">
        <Boton variante={sentido === 'resta' ? 'primario' : 'secundario'} aria-pressed={sentido === 'resta'} onClick={() => setSentido('resta')}>
          Resta
        </Boton>
        <Boton variante={sentido === 'suma' ? 'primario' : 'secundario'} aria-pressed={sentido === 'suma'} onClick={() => setSentido('suma')}>
          Suma
        </Boton>
        <Boton variante={sentido === 'impuestos' ? 'primario' : 'secundario'} aria-pressed={sentido === 'impuestos'} onClick={() => setSentido('impuestos')}>
          Impuestos del banco
        </Boton>
      </fieldset>
      <CampoFormulario etiqueta="Monto" inputMode="decimal" placeholder="0" value={montoTexto} onChange={(e) => setMontoTexto(e.target.value)} error={montoTexto && !monto ? 'Escribí un monto válido' : undefined} />
      <CampoFormulario etiqueta="Motivo" placeholder={sentido === 'impuestos' ? 'Ej.: impuesto a los débitos y créditos de la semana' : 'Ej.: pedido #1180 cargado con monto equivocado'} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} error={ajuste.error?.delCampo('nota')} />
      {monto ? (
        <p className={panel.explicacion}>
          La caja pasa de {formatearPesos(saldo)} a <strong>{formatearPesos(saldo + conSigno)}</strong>.
        </p>
      ) : null}
      {ajuste.error && !ajuste.error.delCampo('nota') ? <Aviso tipo="error">{ajuste.error.message}</Aviso> : null}
    </ModalConfirmacion>
  );
}
