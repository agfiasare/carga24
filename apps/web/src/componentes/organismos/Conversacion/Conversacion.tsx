import { CHAT_TEXTO_MAXIMO, COMPROBANTE_TIPOS, type AutorMensaje, type MensajeChat } from '@carga24/shared';
import { FileText, Paperclip, SendHorizontal, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { formatearFecha, formatearHora } from '../../../comun/formato';
import clases from './Conversacion.module.css';

export interface ConversacionProps {
  mensajes: MensajeChat[];
  /** Quién mira: sus mensajes van a la derecha. */
  yo: AutorMensaje;
  urlAdjunto: (mensajeId: string) => string;
  /** Cómo mostrar la referencia a un pedido (un enlace o un botón que abre el detalle). */
  pedido?: (id: number) => ReactNode;
  hayMas?: boolean;
  cargandoMas?: boolean;
  alCargarMas?: () => void;
  /** Panel: hasta cuándo leyó el jugador, para marcar "Visto" el último mensaje del staff. */
  vistoHasta?: string | null;
  /** Lo que se muestra sin mensajes. */
  vacio?: ReactNode;
  /** Sin esto no hay caja para escribir (por ejemplo, staff sin permiso para responder). */
  alEnviar?: (mensaje: { texto: string; archivo: File | null }) => Promise<boolean>;
  enviando?: boolean;
  /** Error del último envío. */
  error?: ReactNode;
  /** Arriba de la caja: "Consultás por el pedido #12" con la opción de quitarlo. */
  referencia?: { texto: string; alQuitar: () => void } | null;
  placeholder?: string;
  /** Texto si no puede escribir. */
  sinEscribir?: ReactNode;
  /** Foto o ícono de quien escribió cada mensaje (null: sin avatar). Se muestra al final de cada tanda. */
  avatar?: (mensaje: MensajeChat) => ReactNode;
}

const TAMANO_AVATAR = 28;

/** Quién escribió: el jugador o una persona del staff en particular. */
function quien(m: MensajeChat): string {
  return m.autor === 'jugador' ? 'jugador' : (m.autorAvatar?.id ?? m.staff?.id ?? 'staff');
}

const ESCRITORIO = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;

function pesoLegible(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** El globo con el avatar al costado (solo en el último de cada tanda; en los otros, el lugar vacío para que se alineen). */
function ConAvatar({ propio, avatar, ultimoDeLaTanda, children }: { propio: boolean; avatar: ReactNode; ultimoDeLaTanda: boolean; children: ReactNode }) {
  if (avatar === undefined || avatar === null) return <>{children}</>;
  return (
    <div className={`${clases.linea} ${propio ? clases.lineaPropia : ''}`}>
      <span className={clases.lugarAvatar} style={{ width: TAMANO_AVATAR }}>
        {ultimoDeLaTanda ? avatar : null}
      </span>
      {children}
    </div>
  );
}

/** Conversación de chat: mensajes en globos (con día, hora y adjuntos) y la caja para escribir. */
export function Conversacion({
  mensajes,
  yo,
  urlAdjunto,
  pedido,
  hayMas = false,
  cargandoMas = false,
  alCargarMas,
  vistoHasta,
  vacio,
  alEnviar,
  enviando = false,
  error,
  referencia,
  placeholder = 'Escribí un mensaje',
  sinEscribir,
  avatar,
}: ConversacionProps) {
  const [texto, setTexto] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const lista = useRef<HTMLDivElement>(null);
  const entradaArchivo = useRef<HTMLInputElement>(null);
  const previo = useRef<{ primero?: string; ultimo?: string; alto: number }>({ alto: 0 });

  // Mensaje nuevo al final: baja hasta él. Mensajes anteriores cargados arriba: se queda donde estaba.
  useLayoutEffect(() => {
    const caja = lista.current;
    if (!caja) return;
    const primero = mensajes[0]?.id;
    const ultimo = mensajes.at(-1)?.id;
    if (ultimo !== previo.current.ultimo) caja.scrollTop = caja.scrollHeight;
    else if (primero !== previo.current.primero) caja.scrollTop += caja.scrollHeight - previo.current.alto;
    previo.current = { primero, ultimo, alto: caja.scrollHeight };
  }, [mensajes]);

  // Las fotos (adjuntos y avatares) cargan después y agrandan la lista: si estaba abajo de todo, sigue abajo.
  const pegadoAbajo = useRef(true);
  useEffect(() => {
    const caja = lista.current;
    if (!caja) return;
    const alMover = () => {
      pegadoAbajo.current = caja.scrollHeight - caja.scrollTop - caja.clientHeight < 48;
    };
    const alCargar = (e: Event) => {
      if (e.target instanceof HTMLImageElement && pegadoAbajo.current) caja.scrollTop = caja.scrollHeight;
    };
    caja.addEventListener('scroll', alMover, { passive: true });
    caja.addEventListener('load', alCargar, true); // 'load' no sube: se escucha en la captura
    return () => {
      caja.removeEventListener('scroll', alMover);
      caja.removeEventListener('load', alCargar, true);
    };
  }, []);

  async function enviar(evento?: FormEvent) {
    evento?.preventDefault();
    if (!alEnviar || enviando || (!texto.trim() && !archivo)) return;
    // La caja se vacía al mandar (lo que se escriba o adjunte mientras tanto es para el próximo
    // mensaje); si el envío falla, vuelve lo que se había escrito.
    const mensaje = { texto: texto.trim(), archivo };
    setTexto('');
    setArchivo(null);
    if (entradaArchivo.current) entradaArchivo.current.value = '';
    if (!(await alEnviar(mensaje))) {
      setTexto((actual) => actual || mensaje.texto);
      setArchivo((actual) => actual ?? mensaje.archivo);
    }
  }

  function alTeclear(e: KeyboardEvent<HTMLTextAreaElement>) {
    // En la compu Enter manda y Shift+Enter baja de línea; en el celular Enter baja de línea (se manda con el botón).
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && ESCRITORIO()) {
      e.preventDefault();
      void enviar();
    }
  }

  const ultimoPropioStaff = yo === 'staff' ? mensajes.filter((m) => m.autor === 'staff').at(-1) : undefined;
  const visto = Boolean(ultimoPropioStaff && vistoHasta && new Date(vistoHasta) >= new Date(ultimoPropioStaff.creadoEn));

  return (
    <div className={clases.conversacion}>
      <div ref={lista} className={clases.mensajes} role="log" aria-live="polite" aria-label="Mensajes">
        {hayMas && alCargarMas ? (
          <button type="button" className={clases.anteriores} onClick={alCargarMas} disabled={cargandoMas}>
            {cargandoMas ? 'Cargando…' : 'Ver mensajes anteriores'}
          </button>
        ) : null}
        {mensajes.length === 0 ? <div className={clases.vacio}>{vacio}</div> : null}
        {mensajes.map((m, i) => {
          const dia = formatearFecha(m.creadoEn);
          const nuevoDia = i === 0 || formatearFecha(mensajes[i - 1]!.creadoEn) !== dia;
          const propio = m.autor === yo;
          const firma = m.autor === 'staff' ? (yo === 'staff' ? (m.staff?.nombre ?? 'Staff') : 'Carga24') : null;
          return (
            <div key={m.id} className={clases.grupo}>
              {nuevoDia ? <div className={clases.dia}>{dia}</div> : null}
              <ConAvatar
                propio={propio}
                avatar={avatar?.(m)}
                ultimoDeLaTanda={i === mensajes.length - 1 || quien(mensajes[i + 1]!) !== quien(m) || formatearFecha(mensajes[i + 1]!.creadoEn) !== dia}
              >
                <div className={`${clases.globo} ${propio ? clases.propio : clases.ajeno}`}>
                  {firma && (!propio || yo === 'staff') ? <span className={clases.firma}>{firma}</span> : null}
                  {m.pedidoId && pedido ? <span className={clases.pedido}>{pedido(m.pedidoId)}</span> : null}
                  {m.adjunto ? <Adjunto mensaje={m} url={urlAdjunto(m.id)} /> : null}
                  {m.texto ? <p className={clases.texto}>{m.texto}</p> : null}
                  <span className={clases.hora}>
                    {formatearHora(m.creadoEn)}
                    {visto && m.id === ultimoPropioStaff?.id ? ' · Visto' : ''}
                  </span>
                </div>
              </ConAvatar>
            </div>
          );
        })}
      </div>

      {alEnviar ? (
        <form className={clases.redactar} onSubmit={(e) => void enviar(e)}>
          {error ? <div className={clases.error} role="alert">{error}</div> : null}
          {referencia ? (
            <div className={clases.chip}>
              <span>{referencia.texto}</span>
              <button type="button" onClick={referencia.alQuitar} aria-label="Quitar la referencia al pedido">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {archivo ? (
            <div className={clases.chip}>
              <Paperclip size={14} aria-hidden="true" />
              <span className={clases.nombreArchivo}>{archivo.name}</span>
              <button
                type="button"
                onClick={() => {
                  setArchivo(null);
                  if (entradaArchivo.current) entradaArchivo.current.value = '';
                }}
                aria-label="Quitar el archivo"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ) : null}
          <div className={clases.fila}>
            <label className={clases.adjuntar} title="Adjuntar foto o PDF">
              <Paperclip size={20} aria-hidden="true" />
              <span className={clases.oculto}>Adjuntar foto o PDF</span>
              <input ref={entradaArchivo} type="file" accept={COMPROBANTE_TIPOS.join(',')} onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} disabled={enviando} />
            </label>
            <textarea
              className={clases.entrada}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={alTeclear}
              placeholder={placeholder}
              aria-label="Mensaje"
              rows={1}
              maxLength={CHAT_TEXTO_MAXIMO}
            />
            <button type="submit" className={clases.enviar} disabled={enviando || (!texto.trim() && !archivo)} aria-label="Enviar" aria-busy={enviando || undefined}>
              <SendHorizontal size={20} aria-hidden="true" />
            </button>
          </div>
        </form>
      ) : sinEscribir ? (
        <div className={clases.sinEscribir}>{sinEscribir}</div>
      ) : null}
    </div>
  );
}

function Adjunto({ mensaje, url }: { mensaje: MensajeChat; url: string }) {
  const adjunto = mensaje.adjunto!;
  if (adjunto.mime.startsWith('image/')) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className={clases.foto}>
        <img src={url} alt="Foto adjunta" loading="lazy" />
      </a>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className={clases.pdf}>
      <FileText size={18} aria-hidden="true" /> PDF ({pesoLegible(adjunto.bytes)})
    </a>
  );
}
