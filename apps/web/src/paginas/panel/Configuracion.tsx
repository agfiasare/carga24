import { aplicarPorcentaje, calcularCarga, formatearPesos, liquidarComision } from '@carga24/shared';
import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { administracion, type Configuracion as Config, type Plataforma } from '../../api/administracion';
import { useAccion } from '../../api/useAccion';
import { useConsulta } from '../../api/useConsulta';
import { formatearFecha, formatearHora, leerPesos } from '../../comun/formato';
import { Aviso, Boton, CampoFormulario, Etiqueta, ModalConfirmacion, SelectorFormulario } from '../../componentes';
import { PaginaPanel, usePermisos } from './PaginaPanel';
import clases from './panel.module.css';

const pesos = (centavos: number) => (centavos / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 });
const porcentaje = (pb: number) => (pb / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 });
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
  const [diasCorte, setDiasCorte] = useState<number[]>(config.rendicion?.diasCorte ?? [2, 5]);
  const [montos, setMontos] = useState({
    cargaMinima: pesos(config.montos.cargaMinima),
    cargaMaxima: pesos(config.montos.cargaMaxima),
    retiroMinimo: pesos(config.montos.retiroMinimo),
    retiroConAprobacionDesde: pesos(config.montos.retiroConAprobacionDesde),
  });
  const [pendientes, setPendientes] = useState(String(config.cuentasPendientesMaximas));
  const [fondo, setFondo] = useState(pesos(config.caja?.fondoExtracciones ?? 0));
  const [retiroPct, setRetiroPct] = useState(porcentaje(config.retiro?.comisionPb ?? 0));
  const [retiroDias, setRetiroDias] = useState(String(config.retiro?.diasSinCarga ?? 0));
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
  const retiroPb = leerPorcentaje(retiroPct);
  const diasSinCarga = Number(retiroDias);
  const diasInvalidos = !Number.isInteger(diasSinCarga) || diasSinCarga < 0 || diasSinCarga > 365;
  const montosLeidos = Object.fromEntries(Object.entries(montos).map(([k, v]) => [k, leerPesos(v)])) as Record<keyof typeof montos, number | null>;
  const cantidadPendientes = Number(pendientes);
  const fondoLeido = leerPesos(fondo);
  const invalido = fondoLeido === null || pb === null || retiroPb === null || diasInvalidos || Object.values(montosLeidos).some((v) => v === null) || !Number.isInteger(cantidadPendientes) || cantidadPendientes < 1 || cantidadPendientes > 10;
  const cambiaComision = pb !== config.comision.porcentajePb || modo !== config.comision.modo;
  const ejemplo = pb !== null ? calcularCarga(1_000_000, pb, modo) : null;

  async function enviar() {
    if (invalido) return;
    const resultado = await guardar.ejecutar({
      comision: { modo, porcentajePb: pb! },
      rendicion: { diasCorte },
      montos: montosLeidos as Config['montos'],
      cuentasPendientesMaximas: cantidadPendientes,
      retiro: { comisionPb: retiroPb!, diasSinCarga },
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
          <CampoFormulario etiqueta="Porcentaje" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} error={pb === null ? 'Entre 0 y 50' : undefined} />
        </div>
        {ejemplo ? (
          <p className={clases.explicacion}>
            Ejemplo con {formatearPesos(1_000_000)}: transfiere <strong>{formatearPesos(ejemplo.pagado)}</strong>, se le cargan <strong>{formatearPesos(ejemplo.ticket)}</strong>{' '}
            (le llegan enteros) y la ganancia es <strong>{formatearPesos(ejemplo.ganancia)}</strong>.{' '}
            {modo === 'descuento' ? 'El porcentaje sale de lo que transfiere el jugador y el resto se le carga.' : 'El porcentaje va sobre el ticket y el jugador lo paga encima.'}
          </p>
        ) : null}
      </section>

      <section className={clases.tarjeta} aria-labelledby="t-retiro">
        <h2 id="t-retiro">Comisión de retiro</h2>
        <p className={clases.explicacion}>Se cobra a quien pide un retiro sin haber cargado con ustedes y se descuenta de lo que se le transfiere. Con 0 % no se cobra.</p>
        <div className={clases.dosCampos}>
          <CampoFormulario etiqueta="Porcentaje de retiro" inputMode="decimal" value={retiroPct} onChange={(e) => setRetiroPct(e.target.value)} error={retiroPb === null ? 'Entre 0 y 50' : undefined} />
          <CampoFormulario
            etiqueta="Sin cargas en los últimos (días)"
            ayuda="0 = solo si nunca cargó con ustedes."
            inputMode="numeric"
            value={retiroDias}
            onChange={(e) => setRetiroDias(e.target.value)}
            error={diasInvalidos ? 'Entre 0 y 365' : undefined}
          />
        </div>
        {retiroPb ? (
          <p className={clases.explicacion}>
            Ejemplo: pide {formatearPesos(1_000_000)}, se le transfieren <strong>{formatearPesos(1_000_000 - Math.round((1_000_000 * retiroPb) / 10_000))}</strong>.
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
            Pasa de {porcentaje(config.comision.porcentajePb)} % ({config.comision.modo}) a{' '}
            <strong>
              {pct} % ({modo})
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
        Donde se carga el saldo. Siempre tiene que quedar al menos una activa. Cada una factura a su manera: lo que retiene de lo cargado y la comisión que le paga a la
        agencia sobre el neto.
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
              Facturación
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

const textoFacturacion = (p: Plataforma) => {
  const partes = [
    ...(p.retencionPb > 0 ? [`retiene ${porcentaje(p.retencionPb)} % ${p.retencionIncluida ? '(incluido)' : '(sobre lo cargado)'}`] : []),
    ...(p.comisionPb > 0 ? [`paga ${porcentaje(p.comisionPb)} % de lo rendido`] : []),
    ...(p.impuestosComision.length ? [`impuestos ${p.impuestosComision.map((i) => `${i.nombre} ${porcentaje(i.pb)} %`).join(', ')}`] : []),
  ];
  return partes.length ? partes.join(' · ') : 'sin retención ni comisión';
};

/** Ejemplo del modal: transfieren $ 100.000 con 3 % de descuento (neto $ 97.000) y se pagan $ 40.000 de premios. */
const EJEMPLO = { neto: 9_700_000, extracciones: 4_000_000 };

/**
 * Cómo factura la plataforma: retención, comisión para la agencia sobre lo rendido (neto − extracciones) y los
 * impuestos que le descuenta a esa comisión. Los pedidos ya hechos guardan la suya.
 */
function ModalFacturacion({ plataforma, alCerrar, alGuardar }: { plataforma: Plataforma; alCerrar: () => void; alGuardar: () => void }) {
  const [retencion, setRetencion] = useState(porcentaje(plataforma.retencionPb));
  const [incluida, setIncluida] = useState(plataforma.retencionIncluida);
  const [comision, setComision] = useState(porcentaje(plataforma.comisionPb));
  const [impuestos, setImpuestos] = useState(plataforma.impuestosComision.map((i) => ({ nombre: i.nombre, porcentaje: porcentaje(i.pb) })));
  const guardar = useAccion(administracion.editarPlataforma);
  const retencionPb = leerPorcentaje(retencion);
  const comisionPb = leerPorcentaje(comision);
  const impuestosPb = impuestos.map((i) => ({ nombre: i.nombre.trim(), pb: leerPorcentaje(i.porcentaje) }));
  const impuestosValidos = impuestosPb.every((i) => i.nombre && i.pb !== null);
  const valido = retencionPb !== null && comisionPb !== null && impuestosValidos;
  const ejemplo =
    comisionPb !== null && impuestosValidos
      ? liquidarComision(aplicarPorcentaje(EJEMPLO.neto - EJEMPLO.extracciones, comisionPb), impuestosPb.map((i) => ({ nombre: i.nombre, pb: i.pb! })))
      : null;
  const cambiarImpuesto = (i: number, cambio: Partial<{ nombre: string; porcentaje: string }>) => setImpuestos((lista) => lista.map((x, j) => (j === i ? { ...x, ...cambio } : x)));

  async function confirmar() {
    if (!valido) return;
    const datos = { retencionPb, retencionIncluida: incluida, comisionPb, impuestosComision: impuestosPb.map((i) => ({ nombre: i.nombre, pb: i.pb! })) };
    if (await guardar.ejecutar(plataforma.id, datos)) alGuardar();
  }

  return (
    <ModalConfirmacion
      titulo={`Facturación de ${plataforma.nombre}`}
      textoConfirmar="Guardar"
      cargando={guardar.cargando}
      confirmarDeshabilitado={!valido}
      alCerrar={alCerrar}
      alConfirmar={() => void confirmar()}
    >
      <p className={clases.explicacion}>Los pedidos ya hechos no cambian.</p>
      <CampoFormulario
        etiqueta="Comisión que le paga a la agencia (% de lo rendido)"
        ayuda="Sobre neto − extracciones del período. Palpitos: 2,5."
        inputMode="decimal"
        value={comision}
        onChange={(e) => setComision(e.target.value)}
        error={comisionPb === null ? 'Entre 0 y 50' : undefined}
      />
      <fieldset className={clases.impuestos}>
        <legend>Impuestos que le descuenta a la comisión</legend>
        {impuestos.length === 0 ? <p className={clases.explicacion}>Sin impuestos.</p> : null}
        {impuestos.map((imp, i) => (
          <div key={i} className={clases.impuesto}>
            <CampoFormulario etiqueta="Impuesto" placeholder="Ej.: Ingresos Brutos" value={imp.nombre} maxLength={40} onChange={(e) => cambiarImpuesto(i, { nombre: e.target.value })} error={imp.nombre.trim() ? undefined : 'Poné el nombre'} />
            <CampoFormulario etiqueta="%" inputMode="decimal" value={imp.porcentaje} onChange={(e) => cambiarImpuesto(i, { porcentaje: e.target.value })} error={leerPorcentaje(imp.porcentaje) === null ? 'Entre 0 y 50' : undefined} />
            <Boton variante="secundario" onClick={() => setImpuestos((lista) => lista.filter((_, j) => j !== i))} aria-label={`Quitar ${imp.nombre || 'impuesto'}`}>
              Quitar
            </Boton>
          </div>
        ))}
        {impuestos.length < 10 ? (
          <Boton variante="secundario" onClick={() => setImpuestos((lista) => [...lista, { nombre: '', porcentaje: '0' }])}>
            Agregar impuesto
          </Boton>
        ) : null}
        <p className={clases.explicacion}>Palpitos: PyP 2,3 · Ingresos Brutos 6,5 · Provincia 1,5.</p>
      </fieldset>
      {ejemplo ? (
        <p className={clases.explicacion}>
          Ejemplo: neto {formatearPesos(EJEMPLO.neto)} − extracciones {formatearPesos(EJEMPLO.extracciones)} = {formatearPesos(EJEMPLO.neto - EJEMPLO.extracciones)} rendidos → comisión{' '}
          {formatearPesos(ejemplo.bruta)}
          {ejemplo.totalImpuestos ? `, impuestos ${formatearPesos(ejemplo.totalImpuestos)}` : ''}, <strong>ganancia de la agencia {formatearPesos(ejemplo.neta)}</strong>.
        </p>
      ) : null}
      <CampoFormulario
        etiqueta="Retención de la plataforma (%)"
        ayuda="Si la plataforma se queda con un % de lo cargado. Palpitos: 0 (los impuestos sobre lo transferido los paga la agencia)."
        inputMode="decimal"
        value={retencion}
        onChange={(e) => setRetencion(e.target.value)}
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
