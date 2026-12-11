import { formatearPesos } from '@carga24/shared';
import type { ResumenTurno } from '../../../api/caja';
import { formatearConSigno } from '../../../comun/formato';
import clases from './caja.module.css';

/**
 * Los números del turno con los mismos renglones que la planilla de caja de la agencia:
 *   Inicio + Ticket + Porcentaje = Saldo Cte;  Saldo Cte − Dev. extracción − impuestos del banco = Saldo cierre.
 * Ticket y Extracciones son los mismos que informa el ticket de la plataforma (RDO neto = Ticket − Extracciones).
 */
export function cuentasDelTurno(t: ResumenTurno) {
  const porcentaje = t.ingresos - t.cargasNetas;
  const saldoCte = t.cajaAntes + t.ingresos;
  // Los impuestos del banco de las transferencias salen de la caja con el turno.
  const impuestosBanco = t.impuestosCargas + t.impuestosExtracciones;
  const saldoCierre = saldoCte - t.premios - impuestosBanco;
  return {
    inicio: t.cajaAntes,
    ticket: t.cargasNetas,
    // Facturación con la plataforma (no le saca fichas al jugador): lo que retiene, el neto y la comisión para la agencia.
    retencion: t.impuesto,
    netoFacturar: t.cargasNetas - t.impuesto,
    comisionPlataforma: t.comisionPlataforma,
    porcentaje,
    saldoCte,
    extracciones: t.retirosFichas,
    devExtraccion: t.premios,
    comisionRetiros: t.retirosFichas - t.premios,
    // Lo pagado por transferencia sale del Mercado Pago de extracciones: al cerrar se le devuelve desde el banco.
    devolverMp: t.premios - t.efectivoPagado,
    impuestosBanco,
    impuestosCargas: t.impuestosCargas,
    impuestosExtracciones: t.impuestosExtracciones,
    // Porcentaje − impuestos de las cargas: negativo = lo que pone la agencia (3 % de descuento contra 3,1 % del banco).
    poneLaAgencia: t.impuestosCargas - porcentaje,
    sumaALaCaja: t.resultado - impuestosBanco,
    saldoCierre,
    rdoNeto: t.cargasNetas - t.retirosFichas,
    ganancia: t.comision,
    // Cómo se movió la plata del turno: en efectivo (en mano) o por transferencia (en las cuentas).
    efectivoNeto: t.efectivoCobrado - t.efectivoPagado,
    transferenciaNeto: t.resultado - (t.efectivoCobrado - t.efectivoPagado),
  };
}

const signo = (monto: number) => (monto > 0 ? clases.positivo : monto < 0 ? clases.negativo : undefined);
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Planilla del turno: Inicio, Ticket, Porcentaje, Saldo Cte, Extracciones, Dev. extracción y Saldo cierre. */
export function PlanillaTurno({ turno }: { turno: ResumenTurno }) {
  const c = cuentasDelTurno(turno);
  return (
    <dl className={clases.balance} aria-label="Planilla del turno">
      <dt>Inicio</dt>
      <dd className={signo(c.inicio)}>{formatearPesos(c.inicio)}</dd>
      <dt>Ticket ({plural(turno.cantidadCargas, 'carga', 'cargas')})</dt>
      <dd>{formatearPesos(c.ticket)}</dd>
      {c.retencion > 0 ? (
        <>
          <dt className={clases.desglose}>· neto a facturar (retiene la plataforma {formatearPesos(c.retencion)})</dt>
          <dd className={clases.desglose}>{formatearPesos(c.netoFacturar)}</dd>
        </>
      ) : null}
      {c.comisionPlataforma !== 0 ? (
        <>
          <dt className={clases.desglose}>· comisión de la plataforma (sobre el neto, antes de impuestos; se cobra al rendir)</dt>
          <dd className={clases.desglose}>{formatearPesos(c.comisionPlataforma)}</dd>
        </>
      ) : null}
      <dt>Porcentaje</dt>
      <dd>{formatearPesos(c.porcentaje)}</dd>
      <dt className={clases.total}>Saldo Cte</dt>
      <dd className={clases.total}>{formatearPesos(c.saldoCte)}</dd>
      <dt>Extracciones ({plural(turno.cantidadRetiros, 'retiro', 'retiros')})</dt>
      <dd>{formatearPesos(c.extracciones)}</dd>
      <dt>Dev. extracción (transferido)</dt>
      <dd className={c.devExtraccion > 0 ? clases.negativo : undefined}>{formatearConSigno(-c.devExtraccion)}</dd>
      {c.comisionRetiros > 0 ? (
        <>
          <dt className={clases.desglose}>· comisión de retiro (queda en la caja)</dt>
          <dd className={clases.desglose}>{formatearPesos(c.comisionRetiros)}</dd>
        </>
      ) : null}
      {c.devolverMp > 0 ? (
        <>
          <dt className={clases.desglose}>· devolver del banco al Mercado Pago</dt>
          <dd className={clases.desglose}>{formatearPesos(c.devolverMp)}</dd>
        </>
      ) : null}
      {c.impuestosBanco > 0 ? (
        <>
          <dt>Impuestos del banco (transferencias)</dt>
          <dd className={clases.negativo}>{formatearConSigno(-c.impuestosBanco)}</dd>
          <DesgloseImpuestos c={c} />
        </>
      ) : null}
      <dt className={clases.total}>Saldo cierre</dt>
      <dd className={`${clases.total} ${signo(c.saldoCierre) ?? ''}`}>{formatearPesos(c.saldoCierre)}</dd>
    </dl>
  );
}

/** Lo que el turno movió en efectivo y por transferencia (los dos suman lo que el turno suma a la caja). */
export function MedioTurno({ turno }: { turno: ResumenTurno }) {
  const c = cuentasDelTurno(turno);
  return (
    <dl className={clases.balance} aria-label="Efectivo y transferencia">
      <dt>En efectivo</dt>
      <dd className={signo(c.efectivoNeto)}>{formatearConSigno(c.efectivoNeto)}</dd>
      {turno.efectivoCobrado > 0 || turno.efectivoPagado > 0 ? (
        <>
          <dt className={clases.desglose}>· cobrado {formatearPesos(turno.efectivoCobrado)} − pagado {formatearPesos(turno.efectivoPagado)}</dt>
          <dd className={clases.desglose} />
        </>
      ) : null}
      <dt>Por transferencia</dt>
      <dd className={signo(c.transferenciaNeto)}>{formatearConSigno(c.transferenciaNeto)}</dd>
      {c.impuestosBanco > 0 ? (
        <>
          <dt>Impuestos del banco</dt>
          <dd className={clases.negativo}>{formatearConSigno(-c.impuestosBanco)}</dd>
        </>
      ) : null}
      <dt className={clases.total}>Suma a la caja</dt>
      <dd className={`${clases.total} ${signo(c.sumaALaCaja) ?? ''}`}>{formatearConSigno(c.sumaALaCaja)}</dd>
    </dl>
  );
}

/** De dónde salen los impuestos del banco: de las cargas (y cuánto cubre el porcentaje) y de las extracciones. */
function DesgloseImpuestos({ c }: { c: ReturnType<typeof cuentasDelTurno> }) {
  return (
    <>
      {c.impuestosCargas > 0 ? (
        <>
          <dt className={clases.desglose}>
            · de las cargas
            {c.poneLaAgencia > 0
              ? ` (el porcentaje cubre ${formatearPesos(c.impuestosCargas - c.poneLaAgencia)}; pone la agencia ${formatearPesos(c.poneLaAgencia)})`
              : ' (los cubre el porcentaje)'}
          </dt>
          <dd className={clases.desglose}>{formatearPesos(c.impuestosCargas)}</dd>
        </>
      ) : null}
      {c.impuestosExtracciones > 0 ? (
        <>
          <dt className={clases.desglose}>· de las extracciones</dt>
          <dd className={clases.desglose}>{formatearPesos(c.impuestosExtracciones)}</dd>
        </>
      ) : null}
    </>
  );
}

/** Diferencia entre lo contado y el saldo de cierre, con las palabras de la planilla. */
export function textoSobraFalta(diferencia: number): string {
  if (diferencia === 0) return 'Coincide';
  return `${diferencia > 0 ? 'Sobra' : 'Falta'} ${formatearPesos(Math.abs(diferencia))}`;
}

/**
 * Control contra el ticket de la plataforma: lo que informa (ventas de saldo y extracciones) al lado
 * de lo del turno, y el RDO neto de cada lado. `null` = no lo cargó.
 */
export function ControlPlataforma({ turno, ticket, extracciones }: { turno: ResumenTurno; ticket: number | null; extracciones: number | null }) {
  const c = cuentasDelTurno(turno);
  const rdoPlataforma = ticket !== null && extracciones !== null ? ticket - extracciones : null;
  const filas: { etiqueta: string; nuestro: number; plataforma: number | null }[] = [
    { etiqueta: 'Ticket (ventas de saldo)', nuestro: c.ticket, plataforma: ticket },
    { etiqueta: 'Extracciones', nuestro: c.extracciones, plataforma: extracciones },
    { etiqueta: 'RDO neto', nuestro: c.rdoNeto, plataforma: rdoPlataforma },
  ];
  return (
    <table className={clases.control}>
      <thead>
        <tr>
          <th scope="col">
            <span className="visualmente-oculto">Concepto</span>
          </th>
          <th scope="col">Turno</th>
          <th scope="col">Plataforma</th>
          <th scope="col">Diferencia</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => {
          const diferencia = f.plataforma === null ? null : f.plataforma - f.nuestro;
          return (
            <tr key={f.etiqueta}>
              <th scope="row">{f.etiqueta}</th>
              <td>{formatearPesos(f.nuestro)}</td>
              <td>{f.plataforma === null ? '—' : formatearPesos(f.plataforma)}</td>
              <td className={diferencia === null ? undefined : diferencia === 0 ? clases.positivo : clases.negativo}>
                {diferencia === null ? '—' : diferencia === 0 ? 'Coincide' : formatearConSigno(diferencia)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
