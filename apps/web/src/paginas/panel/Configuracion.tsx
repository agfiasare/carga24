import { aplicarPorcentaje, calcularCargaConTramos, calcularImpuestos, formatearPesos, liquidarComision } from '@carga24/shared';
import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { administracion, type Configuracion as Config, type ImpuestoComision, type Plataforma } from '../../api/administracion';
import { useAccion } from '../../api/useAccion';
import { useConsulta } from '../../api/useConsulta';
import { formatearFecha, formatearHora, escribirPorcentaje, leerPesos } from '../../comun/formato';
import { Aviso, Boton, CampoFormulario, Etiqueta, ModalConfirmacion, SelectorFormulario } from '../../componentes';
import { PaginaPanel, usePermisos } from './PaginaPanel';
import clases from './panel.module.css';

const pesos = (centavos: number) => (centavos / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 });
const porcentaje = (pb: number) => (pb / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 });
/** "3 %" o, con tramos, "menos de $ 1.000: 3 % · desde $ 1.000: 2 % · desde $ 10.000: 1,5 %". */
const textoTramos = (base: number, tramos: { desde: number; pb: number }[]) =>
  tramos.length
    ? [`menos de ${formatearPesos(tramos[0]!.desde)}: ${porcentaje(base)} %`, ...tramos.map((t) => `desde ${formatearPesos(t.desde)}: ${porcentaje(t.pb)} %`)].join(' · ')
    : `${porcentaje(base)} %`;
const leerPorcentaje = (texto: string): number | null => {
  const n = Number(texto.replace(',', '.'));
  return texto.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 50 ? Math.round(n * 100) : null;
};

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

type Seccion = 'comisiones' | 'montos' | 'atencion' | 'seguridad' | 'plataformas';

const SECCIONES: { clave: Seccion; texto: string; permiso: 'configuracion.editar' | 'plataformas.gestionar' }[] = [
  { clave: 'comisiones', texto: 'Comisiones', permiso: 'configuracion.editar' },
  { clave: 'montos', texto: 'Montos y cuentas', permiso: 'configuracion.editar' },
  { clave: 'atencion', texto: 'Atención', permiso: 'configuracion.editar' },
  { clave: 'seguridad', texto: 'Seguridad', permiso: 'configuracion.editar' },
  { clave: 'plataformas', texto: 'Plataformas', permiso: 'plataformas.gestionar' },
];

/** Configuración en submenús; la sección elegida queda en la dirección (?seccion=…). */
export function Configuracion() {
  const { tiene } = usePermisos();
  const { datos, error, setDatos } = useConsulta(administracion.configuracion, []);
  const [parametros, setParametros] = useSearchParams();
  const visibles = SECCIONES.filter((s) => tiene(s.permiso));
  const seccion = (visibles.find((s) => s.clave === parametros.get('seccion')) ?? visibles[0])?.clave;
  return (
    <PaginaPanel titulo="Configuración" requiere={['configuracion.editar', 'plataformas.gestionar']}>
      <nav className={clases.pestanas} aria-label="Secciones de la configuración">
        {visibles.map((s) => (
          <button key={s.clave} type="button" className={clases.pestana} aria-current={s.clave === seccion ? 'page' : undefined} onClick={() => setParametros({ seccion: s.clave }, { replace: true })}>
            {s.texto}
          </button>
        ))}
      </nav>
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {/* El formulario queda montado entre pestañas: lo escrito no se pierde al cambiar. */}
      {datos && tiene('configuracion.editar') ? <Formulario config={datos} alGuardar={setDatos} seccion={seccion} /> : null}
      {seccion === 'plataformas' ? <Plataformas /> : null}
    </PaginaPanel>
  );
}

function Formulario({ config, alGuardar, seccion }: { config: Config; alGuardar: (c: Config) => void; seccion: Seccion | undefined }) {
  const [modo, setModo] = useState(config.comision.modo);
  const [pct, setPct] = useState(porcentaje(config.comision.porcentajePb));
  const tramosGuardados = config.comision.tramos ?? [];
  const [tramos, setTramos] = useState(tramosGuardados.map((t) => ({ desde: pesos(t.desde), porcentaje: porcentaje(t.pb) })));
  const [diasCorte, setDiasCorte] = useState<number[]>(config.rendicion?.diasCorte ?? [2, 5]);
  const [montos, setMontos] = useState({
    cargaMinima: pesos(config.montos.cargaMinima),
    cargaMaxima: pesos(config.montos.cargaMaxima),
    retiroMinimo: pesos(config.montos.retiroMinimo),
    retiroConAprobacionDesde: pesos(config.montos.retiroConAprobacionDesde),
  });
  const [pendientes, setPendientes] = useState(String(config.cuentasPendientesMaximas));
  const [fondo, setFondo] = useState(pesos(config.caja?.fondoExtracciones ?? 0));
  const [impLiquidacion, setImpLiquidacion] = useState(aFilas(config.liquidacion?.impuestos ?? []));
  const [horario, setHorario] = useState(config.horario);
  const [whatsapp, setWhatsapp] = useState(config.whatsapp ?? '');
  const [sesionesStaff, setSesionesStaff] = useState(String(config.seguridad?.sesionesStaff ?? 1));
  // Por defecto (igual que la API): staff 30 minutos, jugadores sin límite.
  const [inactividadStaff, setInactividadStaff] = useState(String(config.seguridad?.inactividadStaff ?? 30));
  const [inactividadJugador, setInactividadJugador] = useState(String(config.seguridad?.inactividadJugador ?? 0));
  const [confirmar, setConfirmar] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const guardar = useAccion(administracion.guardarConfiguracion);

  const pb = leerPorcentaje(pct);
  // Tramos: desde un monto transferido (> $ 0, sin repetir), un porcentaje sobre todo el monto.
  const tramosLeidos = tramos.map((t) => ({ desde: leerPesos(t.desde), pb: leerPorcentaje(t.porcentaje) }));
  const desdeRepetido = (i: number) => tramosLeidos.some((t, j) => j !== i && t.desde !== null && t.desde === tramosLeidos[i]!.desde);
  const tramosValidos = tramosLeidos.every((t, i) => t.desde !== null && t.desde > 0 && t.pb !== null && !desdeRepetido(i));
  const tramosFinales = tramosValidos ? tramosLeidos.map((t) => ({ desde: t.desde!, pb: t.pb! })).sort((a, b) => a.desde - b.desde) : null;
  const cambiaTramos = tramosFinales !== null && JSON.stringify(tramosFinales) !== JSON.stringify(tramosGuardados);
  const ejemplo = pb !== null && tramosFinales ? calcularCargaConTramos(1_000_000, { modo, porcentajePb: pb, tramos: tramosFinales }) : null;
  const cambiarTramo = (i: number, cambio: Partial<{ desde: string; porcentaje: string }>) => setTramos((lista) => lista.map((t, j) => (j === i ? { ...t, ...cambio } : t)));
  const impuestosLiquidacion = leerImpuestos(impLiquidacion);
  const montosLeidos = Object.fromEntries(Object.entries(montos).map(([k, v]) => [k, leerPesos(v)])) as Record<keyof typeof montos, number | null>;
  const cantidadPendientes = Number(pendientes);
  const fondoLeido = leerPesos(fondo);
  const invalido = fondoLeido === null || pb === null || !tramosFinales || !impuestosLiquidacion || Object.values(montosLeidos).some((v) => v === null) || !Number.isInteger(cantidadPendientes) || cantidadPendientes < 1 || cantidadPendientes > 10;
  const cambiaComision = pb !== config.comision.porcentajePb || modo !== config.comision.modo || cambiaTramos;

  async function enviar() {
    if (invalido) return;
    const resultado = await guardar.ejecutar({
      comision: { modo, porcentajePb: pb!, tramos: tramosFinales! },
      rendicion: { diasCorte },
      montos: montosLeidos as Config['montos'],
      cuentasPendientesMaximas: cantidadPendientes,
      liquidacion: { impuestos: impuestosLiquidacion! },
      caja: { fondoExtracciones: fondoLeido! },
      horario,
      whatsapp: whatsapp.replace(/\D/g, ''),
      seguridad: { sesionesStaff: Number(sesionesStaff), inactividadStaff: Number(inactividadStaff), inactividadJugador: Number(inactividadJugador) },
    });
    setConfirmar(false);
    if (resultado) {
      setGuardado(true);
      alGuardar(resultado.valor);
    }
  }

  function alEnviar(evento: FormEvent) {
    evento.preventDefault();
    setGuardado(false);
    if (cambiaComision) setConfirmar(true);
    else void enviar();
  }

  const campoMonto = (clave: keyof typeof montos, etiqueta: string, ayuda?: string) => (
    <CampoFormulario
      etiqueta={etiqueta}
      inputMode="decimal"
      value={montos[clave]}
      onChange={(e) => setMontos({ ...montos, [clave]: e.target.value })}
      ayuda={ayuda}
      error={montosLeidos[clave] === null ? 'Monto inválido' : undefined}
    />
  );

  return (
    <form className={clases.pila} onSubmit={alEnviar} noValidate hidden={seccion === 'plataformas'}>
      {guardar.error ? <Aviso tipo="error">{guardar.error.message}</Aviso> : null}
      {guardado ? <Aviso tipo="ok">Configuración guardada. Los pedidos nuevos ya usan estos valores.</Aviso> : null}

      {seccion === 'comisiones' ? (
        <>
      <section className={clases.tarjeta} aria-labelledby="t-comision">
        <h2 id="t-comision">Comisión a jugadores</h2>
        <p className={clases.explicacion}>Cambiarla no modifica los pedidos ya creados: cada uno guarda la comisión con la que se calculó.</p>
        <div className={clases.dosCampos}>
          <SelectorFormulario
            etiqueta="Modo"
            opciones={[
              { valor: 'recargo', texto: 'Recargo: el jugador paga el ticket + el porcentaje' },
              { valor: 'descuento', texto: 'Descuento: el porcentaje sale de lo que transfiere' },
            ]}
            value={modo}
            onChange={(e) => setModo(e.target.value as Config['comision']['modo'])}
          />
          <CampoFormulario
            etiqueta="Porcentaje"
            ayuda={tramos.length ? 'Desde $ 0 hasta el primer tramo.' : undefined}
            inputMode="decimal"
            value={pct}
            onChange={(e) => setPct(escribirPorcentaje(e.target.value))}
            error={pb === null ? 'Entre 0 y 50' : undefined}
          />
        </div>
        <fieldset className={clases.impuestos}>
          <legend>Porcentaje por monto transferido</legend>
          <p className={clases.explicacion}>
            Cada tramo rige desde ese monto (inclusive) en adelante, según lo que transfiere el jugador, y el porcentaje va sobre todo el monto. Sin tramos, es el mismo
            porcentaje para todas las cargas. Es igual para todas las plataformas.
          </p>
          {tramos.map((t, i) => (
            <div key={i} className={clases.impuesto}>
              <CampoFormulario
                etiqueta="Desde ($)"
                inputMode="decimal"
                value={t.desde}
                onChange={(e) => cambiarTramo(i, { desde: e.target.value })}
                error={!tramosLeidos[i]!.desde ? 'Más de $ 0' : desdeRepetido(i) ? 'Ya hay un tramo con ese monto' : undefined}
              />
              <CampoFormulario etiqueta="%" inputMode="decimal" value={t.porcentaje} onChange={(e) => cambiarTramo(i, { porcentaje: escribirPorcentaje(e.target.value) })} error={tramosLeidos[i]!.pb === null ? 'Entre 0 y 50' : undefined} />
              <Boton variante="secundario" onClick={() => setTramos((lista) => lista.filter((_, j) => j !== i))} aria-label={`Quitar el tramo desde ${t.desde || 'sin monto'}`}>
                Quitar
              </Boton>
            </div>
          ))}
          {tramos.length < 20 ? (
            <Boton variante="secundario" onClick={() => setTramos((lista) => [...lista, { desde: '', porcentaje: pct }])}>
              Agregar tramo
            </Boton>
          ) : null}
          {pb !== null && tramosFinales?.length ? <p className={clases.explicacion}>{textoTramos(pb, tramosFinales)}</p> : null}
        </fieldset>
        {ejemplo ? (
          <p className={clases.explicacion}>
            Ejemplo con {formatearPesos(1_000_000)} ({porcentaje(ejemplo.porcentaje)} %): transfiere <strong>{formatearPesos(ejemplo.pagado)}</strong>, se le cargan <strong>{formatearPesos(ejemplo.ticket)}</strong>{' '}
            (le llegan enteros) y la ganancia es <strong>{formatearPesos(ejemplo.ganancia)}</strong>.{' '}
            {modo === 'descuento' ? 'El porcentaje sale de lo que transfiere el jugador y el resto se le carga.' : 'El porcentaje va sobre el ticket y el jugador lo paga encima.'}
          </p>
        ) : null}
      </section>

      <section className={clases.tarjeta} aria-labelledby="t-rendicion">
        <h2 id="t-rendicion">Rendición a la plataforma</h2>
        <p className={clases.explicacion}>
          Los días en que corta la rendición: se rinde todo lo de antes de las 00:00 de ese día (con martes y viernes, el martes se rinde hasta el lunes 23:59 y el viernes, hasta el
          jueves 23:59). Sin ningún día, se rinde cuando quieran, hasta ese momento. Lo que retiene cada plataforma y la comisión que les paga se configuran en Plataformas.
        </p>
        <fieldset className={clases.dias} aria-label="Días de corte">
          {DIAS_SEMANA.map((texto, dia) => (
            <label key={dia} className={clases.dia}>
              <input type="checkbox" checked={diasCorte.includes(dia)} onChange={(e) => setDiasCorte(e.target.checked ? [...diasCorte, dia].sort((a, b) => a - b) : diasCorte.filter((d) => d !== dia))} />
              {texto}
            </label>
          ))}
        </fieldset>
        <p className={clases.explicacion}>
          {diasCorte.length === 0 ? 'Rendición libre: no hay días fijos.' : `Corta ${new Intl.ListFormat('es', { type: 'conjunction' }).format(diasCorte.map((d) => `el ${DIAS_SEMANA[d]!.toLowerCase()}`))} a las 00:00.`}
        </p>
      </section>

      <section className={clases.tarjeta} aria-labelledby="t-liquidacion">
        <h2 id="t-liquidacion">Impuestos de la liquidación</h2>
        <p className={clases.explicacion}>
          La liquidación es de toda la caja (no de una plataforma), por eso sus impuestos van acá. Se calculan sobre lo que se saca y salen de la caja en un movimiento aparte.
          Por ahora no hay ninguno. Los de la carga, la extracción y la rendición son de cada plataforma (Plataformas → Impuestos y comisiones).
        </p>
        <EditorImpuestos titulo="Impuestos al liquidar" filas={impLiquidacion} alCambiar={setImpLiquidacion} placeholder="Ej.: Débitos y créditos" />
      </section>

        </>
      ) : null}

      {seccion === 'montos' ? (
      <section className={clases.tarjeta} aria-labelledby="t-montos">
        <h2 id="t-montos">Montos (en pesos)</h2>
        <div className={clases.dosCampos}>
          {campoMonto('cargaMinima', 'Carga mínima')}
          {campoMonto('cargaMaxima', 'Carga máxima')}
          {campoMonto('retiroMinimo', 'Retiro mínimo')}
          {campoMonto('retiroConAprobacionDesde', 'Retiros con aprobación desde', 'Desde este monto, un supervisor tiene que aprobarlo.')}
          <CampoFormulario
            etiqueta="Cuentas sin verificar por jugador"
            inputMode="numeric"
            value={pendientes}
            onChange={(e) => setPendientes(e.target.value)}
            error={invalido && (cantidadPendientes < 1 || cantidadPendientes > 10 || !Number.isInteger(cantidadPendientes)) ? 'Entre 1 y 10' : undefined}
          />
          <CampoFormulario
            etiqueta="Fondo de Mercado Pago para extracciones"
            ayuda="Cuenta aparte con la que se pagan los retiros; al cerrar cada turno se le devuelve desde el banco lo pagado. Se controla en el arqueo. Con 0 no se usa."
            inputMode="decimal"
            value={fondo}
            onChange={(e) => setFondo(e.target.value)}
            error={fondoLeido === null ? 'Escribí un monto válido' : undefined}
          />
        </div>
      </section>

      ) : null}

      {seccion === 'atencion' ? (
      <section className={clases.tarjeta} aria-labelledby="t-pago">
        <h2 id="t-pago">Atención</h2>
        <p className={clases.explicacion}>
          Los ve el jugador en la landing y en su cuenta. Los alias o CBU donde transfieren están en <Link to="/panel/cuentas-cobro">Cuentas de cobro</Link>.
        </p>
        <div className={clases.dosCampos}>
          <CampoFormulario etiqueta="Horario de atención" value={horario} onChange={(e) => setHorario(e.target.value)} placeholder="Todos los días de 10 a 2" />
          <CampoFormulario
            etiqueta="WhatsApp de atención"
            inputMode="tel"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="5491155550000"
            ayuda="Con código de país, solo números. Lo usa el botón de la landing."
            error={guardar.error?.delCampo('whatsapp')}
          />
        </div>
      </section>

      ) : null}

      {seccion === 'seguridad' ? (
        <section className={clases.tarjeta} aria-labelledby="t-seguridad">
          <h2 id="t-seguridad">Sesiones del staff</h2>
          <p className={clases.explicacion}>
            Cuántos dispositivos puede tener abiertos a la vez cada persona del staff. Si ingresa en uno más, se cierra el más viejo y esa pantalla
            avisa por qué. Con 1, una cuenta no se puede compartir sin que se note: el turno, la caja y la auditoría quedan a nombre de quien
            realmente opera.
          </p>
          <div className={clases.dosCampos}>
            <SelectorFormulario
              etiqueta="Sesiones simultáneas por persona"
              value={sesionesStaff}
              onChange={(e) => setSesionesStaff(e.target.value)}
              opciones={[
                { valor: '1', texto: '1 (recomendado)' },
                { valor: '2', texto: '2 (por ejemplo, compu y celular)' },
                { valor: '3', texto: '3' },
              ]}
              ayuda="Rige desde el próximo ingreso de cada persona. Las sesiones de cada uno se ven y se cierran desde su ficha en Staff."
            />
          </div>
          <h2 id="t-inactividad">Cierre por inactividad</h2>
          <p className={clases.explicacion}>
            Si nadie usa la pantalla (tocar, escribir o scrollear) durante ese tiempo, la sesión se cierra y hay que volver a ingresar. Un minuto
            antes aparece el aviso “¿Seguís ahí?”. Los pedidos que entran solos a la cola no cuentan como uso: una cola abierta sin nadie
            mirándola también se cierra.
          </p>
          <div className={clases.dosCampos}>
            <SelectorFormulario
              etiqueta="Staff"
              value={inactividadStaff}
              onChange={(e) => setInactividadStaff(e.target.value)}
              opciones={opcionesInactividad(inactividadStaff, [15, 30, 60, 120, 240])}
              ayuda="Recomendado: 30 minutos."
            />
            <SelectorFormulario
              etiqueta="Jugadores"
              value={inactividadJugador}
              onChange={(e) => setInactividadJugador(e.target.value)}
              opciones={opcionesInactividad(inactividadJugador, [30, 60, 240, 1440])}
              ayuda="Su sesión dura 7 días como máximo. Sin límite es lo más cómodo para ellos."
            />
          </div>
        </section>
      ) : null}

      <div className={clases.acciones}>
        {config.actualizadoEn ? (
          <span className={clases.total}>
            Último cambio: {formatearFecha(config.actualizadoEn)} {formatearHora(config.actualizadoEn)}
          </span>
        ) : null}
        <Boton type="submit" tamano="lg" cargando={guardar.cargando} disabled={invalido}>
          Guardar configuración
        </Boton>
      </div>
      {confirmar ? (
        <ModalConfirmacion titulo="¿Cambiás la comisión?" textoConfirmar="Sí, cambiar" cargando={guardar.cargando} alConfirmar={() => void enviar()} alCerrar={() => setConfirmar(false)}>
          <p>
            Pasa de {textoTramos(config.comision.porcentajePb, tramosGuardados)} ({config.comision.modo}) a{' '}
            <strong>
              {pb !== null && tramosFinales ? textoTramos(pb, tramosFinales) : `${pct} %`} ({modo})
            </strong>
            . Aplica a los pedidos nuevos desde ahora; los anteriores no cambian.
          </p>
        </ModalConfirmacion>
      ) : null}
    </form>
  );
}

function Plataformas() {
  const { datos, error, recargar } = useConsulta(administracion.plataformas, []);
  const [nombre, setNombre] = useState('');
  const alta = useAccion(administracion.crearPlataforma);
  const cambio = useAccion(administracion.editarPlataforma);
  const [desactivar, setDesactivar] = useState<Plataforma | null>(null);
  const [editando, setEditando] = useState<Plataforma | null>(null);

  async function crear(evento: FormEvent) {
    evento.preventDefault();
    if (await alta.ejecutar(nombre)) {
      setNombre('');
      recargar();
    }
  }

  async function cambiarEstado(p: Plataforma) {
    const resultado = await cambio.ejecutar(p.id, { activa: !p.activa });
    setDesactivar(null);
    if (resultado) recargar();
  }

  const fallo = error ?? alta.error ?? cambio.error;
  return (
    <section className={clases.tarjeta} aria-labelledby="t-plataformas">
      <h2 id="t-plataformas">Plataformas</h2>
      <p className={clases.explicacion}>
        Donde se carga el saldo. Siempre tiene que quedar al menos una activa. Cada una tiene sus impuestos y comisiones por etapa: carga (impuestos del banco),
        extracción (comisión de retiro e impuestos) y rendición (la comisión que le paga a la agencia y sus impuestos).
      </p>
      {fallo ? <Aviso tipo="error">{fallo.message}</Aviso> : null}
      {datos?.map((p) => (
        <div key={p.id} className={clases.accion}>
          <p>
            <strong>{p.nombre}</strong>
            {p._count.pedidos} pedidos · {textoFacturacion(p)}
          </p>
          <span className={clases.filaBotones}>
            {p.activa ? <Etiqueta tono="ok">Activa</Etiqueta> : <Etiqueta>Inactiva</Etiqueta>}
            <Boton variante="secundario" onClick={() => setEditando(p)}>
              Impuestos y comisiones
            </Boton>
            <Boton variante="secundario" onClick={() => (p.activa ? setDesactivar(p) : void cambiarEstado(p))}>
              {p.activa ? 'Desactivar' : 'Activar'}
            </Boton>
          </span>
        </div>
      ))}
      <form className={clases.filaBotones} onSubmit={crear} noValidate>
        <CampoFormulario etiqueta="Nueva plataforma" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <Boton type="submit" variante="secundario" icono={<Plus size={18} aria-hidden="true" />} cargando={alta.cargando} disabled={nombre.trim().length < 2}>
          Agregar
        </Boton>
      </form>
      {desactivar ? (
        <ModalConfirmacion titulo={`Desactivar ${desactivar.nombre}`} textoConfirmar="Desactivar" variante="peligro" cargando={cambio.cargando} alConfirmar={() => void cambiarEstado(desactivar)} alCerrar={() => setDesactivar(null)}>
          <p>No se van a poder registrar pedidos nuevos en esta plataforma. Los existentes no cambian.</p>
        </ModalConfirmacion>
      ) : null}
      {editando ? (
        <ModalFacturacion
          plataforma={editando}
          alCerrar={() => setEditando(null)}
          alGuardar={() => {
            setEditando(null);
            recargar();
          }}
        />
      ) : null}
    </section>
  );
}

const listaImpuestos = (lista: ImpuestoComision[]) => lista.map((i) => `${i.nombre} ${porcentaje(i.pb)} %`).join(', ');

const textoFacturacion = (p: Plataforma) => {
  const partes = [
    ...(p.impuestosCarga.length ? [`carga: ${listaImpuestos(p.impuestosCarga)}`] : []),
    ...(p.comisionRetiroPb > 0 ? [`comisión de retiro ${porcentaje(p.comisionRetiroPb)} %`] : []),
    ...(p.impuestosExtraccion.length ? [`extracción: ${listaImpuestos(p.impuestosExtraccion)}`] : []),
    ...(p.retencionPb > 0 ? [`retiene ${porcentaje(p.retencionPb)} % ${p.retencionIncluida ? '(incluido)' : '(sobre lo cargado)'}`] : []),
    ...(p.comisionPb > 0 ? [`paga ${porcentaje(p.comisionPb)} % del neto`] : []),
    ...(p.impuestosComision.length ? [`impuestos de la comisión: ${listaImpuestos(p.impuestosComision)}`] : []),
  ];
  return partes.length ? partes.join(' · ') : 'sin impuestos ni comisiones';
};

/** Ejemplo del modal: transfieren $ 100.000 con 3 % de descuento (neto $ 97.000). */
const EJEMPLO_TRANSFERIDO = 10_000_000;
const EJEMPLO_NETO = 9_700_000;

type FilaImpuesto = { nombre: string; porcentaje: string };
const aFilas = (lista: ImpuestoComision[]): FilaImpuesto[] => lista.map((i) => ({ nombre: i.nombre, porcentaje: porcentaje(i.pb) }));
/** Lee las filas del editor; null si alguna está mal. */
function leerImpuestos(filas: FilaImpuesto[]): ImpuestoComision[] | null {
  const lista = filas.map((i) => ({ nombre: i.nombre.trim(), pb: leerPorcentaje(i.porcentaje) }));
  return lista.every((i) => i.nombre && i.pb !== null) ? lista.map((i) => ({ nombre: i.nombre, pb: i.pb! })) : null;
}

/** Lista editable de impuestos de una etapa (nombre y %). */
function EditorImpuestos({ titulo, filas, alCambiar, ayuda, placeholder }: { titulo: string; filas: FilaImpuesto[]; alCambiar: (f: FilaImpuesto[]) => void; ayuda?: string; placeholder: string }) {
  const cambiar = (i: number, cambio: Partial<FilaImpuesto>) => alCambiar(filas.map((x, j) => (j === i ? { ...x, ...cambio } : x)));
  return (
    <fieldset className={clases.impuestos}>
      <legend>{titulo}</legend>
      {filas.length === 0 ? <p className={clases.explicacion}>Sin impuestos.</p> : null}
      {filas.map((imp, i) => (
        <div key={i} className={clases.impuesto}>
          <CampoFormulario etiqueta="Impuesto" placeholder={placeholder} value={imp.nombre} maxLength={40} onChange={(e) => cambiar(i, { nombre: e.target.value })} error={imp.nombre.trim() ? undefined : 'Poné el nombre'} />
          <CampoFormulario etiqueta="%" inputMode="decimal" value={imp.porcentaje} onChange={(e) => cambiar(i, { porcentaje: escribirPorcentaje(e.target.value) })} error={leerPorcentaje(imp.porcentaje) === null ? 'Entre 0 y 50' : undefined} />
          <Boton variante="secundario" onClick={() => alCambiar(filas.filter((_, j) => j !== i))} aria-label={`Quitar ${imp.nombre || 'impuesto'}`}>
            Quitar
          </Boton>
        </div>
      ))}
      {filas.length < 10 ? (
        <Boton variante="secundario" onClick={() => alCambiar([...filas, { nombre: '', porcentaje: '0' }])}>
          Agregar impuesto
        </Boton>
      ) : null}
      {ayuda ? <p className={clases.explicacion}>{ayuda}</p> : null}
    </fieldset>
  );
}

const ETAPAS = [
  { clave: 'carga', texto: 'Carga' },
  { clave: 'extraccion', texto: 'Extracción' },
  { clave: 'rendicion', texto: 'Rendición' },
] as const;
type Etapa = (typeof ETAPAS)[number]['clave'];

/**
 * Reglas de la plataforma por etapa. Carga: impuestos del banco sobre lo transferido. Extracción: comisión de
 * retiro e impuestos del banco sobre lo que se transfiere. Rendición: comisión para la agencia sobre el neto,
 * sus impuestos y la retención. Los pedidos ya hechos guardan los suyos.
 */
function ModalFacturacion({ plataforma, alCerrar, alGuardar }: { plataforma: Plataforma; alCerrar: () => void; alGuardar: () => void }) {
  const [etapa, setEtapa] = useState<Etapa>('carga');
  const [impCarga, setImpCarga] = useState(aFilas(plataforma.impuestosCarga));
  const [retiroPct, setRetiroPct] = useState(porcentaje(plataforma.comisionRetiroPb));
  const [retiroDias, setRetiroDias] = useState(String(plataforma.retiroDiasSinCarga));
  const [impExtraccion, setImpExtraccion] = useState(aFilas(plataforma.impuestosExtraccion));
  const [retencion, setRetencion] = useState(porcentaje(plataforma.retencionPb));
  const [incluida, setIncluida] = useState(plataforma.retencionIncluida);
  const [comision, setComision] = useState(porcentaje(plataforma.comisionPb));
  const [impComision, setImpComision] = useState(aFilas(plataforma.impuestosComision));
  const guardar = useAccion(administracion.editarPlataforma);

  const impuestosCarga = leerImpuestos(impCarga);
  const comisionRetiroPb = leerPorcentaje(retiroPct);
  const diasSinCarga = Number(retiroDias);
  const diasValidos = /^\d+$/.test(retiroDias.trim()) && Number.isInteger(diasSinCarga) && diasSinCarga >= 0 && diasSinCarga <= 365;
  const impuestosExtraccion = leerImpuestos(impExtraccion);
  const retencionPb = leerPorcentaje(retencion);
  const comisionPb = leerPorcentaje(comision);
  const impuestosComision = leerImpuestos(impComision);
  const errores: Record<Etapa, boolean> = {
    carga: !impuestosCarga,
    extraccion: comisionRetiroPb === null || !diasValidos || !impuestosExtraccion,
    rendicion: retencionPb === null || comisionPb === null || !impuestosComision,
  };
  const valido = !Object.values(errores).some(Boolean);

  // Ejemplo de la carga: el banco descuenta sus impuestos de lo transferido; el descuento al jugador los cubre (o no).
  const ejemploCarga = impuestosCarga ? calcularImpuestos(EJEMPLO_TRANSFERIDO, impuestosCarga).total : null;
  const ejemploComision = comisionPb !== null && impuestosComision ? liquidarComision(aplicarPorcentaje(EJEMPLO_NETO, comisionPb), impuestosComision) : null;

  async function confirmar() {
    if (!valido) return;
    const datos = {
      impuestosCarga: impuestosCarga!,
      comisionRetiroPb: comisionRetiroPb!,
      retiroDiasSinCarga: diasSinCarga,
      impuestosExtraccion: impuestosExtraccion!,
      retencionPb: retencionPb!,
      retencionIncluida: incluida,
      comisionPb: comisionPb!,
      impuestosComision: impuestosComision!,
    };
    if (await guardar.ejecutar(plataforma.id, datos)) alGuardar();
  }

  return (
    <ModalConfirmacion
      titulo={`Impuestos y comisiones de ${plataforma.nombre}`}
      textoConfirmar="Guardar"
      cargando={guardar.cargando}
      confirmarDeshabilitado={!valido}
      alCerrar={alCerrar}
      alConfirmar={() => void confirmar()}
    >
      <div className={clases.pestanas} role="tablist" aria-label="Etapas">
        {ETAPAS.map((e) => (
          <button
            key={e.clave}
            type="button"
            role="tab"
            id={`etapa-${e.clave}`}
            aria-selected={etapa === e.clave}
            aria-controls={`panel-${e.clave}`}
            className={clases.pestana}
            onClick={() => setEtapa(e.clave)}
          >
            {e.texto}
            {errores[e.clave] ? ' (revisar)' : ''}
          </button>
        ))}
      </div>
      <p className={clases.explicacion}>Los pedidos ya hechos no cambian: cada uno guarda los suyos.</p>

      {etapa === 'carga' ? (
        <div role="tabpanel" id="panel-carga" aria-labelledby="etapa-carga" className={clases.pila}>
          <EditorImpuestos
            titulo="Impuestos del banco sobre lo que transfiere el jugador"
            filas={impCarga}
            alCambiar={setImpCarga}
            placeholder="Ej.: Débitos y créditos"
            ayuda="Se descuentan al recibir la transferencia y salen de la caja con el turno (o con la carga, si es sin turno). Las cargas en efectivo no los tienen. Palpitos: 2,5 y 0,6."
          />
          {ejemploCarga ? (
            <p className={clases.explicacion}>
              Ejemplo: transfieren {formatearPesos(EJEMPLO_TRANSFERIDO)} → el banco descuenta <strong>{formatearPesos(ejemploCarga)}</strong>.
            </p>
          ) : null}
        </div>
      ) : null}

      {etapa === 'extraccion' ? (
        <div role="tabpanel" id="panel-extraccion" aria-labelledby="etapa-extraccion" className={clases.pila}>
          <div className={clases.dosCampos}>
            <CampoFormulario
              etiqueta="Comisión de retiro (%)"
              ayuda="Ingreso de la agencia: se cobra a quien retira sin haber cargado con ustedes y se descuenta de lo que se le transfiere. Con 0 no se cobra."
              inputMode="decimal"
              value={retiroPct}
              onChange={(e) => setRetiroPct(escribirPorcentaje(e.target.value))}
              error={comisionRetiroPb === null ? 'Entre 0 y 50' : undefined}
            />
            <CampoFormulario
              etiqueta="Sin cargas en los últimos (días)"
              ayuda="Días enteros. 0 = solo si nunca cargó con ustedes."
              inputMode="numeric"
              value={retiroDias}
              onChange={(e) => setRetiroDias(e.target.value)}
              error={diasValidos ? undefined : /[.,]/.test(retiroDias) ? 'Días enteros, sin coma (0 a 365). El % va en Comisión de retiro.' : 'Días enteros, de 0 a 365'}
            />
          </div>
          {comisionRetiroPb ? (
            <p className={clases.explicacion}>
              Ejemplo: pide {formatearPesos(1_000_000)}, se le transfieren <strong>{formatearPesos(1_000_000 - aplicarPorcentaje(1_000_000, comisionRetiroPb))}</strong>.
            </p>
          ) : null}
          <EditorImpuestos
            titulo="Impuestos del banco sobre lo que se le transfiere"
            filas={impExtraccion}
            alCambiar={setImpExtraccion}
            placeholder="Ej.: Débitos y créditos"
            ayuda="Salen de la caja con el turno. Los retiros en efectivo no los tienen."
          />
        </div>
      ) : null}

      {etapa === 'rendicion' ? (
        <div role="tabpanel" id="panel-rendicion" aria-labelledby="etapa-rendicion" className={clases.pila}>
          <CampoFormulario
            etiqueta="Comisión que le paga a la agencia (% del neto)"
            ayuda="Sobre el neto cargado (las extracciones no la cambian); la paga al rendir. Palpitos: 2,5."
            inputMode="decimal"
            value={comision}
            onChange={(e) => setComision(escribirPorcentaje(e.target.value))}
            error={comisionPb === null ? 'Entre 0 y 50' : undefined}
          />
          <EditorImpuestos titulo="Impuestos que le descuenta a la comisión" filas={impComision} alCambiar={setImpComision} placeholder="Ej.: Ingresos Brutos" ayuda="Palpitos: PyP 2,3 · Ingresos Brutos 6,5 · Provincia 1,5." />
          {ejemploComision ? (
            <p className={clases.explicacion}>
              Ejemplo: neto {formatearPesos(EJEMPLO_NETO)} → comisión {formatearPesos(ejemploComision.bruta)}
              {ejemploComision.totalImpuestos ? `, impuestos ${formatearPesos(ejemploComision.totalImpuestos)}` : ''}, <strong>ganancia de la agencia {formatearPesos(ejemploComision.neta)}</strong>.
            </p>
          ) : null}
          <CampoFormulario
            etiqueta="Retención de la plataforma (%)"
            ayuda="Si la plataforma se queda con un % de lo cargado. Palpitos: 0 (los impuestos sobre lo transferido los paga la agencia)."
            inputMode="decimal"
            value={retencion}
            onChange={(e) => setRetencion(escribirPorcentaje(e.target.value))}
            error={retencionPb === null ? 'Entre 0 y 50' : undefined}
          />
          {retencionPb ? (
            <SelectorFormulario
              etiqueta="Cómo la calcula"
              opciones={[
                { valor: 'incluida', texto: 'Incluida en lo cargado (neto = cargado ÷ (1 + %))' },
                { valor: 'sobre', texto: 'Sobre lo cargado (neto = cargado − el %)' },
              ]}
              value={incluida ? 'incluida' : 'sobre'}
              onChange={(e) => setIncluida(e.target.value === 'incluida')}
            />
          ) : null}
        </div>
      ) : null}
      {guardar.error ? <Aviso tipo="error">{guardar.error.message}</Aviso> : null}
    </ModalConfirmacion>
  );
}

/** Opciones de minutos sin uso ("Sin límite" = 0). Si lo guardado no está en la lista, se agrega. */
function opcionesInactividad(actual: string, minutos: number[]) {
  const valores = [...new Set([0, ...minutos, Number(actual)])].sort((a, b) => a - b);
  const texto = (m: number) => (m === 0 ? 'Sin límite' : m < 60 ? `${m} minutos` : m % 60 === 0 ? (m === 60 ? '1 hora' : m === 1440 ? '1 día' : `${m / 60} horas`) : `${m} minutos`);
  return valores.map((m) => ({ valor: String(m), texto: texto(m) }));
}
