import type { EstadoConversacion, MensajeChat } from '@carga24/shared';
import { ArrowLeft, CheckCheck, RotateCcw, Search, UserRound } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { chatStaff, type ConversacionStaff, type ItemBandeja } from '../../../api/chat';
import { ErrorApi } from '../../../api/cliente';
import { formatearHace, formatearTelefono } from '../../../comun/formato';
import { Avatar, Aviso, Boton, Campo, Conversacion } from '../../../componentes';
import { DetallePedido } from '../cola/DetallePedido';
import { PaginaPanel, usePermisos } from '../PaginaPanel';
import { useChatEnVivo } from './chatEnVivo';
import clases from './Mensajes.module.css';

type Filtro = EstadoConversacion | 'todas';

const FILTROS: { valor: Filtro; texto: string }[] = [
  { valor: 'abierta', texto: 'Abiertas' },
  { valor: 'resuelta', texto: 'Resueltas' },
  { valor: 'todas', texto: 'Todas' },
];

/** Mensajes con los jugadores: bandeja a la izquierda y la conversación elegida a la derecha. */
export function Mensajes() {
  const { jugadorId } = useParams();
  return (
    <PaginaPanel titulo="Mensajes" requiere={['chat.ver']}>
      <div className={`${clases.mensajes} ${jugadorId ? clases.conElegida : ''}`}>
        <Bandeja elegido={jugadorId} />
        <div className={clases.lado}>
          {jugadorId ? (
            <Chat key={jugadorId} jugadorId={jugadorId} />
          ) : (
            <div className={clases.nada}>Elegí una conversación. Para escribirle a un jugador que todavía no escribió, abrí su ficha en Jugadores y tocá “Enviar mensaje”.</div>
          )}
        </div>
      </div>
    </PaginaPanel>
  );
}

function Bandeja({ elegido }: { elegido?: string }) {
  const [filtro, setFiltro] = useState<Filtro>('abierta');
  const [buscar, setBuscar] = useState('');
  const [items, setItems] = useState<ItemBandeja[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { ultimo } = useChatEnVivo();

  const cargar = useCallback(() => {
    return chatStaff.bandeja({ estado: filtro === 'todas' ? undefined : filtro, buscar: buscar.trim() || undefined }).then(
      (lista) => {
        setItems(lista);
        setError(null);
      },
      (e: unknown) => setError(e instanceof ErrorApi ? e.message : 'No pudimos cargar los mensajes.'),
    );
  }, [filtro, buscar]);

  // Al escribir en la búsqueda espera un momento; con cada novedad en vivo, recarga.
  useEffect(() => {
    const espera = setTimeout(() => void cargar(), buscar ? 300 : 0);
    return () => clearTimeout(espera);
  }, [cargar, buscar, ultimo?.n]);

  return (
    <div className={clases.bandeja}>
      <div className={clases.filtros} role="group" aria-label="Qué conversaciones mostrar">
        {FILTROS.map((f) => (
          <button key={f.valor} type="button" className={filtro === f.valor ? clases.filtroActivo : undefined} aria-pressed={filtro === f.valor} onClick={() => setFiltro(f.valor)}>
            {f.texto}
          </button>
        ))}
      </div>
      <Campo icono={<Search size={16} />} placeholder="Buscar jugador o teléfono" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar jugador o teléfono" />
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      <ul className={clases.lista}>
        {items?.length === 0 ? <li className={clases.vacia}>{buscar ? 'No hay conversaciones con ese jugador.' : filtro === 'abierta' ? 'No hay conversaciones abiertas.' : 'No hay conversaciones.'}</li> : null}
        {items?.map((c) => {
          const m = c.ultimoMensaje;
          const quien = m?.autor === 'staff' ? `${m.staff?.nombre ?? 'Staff'}: ` : '';
          const vista = m ? (m.texto ?? (m.adjunto ? (m.adjunto.mime.startsWith('image/') ? 'Foto' : 'PDF') : '')) : '';
          return (
            <li key={c.id}>
              <Link
                to={`/panel/mensajes/${c.jugador.id}`}
                className={`${clases.item} ${elegido === c.jugador.id ? clases.elegido : ''} ${c.estado === 'resuelta' ? clases.resuelta : ''}`}
                aria-current={elegido === c.jugador.id ? 'page' : undefined}
              >
                <Avatar usuarioId={c.jugador.id} avatar={c.jugador.avatar} ambito="staff" tamano={36} />
                <span className={clases.itemTexto}>
                  <span className={clases.itemArriba}>
                    <strong>{c.jugador.nombre}</strong>
                    <span className={clases.cuando}>{formatearHace(c.ultimoMensajeEn)}</span>
                  </span>
                  <span className={clases.itemAbajo}>
                    <span className={clases.vista}>
                      {quien}
                      {vista}
                    </span>
                    {c.noLeidos > 0 ? <span className={clases.noLeidos} aria-label={`${c.noLeidos} sin leer`}>{c.noLeidos}</span> : null}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Chat({ jugadorId }: { jugadorId: string }) {
  const { tiene } = usePermisos();
  const navegar = useNavigate();
  const { ultimo, actualizar } = useChatEnVivo();
  const [datos, setDatos] = useState<ConversacionStaff | null>(null);
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [cambiando, setCambiando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pedidoAbierto, setPedidoAbierto] = useState<number | null>(null);
  const primeraCarga = useRef(true);

  const cargar = useCallback(async () => {
    try {
      const c = await chatStaff.conversacion(jugadorId);
      setDatos(c);
      setMensajes((actuales) => {
        const desde = c.mensajes[0]?.creadoEn;
        const viejos = desde ? actuales.filter((m) => m.creadoEn < desde) : [];
        return [...viejos, ...c.mensajes];
      });
      if (primeraCarga.current) setHayMas(c.hayMas);
      primeraCarga.current = false;
      // Si hay mensajes del jugador que nadie leyó, quedan leídos (para todo el staff).
      const leida = c.conversacion?.leidaStaffEn;
      if (c.conversacion && c.mensajes.some((m) => m.autor === 'jugador' && (!leida || m.creadoEn > leida))) {
        await chatStaff.marcarLeida(jugadorId).catch(() => undefined);
        actualizar();
      }
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No pudimos cargar la conversación.');
    }
  }, [jugadorId, actualizar]);

  // Al abrir, y después con cada novedad en vivo de esta conversación.
  const avisoAlAbrir = useRef(ultimo?.n);
  const avisoDeEste = ultimo && ultimo.jugadorId === jugadorId && ultimo.n !== avisoAlAbrir.current ? ultimo.n : null;
  useEffect(() => {
    void cargar();
  }, [cargar, avisoDeEste]);

  async function cargarMas() {
    const antes = mensajes[0]?.creadoEn;
    if (!antes) return;
    setCargandoMas(true);
    try {
      const c = await chatStaff.conversacion(jugadorId, antes);
      setMensajes((actuales) => [...c.mensajes, ...actuales]);
      setHayMas(c.hayMas);
    } catch {
      setError('No pudimos cargar los mensajes anteriores.');
    } finally {
      setCargandoMas(false);
    }
  }

  async function enviar({ texto, archivo }: { texto: string; archivo: File | null }): Promise<boolean> {
    setEnviando(true);
    setError(null);
    try {
      const mensaje = await chatStaff.enviar(jugadorId, { texto, archivo });
      setMensajes((actuales) => (actuales.some((m) => m.id === mensaje.id) ? actuales : [...actuales, mensaje]));
      return true;
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No pudimos mandar el mensaje. Probá de nuevo.');
      return false;
    } finally {
      setEnviando(false);
    }
  }

  async function cambiarEstado(estado: EstadoConversacion) {
    setCambiando(true);
    try {
      await chatStaff.cambiarEstado(jugadorId, estado);
      await cargar();
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No pudimos cambiar el estado.');
    } finally {
      setCambiando(false);
    }
  }

  if (!datos) return error ? <Aviso tipo="error">{error}</Aviso> : <div className={clases.nada}>Cargando…</div>;
  const { jugador, conversacion } = datos;
  const responder = tiene('chat.responder');
  return (
    <div className={clases.chat}>
      <header className={clases.cabecera}>
        <button type="button" className={clases.volver} onClick={() => navegar('/panel/mensajes')} aria-label="Volver a la bandeja">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <Avatar usuarioId={jugador.id} avatar={jugador.avatar} ambito="staff" tamano={40} />
        <div className={clases.quien}>
          <strong>{jugador.nombre}</strong>
          <span>
            <span className={clases.sinCorte}>{formatearTelefono(jugador.telefono)}</span>
            {jugador.usuarioPlataforma ? ` · ${jugador.usuarioPlataforma}` : ''}
            {conversacion?.estado === 'resuelta' ? ' · Resuelta' : ''}
          </span>
        </div>
        <div className={clases.accionesChat}>
          {tiene('jugadores.ver') ? (
            <Link to={`/panel/jugadores/${jugador.id}`} className={clases.enlace}>
              <UserRound size={16} aria-hidden="true" /> Ficha
            </Link>
          ) : null}
          {responder && conversacion ? (
            conversacion.estado === 'abierta' ? (
              <Boton variante="secundario" icono={<CheckCheck size={16} />} cargando={cambiando} onClick={() => void cambiarEstado('resuelta')}>
                Marcar resuelta
              </Boton>
            ) : (
              <Boton variante="secundario" icono={<RotateCcw size={16} />} cargando={cambiando} onClick={() => void cambiarEstado('abierta')}>
                Reabrir
              </Boton>
            )
          ) : null}
        </div>
      </header>
      {jugador.estado === 'bloqueado' ? <Aviso tipo="info">Este jugador está bloqueado: no puede entrar a leer los mensajes.</Aviso> : null}
      <div className={clases.cuerpo}>
        <Conversacion
          mensajes={mensajes}
          yo="staff"
          urlAdjunto={chatStaff.urlAdjunto}
          avatar={(m) =>
            m.autor === 'jugador' ? (
              <Avatar usuarioId={jugador.id} avatar={jugador.avatar} ambito="staff" tamano={28} />
            ) : m.autorAvatar ? (
              <Avatar usuarioId={m.autorAvatar.id} avatar={m.autorAvatar.avatar} ambito="staff" tamano={28} etiqueta={m.staff?.nombre} />
            ) : null
          }
          pedido={(id) =>
            tiene('pedidos.ver') ? (
              <button type="button" onClick={() => setPedidoAbierto(id)}>
                Consulta por el pedido #{id}
              </button>
            ) : (
              <>Consulta por el pedido #{id}</>
            )
          }
          hayMas={hayMas}
          cargandoMas={cargandoMas}
          alCargarMas={() => void cargarMas()}
          vistoHasta={conversacion?.leidaJugadorEn}
          vacio={`Todavía no hay mensajes con ${jugador.nombre}.${responder ? ' Escribile el primero: le aparece en el chat de su app, firmado como Carga24.' : ''}`}
          alEnviar={responder ? enviar : undefined}
          enviando={enviando}
          error={error}
          placeholder={`Escribile a ${jugador.nombre} (lo ve como Carga24)`}
          sinEscribir="No tenés permiso para responder mensajes."
        />
      </div>
      {pedidoAbierto !== null ? <DetallePedido id={pedidoAbierto} alCerrar={() => setPedidoAbierto(null)} /> : null}
    </div>
  );
}
