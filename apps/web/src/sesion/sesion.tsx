import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { authJugador, authStaff, type Jugador, type StaffYo } from '../api/auth';
import { ErrorApi, EVENTO_SESION_CERRADA } from '../api/cliente';
import { LogoCargando } from '../componentes';
import { VigilanciaInactividad } from './inactividad';
import clases from './sesion.module.css';

interface EstadoSesion<T> {
  /** undefined: todavía consultando; null: sin sesión. */
  usuario: T | null | undefined;
  establecer: (usuario: T | null) => void;
  recargar: () => Promise<void>;
}

/**
 * Motivo por el que se volvió al ingreso (otro dispositivo, un admin, cambio de contraseña…).
 * Lo muestra una vez la pantalla de ingreso. Panel y portal nunca están abiertos en la misma pestaña,
 * así que alcanza con una sola clave.
 */
const CLAVE_MOTIVO = 'carga24.motivoSalida';

export function tomarMotivoSalida(): string | null {
  try {
    const motivo = sessionStorage.getItem(CLAVE_MOTIVO);
    sessionStorage.removeItem(CLAVE_MOTIVO);
    return motivo;
  } catch {
    return null;
  }
}

function guardarMotivoSalida(motivo: string): void {
  try {
    sessionStorage.setItem(CLAVE_MOTIVO, motivo);
  } catch {
    /* sin almacenamiento: vuelve al ingreso sin el motivo */
  }
}

/**
 * Motivo para mostrar en una pantalla de ingreso: el guardado al quedar afuera, o el que llega
 * después (si se abrió con la sesión ya cerrada, el aviso viene con la primera consulta).
 */
export function useMotivoSalida(): string | null {
  const [motivo, setMotivo] = useState(tomarMotivoSalida);
  useEffect(() => {
    const alCerrarse = (e: Event) => {
      setMotivo((e as CustomEvent<string>).detail);
      // El proveedor también lo guarda para la próxima pantalla; acá ya se mostró.
      queueMicrotask(() => void tomarMotivoSalida());
    };
    window.addEventListener(EVENTO_SESION_CERRADA, alCerrarse);
    return () => window.removeEventListener(EVENTO_SESION_CERRADA, alCerrarse);
  }, []);
  return motivo;
}

interface OpcionesSesion {
  /**
   * Si la API avisa que la sesión se cerró desde otro lado (otro dispositivo, un admin, cambio de
   * contraseña), vuelve al ingreso con el motivo. Y al volver a la pestaña revisa que siga abierta.
   */
  vigilar?: boolean;
}

function crearSesion<T>(consultar: () => Promise<T>, opciones: OpcionesSesion = {}) {
  const Contexto = createContext<EstadoSesion<T> | null>(null);

  function Proveedor({ children }: { children: ReactNode }) {
    const [usuario, setUsuario] = useState<T | null | undefined>(undefined);
    const recargar = useCallback(async () => {
      try {
        setUsuario(await consultar());
      } catch (e) {
        // 401/403: no hay sesión. Otros errores: también la tratamos como cerrada.
        if (!(e instanceof ErrorApi)) console.error(e);
        setUsuario(null);
      }
    }, []);
    useEffect(() => {
      void recargar();
    }, [recargar]);
    useEffect(() => {
      if (!opciones.vigilar) return;
      const alCerrarse = (e: Event) => {
        guardarMotivoSalida((e as CustomEvent<string>).detail);
        setUsuario(null);
      };
      // Una pantalla que quedó abierta se entera al volver a usarla (si la cerraron, el aviso llega por el evento).
      const alVolver = () => {
        if (document.visibilityState !== 'visible') return;
        consultar().catch((e: unknown) => {
          if (e instanceof ErrorApi && e.status === 401) setUsuario(null);
        });
      };
      window.addEventListener(EVENTO_SESION_CERRADA, alCerrarse);
      document.addEventListener('visibilitychange', alVolver);
      return () => {
        window.removeEventListener(EVENTO_SESION_CERRADA, alCerrarse);
        document.removeEventListener('visibilitychange', alVolver);
      };
    }, []);
    const valor = useMemo(() => ({ usuario, establecer: setUsuario, recargar }), [usuario, recargar]);
    return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
  }

  function useSesion(): EstadoSesion<T> {
    const valor = useContext(Contexto);
    if (!valor) throw new Error('Falta el proveedor de sesión');
    return valor;
  }

  return { Proveedor, useSesion };
}

const jugador = crearSesion<Jugador>(authJugador.yo, { vigilar: true });
export const ProveedorSesionJugador = jugador.Proveedor;
export const useSesionJugador = jugador.useSesion;

const staff = crearSesion<StaffYo>(authStaff.yo, { vigilar: true });
export const ProveedorSesionStaff = staff.Proveedor;
export const useSesionStaff = staff.useSesion;

function Cargando() {
  return (
    <div className={clases.cargando} data-carga-pantalla-completa="">
      <LogoCargando tamano={88} />
    </div>
  );
}

/** Rutas del jugador: sin sesión va a /ingresar; con contraseña temporal, a cambiarla. */
export function RutaJugador() {
  const { usuario } = useSesionJugador();
  const { pathname } = useLocation();
  if (usuario === undefined) return <Cargando />;
  if (usuario === null) return <Navigate to="/ingresar" replace state={{ desde: pathname }} />;
  if (usuario.debeCambiarContrasena && pathname !== '/cambiar-contrasena') return <Navigate to="/cambiar-contrasena" replace />;
  return (
    <>
      <VigilanciaInactividad avisar={authJugador.actividad} verificar={authJugador.yo} />
      <Outlet />
    </>
  );
}

/** Rutas del panel: hace falta la sesión completa (contraseña + 2FA). */
export function RutaStaff() {
  const { usuario } = useSesionStaff();
  if (usuario === undefined) return <Cargando />;
  if (usuario === null) return <Navigate to="/panel/ingresar" replace />;
  return (
    <>
      <VigilanciaInactividad avisar={authStaff.actividad} verificar={authStaff.yo} />
      <Outlet />
    </>
  );
}
