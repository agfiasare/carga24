import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { chatJugador } from '../api/chat';
import { portal } from '../api/portal';

interface EstadoPortal {
  /** Avisos sin leer (para la campana). */
  noLeidas: number;
  /** Cambia cada vez que llega un aviso en vivo: las páginas lo usan para recargar. */
  version: number;
  actualizarAvisos: () => void;
  chat: EstadoChat;
}

interface EstadoChat {
  /** Mensajes de la agencia sin leer (para el globo del botón flotante). */
  noLeidos: number;
  /** Cambia con cada novedad del chat en vivo: el widget abierto vuelve a consultar. */
  version: number;
  abierto: boolean;
  /** Pedido por el que se va a consultar (desde el detalle del pedido). */
  pedidoId: number | null;
  abrir: (pedidoId?: number) => void;
  cerrar: () => void;
  quitarPedido: () => void;
  actualizar: () => void;
}

const sinChat: EstadoChat = { noLeidos: 0, version: 0, abierto: false, pedidoId: null, abrir: () => undefined, cerrar: () => undefined, quitarPedido: () => undefined, actualizar: () => undefined };

const Contexto = createContext<EstadoPortal>({ noLeidas: 0, version: 0, actualizarAvisos: () => undefined, chat: sinChat });

/** Escucha los cambios de los pedidos propios y del chat, y mantiene los contadores de avisos y mensajes. */
export function ProveedorPortalEnVivo({ children }: { children: ReactNode }) {
  const [noLeidas, setNoLeidas] = useState(0);
  const [version, setVersion] = useState(0);
  const [chatNoLeidos, setChatNoLeidos] = useState(0);
  const [chatVersion, setChatVersion] = useState(0);
  const [chatAbierto, setChatAbierto] = useState(false);
  const [pedidoId, setPedidoId] = useState<number | null>(null);

  const actualizarAvisos = useCallback(() => {
    portal.avisos().then((a) => setNoLeidas(a.noLeidas), () => undefined);
  }, []);
  const actualizarChat = useCallback(() => {
    chatJugador.noLeidos().then((r) => setChatNoLeidos(r.noLeidos), () => undefined);
  }, []);

  useEffect(() => {
    actualizarAvisos();
    actualizarChat();
    if (typeof EventSource === 'undefined') return;
    const fuente = new EventSource('/api/v1/yo/eventos');
    fuente.addEventListener('pedido.actualizado', () => {
      setVersion((v) => v + 1);
      actualizarAvisos();
    });
    fuente.addEventListener('chat', () => {
      setChatVersion((v) => v + 1);
      actualizarChat();
    });
    // La sesión se cerró desde otro lado: se corta el canal y la próxima consulta lleva al ingreso con el motivo.
    fuente.addEventListener('sesion_cerrada', () => {
      fuente.close();
      void portal.avisos().catch(() => undefined);
    });
    return () => fuente.close();
  }, [actualizarAvisos, actualizarChat]);

  const chat = useMemo<EstadoChat>(
    () => ({
      noLeidos: chatNoLeidos,
      version: chatVersion,
      abierto: chatAbierto,
      pedidoId,
      abrir: (id?: number) => {
        setPedidoId(id ?? null);
        setChatAbierto(true);
      },
      cerrar: () => setChatAbierto(false),
      quitarPedido: () => setPedidoId(null),
      actualizar: actualizarChat,
    }),
    [chatNoLeidos, chatVersion, chatAbierto, pedidoId, actualizarChat],
  );

  const valor = useMemo(() => ({ noLeidas, version, actualizarAvisos, chat }), [noLeidas, version, actualizarAvisos, chat]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const usePortalEnVivo = () => useContext(Contexto);
