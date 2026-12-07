import { calcularCarga, formatearPesos } from '@carga24/shared';
import { Camera, Check, Copy, FileCheck2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { portal } from '../../../api/portal';
import { promociones, type PromoPublica } from '../../../api/promociones';
import { useAccion } from '../../../api/useAccion';
import { useConsulta } from '../../../api/useConsulta';
import { leerPesos } from '../../../comun/formato';
import { Aviso, Boton, CampoFormulario, SelectorFormulario } from '../../../componentes';
import { NuevaCuenta } from './Cuentas';
import { PaginaJugador, plataformaElegida, SelectorPlataforma } from './comun';
import clases from './portal.module.css';

/** Valor del selector que abre el alta de otra cuenta. */
const NUEVA = '__nueva';

export function Cargar() {
  const navegar = useNavigate();
  const { datos: parametros } = useConsulta(portal.parametros, []);
  const { datos: cuentas, recargar: recargarCuentas } = useConsulta(portal.cuentas, []);
  const [agregando, setAgregando] = useState(false);
  const [montoTexto, setMontoTexto] = useState('');
  const [cuentaId, setCuentaId] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [promo, setPromo] = useState<PromoPublica | null>(null);
  const validacion = useAccion(promociones.validarJugador);
  const pedido = useAccion(portal.pedir);
  const [plataformaId, setPlataformaId] = useState('');

  const monto = leerPesos(montoTexto);
  const descuento = parametros?.comision.modo === 'descuento';
  const calculo = monto && parametros ? calcularCarga(monto, parametros.comision.porcentajePb, parametros.comision.modo, parametros.comision.impuestoPb) : null;
  const fueraDeRango = monto && parametros ? monto < parametros.montos.cargaMinima || monto > parametros.montos.cargaMaxima : false;
  const usables = (cuentas ?? []).filter((c) => c.estado !== 'rechazada');
  const cuentaElegida = cuentaId || (usables.length === 1 ? usables[0]!.id : '');
  const cuentaVerificada = usables.find((c) => c.id === cuentaElegida)?.estado === 'verificada';
  const pideComprobante = !cuentaVerificada;
  const plataforma = plataformaElegida(parametros?.plataformas ?? [], plataformaId);
  const cuentasCobro = parametros?.cuentasCobro ?? [];
  const listo = Boolean(monto && !fueraDeRango && cuentaElegida && plataforma && cuentasCobro.length > 0 && (archivo || !pideComprobante));

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (!monto || (!archivo && pideComprobante)) return;
    const resultado = await pedido.ejecutar({ tipo: 'carga', monto, cuentaId: cuentaElegida, plataformaId: plataforma, ...(archivo ? { archivo } : {}), ...(promo ? { codigoPromo: promo.codigo } : {}) });
    if (resultado) navegar(`/pedidos/${resultado.valor.id}`, { replace: true });
  }

  async function aplicarCodigo() {
    const resultado = await validacion.ejecutar(codigo);
    setPromo(resultado ? resultado.valor : null);
  }

  async function copiarAlias(alias: string) {
    try {
      await navigator.clipboard.writeText(alias);
      setCopiado(alias);
    } catch {
      setCopiado(null);
    }
  }

  return (
    <PaginaJugador titulo="Cargar saldo" volver={{ a: '/inicio', texto: 'Inicio' }}>
      {parametros && cuentas ? (
        <form className={clases.formulario} onSubmit={enviar} noValidate>
          {pedido.error ? <Aviso tipo="error">{pedido.error.message}</Aviso> : null}
          <CampoFormulario
            etiqueta={descuento ? '¿Cuánto vas a transferir?' : '¿Cuánto querés cargar?'}
            inputMode="decimal"
            placeholder="$ 0"
            value={montoTexto}
            onChange={(e) => setMontoTexto(e.target.value)}
            ayuda={`De ${formatearPesos(parametros.montos.cargaMinima)} a ${formatearPesos(parametros.montos.cargaMaxima)}`}
            error={montoTexto && !monto ? 'Escribí un monto válido, por ejemplo 10.000' : fueraDeRango ? 'El monto está fuera del rango permitido' : undefined}
          />
          <SelectorPlataforma plataformas={parametros.plataformas} valor={plataformaId} alCambiar={setPlataformaId} tipo="carga" />
          {calculo ? (
            <dl className={clases.calculo} aria-live="polite">
              <dt>Transferís</dt>
              <dd className={clases.total}>{formatearPesos(calculo.pagado)}</dd>
              <dt>Comisión ({String(parametros.comision.porcentajePb / 100).replace('.', ',')} %)</dt>
              <dd>{formatearPesos(calculo.ganancia)}</dd>
              <dt>Se carga en tu usuario</dt>
              <dd>{formatearPesos(calculo.ticket)}</dd>
              {calculo.impuesto > 0 ? (
                <>
                  <dt>Impuesto ley 27.346 (lo retiene la plataforma)</dt>
                  <dd>−{formatearPesos(calculo.impuesto)}</dd>
                  <dt>Te quedan en fichas</dt>
                  <dd>{formatearPesos(calculo.acreditado)}</dd>
                </>
              ) : null}
            </dl>
          ) : null}

          {usables.length > 0 && !agregando ? (
            <SelectorFormulario
              etiqueta="¿Desde qué cuenta transferís?"
              vacio={usables.length > 1 ? 'Elegí una cuenta' : undefined}
              opciones={[
                ...usables.map((c) => ({ valor: c.id, texto: `${c.alias ?? `CBU …${c.cbuCvu.slice(-6)}`}${c.estado === 'pendiente' ? ' (se verifica con este pago)' : ''}` })),
                { valor: NUEVA, texto: '+ Otra cuenta…' },
              ]}
              value={cuentaElegida}
              onChange={(e) => (e.target.value === NUEVA ? setAgregando(true) : setCuentaId(e.target.value))}
              ayuda="La cuenta desde la que hacés la transferencia. Si es otra, elegí “Otra cuenta…”."
            />
          ) : (
            // Sin cuentas (o eligió "Otra cuenta…"): se agrega acá mismo, sin salir de la carga.
            <NuevaCuenta
              titulo={usables.length === 0 ? '¿Desde qué cuenta vas a transferir?' : 'Otra cuenta'}
              alCerrar={() => setAgregando(false)}
              alGuardar={(cuenta) => {
                setAgregando(false);
                setCuentaId(cuenta.id);
                recargarCuentas();
              }}
            />
          )}

          {cuentasCobro.length > 0 ? (
            <div className={clases.cuentasCobro} role="group" aria-label="Dónde transferir">
              {cuentasCobro.length > 1 ? <p className={clases.secundario}>Transferí a cualquiera de estas cuentas:</p> : null}
              {cuentasCobro.map((cuenta) => (
                <div key={cuenta.id} className={clases.datosPago}>
                  <span>
                    {cuentasCobro.length === 1 ? 'Transferí a' : null}
                    <strong>{cuenta.alias}</strong>
                    {cuenta.titular || cuenta.banco ? <span className={clases.secundario}>{[cuenta.titular, cuenta.banco].filter(Boolean).join(' · ')}</span> : null}
                  </span>
                  <Boton
                    variante="secundario"
                    onClick={() => void copiarAlias(cuenta.alias)}
                    aria-label={`${copiado === cuenta.alias ? 'Copiado' : 'Copiar'} ${cuenta.alias}`}
                    icono={copiado === cuenta.alias ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                  >
                    {copiado === cuenta.alias ? 'Copiado' : 'Copiar'}
                  </Boton>
                </div>
              ))}
            </div>
          ) : (
            <Aviso tipo="error">Ahora no estamos recibiendo transferencias. Escribinos por WhatsApp y te decimos cómo cargar.</Aviso>
          )}

          <div className={clases.formulario} style={{ gap: 6 }}>
            <div className={clases.codigoPromo}>
              <CampoFormulario
                etiqueta="¿Tenés un código de promo?"
                value={codigo}
                onChange={(e) => {
                  setCodigo(e.target.value.toUpperCase());
                  setPromo(null);
                }}
                autoCapitalize="characters"
                error={validacion.error?.message}
              />
              <Boton variante="secundario" onClick={() => void aplicarCodigo()} disabled={codigo.trim().length < 4} cargando={validacion.cargando}>
                Aplicar
              </Boton>
            </div>
            {promo ? (
              <Aviso tipo="ok">
                <strong>{promo.titulo}</strong>: {promo.condiciones}
              </Aviso>
            ) : null}
          </div>

          <section className={`${clases.comprobante} ${pideComprobante ? clases.comprobanteObligatorio : ''}`} aria-labelledby="titulo-comprobante">
            <div className={clases.comprobanteCabecera}>
              <h2 id="titulo-comprobante">Comprobante de la transferencia</h2>
              <span className={pideComprobante ? clases.marcaObligatorio : clases.marcaOpcional}>{pideComprobante ? 'Obligatorio' : 'Opcional'}</span>
            </div>
            <p>{pideComprobante ? 'Es tu primer pago desde esta cuenta: con el comprobante la verificamos.' : 'Desde esta cuenta verificada lo vemos en el banco, pero si lo subís lo acreditamos más rápido.'}</p>
            <label className={clases.subir}>
              {archivo ? <FileCheck2 size={22} aria-hidden="true" /> : <Camera size={22} aria-hidden="true" />}
              <span>{archivo ? archivo.name : 'Sacar foto o elegir archivo'}</span>
              <small>{archivo ? 'Tocá para cambiarlo' : 'Foto o PDF, hasta 10 MB'}</small>
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} aria-label="Subir comprobante" />
            </label>
          </section>
          <Boton type="submit" tamano="lg" anchoCompleto cargando={pedido.cargando} disabled={!listo}>
            Enviar pedido
          </Boton>
          {!listo ? <span className={clases.secundario}>{pideComprobante ? 'Completá el monto, la plataforma, la cuenta y el comprobante.' : 'Completá el monto, la plataforma y la cuenta.'}</span> : null}
        </form>
      ) : null}
    </PaginaJugador>
  );
}
