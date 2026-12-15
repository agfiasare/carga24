import type { MensajeChat } from '@carga24/shared';
import { MessageCircle, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { chatJugador } from '../../../api/chat';
import { ErrorApi } from '../../../api/cliente';
import { Avatar, Conversacion } from '../../../componentes';
import { usePortalEnVivo } from '../../../sesion/portalEnVivo';
import clases from './WidgetChat.module.css';

/** Botón flotante del chat con la agencia (en todas las pantallas del portal) y la ventana de la conversación. */
export function WidgetChat() {
  const { chat } = usePortalEnVivo();
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!chat.abierto) return;
    const teclado = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        chat.cerrar();
        boton.current?.focus();
      }
    };
    document.addEventListener('keydown', teclado);
    return () => document.removeEventListener('keydown', teclado);
  }, [chat]);

  return (
    <>
      {chat.abierto ? <VentanaChat /> : null}
      <button
        ref={boton}
        type="button"
        className={`${clases.flotante} ${chat.abierto ? clases.flotanteAbierto : ''}`}
        onClick={() => (chat.abierto ? chat.cerrar() : chat.abrir())}
        aria-expanded={chat.abierto}
        aria-label={chat.abierto ? 'Cerrar el chat' : chat.noLeidos > 0 ? `Chat con Carga24, ${chat.noLeidos} mensajes sin leer` : 'Chat con Carga24'}
      >
        {chat.abierto ? <X size={26} aria-hidden="true" /> : <MessageCircle size={26} aria-hidden="true" />}
        {!chat.abierto && chat.noLeidos > 0 ? <span className={clases.globo}>{chat.noLeidos > 9 ? '9+' : chat.noLeidos}</span> : null}
      </button>
    </>
  );
}

function VentanaChat() {
  const { chat } = usePortalEnVivo();
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const primeraCarga = useRef(true);
  const { version, actualizar } = chat;

  // Al abrir y con cada novedad en vivo: trae los últimos mensajes y marca leído lo que llegó.
  useEffect(() => {
    let vigente = true;
    chatJugador.conversacion().then(
      (c) => {
        if (!vigente) return;
        setMensajes((actuales) => {
          // Si ya se habían cargado mensajes anteriores, se conservan.
          const desde = c.mensajes[0]?.creadoEn;
          const viejos = desde ? actuales.filter((m) => m.creadoEn < desde) : [];
          return [...viejos, ...c.mensajes];
        });
        // "Ver anteriores" se decide en la primera carga; después lo maneja cargarMas.
        if (primeraCarga.current) setHayMas(c.hayMas);
        primeraCarga.current = false;
        setCargando(false);
        if (c.noLeidos > 0) void chatJugador.marcarLeida().then(actualizar, () => undefined);
      },
      (e: unknown) => {
        if (!vigente) return;
        setError(e instanceof ErrorApi ? e.message : 'No pudimos cargar el chat.');
        setCargando(false);
      },
    );
    return () => {
      vigente = false;
    };
  }, [version, actualizar]);

  async function cargarMas() {
    const antes = mensajes[0]?.creadoEn;
    if (!antes) return;
    setCargandoMas(true);
    try {
      const c = await chatJugador.conversacion(antes);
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
      const mensaje = await chatJugador.enviar({ texto, archivo, pedidoId: chat.pedidoId });
      setMensajes((actuales) => (actuales.some((m) => m.id === mensaje.id) ? actuales : [...actuales, mensaje]));
      chat.quitarPedido();
      return true;
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No pudimos mandar el mensaje. Probá de nuevo.');
      return false;
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className={clases.ventana} role="dialog" aria-label="Chat con Carga24">
      <header className={clases.cabecera}>
        <img src="/marca/carga24-logo-oro.png" alt="" className={clases.logo} />
        <div>
          <strong>Carga24</strong>
          <span>Te respondemos por acá</span>
        </div>
        <button type="button" className={clases.cerrar} onClick={chat.cerrar} aria-label="Cerrar el chat">
          <X size={22} aria-hidden="true" />
        </button>
      </header>
      <div className={clases.cuerpo}>
        <Conversacion
          mensajes={mensajes}
          yo="jugador"
          urlAdjunto={chatJugador.urlAdjunto}
          avatar={(m) => (m.autorAvatar ? <Avatar usuarioId={m.autorAvatar.id} avatar={m.autorAvatar.avatar} ambito="jugador" tamano={28} /> : null)}
          pedido={(id) => (
            <Link to={`/pedidos/${id}`} onClick={chat.cerrar}>
              Pedido #{id}
            </Link>
          )}
          hayMas={hayMas}
          cargandoMas={cargandoMas}
          alCargarMas={() => void cargarMas()}
          vacio={cargando ? 'Cargando…' : '¿Tenés una consulta? Escribinos y te respondemos por acá. Podés mandar fotos o PDF.'}
          alEnviar={enviar}
          enviando={enviando}
          error={error}
          referencia={chat.pedidoId ? { texto: `Consultás por el pedido #${chat.pedidoId}`, alQuitar: chat.quitarPedido } : null}
        />
      </div>
    </section>
  );
}
