import { formatearPesos } from '@carga24/shared';
import { Plus, Printer, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fechaRelativa } from '../../../api/administracion';
import { caja, type Arqueo as DatosArqueo, type ArqueoGuardado } from '../../../api/caja';
import { useAccion } from '../../../api/useAccion';
import { useConsulta } from '../../../api/useConsulta';
import { formatearConSigno, formatearFecha, formatearHora, leerPesos } from '../../../comun/formato';
import { Aviso, Boton, BotonVer, Campo, CampoFormulario, ColumnaVer, Modal } from '../../../componentes';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import panel from '../panel.module.css';
import reportes from '../reportes.module.css';
import clases from './caja.module.css';
import { TablaMovimientos, TablaTurnos } from './Caja';
import { textoSobraFalta } from './planilla';

const signo = (monto: number) => (monto > 0 ? clases.positivo : monto < 0 ? clases.negativo : undefined);
const DIA = 24 * 3600_000;

/** Lunes (AAAA-MM-DD) de la semana de una fecha de Argentina. */
function lunesDe(fecha: string): string {
  const mediodia = new Date(`${fecha}T12:00:00-03:00`);
  const diaSemana = mediodia.getUTCDay(); // 0 = domingo
  return fechaRelativa(-((diaSemana + 6) % 7), mediodia);
}

/** Los períodos de un toque; la semana va de lunes a domingo. */
function periodos(hoy = fechaRelativa()) {
  const lunes = lunesDe(hoy);
  const lunesPasado = fechaRelativa(-7, new Date(`${lunes}T12:00:00-03:00`));
  const domingoPasado = fechaRelativa(-1, new Date(`${lunes}T12:00:00-03:00`));
  const ayer = fechaRelativa(-1, new Date(`${hoy}T12:00:00-03:00`));
  return [
    { clave: 'semana-pasada', texto: 'Semana pasada', desde: lunesPasado, hasta: domingoPasado },
    { clave: 'esta-semana', texto: 'Esta semana', desde: lunes, hasta: hoy },
    { clave: 'ayer', texto: 'Ayer', desde: ayer, hasta: ayer },
    { clave: 'hoy', texto: 'Hoy', desde: hoy, hasta: hoy },
  ];
}

/** "lun 01/12" para mostrar el período. */
const diaCorto = (fecha: string) => `${new Intl.DateTimeFormat('es-AR', { weekday: 'short', timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date(`${fecha}T12:00:00-03:00`))} ${formatearFecha(`${fecha}T12:00:00-03:00`).slice(0, 5)}`;
const textoPeriodo = (desde: string, hasta: string) => (desde === hasta ? diaCorto(desde) : `${diaCorto(desde)} al ${diaCorto(hasta)}`);
/** El último día de un arqueo guardado (su `hasta` es el 00:00 del día siguiente). */
const ultimoDia = (hastaIso: string) => fechaRelativa(0, new Date(new Date(hastaIso).getTime() - DIA / 2));

interface FilaCuenta {
  nombre: string;
  monto: string;
}

/**
 * Arqueo: lo que tendría que haber en la caja al final de un período (un día, una semana o las fechas que quieras)
 * contra lo que hay de verdad en las cuentas y en efectivo.
 */
export function Arqueo() {
  const { tiene } = usePermisos();
  const opciones = periodos();
  const [periodo, setPeriodo] = useState('semana-pasada');
  const [desde, setDesde] = useState(opciones[0]!.desde);
  const [hasta, setHasta] = useState(opciones[0]!.hasta);
  const valido = Boolean(desde && hasta && desde <= hasta);
  const { datos, setDatos, error } = useConsulta(() => (valido ? caja.arqueo(desde, hasta) : Promise.resolve(undefined)), [desde, hasta, valido]);
  const [viendo, setViendo] = useState<ArqueoGuardado | null>(null);

  function elegir(clave: string) {
    const p = opciones.find((o) => o.clave === clave)!;
    setPeriodo(clave);
    setDesde(p.desde);
    setHasta(p.hasta);
  }

  return (
    <PaginaPanel
      titulo="Arqueo"
      requiere={['caja.ver']}
      acciones={
        <Boton variante="secundario" icono={<Printer size={18} aria-hidden="true" />} onClick={() => window.print()}>
          Imprimir
        </Boton>
      }
    >
      <p className={panel.explicacion}>
        Elegí un período y fijate cuánto tendría que haber en la caja al terminar; después anotá lo que hay de verdad en cada cuenta y en efectivo. La semana va de lunes a
        domingo.
      </p>
      <div className={reportes.periodo} role="group" aria-label="Período">
        {opciones.map((p) => (
          <button key={p.clave} type="button" className={periodo === p.clave ? reportes.chipActivo : reportes.chip} aria-pressed={periodo === p.clave} onClick={() => elegir(p.clave)}>
            {p.texto}
          </button>
        ))}
        <label className={reportes.fecha}>
          Desde
          <Campo type="date" value={desde} max={hasta} onChange={(e) => { setPeriodo('rango'); setDesde(e.target.value); }} />
        </label>
        <label className={reportes.fecha}>
          Hasta
          <Campo type="date" value={hasta} min={desde} onChange={(e) => { setPeriodo('rango'); setHasta(e.target.value); }} />
        </label>
      </div>
      {!valido ? <Aviso tipo="error">Elegí un rango válido.</Aviso> : null}
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}

      {datos && valido ? (
        <>
          {datos.turnosAbiertos.length > 0 && hasta >= fechaRelativa() ? (
            <Aviso tipo="info">
              {datos.turnosAbiertos.length === 1 ? 'Hay un turno abierto' : `Hay ${datos.turnosAbiertos.length} turnos abiertos`} (
              {datos.turnosAbiertos.map((t) => `${t.usuario ?? '—'} desde las ${formatearHora(t.abiertoEn)}`).join(', ')}): lo que operaron ya está en las cuentas pero
              todavía no en la caja. Cerralos antes de contar.
            </Aviso>
          ) : null}

          <div className={panel.columnas}>
            <section className={panel.tarjeta} aria-labelledby="titulo-planilla">
              <h2 id="titulo-planilla">{textoPeriodo(desde, hasta)}</h2>
              <PlanillaPeriodo a={datos} />
              <dl className={clases.recuadro}>
                <dt>Ganancia del período</dt>
                <dd>{formatearPesos(datos.plataforma.ganancia)}</dd>
                <dt>Ticket (cargado en la plataforma)</dt>
                <dd>{formatearPesos(datos.plataforma.ticket)}</dd>
                <dt>Extracciones</dt>
                <dd>{formatearPesos(datos.plataforma.extracciones)}</dd>
                <dt>RDO neto (Ticket − Extracciones)</dt>
                <dd className={signo(datos.plataforma.rdoNeto)}>{formatearConSigno(datos.plataforma.rdoNeto)}</dd>
                {datos.diferenciaTurnos !== null ? (
                  <>
                    <dt>Sobra/falta anotada al cerrar los turnos</dt>
                    <dd className={signo(datos.diferenciaTurnos)}>{textoSobraFalta(datos.diferenciaTurnos)}</dd>
                  </>
                ) : null}
              </dl>
              {datos.plataforma.ticketInformado !== null || datos.plataforma.extraccionesInformadas !== null ? (
                <p className={panel.explicacion}>
                  Según los tickets de la plataforma que se copiaron al cerrar: ventas {formatearPesos(datos.plataforma.ticketInformado ?? 0)} y extracciones{' '}
                  {formatearPesos(datos.plataforma.extraccionesInformadas ?? 0)} (solo de los turnos que los cargaron).
                </p>
              ) : null}
              <p className={panel.explicacion}>
                Cada movimiento cuenta el día que se hizo: un turno cuenta el día que se cerró. El RDO neto es lo que tiene que dar el cierre de la plataforma para el mismo
                período.
              </p>
            </section>

            {tiene('caja.arqueo') ? (
              <Contado key={`${desde}-${hasta}`} arqueo={datos} desde={desde} hasta={hasta} alGuardar={setDatos} />
            ) : (
              <Aviso tipo="info">Para guardar lo contado hace falta el permiso “Guardar arqueos”.</Aviso>
            )}
          </div>

          <section className={panel.tarjeta} aria-labelledby="titulo-turnos">
            <h2 id="titulo-turnos">Turnos cerrados en el período ({datos.turnos.length})</h2>
            <TablaTurnos turnos={datos.turnos} vacio="No se cerró ningún turno en el período." />
          </section>

          <section className={panel.tarjeta} aria-labelledby="titulo-movimientos">
            <h2 id="titulo-movimientos">Movimientos de la caja en el período ({datos.movimientos.length})</h2>
            <TablaMovimientos movimientos={datos.movimientos} vacio="No hubo movimientos en el período." />
          </section>

          <section className={panel.tarjeta} aria-labelledby="titulo-guardados">
            <h2 id="titulo-guardados">Arqueos guardados</h2>
            <ArqueosGuardados arqueos={datos.guardados} alVer={setViendo} />
          </section>
        </>
      ) : null}

      {viendo ? <DetalleArqueo arqueo={viendo} alCerrar={() => setViendo(null)} /> : null}
    </PaginaPanel>
  );
}

/** Saldo inicial + cierres + sin turno ± ajustes − liquidaciones − rendiciones + comisiones − impuestos = Tiene que haber. */
function PlanillaPeriodo({
  a,
}: {
  a: Pick<DatosArqueo, 'saldoInicial' | 'cierres' | 'sinTurno' | 'ajustes' | 'liquidaciones' | 'rendiciones' | 'comisiones' | 'impuestos' | 'esperado'> & { cantidades?: DatosArqueo['cantidades'] };
}) {
  const n = (cantidad: number | undefined, uno: string, varios: string) => (cantidad === undefined ? '' : ` (${cantidad} ${cantidad === 1 ? uno : varios})`);
  return (
    <dl className={clases.balance} aria-label="Cuenta del período">
      <dt>Saldo al empezar</dt>
      <dd className={signo(a.saldoInicial)}>{formatearPesos(a.saldoInicial)}</dd>
      <dt>Cierres de turno{n(a.cantidades?.cierres, 'turno', 'turnos')}</dt>
      <dd className={signo(a.cierres)}>{formatearConSigno(a.cierres)}</dd>
      <dt>Pedidos sin turno{n(a.cantidades?.sinTurno, 'pedido', 'pedidos')}</dt>
      <dd className={signo(a.sinTurno)}>{formatearConSigno(a.sinTurno)}</dd>
      <dt>Ajustes{n(a.cantidades?.ajustes, 'ajuste', 'ajustes')}</dt>
      <dd className={signo(a.ajustes)}>{formatearConSigno(a.ajustes)}</dd>
      <dt>Liquidaciones{n(a.cantidades?.liquidaciones, 'liquidación', 'liquidaciones')}</dt>
      <dd className={signo(a.liquidaciones)}>{formatearConSigno(a.liquidaciones)}</dd>
      {a.rendiciones !== 0 || a.cantidades?.rendiciones ? (
        <>
          <dt>Rendiciones a la plataforma{n(a.cantidades?.rendiciones, 'rendición', 'rendiciones')}</dt>
          <dd className={signo(a.rendiciones)}>{formatearConSigno(a.rendiciones)}</dd>
        </>
      ) : null}
      {a.comisiones !== 0 || a.cantidades?.comisiones ? (
        <>
          <dt>Comisiones de la plataforma</dt>
          <dd className={signo(a.comisiones)}>{formatearConSigno(a.comisiones)}</dd>
        </>
      ) : null}
      {a.impuestos !== 0 || a.cantidades?.impuestos ? (
        <>
          <dt>Impuestos del banco</dt>
          <dd className={signo(a.impuestos)}>{formatearConSigno(a.impuestos)}</dd>
        </>
      ) : null}
      <dt className={clases.total}>Tiene que haber</dt>
      <dd className={`${clases.total} ${signo(a.esperado) ?? ''}`}>{formatearPesos(a.esperado)}</dd>
    </dl>
  );
}

/** Lo que hay de verdad, cuenta por cuenta, con la sobra o la falta. */
function Contado({ arqueo, desde, hasta, alGuardar }: { arqueo: DatosArqueo; desde: string; hasta: string; alGuardar: (a: DatosArqueo) => void }) {
  // Arranca con las cuentas del último arqueo guardado (o banco y efectivo).
  const nombresPrevios = arqueo.guardados[0]?.cuentas.map((c) => c.nombre) ?? ['Banco', 'Efectivo'];
  const [filas, setFilas] = useState<FilaCuenta[]>(() => nombresPrevios.map((nombre) => ({ nombre, monto: '' })));
  const [nota, setNota] = useState('');
  const [fondoTexto, setFondoTexto] = useState('');
  const [guardado, setGuardado] = useState(false);
  const guardar = useAccion(caja.guardarArqueo);
  useEffect(() => setGuardado(false), [filas, nota, fondoTexto]);
  const fondoContado = fondoTexto.trim() ? leerPesos(fondoTexto.trim()) : null;
  const fondoInvalido = Boolean(fondoTexto.trim()) && fondoContado === null;

  const montos = filas.map((f) => (f.monto.trim() ? leerPesos(f.monto.trim().replace(/^-/, '')) : null));
  const negativo = filas.map((f) => f.monto.trim().startsWith('-'));
  const invalidas = filas.map((f, i) => Boolean(f.monto.trim()) && montos[i] === null);
  const cargadas = filas.map((f, i) => ({ nombre: f.nombre.trim(), monto: (montos[i] ?? 0) * (negativo[i] ? -1 : 1), conMonto: montos[i] !== null }));
  const completas = cargadas.filter((c) => c.conMonto);
  const total = completas.reduce((n, c) => n + c.monto, 0);
  const diferencia = completas.length ? total - arqueo.esperado : null;
  const sinNombre = cargadas.some((c) => c.conMonto && !c.nombre);
  const puede = completas.length > 0 && !invalidas.some(Boolean) && !sinNombre && !fondoInvalido;

  const cambiar = (i: number, campo: keyof FilaCuenta, valor: string) => setFilas(filas.map((f, j) => (j === i ? { ...f, [campo]: valor } : f)));

  async function enviar() {
    const resultado = await guardar.ejecutar({
      desde,
      hasta,
      cuentas: completas.map(({ nombre, monto }) => ({ nombre, monto })),
      ...(arqueo.fondo && fondoContado !== null ? { fondoContado } : {}),
      ...(nota.trim() ? { nota: nota.trim() } : {}),
    });
    if (resultado) {
      alGuardar(resultado.valor);
      setGuardado(true);
    }
  }

  return (
    <section className={panel.tarjeta} aria-labelledby="titulo-contado">
      <h2 id="titulo-contado">Lo que hay</h2>
      <p className={panel.explicacion}>
        Anotá cuánto había en cada cuenta y en efectivo al terminar el período (si lo contás después, usá el saldo del resumen del banco a esa hora).
        {arqueo.fondo ? ' No sumes acá el Mercado Pago de extracciones: va aparte, más abajo.' : ''}
      </p>
      <div className={clases.cuentas} role="group" aria-label="Cuentas">
        {filas.map((f, i) => (
          <div key={i} className={clases.cuenta}>
            <Campo aria-label={`Nombre de la cuenta ${i + 1}`} value={f.nombre} maxLength={60} placeholder="Banco, Efectivo…" onChange={(e) => cambiar(i, 'nombre', e.target.value)} />
            <Campo aria-label={`Monto en ${f.nombre || `la cuenta ${i + 1}`}`} inputMode="decimal" value={f.monto} placeholder="0" aria-invalid={invalidas[i] || undefined} onChange={(e) => cambiar(i, 'monto', e.target.value)} />
            <button type="button" className={clases.quitar} aria-label={`Quitar ${f.nombre || `la cuenta ${i + 1}`}`} onClick={() => setFilas(filas.filter((_, j) => j !== i))} disabled={filas.length === 1}>
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
      {invalidas.some(Boolean) ? <Aviso tipo="error">Hay un monto inválido: escribilo como 950.000 o 950000,50.</Aviso> : null}
      {sinNombre ? <Aviso tipo="error">Poné el nombre de cada cuenta con monto.</Aviso> : null}
      <Boton variante="secundario" icono={<Plus size={18} aria-hidden="true" />} onClick={() => setFilas([...filas, { nombre: '', monto: '' }])} disabled={filas.length >= 20}>
        Agregar cuenta
      </Boton>
      <p className={panel.explicacion}>
        En el período se movió en efectivo {formatearConSigno(arqueo.efectivo.neto)} (cobrado {formatearPesos(arqueo.efectivo.cobrado)}, pagado{' '}
        {formatearPesos(arqueo.efectivo.pagado)}); el resto, por transferencia. Las liquidaciones y los ajustes no distinguen efectivo de cuentas.
      </p>
      <dl className={clases.recuadro}>
        <dt>Total contado</dt>
        <dd>{formatearPesos(total)}</dd>
        <dt>Tiene que haber</dt>
        <dd>{formatearPesos(arqueo.esperado)}</dd>
      </dl>
      {diferencia !== null ? <Aviso tipo={diferencia === 0 ? 'ok' : 'error'}>{textoSobraFalta(diferencia)}.{diferencia !== 0 ? ' Explicalo en la nota.' : ''}</Aviso> : null}
      {arqueo.fondo ? <FondoExtracciones fondo={arqueo.fondo} texto={fondoTexto} contado={fondoContado} invalido={fondoInvalido} alCambiar={setFondoTexto} /> : null}
      <label className={panel.campoLibre}>
        <span className={panel.etiquetaCampo}>Nota</span>
        <textarea className={panel.areaTexto} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} />
      </label>
      {guardar.error ? <Aviso tipo="error">{guardar.error.message}</Aviso> : null}
      {guardado ? <Aviso tipo="ok">Arqueo guardado.</Aviso> : null}
      <Boton onClick={() => void enviar()} disabled={!puede || guardar.cargando}>
        {guardar.cargando ? 'Guardando…' : 'Guardar arqueo'}
      </Boton>
    </section>
  );
}

/**
 * Mercado Pago de extracciones: un fondo fijo aparte de la caja. Con él se pagan los retiros por transferencia
 * y al cerrar cada turno se le devuelve desde el banco lo pagado, así vuelve al monto fijo.
 */
function FondoExtracciones({
  fondo,
  texto,
  contado,
  invalido,
  alCambiar,
}: {
  fondo: NonNullable<DatosArqueo['fondo']>;
  texto: string;
  contado: number | null;
  invalido: boolean;
  alCambiar: (texto: string) => void;
}) {
  const diferencia = contado === null ? null : contado - fondo.tieneQueHaber;
  return (
    <div className={clases.fondo} role="group" aria-labelledby="titulo-fondo">
      <h3 id="titulo-fondo">Mercado Pago de extracciones</h3>
      <dl className={clases.recuadro}>
        <dt>Fondo fijo</dt>
        <dd>{formatearPesos(fondo.monto)}</dd>
        {fondo.sinDevolver > 0 ? (
          <>
            <dt>Pagado en turnos abiertos (se devuelve al cerrarlos)</dt>
            <dd className={clases.negativo}>{formatearConSigno(-fondo.sinDevolver)}</dd>
          </>
        ) : null}
        <dt>Tiene que haber ahora</dt>
        <dd>{formatearPesos(fondo.tieneQueHaber)}</dd>
      </dl>
      <CampoFormulario
        etiqueta="Hay en Mercado Pago (opcional)"
        ayuda="Es lo que hay ahora, no al final del período."
        inputMode="decimal"
        placeholder={formatearPesos(fondo.tieneQueHaber)}
        value={texto}
        onChange={(e) => alCambiar(e.target.value)}
        error={invalido ? 'Escribí un monto válido' : undefined}
      />
      {diferencia !== null ? <Aviso tipo={diferencia === 0 ? 'ok' : 'error'}>Mercado Pago: {textoSobraFalta(diferencia).toLowerCase()}.</Aviso> : null}
    </div>
  );
}

function ArqueosGuardados({ arqueos, alVer }: { arqueos: ArqueoGuardado[]; alVer: (a: ArqueoGuardado) => void }) {
  if (arqueos.length === 0) return <p className={panel.vacio}>Todavía no se guardó ningún arqueo.</p>;
  return (
    <div className={panel.envoltorioTabla}>
      <table className={panel.tabla}>
        <thead>
          <tr>
            <th scope="col">Período</th>
            <th scope="col">Guardado</th>
            <th scope="col" className={reportes.numero}>Tiene que haber</th>
            <th scope="col" className={reportes.numero}>Contado</th>
            <th scope="col" className={reportes.numero}>Diferencia</th>
            <ColumnaVer />
          </tr>
        </thead>
        <tbody>
          {arqueos.map((a) => {
            const periodo = textoPeriodo(fechaRelativa(0, new Date(a.desde)), ultimoDia(a.hasta));
            return (
              <tr key={a.id}>
                <td>{periodo}</td>
                <td>
                  {formatearFecha(a.creadoEn)} {formatearHora(a.creadoEn)} · {a.creadoPor ?? '—'}
                </td>
                <td className={reportes.numero}>{formatearPesos(a.esperado)}</td>
                <td className={reportes.numero}>{formatearPesos(a.contado)}</td>
                <td className={`${reportes.numero} ${signo(a.diferencia) ?? ''}`}>{textoSobraFalta(a.diferencia)}</td>
                <td>
                  <BotonVer que={`el arqueo del ${periodo}`} onClick={() => alVer(a)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DetalleArqueo({ arqueo: a, alCerrar }: { arqueo: ArqueoGuardado; alCerrar: () => void }) {
  return (
    <Modal titulo={`Arqueo del ${textoPeriodo(fechaRelativa(0, new Date(a.desde)), ultimoDia(a.hasta))}`} alCerrar={alCerrar}>
      <p className={panel.explicacion}>
        Guardado el {formatearFecha(a.creadoEn)} a las {formatearHora(a.creadoEn)} por {a.creadoPor ?? '—'}. Los números quedaron congelados en ese momento.
      </p>
      <PlanillaPeriodo a={a} />
      <dl className={clases.balance} aria-label="Lo contado">
        {a.cuentas.map((c, i) => (
          <div key={i} style={{ display: 'contents' }}>
            <dt>{c.nombre}</dt>
            <dd>{formatearPesos(c.monto)}</dd>
          </div>
        ))}
        <dt className={clases.total}>Contado</dt>
        <dd className={clases.total}>{formatearPesos(a.contado)}</dd>
      </dl>
      <Aviso tipo={a.diferencia === 0 ? 'ok' : 'error'}>{textoSobraFalta(a.diferencia)}</Aviso>
      {a.fondo !== null && a.fondoContado !== null ? (
        <dl className={clases.recuadro} aria-label="Mercado Pago de extracciones">
          <dt>Mercado Pago: tenía que haber</dt>
          <dd>{formatearPesos(a.fondo)}</dd>
          <dt>Mercado Pago: había</dt>
          <dd>{formatearPesos(a.fondoContado)}</dd>
          <dt>Diferencia</dt>
          <dd className={signo(a.fondoContado - a.fondo)}>{textoSobraFalta(a.fondoContado - a.fondo)}</dd>
        </dl>
      ) : null}
      {a.nota ? <p>Nota: {a.nota}</p> : null}
    </Modal>
  );
}
