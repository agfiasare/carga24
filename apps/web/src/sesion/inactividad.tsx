import { useCallback, useEffect, useRef, useState } from 'react';
import { Boton, Modal } from '../componentes';

/** Última vez que alguna pestaña avisó actividad a la API (compartida entre pestañas). */
const CLAVE = 'carga24.ultimaActividad';
/** Avisar actividad como mucho una vez por minuto. */
const AVISO_CADA = 60_000;
/** El cartel "¿Seguís ahí?" aparece este tiempo antes del cierre. */
const AVISO_ANTES = 60_000;
const EVENTOS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

function leerCompartida(): number {
  try {
    return Number(localStorage.getItem(CLAVE)) || 0;
  } catch {
    return 0;
  }
}

function guardarCompartida(momento: number): void {
  try {
    localStorage.setItem(CLAVE, String(momento));
  } catch {
    /* sin almacenamiento: cada pestaña lleva su propia cuenta */
  }
}

interface Props {
  /** Avisa a la API que la persona está usando la pantalla; devuelve el límite configurado. */
  avisar: () => Promise<{ limiteMinutos: number | null }>;
  /** Pregunta a la API si la sesión sigue abierta (si se cerró, la respuesta lleva al ingreso con el motivo). */
  verificar: () => Promise<unknown>;
}

/**
 * Cierre por inactividad, del lado de la pantalla. La API es la que cierra la sesión: acá se le
 * avisa cuando la persona toca, escribe o scrollea, y un minuto antes del cierre se pregunta
 * "¿Seguís ahí?". Las actualizaciones automáticas (cola en vivo, avisos) no cuentan como uso.
 */
export function VigilanciaInactividad({ avisar, verificar }: Props) {
  const [limite, setLimite] = useState<number | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  /** Último aviso a la API que salió bien (desde esta pestaña). */
  const [marca, setMarca] = useState(0);
  const ultimoAviso = useRef(0);
  const verificando = useRef(false);

  const marcar = useCallback(
    (forzar = false) => {
      const momento = Date.now();
      if (!forzar && momento - Math.max(ultimoAviso.current, leerCompartida()) < AVISO_CADA) return;
      ultimoAviso.current = momento;
      avisar()
        .then((r) => {
          guardarCompartida(momento);
          setMarca(momento);
          setLimite(r.limiteMinutos ? r.limiteMinutos * 60_000 : null);
          setAhora(Date.now());
        })
        .catch(() => undefined);
    },
    [avisar],
  );

  // Al entrar (y al montar) cuenta como uso; después, cada toque o tecla.
  useEffect(() => {
    marcar(true);
    const alUsar = () => marcar();
    for (const evento of EVENTOS) window.addEventListener(evento, alUsar, { passive: true, capture: true });
    return () => {
      for (const evento of EVENTOS) window.removeEventListener(evento, alUsar, { capture: true });
    };
  }, [marcar]);

  useEffect(() => {
    if (limite === null) return;
    const reloj = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(reloj);
  }, [limite]);

  const restante = limite === null ? null : limite - (ahora - Math.max(marca, leerCompartida()));

  // Se pasó el tiempo: la API confirma (y si la cerró, la pantalla vuelve al ingreso con el motivo).
  useEffect(() => {
    if (restante === null || restante > 0 || verificando.current) return;
    verificando.current = true;
    verificar()
      .then(() => {
        // Sigue abierta (por ejemplo, se usó desde otra pestaña sin almacenamiento compartido).
        setMarca(Date.now());
      })
      .catch(() => undefined)
      .finally(() => {
        verificando.current = false;
      });
  }, [restante, verificar]);

  if (restante === null || restante > AVISO_ANTES || restante <= 0) return null;
  const segundos = Math.ceil(restante / 1000);
  return (
    <Modal
      titulo="¿Seguís ahí?"
      alCerrar={() => marcar(true)}
      acciones={
        <Boton onClick={() => marcar(true)} anchoCompleto>
          Sigo acá
        </Boton>
      }
    >
      <p role="timer" aria-live="polite">
        Por seguridad, tu sesión se cierra en {segundos} {segundos === 1 ? 'segundo' : 'segundos'} si no la usás.
      </p>
    </Modal>
  );
}
