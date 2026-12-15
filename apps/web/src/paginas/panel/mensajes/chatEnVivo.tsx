import type { EventoChat } from '@carga24/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { chatStaff } from '../../../api/chat';
import { useSesionStaff } from '../../../sesion/sesion';

interface ChatEnVivo {
  /** Conversaciones con mensajes del jugador sin leer (globo del menú). */
  sinLeer: number;
  /** El último aviso en vivo: las pantallas del chat lo usan para recargar. */
  ultimo: (EventoChat & { n: number }) | null;
  actualizar: () => void;
}

const Contexto = createContext<ChatEnVivo>({ sinLeer: 0, ultimo: null, actualizar: () => undefined });

/** Mensajes en vivo para todo el panel (solo si la persona tiene chat.ver). */
export function ProveedorChatStaff({ children }: { children: ReactNode }) {
  const { usuario } = useSesionStaff();
  const habilitado = Boolean(usuario?.permisos.includes('chat.ver'));
  const [sinLeer, setSinLeer] = useState(0);
  const [ultimo, setUltimo] = useState<ChatEnVivo['ultimo']>(null);
  const contador = useRef(0);

  const actualizar = useCallback(() => {
    if (habilitado) chatStaff.sinLeer().then((r) => setSinLeer(r.conversaciones), () => undefined);
  }, [habilitado]);

  useEffect(() => {
    if (!habilitado) return;
    actualizar();
    if (typeof EventSource === 'undefined') return;
    const fuente = new EventSource('/api/v1/chat/eventos');
    fuente.addEventListener('chat', (evento: MessageEvent<string>) => {
      try {
        setUltimo({ ...(JSON.parse(evento.data) as EventoChat), n: ++contador.current });
      } catch {
        /* evento mal formado: se ignora */
      }
      actualizar();
    });
    fuente.addEventListener('sesion_cerrada', () => fuente.close());
    return () => fuente.close();
  }, [habilitado, actualizar]);

  const valor = useMemo(() => ({ sinLeer, ultimo, actualizar }), [sinLeer, ultimo, actualizar]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const useChatEnVivo = () => useContext(Contexto);
