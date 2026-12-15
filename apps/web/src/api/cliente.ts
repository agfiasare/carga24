import { seguirPeticion } from './actividad';

/** Error de la API con el formato { mensaje, codigo?, errores? }. */
export class ErrorApi extends Error {
  constructor(
    readonly status: number,
    mensaje: string,
    readonly codigo?: string,
    readonly errores: { campo: string; mensaje: string }[] = [],
  ) {
    super(mensaje);
    this.name = 'ErrorApi';
  }

  /** Error de un campo puntual, para mostrarlo debajo del campo. */
  delCampo(campo: string): string | undefined {
    return this.errores.find((e) => e.campo === campo)?.mensaje;
  }
}

export const EVENTO_SESION_CERRADA = 'carga24:sesion-cerrada';

export function avisarSesionCerrada(mensaje: string): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<string>(EVENTO_SESION_CERRADA, { detail: mensaje }));
}

/**
 * Llama a la API en el mismo dominio (/api/v1/...). La sesión viaja en una cookie
 * httpOnly que pone el servidor: el frontend nunca ve ni guarda el token.
 */
export async function api<T>(metodo: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', ruta: string, cuerpo?: unknown): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await seguirPeticion(fetch(`/api/v1${ruta}`, {
      method: metodo,
      credentials: 'same-origin',
      headers: cuerpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    }));
  } catch {
    throw new ErrorApi(0, 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.');
  }
  if (respuesta.status === 204) return undefined as T;
  const datos: unknown = await respuesta.json().catch(() => null);
  if (!respuesta.ok) {
    const error = (datos ?? {}) as { mensaje?: string; codigo?: string; errores?: { campo: string; mensaje: string }[] };
    // La sesión se cerró desde otro lado (otro dispositivo, un admin): el panel vuelve al ingreso con el motivo.
    if (respuesta.status === 401 && error.codigo === 'sesion_cerrada') avisarSesionCerrada(error.mensaje ?? 'Tu sesión se cerró.');
    throw new ErrorApi(respuesta.status, error.mensaje ?? 'Algo salió mal. Probá de nuevo.', error.codigo, error.errores);
  }
  return datos as T;
}

/** Envía un formulario (multipart), para pedidos, comprobantes y el chat con archivo. */
export async function enviarFormulario<T>(ruta: string, formulario: FormData, metodo: 'POST' | 'PUT' = 'POST'): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await seguirPeticion(fetch(`/api/v1${ruta}`, { method: metodo, credentials: 'same-origin', body: formulario }));
  } catch {
    throw new ErrorApi(0, 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.');
  }
  const datos = (await respuesta.json().catch(() => ({}))) as { mensaje?: string; errores?: { campo: string; mensaje: string }[] };
  // El servidor web corta los envíos demasiado grandes antes de llegar a la API (sin cuerpo JSON).
  if (respuesta.status === 413 && !datos.mensaje) throw new ErrorApi(413, 'El archivo es demasiado grande.');
  if (!respuesta.ok) throw new ErrorApi(respuesta.status, datos.mensaje ?? 'Algo salió mal. Probá de nuevo.', undefined, datos.errores);
  return datos as T;
}
