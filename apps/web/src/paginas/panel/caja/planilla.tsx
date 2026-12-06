import { formatearPesos } from '@carga24/shared';
import type { ResumenTurno } from '../../../api/caja';
import { formatearConSigno } from '../../../comun/formato';
import clases from './caja.module.css';

/**
 * Los números del turno con los mismos renglones que la planilla de caja de la agencia:
 *   Inicio + Ticket + Porcentaje = Saldo Cte;  Saldo Cte − Dev. extracción = Saldo cierre.
 * Ticket y Extracciones son los mismos que informa el ticket de la plataforma (RDO neto = Ticket − Extracciones).
 */
export function cuentasDelTurno(t: ResumenTurno) {
  const porcentaje = t.ingresos - t.cargasNetas;
  const saldoCte = t.cajaAntes + t.ingresos;
  const saldoCierre = saldoCte - t.premios;
  return {
    inicio: t.cajaAntes,
    ticket: t.cargasNetas,
    acreditado: t.cargasNetas - t.impuesto,
    impuesto: t.impuesto,
    porcentaje,
    saldoCte,
    extracciones: t.retirosFichas,
    devExtraccion: t.premios,
    comisionRetiros: t.retirosFichas - t.premios,
    saldoCierre,
    rdoNeto: t.cargasNetas - t.retirosFichas,
    ganancia: t.comision,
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
      {c.impuesto > 0 ? (
        <>
          <dt className={clases.desglose}>· acreditados + impuesto ley 27.346</dt>
          <dd className={clases.desglose}>
            {formatearPesos(c.acreditado)} + {formatearPesos(c.impuesto)}
          </dd>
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
      <dt className={clases.total}>Saldo cierre</dt>
      <dd className={`${clases.total} ${signo(c.saldoCierre) ?? ''}`}>{formatearPesos(c.saldoCierre)}</dd>
    </dl>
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
