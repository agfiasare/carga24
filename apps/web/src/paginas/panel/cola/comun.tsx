import { formatearPesos } from '@carga24/shared';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import type { Pedido } from '../../../api/pedidos';
import { formatearTelefono } from '../../../comun/formato';
import clases from './cola.module.css';

export function nombreJugador(p: Pick<Pedido, 'jugador' | 'telefono'>): string {
  return p.jugador?.nombreUsuario ?? formatearTelefono(p.jugador?.telefono ?? p.telefono);
}

export function textoCuenta(cuenta: Pedido['cuenta']): string {
  if (!cuenta) return '—';
  const estado = cuenta.estado === 'verificada' ? '' : ` (${cuenta.estado})`;
  return `${cuenta.alias ?? ''}${cuenta.alias ? ' · ' : ''}CBU/CVU ${cuenta.cbuCvu}${estado}`;
}

const MEDIOS = { cuenta_registrada: 'Transferencia (cuenta registrada)', otra_cuenta: 'Transferencia (otra cuenta)', efectivo: 'Efectivo' } as const;

/** Un dato que la operadora copia para pegar en el banco o en la plataforma. */
export function Copiable({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      /* sin portapapeles: se copia a mano */
    }
  }
  return (
    <span className={clases.copiable}>
      <span className={clases.valorCopiable}>{texto}</span>
      <button type="button" className={clases.copiar} onClick={() => void copiar()} aria-label={`Copiar ${etiqueta}`} title={`Copiar ${etiqueta}`}>
        {copiado ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </button>
    </span>
  );
}

/** Lo esencial de un pedido, en bloques: montos, jugador, cuenta y el resto. */
export function ResumenPedido({ pedido }: { pedido: Pedido }) {
  const carga = pedido.tipo === 'carga';
  const usuarioPlataforma = pedido.usuarioEnPlataforma ?? pedido.jugador?.usuarioPlataforma ?? null;
  const cuenta = pedido.cuenta;
  return (
    <div className={clases.resumen}>
      <section className={clases.bloqueMontos} aria-label="Montos">
        {carga && pedido.montoPagado !== null ? (
          <div>
            <span className={clases.rotulo}>Tiene que transferir</span>
            <span className={clases.montoGrande}>{formatearPesos(pedido.montoPagado)}</span>
          </div>
        ) : null}
        {!carga && pedido.montoPagado !== null ? (
          <div>
            <span className={clases.rotulo}>Pide (fichas)</span>
            <span className={clases.montoMediano}>{formatearPesos(pedido.montoPagado)}</span>
            <span className={clases.secundario}>comisión de retiro {formatearPesos(pedido.ganancia)}</span>
          </div>
        ) : null}
        <div>
          <span className={clases.rotulo}>{carga ? 'Se carga en la plataforma' : 'Se transfiere'}</span>
          <span className={clases.montoGrande}>{formatearPesos(pedido.monto)}</span>
        </div>
      </section>

      <section className={clases.bloque} aria-label="Jugador">
        <h3 className={clases.tituloBloque}>Jugador</h3>
        <dl className={clases.datosBloque}>
          <dt>Usuario</dt>
          <dd>{nombreJugador(pedido)}</dd>
          <dt>En {pedido.plataforma.nombre}</dt>
          <dd>{usuarioPlataforma ? <Copiable texto={usuarioPlataforma} etiqueta="el usuario de la plataforma" /> : <span className={clases.secundario}>No lo cargó</span>}</dd>
          {pedido.jugador?.telefono ?? pedido.telefono ? (
            <>
              <dt>Teléfono</dt>
              <dd>{formatearTelefono(pedido.jugador?.telefono ?? pedido.telefono)}</dd>
            </>
          ) : null}
        </dl>
      </section>

      <section className={clases.bloque} aria-label={carga ? 'Cuenta de origen' : 'Cuenta de destino'}>
        <h3 className={clases.tituloBloque}>{carga ? 'Paga desde' : 'Se le paga a'}</h3>
        {cuenta ? (
          <dl className={clases.datosBloque}>
            {cuenta.alias ? (
              <>
                <dt>Alias</dt>
                <dd>
                  <Copiable texto={cuenta.alias} etiqueta="el alias" />
                </dd>
              </>
            ) : null}
            <dt>CBU/CVU</dt>
            <dd>
              <Copiable texto={cuenta.cbuCvu} etiqueta="el CBU o CVU" />
            </dd>
            {cuenta.titular ? (
              <>
                <dt>Titular</dt>
                <dd>{cuenta.titular}</dd>
              </>
            ) : null}
            {cuenta.banco ? (
              <>
                <dt>Banco</dt>
                <dd>{cuenta.banco}</dd>
              </>
            ) : null}
            <dt>Estado</dt>
            <dd className={cuenta.estado === 'verificada' ? clases.ok : clases.atencion}>{cuenta.estado === 'verificada' ? 'Verificada' : cuenta.estado === 'pendiente' ? 'Sin verificar (se verifica con este pago)' : 'Rechazada'}</dd>
          </dl>
        ) : (
          <p className={clases.secundario}>{pedido.medioPago ? MEDIOS[pedido.medioPago] : '—'}</p>
        )}
      </section>

      <section className={clases.bloque} aria-label="Otros datos">
        <h3 className={clases.tituloBloque}>Pedido</h3>
        <dl className={clases.datosBloque}>
          <dt>Tipo</dt>
          <dd>
            {carga ? 'Carga' : 'Retiro'} #{pedido.id}
          </dd>
          <dt>Medio</dt>
          <dd>{pedido.medioPago ? MEDIOS[pedido.medioPago] : '—'}</dd>
          <dt>Plataforma</dt>
          <dd>{pedido.plataforma.nombre}</dd>
          {pedido.promo ? (
            <>
              <dt>Promo</dt>
              <dd>
                {pedido.promo.codigo} · {pedido.promo.titulo}
                <span className={clases.secundario}> — {pedido.promo.condiciones}</span>
              </dd>
            </>
          ) : null}
        </dl>
      </section>
    </div>
  );
}
