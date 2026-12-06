import { columnaDe, type ColumnaCola } from '@carga24/shared';
import { ArrowDownAZ, Bell, BellOff, Clock, Plus, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pedidos, type Pedido } from '../../../api/pedidos';
import { useAccion } from '../../../api/useAccion';
import { useColaEnVivo, sonarAviso, type AvisoCola } from '../../../api/useColaEnVivo';
import { useConsulta } from '../../../api/useConsulta';
import { formatearHace, formatearHora } from '../../../comun/formato';
import { Aviso, Boton, Campo, Selector, TarjetaPedido } from '../../../componentes';
import { useSesionStaff } from '../../../sesion/sesion';
import { useTurno } from '../caja/turno';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import { coincide } from './busqueda';
import { nombreJugador } from './comun';
import { DetallePedido } from './DetallePedido';
import { ModalAccion, type AccionModal } from './ModalesPedido';
import { NuevoPedido } from './NuevoPedido';
import clases from './cola.module.css';

const COLUMNAS: { clave: ColumnaCola; titulo: string }[] = [
  { clave: 'pendientes', titulo: 'Pendientes' },
  { clave: 'en_proceso', titulo: 'En proceso' },
  { clave: 'por_completar', titulo: 'Por acreditar / pagar' },
  { clave: 'cerrados', titulo: 'Cerrados hoy' },
];

const CLAVE_SONIDO = 'carga24.cola.sonido';
const CLAVE_ORDEN = 'carga24.cola.orden';

/** Orden de cada columna: por llegada (el más viejo primero; en cerrados, el último cerrado) o alfabético por jugador. */
type Orden = 'llegada' | 'az';
type Ordenes = Record<ColumnaCola, Orden>;
const ORDEN_INICIAL: Ordenes = { pendientes: 'llegada', en_proceso: 'llegada', por_completar: 'llegada', cerrados: 'llegada' };

function leerOrdenes(): Ordenes {
  try {
    const guardado = JSON.parse(localStorage.getItem(CLAVE_ORDEN) ?? '{}') as Partial<Ordenes>;
    const ordenes = { ...ORDEN_INICIAL };
    for (const c of Object.keys(ordenes) as ColumnaCola[]) if (guardado[c] === 'az') ordenes[c] = 'az';
    return ordenes;
  } catch {
    return { ...ORDEN_INICIAL };
  }
}

const SIN_BUSQUEDAS: Record<ColumnaCola, string> = { pendientes: '', en_proceso: '', por_completar: '', cerrados: '' };

function leerSonido(): boolean {
  try {
    return localStorage.getItem(CLAVE_SONIDO) !== 'no';
  } catch {
    return true;
  }
}

/** Cola unificada: pedidos web y de WhatsApp, en vivo, con un responsable por columna. */
export function Cola() {
  const { usuario } = useSesionStaff();
  const { tiene } = usePermisos();
  const { datos, error, recargar: recargarCola } = useConsulta(pedidos.cola, []);
  const turno = useTurno();
  const recargarTurno = turno?.recargar;
  // Cada cambio en la cola puede mover el balance del turno.
  const recargar = useCallback(() => {
    recargarCola();
    recargarTurno?.();
  }, [recargarCola, recargarTurno]);
  // Sin turno (y sin el permiso para operar sin turno) se ve todo, pero no se opera. La API también lo controla.
  const conTurno = turno ? turno.puedeOperar : true;
  const [filtroTipo, setFiltroTipo] = useState('');
  const [filtroCanal, setFiltroCanal] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [busquedaColumna, setBusquedaColumna] = useState(SIN_BUSQUEDAS);
  const [ordenes, setOrdenes] = useState(leerOrdenes);
  const campoBusqueda = useRef<HTMLInputElement>(null);
  const [sonido, setSonido] = useState(leerSonido);
  const [nuevos, setNuevos] = useState<Set<number>>(new Set());
  const [modal, setModal] = useState<{ accion: AccionModal; pedido: Pedido } | null>(null);
  const [detalle, setDetalle] = useState<number | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const liberacion = useAccion(pedidos.liberar);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Muchos avisos juntos → una sola recarga.
  const recargarPronto = useCallback(() => {
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(recargar, 250);
  }, [recargar]);

  useColaEnVivo((e: AvisoCola) => {
    recargarPronto();
    if (e.tipo === 'pedido.creado' && e.actorId !== usuario?.id) {
      if (sonido) sonarAviso();
      setNuevos((actual) => new Set(actual).add(e.pedidoId));
      setTimeout(() => setNuevos((actual) => {
        const copia = new Set(actual);
        copia.delete(e.pedidoId);
        return copia;
      }), 8000);
    }
  }, recargar);

  // Las horas relativas ("hace 5 min") se refrescan solas.
  const [, setTic] = useState(0);
  useEffect(() => {
    const intervalo = setInterval(() => setTic((t) => t + 1), 30_000);
    return () => clearInterval(intervalo);
  }, []);

  const visibles = useMemo(
    () => (datos ?? []).filter((p) => (!filtroTipo || p.tipo === filtroTipo) && (!filtroCanal || p.canal === filtroCanal) && coincide(p, busqueda)),
    [datos, filtroTipo, filtroCanal, busqueda],
  );
  // Lo que pasa los filtros de arriba, por columna (para el "3 de 7" de cada una).
  const totalPorColumna = useMemo(() => {
    const grupos: Record<ColumnaCola, number> = { pendientes: 0, en_proceso: 0, por_completar: 0, cerrados: 0 };
    for (const p of visibles) grupos[columnaDe(p.estado)] += 1;
    return grupos;
  }, [visibles]);
  const porColumna = useMemo(() => {
    const grupos: Record<ColumnaCola, Pedido[]> = { pendientes: [], en_proceso: [], por_completar: [], cerrados: [] };
    for (const p of visibles) {
      const columna = columnaDe(p.estado);
      if (coincide(p, busquedaColumna[columna])) grupos[columna].push(p);
    }
    for (const columna of Object.keys(grupos) as ColumnaCola[]) {
      const porLlegada = columna === 'cerrados'
        ? (a: Pedido, b: Pedido) => b.actualizadoEn.localeCompare(a.actualizadoEn)
        : (a: Pedido, b: Pedido) => a.creadoEn.localeCompare(b.creadoEn) || a.id - b.id;
      grupos[columna].sort(
        ordenes[columna] === 'az'
          ? (a, b) => nombreJugador(a).localeCompare(nombreJugador(b), 'es', { sensitivity: 'base', numeric: true }) || porLlegada(a, b)
          : porLlegada,
      );
    }
    return grupos;
  }, [visibles, busquedaColumna, ordenes]);

  function alternarOrden(columna: ColumnaCola) {
    const nuevas: Ordenes = { ...ordenes, [columna]: ordenes[columna] === 'az' ? 'llegada' : 'az' };
    setOrdenes(nuevas);
    try {
      localStorage.setItem(CLAVE_ORDEN, JSON.stringify(nuevas));
    } catch {
      /* sin almacenamiento: queda solo para esta visita */
    }
  }
  const pendientes = (datos ?? []).filter((p) => p.estado === 'pendiente').length;

  useEffect(() => {
    const anterior = document.title;
    document.title = pendientes > 0 ? `(${pendientes}) Cola · Carga24` : 'Cola · Carga24';
    return () => {
      document.title = anterior;
    };
  }, [pendientes]);

  // Atajo: "/" lleva a la búsqueda (si no se está escribiendo en otro campo).
  useEffect(() => {
    function atajo(e: KeyboardEvent) {
      const enCampo = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
      if (e.key === '/' && !enCampo && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        campoBusqueda.current?.focus();
      }
    }
    document.addEventListener('keydown', atajo);
    return () => document.removeEventListener('keydown', atajo);
  }, []);

  function alternarSonido() {
    const nuevo = !sonido;
    setSonido(nuevo);
    try {
      localStorage.setItem(CLAVE_SONIDO, nuevo ? 'si' : 'no');
    } catch {
      /* sin almacenamiento: queda solo para esta visita */
    }
    if (nuevo) sonarAviso();
  }

  async function liberar(p: Pedido) {
    if (await liberacion.ejecutar(p.id)) recargar();
  }

  function accionesDe(p: Pedido) {
    const botones: { texto: string; alHacer: () => void; variante?: 'primario' | 'secundario' | 'peligro' | 'fantasma'; sinTurno?: boolean }[] = [];
    const abrir = (accion: AccionModal) => () => setModal({ accion, pedido: p });
    const mio = p.tomadoPor?.id === usuario?.id;
    switch (p.estado) {
      case 'pendiente':
        if (tiene('pedidos.tomar')) botones.push({ texto: 'Tomar', alHacer: abrir('tomar') });
        if (tiene('pedidos.rechazar')) botones.push({ texto: 'Rechazar', alHacer: abrir('rechazar'), variante: 'fantasma' });
        break;
      case 'en_proceso':
        if (!mio) break;
        if (tiene('pedidos.verificar')) botones.push({ texto: p.tipo === 'carga' ? 'Verificar pago' : 'Validar retiro', alHacer: abrir('verificar') });
        if (tiene('pedidos.rechazar')) {
          botones.push(p.tipo === 'carga' && p.medioPago !== 'efectivo' ? { texto: 'No llegó', alHacer: abrir('no_llego'), variante: 'secundario' } : { texto: 'Rechazar', alHacer: abrir('rechazar'), variante: 'secundario' });
        }
        botones.push({ texto: 'Liberar', alHacer: () => void liberar(p), variante: 'fantasma', sinTurno: true });
        break;
      case 'espera_aprobacion':
        if (tiene('pedidos.aprobar_retiro')) botones.push({ texto: 'Aprobar', alHacer: abrir('aprobar'), sinTurno: true });
        if (tiene('pedidos.aprobar_retiro') && tiene('pedidos.rechazar')) botones.push({ texto: 'Rechazar', alHacer: abrir('rechazar'), variante: 'fantasma' });
        break;
      case 'verificado':
        if (p.tipo === 'carga' && tiene('pedidos.acreditar')) botones.push({ texto: 'Marcar acreditada', alHacer: abrir('acreditar') });
        if (p.tipo === 'retiro' && tiene('pedidos.pagar')) botones.push({ texto: 'Marcar pagado', alHacer: abrir('pagar') });
        break;
    }
    if (botones.length === 0) return undefined;
    return botones.map((b) => (
      <Boton key={b.texto} variante={b.variante ?? 'primario'} onClick={b.alHacer} disabled={!b.sinTurno && !conTurno} title={!b.sinTurno && !conTurno ? 'Iniciá tu turno para operar' : undefined}>
        {b.texto}
      </Boton>
    ));
  }

  return (
    <PaginaPanel
      titulo="Cola de pedidos"
      requiere={['pedidos.ver']}
      acciones={
        <>
          <Boton variante="secundario" onClick={alternarSonido} aria-pressed={sonido} icono={sonido ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}>
            {sonido ? 'Sonido activado' : 'Sonido apagado'}
          </Boton>
          {tiene('pedidos.crear') ? (
            <Boton icono={<Plus size={18} aria-hidden="true" />} onClick={() => setRegistrando(true)} disabled={!conTurno} title={conTurno ? undefined : 'Iniciá tu turno para registrar pedidos'}>
              Registrar pedido
            </Boton>
          ) : null}
        </>
      }
    >
      {turno?.estado && !conTurno ? <Aviso tipo="info">Para tomar, verificar, acreditar o pagar pedidos, iniciá tu turno con el botón de arriba.</Aviso> : null}
      <div className={clases.filtros}>
        <div className={clases.buscador}>
          <Campo
            ref={campoBusqueda}
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            icono={<Search size={18} />}
            placeholder="Buscar: número, jugador, teléfono, monto, cuenta, operación…  ( / )"
            aria-label="Buscar en la cola"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setBusqueda('');
            }}
          />
          {busqueda ? (
            <button type="button" className={clases.limpiar} onClick={() => setBusqueda('')} aria-label="Borrar búsqueda">
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <Selector aria-label="Tipo" vacio="Cargas y retiros" opciones={[{ valor: 'carga', texto: 'Solo cargas' }, { valor: 'retiro', texto: 'Solo retiros' }]} value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} />
        <Selector aria-label="Canal" vacio="Web y WhatsApp" opciones={[{ valor: 'web', texto: 'Solo web' }, { valor: 'manual', texto: 'Solo WhatsApp' }]} value={filtroCanal} onChange={(e) => setFiltroCanal(e.target.value)} />
      </div>
      {busqueda.trim() && datos ? (
        <p className={clases.conteoBusqueda} aria-live="polite">
          {visibles.length === 0
            ? `Nada coincide con “${busqueda.trim()}” en la cola de hoy. Los pedidos más viejos se buscan en Reportes.`
            : `${visibles.length} ${visibles.length === 1 ? 'pedido coincide' : 'pedidos coinciden'} con “${busqueda.trim()}”.`}
        </p>
      ) : null}
      {error ? <Aviso tipo="error">{error.message}</Aviso> : null}
      {liberacion.error ? <Aviso tipo="error">{liberacion.error.message}</Aviso> : null}
      {aviso ? <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso> : null}

      <div className={clases.tablero}>
        {COLUMNAS.map((columna) => (
          <section key={columna.clave} className={clases.columna} aria-labelledby={`columna-${columna.clave}`}>
            <h2 id={`columna-${columna.clave}`} className={clases.tituloColumna}>
              {columna.titulo}
              <span className={clases.contador}>
                {busquedaColumna[columna.clave].trim() ? `${porColumna[columna.clave].length} de ${totalPorColumna[columna.clave]}` : porColumna[columna.clave].length}
              </span>
            </h2>
            <div className={clases.herramientasColumna}>
              <div className={clases.buscadorColumna}>
                <Search size={14} aria-hidden="true" className={clases.lupa} />
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  placeholder="Alias, monto, usuario…"
                  aria-label={`Buscar en ${columna.titulo}`}
                  value={busquedaColumna[columna.clave]}
                  onChange={(e) => setBusquedaColumna({ ...busquedaColumna, [columna.clave]: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setBusquedaColumna({ ...busquedaColumna, [columna.clave]: '' });
                  }}
                />
              </div>
              <button
                type="button"
                className={clases.orden}
                onClick={() => alternarOrden(columna.clave)}
                aria-label={`Orden de ${columna.titulo}: ${ordenes[columna.clave] === 'az' ? 'alfabético' : 'por llegada'}. Cambiar`}
                title={ordenes[columna.clave] === 'az' ? 'Orden alfabético por jugador (tocá para ordenar por llegada)' : 'Orden por llegada (tocá para ordenar alfabéticamente)'}
              >
                {ordenes[columna.clave] === 'az' ? <ArrowDownAZ size={15} aria-hidden="true" /> : <Clock size={15} aria-hidden="true" />}
                {ordenes[columna.clave] === 'az' ? 'A–Z' : 'Llegada'}
              </button>
            </div>
            <div className={clases.lista}>
              {porColumna[columna.clave].map((p) => (
                <TarjetaPedido
                  key={p.id}
                  nuevo={nuevos.has(p.id)}
                  alAbrir={() => setDetalle(p.id)}
                  acciones={accionesDe(p)}
                  pedido={{
                    ...p,
                    jugador: nombreJugador(p),
                    cuando: columna.clave === 'cerrados' ? formatearHora(p.actualizadoEn) : formatearHace(p.creadoEn),
                    tomadoPor: p.tomadoPor ? (p.tomadoPor.id === usuario?.id ? 'Vos' : p.tomadoPor.nombre) : null,
                    comprobantes: p.comprobantes.length,
                    promo: p.promo?.codigo ?? null,
                  }}
                />
              ))}
              {datos && porColumna[columna.clave].length === 0 ? <p className={clases.vacia}>{busqueda.trim() || busquedaColumna[columna.clave].trim() ? 'Sin coincidencias.' : 'Nada por acá.'}</p> : null}
            </div>
          </section>
        ))}
      </div>

      {modal ? (
        <ModalAccion
          key={`${modal.accion}-${modal.pedido.id}`}
          pedido={modal.pedido}
          accion={modal.accion}
          alCerrar={() => {
            setModal(null);
            recargar(); // por si el error fue que otro lo tomó
          }}
          alTerminar={() => {
            setModal(null);
            setAviso(null);
            recargar();
          }}
        />
      ) : null}
      {detalle !== null ? <DetallePedido id={detalle} alCerrar={() => { setDetalle(null); recargar(); }} /> : null}
      {registrando ? (
        <NuevoPedido
          alCerrar={() => setRegistrando(false)}
          alCrear={(p, avisoComprobante) => {
            setRegistrando(false);
            setAviso(avisoComprobante ? { tipo: 'error', texto: avisoComprobante } : { tipo: 'ok', texto: `Pedido #${p.id} registrado.` });
            recargar();
          }}
        />
      ) : null}
    </PaginaPanel>
  );
}
