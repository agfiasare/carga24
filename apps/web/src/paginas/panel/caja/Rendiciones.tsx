import { formatearPesos } from '@carga24/shared';
import { Fragment, useState } from 'react';
import { caja } from '../../../api/caja';
import { useAccion } from '../../../api/useAccion';
import { useConsulta } from '../../../api/useConsulta';
import { formatearConSigno, formatearFecha, formatearHora, leerPesos } from '../../../comun/formato';
import { Aviso, Boton, CampoFormulario, ModalConfirmacion } from '../../../componentes';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import panel from '../panel.module.css';
import reportes from '../reportes.module.css';
import clases from './caja.module.css';

const momento = (iso: string) => `${formatearFecha(iso)} ${formatearHora(iso)}`;
const FORMATO_CORTE = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });

/**
 * "lunes 07/12 23:59". Los cortes son martes y viernes 00:00 (exclusivo), así que se muestra el minuto anterior;
 * una rendición de antes de los cortes fijos tiene una hora cualquiera y se muestra tal cual.
 */
export function describirCorte(iso: string): string {
  const partesDe = (fecha: Date) => {
    const partes = FORMATO_CORTE.formatToParts(fecha);
    return (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? '';
  };
  const fecha = new Date(iso);
  const original = partesDe(fecha);
  const esCorte = original('hour') === '00' && original('minute') === '00' && fecha.getTime() % 60_000 === 0;
  const parte = esCorte ? partesDe(new Date(fecha.getTime() - 60_000)) : original;
  return `${parte('weekday')} ${parte('day')}/${parte('month')} ${parte('hour')}:${parte('minute')}`;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const ANTERIOR = (dia: number) => DIAS[(dia + 6) % 7]!;

/** "El martes se rinde hasta el lunes 23:59 y el viernes, hasta el jueves 23:59." según los días de corte. */
function textoCortes(dias: number[]): string {
  if (dias.length === 0) return 'Rendición libre: se rinde hasta el momento en que se registra.';
  const partes = dias.map((d, i) => `el ${DIAS[d]}${i === 0 ? ' se rinde' : ','} hasta el ${ANTERIOR(d)} 23:59`);
  const texto = partes.length === 1 ? partes[0]! : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
  return `${texto[0]!.toUpperCase()}${texto.slice(1)}.`;
}

/**
 * Lo que se le rinde a la plataforma: cargas netas − premios, con lo que quedó de la vez anterior.
 * Se rinde en los días de corte configurados (por defecto martes: hasta el lunes 23:59; viernes: hasta el jueves 23:59),
 * o libre, y sale de la caja porque se le transfiere desde el banco. Al rendir, la plataforma le paga a la agencia
 * su comisión: (neto − extracciones) × %, menos los impuestos que le descuenta. Esa comisión entra a la caja.
 */
export function Rendiciones() {
  const { tiene } = usePermisos();
  const { datos, setDatos, error } = useConsulta(caja.rendiciones, []);
  const [montoTexto, setMontoTexto] = useState('');
  const [nota, setNota] = useState('');
  const [comisionTexto, setComisionTexto] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [listo, setListo] = useState(false);
  const rendicion = useAccion(caja.rendir);
  const p = datos?.pendiente;
  // Por defecto se propone rendir exactamente lo que corresponde.
  const monto = montoTexto.trim() ? leerPesos(montoTexto.replace(/^-/, '')) : (p?.correspondia ?? null);
  const montoFinal = montoTexto.trim().startsWith('-') && monto !== null ? -monto : monto;
  // Por defecto, la comisión neta calculada (0 si dio negativa).
  const comisionCobrada = comisionTexto.trim() ? leerPesos(comisionTexto) : (p?.comisionACobrar ?? null);

  async function rendir() {
    if (montoFinal === null || comisionCobrada === null) return;
    const r = await rendicion.ejecutar({ monto: montoFinal, comisionCobrada, ...(nota.trim() ? { nota: nota.trim() } : {}) });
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
      {p && datos ? (
        <>
          <div className={panel.columnas}>
            <section className={panel.tarjeta} aria-labelledby="titulo-pendiente">
              <h2 id="titulo-pendiente">
                {!p.siguiente ? 'A rendir hasta ahora' : p.disponible ? `A rendir hasta el ${describirCorte(p.hasta)}` : `Próxima rendición: hasta el ${describirCorte(p.siguiente)}`}
              </h2>
              <p className={panel.explicacion}>
                {p.desde ? `Desde el ${describirCorte(p.desde)}` : 'Desde el inicio'} · {p.cantidadPedidos} {p.cantidadPedidos === 1 ? 'pedido' : 'pedidos'}. {textoCortes(p.diasCorte)}
              </p>
              {!p.disponible && p.siguiente ? (
                <Aviso tipo="info">
                  Ya está rendido hasta el {describirCorte(p.desde ?? p.hasta)}. Lo que se opere de acá al {describirCorte(p.siguiente)} se rinde en la próxima.
                  Abajo queda lo que pasa de la rendición anterior.
                </Aviso>
              ) : null}
              <dl className={clases.balance}>
                <dt>Cargas netas (fichas acreditadas)</dt>
                <dd>{formatearPesos(p.cargasNetas)}</dd>
                <dt>Premios pagados</dt>
                <dd className={p.premios > 0 ? clases.negativo : undefined}>{formatearConSigno(-p.premios)}</dd>
                {p.arrastre !== 0 ? (
                  <>
                    <dt>Diferencia de la rendición anterior</dt>
                    <dd>{formatearConSigno(p.arrastre)}</dd>
                  </>
                ) : null}
                <dt className={clases.total}>A rendir</dt>
                <dd className={clases.total}>{formatearPesos(p.correspondia)}</dd>
              </dl>
              <Aviso tipo="ok">El descuento a los jugadores ({formatearPesos(p.comision)}) no se rinde: queda en la agencia para pagar los impuestos sobre lo transferido.</Aviso>
              <h3 className={clases.subtitulo}>Comisión de la plataforma</h3>
              <dl className={clases.balance} aria-label="Comisión de la plataforma">
                {p.retencion > 0 ? (
                  <>
                    <dt>Retiene la plataforma</dt>
                    <dd className={clases.negativo}>{formatearConSigno(-p.retencion)}</dd>
                  </>
                ) : null}
                <dt>Sobre neto − extracciones</dt>
                <dd>{formatearPesos(p.netoFacturar - p.premios)}</dd>
                <dt>Comisión</dt>
                <dd>{formatearPesos(p.comisionPlataforma)}</dd>
                {p.impuestosComision.map((i) => (
                  <Fragment key={i.nombre}>
                    <dt>{i.nombre}</dt>
                    <dd className={i.monto > 0 ? clases.negativo : undefined}>{formatearConSigno(-i.monto)}</dd>
                  </Fragment>
                ))}
                <dt className={clases.total}>Ganancia de la agencia</dt>
                <dd className={`${clases.total} ${p.comisionNeta > 0 ? clases.positivo : p.comisionNeta < 0 ? clases.negativo : ''}`}>{formatearPesos(p.comisionNeta)}</dd>
              </dl>
              {p.diferenciaComision < 0 ? (
                <Aviso tipo="info">
                  Salió más de lo que entró: la comisión da {formatearPesos(p.diferenciaComision)}. La plataforma no se la cobra a la agencia; queda como diferencia.
                </Aviso>
              ) : null}
              <p className={panel.explicacion}>La plataforma la paga al rendir y entra a la caja. El porcentaje y los impuestos se configuran en Configuración → Plataformas → Facturación.</p>
            </section>

            {tiene('rendiciones.registrar') && p.disponible ? (
              <section className={panel.tarjeta} aria-labelledby="titulo-registrar">
                <h2 id="titulo-registrar">Registrar rendición</h2>
                <CampoFormulario
                  etiqueta="Monto rendido"
                  ayuda="Si rendís más o menos, la diferencia pasa a la rendición siguiente."
                  inputMode="decimal"
                  placeholder={formatearPesos(p.correspondia)}
                  value={montoTexto}
                  onChange={(e) => setMontoTexto(e.target.value)}
                  error={montoTexto.trim() && monto === null ? 'Escribí un monto válido' : rendicion.error?.delCampo('monto')}
                />
                <CampoFormulario
                  etiqueta="Comisión que pagó la plataforma"
                  ayuda="Lo que entró de comisión, después de sus impuestos."
                  inputMode="decimal"
                  placeholder={formatearPesos(p.comisionACobrar)}
                  value={comisionTexto}
                  onChange={(e) => setComisionTexto(e.target.value)}
                  error={comisionTexto.trim() && comisionCobrada === null ? 'Escribí un monto válido' : rendicion.error?.delCampo('comisionCobrada')}
                />
                <CampoFormulario etiqueta="Nota (opcional)" placeholder="Ej.: transferencia, operación 12345" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} />
                <p className={panel.explicacion}>Lo rendido sale de la caja (se le transfiere a la plataforma desde el banco) y la comisión entra.</p>
                <Boton onClick={() => setConfirmando(true)} disabled={montoFinal === null || comisionCobrada === null}>
                  Registrar rendición
                </Boton>
              </section>
            ) : null}
          </div>

          <section className={panel.tarjeta} aria-labelledby="titulo-historial">
            <h2 id="titulo-historial">Historial</h2>
            {datos.historial.length === 0 ? (
              <p className={panel.vacio}>Todavía no hay rendiciones.</p>
            ) : (
              <div className={panel.envoltorioTabla}>
                <table className={panel.tabla}>
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Hasta</th>
                      <th scope="col" className={reportes.numero}>Correspondía</th>
                      <th scope="col" className={reportes.numero}>Rendido</th>
                      <th scope="col" className={reportes.numero}>Diferencia</th>
                      <th scope="col" className={reportes.numero}>Comisión cobrada</th>
                      <th scope="col">Nota</th>
                      <th scope="col">Quién</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.historial.map((r) => {
                      const diferencia = r.correspondia - r.rendido;
                      return (
                        <tr key={r.id}>
                          <td>{momento(r.creadoEn)}</td>
                          <td>{describirCorte(r.hasta)}</td>
                          <td className={reportes.numero}>{formatearPesos(r.correspondia)}</td>
                          <td className={reportes.numero}>
                            <strong>{formatearPesos(r.rendido)}</strong>
                          </td>
                          <td className={reportes.numero}>{diferencia === 0 ? '—' : `${formatearConSigno(diferencia)} a la siguiente`}</td>
                          <td className={reportes.numero}>
                            {r.comisionCobrada ? formatearPesos(r.comisionCobrada) : r.comisionPlataforma < 0 ? `${formatearPesos(r.comisionPlataforma)} (diferencia)` : '—'}
                          </td>
                          <td>{r.nota ?? '—'}</td>
                          <td>{r.creadoPor ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {confirmando && p && montoFinal !== null && comisionCobrada !== null ? (
        <ModalConfirmacion titulo="Registrar rendición" textoConfirmar="Registrar" cargando={rendicion.cargando} alCerrar={() => setConfirmando(false)} alConfirmar={() => void rendir()}>
          <dl className={clases.recuadro}>
            <dt>Período</dt>
            <dd>Hasta el {describirCorte(p.hasta)}</dd>
            <dt>Correspondía</dt>
            <dd>{formatearPesos(p.correspondia)}</dd>
            <dt>Rendís (sale de la caja)</dt>
            <dd>{formatearPesos(montoFinal)}</dd>
            {p.correspondia !== montoFinal ? (
              <>
                <dt>Pasa a la siguiente</dt>
                <dd>{formatearConSigno(p.correspondia - montoFinal)}</dd>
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
