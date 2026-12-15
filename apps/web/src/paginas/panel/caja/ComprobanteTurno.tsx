import { formatearPesos } from '@carga24/shared';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { caja, type ComprobanteTurno as Datos } from '../../../api/caja';
import { useConsulta } from '../../../api/useConsulta';
import { formatearConSigno, formatearFecha, formatearHora } from '../../../comun/formato';
import { Aviso, Boton, BotonVer, ColumnaVer } from '../../../componentes';
import { DetallePedido } from '../cola/DetallePedido';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import { cuentasDelTurno, textoSobraFalta } from './planilla';
import panel from '../panel.module.css';
import reportes from '../reportes.module.css';
import clases from './comprobante.module.css';

const segundos = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' });
const momento = (iso: string) => `${formatearFecha(iso)} ${segundos.format(new Date(iso))}`;
const diferencia = (monto: number) => (monto === 0 ? 'coincide' : formatearConSigno(monto));

function Fila({ etiqueta, valor, fuerte = false, sangria = false }: { etiqueta: string; valor: string; fuerte?: boolean; sangria?: boolean }) {
  return (
    <div className={`${clases.fila} ${fuerte ? clases.fuerte : ''} ${sangria ? clases.sangria : ''}`}>
      <span>{etiqueta}</span>
      <span>{valor}</span>
    </div>
  );
}

/** Comprobante del turno con formato de ticket (como el de la plataforma), para ver o imprimir. */
export function ComprobanteTurno() {
  const { id = '' } = useParams();
  const { datos, error } = useConsulta(() => caja.comprobante(id), [id]);
  return (
    <PaginaPanel
      titulo="Comprobante de turno"
      volver={<Link to={`/panel/turnos/${id}`}>← Turno</Link>}
      acciones={
        <Boton variante="secundario" icono={<Printer size={18} aria-hidden="true" />} onClick={() => window.print()}>
          Imprimir
        </Boton>
      }
    >
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {datos ? (
        <div className={clases.disposicion}>
          <Ticket t={datos} />
          <Movimientos t={datos} />
        </div>
      ) : null}
    </PaginaPanel>
  );
}

export function Ticket({ t }: { t: Datos }) {
  const c = cuentasDelTurno(t);
  const plataforma = t.ticketPlataforma !== null || t.extraccionesPlataforma !== null;
  return (
    <article className={clases.ticket} aria-label="Comprobante">
      <header className={clases.cabecera}>
        <img src="/marca/carga24-logo-oro.png" alt="Carga24" className={clases.logo} />
        <div className={clases.estrellas} aria-hidden="true">
          ************************
        </div>
        <h2 className={clases.titulo}>COMPROBANTE DE TURNO</h2>
        <div className={clases.estrellas} aria-hidden="true">
          ************************
        </div>
        <div>ID {t.id.slice(0, 8).toUpperCase()}</div>
      </header>

      <section className={clases.bloque}>
        <Fila etiqueta="INICIA:" valor={momento(t.abiertoEn)} />
        <Fila etiqueta="CIERRA:" valor={t.cerradoEn ? momento(t.cerradoEn) : 'turno abierto'} />
        <Fila etiqueta="OPERADOR/A:" valor={t.usuario.nombre} />
        {t.cerradoPor && t.cerradoPor.id !== t.usuario.id ? <Fila etiqueta="CERRÓ:" valor={t.cerradoPor.nombre} /> : null}
      </section>

      <section className={clases.bloque} aria-label="Planilla">
        <Fila etiqueta="INICIO:" valor={formatearPesos(c.inicio)} />
        <Fila etiqueta={`TICKET (${t.cantidadCargas}):`} valor={formatearPesos(c.ticket)} />
        {c.retencion > 0 ? (
          <>
            <Fila etiqueta="retiene la plataforma" valor={formatearPesos(c.retencion)} sangria />
            <Fila etiqueta="neto a facturar" valor={formatearPesos(c.netoFacturar)} sangria />
          </>
        ) : null}
        {c.comisionPlataforma !== 0 ? <Fila etiqueta="comisión plataforma (antes de impuestos)" valor={formatearPesos(c.comisionPlataforma)} sangria /> : null}
        <Fila etiqueta="PORCENTAJE:" valor={formatearPesos(c.porcentaje)} />
        <Fila etiqueta="SALDO CTE:" valor={formatearPesos(c.saldoCte)} fuerte />
        <Fila etiqueta={`EXTRACCIONES (${t.cantidadRetiros}):`} valor={formatearPesos(c.extracciones)} />
        <Fila etiqueta="DEV. EXTRACCIÓN:" valor={formatearConSigno(-c.devExtraccion)} />
        {c.comisionRetiros > 0 ? <Fila etiqueta="comisión de retiro" valor={formatearPesos(c.comisionRetiros)} sangria /> : null}
        {c.impuestosBanco > 0 ? (
          <>
            <Fila etiqueta="IMPUESTOS BANCO:" valor={formatearConSigno(-c.impuestosBanco)} />
            {c.impuestosCargas > 0 ? <Fila etiqueta="de las cargas" valor={formatearPesos(c.impuestosCargas)} sangria /> : null}
            {c.impuestosCargas > 0 && c.poneLaAgencia > 0 ? <Fila etiqueta="cubre el porcentaje" valor={formatearPesos(c.impuestosCargas - c.poneLaAgencia)} sangria /> : null}
            {c.impuestosCargas > 0 && c.poneLaAgencia > 0 ? <Fila etiqueta="pone la agencia" valor={formatearPesos(c.poneLaAgencia)} sangria /> : null}
            {c.impuestosExtracciones > 0 ? <Fila etiqueta="de las extracciones" valor={formatearPesos(c.impuestosExtracciones)} sangria /> : null}
          </>
        ) : null}
        <Fila etiqueta="SALDO CIERRE:" valor={formatearPesos(c.saldoCierre)} fuerte />
        {t.saldoInformado !== null ? (
          <>
            <Fila etiqueta="CONTADO:" valor={formatearPesos(t.saldoInformado)} />
            <Fila etiqueta={`${(textoSobraFalta(t.saldoInformado - c.saldoCierre).split(' ')[0] ?? '').toUpperCase()}:`} valor={formatearPesos(Math.abs(t.saldoInformado - c.saldoCierre))} fuerte />
          </>
        ) : null}
      </section>

      <section className={clases.bloque} aria-label="Resultado">
        <Fila etiqueta="GANANCIA:" valor={formatearPesos(c.ganancia)} />
        <Fila etiqueta="RDO NETO:" valor={formatearConSigno(c.rdoNeto)} fuerte />
        <Fila etiqueta="SUMA A LA CAJA:" valor={formatearConSigno(c.sumaALaCaja)} />
        <Fila etiqueta="en efectivo" valor={formatearConSigno(c.efectivoNeto)} sangria />
        <Fila etiqueta="por transferencia" valor={formatearConSigno(c.transferenciaNeto)} sangria />
        {c.impuestosBanco > 0 ? <Fila etiqueta="impuestos del banco" valor={formatearConSigno(-c.impuestosBanco)} sangria /> : null}
        {t.nota ? <p className={clases.nota}>NOTA: {t.nota}</p> : null}
      </section>

      {plataforma ? (
        <section className={clases.bloque} aria-label="Control con la plataforma">
          <Fila etiqueta="TICKET PLATAFORMA:" valor={t.ticketPlataforma === null ? '—' : formatearPesos(t.ticketPlataforma)} />
          {t.ticketPlataforma !== null ? <Fila etiqueta="diferencia" valor={diferencia(t.ticketPlataforma - c.ticket)} sangria /> : null}
          <Fila etiqueta="EXTRACCIONES PLAT.:" valor={t.extraccionesPlataforma === null ? '—' : formatearPesos(t.extraccionesPlataforma)} />
          {t.extraccionesPlataforma !== null ? <Fila etiqueta="diferencia" valor={diferencia(t.extraccionesPlataforma - c.extracciones)} sangria /> : null}
        </section>
      ) : null}

      <section className={clases.bloque} aria-label="Movimientos">
        <Fila etiqueta="MOVIMIENTOS:" valor={String(t.pedidos.length)} fuerte />
      </section>

      <footer className={clases.pie}>
        <div>Emitido {momento(new Date().toISOString())}</div>
        <div className={clases.firma}>Firma: ______________________</div>
        <div className={clases.estrellas} aria-hidden="true">
          ************************
        </div>
      </footer>
    </article>
  );
}

/** Cada pedido acreditado o pagado en el turno; el ojito abre el pedido. */
function Movimientos({ t }: { t: Datos }) {
  const { tiene } = usePermisos();
  const [abierto, setAbierto] = useState<number | null>(null);
  const total = (f: (p: Datos['pedidos'][number]) => number) => t.pedidos.reduce((n, p) => n + f(p), 0);
  const transferido = (p: Datos['pedidos'][number]) => (p.tipo === 'carga' ? (p.montoPagado ?? p.monto) : -p.monto);
  const fichas = (p: Datos['pedidos'][number]) => (p.tipo === 'carga' ? p.monto : -(p.montoPagado ?? p.monto));
  return (
    <section className={`${panel.tarjeta} ${clases.movimientosLado}`} aria-labelledby="titulo-movimientos">
      <h2 id="titulo-movimientos">Movimientos del turno ({t.pedidos.length})</h2>
      {t.pedidos.length === 0 ? (
        <p className={panel.explicacion}>
          No hubo cargas acreditadas ni retiros pagados con este turno abierto. Lo que se opera sin turno (permiso "Operar pedidos sin abrir turno") va directo a la caja y no
          aparece acá.
        </p>
      ) : (
        <div className={panel.envoltorioTabla}>
          <table className={panel.tabla}>
            <thead>
              <tr>
                <th scope="col">Hora</th>
                <th scope="col">Pedido</th>
                <th scope="col">Jugador</th>
                <th scope="col">Canal</th>
                <th scope="col">Medio</th>
                <th scope="col" className={reportes.numero}>Dinero</th>
                <th scope="col" className={reportes.numero}>Fichas</th>
                <th scope="col" className={reportes.numero}>Impuestos banco</th>
                <th scope="col" className={reportes.numero}>Ganancia</th>
                {tiene('pedidos.ver') ? <ColumnaVer /> : null}
              </tr>
            </thead>
            <tbody>
              {t.pedidos.map((p) => {
                const texto = `${p.tipo === 'carga' ? 'Carga' : 'Retiro'} #${p.id}`;
                return (
                  <tr key={p.id}>
                    <td>{formatearHora(p.ejecutadoEn)}</td>
                    <td>{texto}</td>
                    <td>{p.jugador ?? '—'}</td>
                    <td>{p.canal === 'manual' ? 'WhatsApp' : 'Web'}</td>
                    <td>{p.medioPago === 'efectivo' ? 'Efectivo' : 'Transferencia'}</td>
                    <td className={reportes.numero}>{formatearConSigno(transferido(p))}</td>
                    <td className={reportes.numero}>{formatearConSigno(fichas(p))}</td>
                    <td className={reportes.numero}>{p.impuestosOperacion ? formatearPesos(p.impuestosOperacion) : '—'}</td>
                    <td className={reportes.numero}>{p.ganancia ? formatearPesos(p.ganancia) : '—'}</td>
                    {tiene('pedidos.ver') ? (
                      <td>
                        <BotonVer que={texto} onClick={() => setAbierto(p.id)} />
                      </td>
                    ) : null}
                  </tr>
                );
              })}
              <tr className={panel.filaTotal}>
                <td colSpan={5}>
                  <strong>Total</strong>
                </td>
                <td className={reportes.numero}>
                  <strong>{formatearConSigno(total(transferido))}</strong>
                </td>
                <td className={reportes.numero}>
                  <strong>{formatearConSigno(total(fichas))}</strong>
                </td>
                <td className={reportes.numero}>
                  <strong>{formatearPesos(total((p) => p.impuestosOperacion))}</strong>
                </td>
                <td className={reportes.numero}>
                  <strong>{formatearPesos(total((p) => p.ganancia))}</strong>
                </td>
                {tiene('pedidos.ver') ? <td /> : null}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className={panel.explicacion}>Dinero: lo que entró o salió de la cuenta. Fichas: lo que se cargó o salió de la plataforma (su total es el RDO neto).</p>
      {abierto !== null ? <DetallePedido id={abierto} alCerrar={() => setAbierto(null)} /> : null}
    </section>
  );
}
