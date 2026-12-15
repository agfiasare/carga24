import { COMPROBANTE_TIPOS, megas } from '@carga24/shared';
import { ErrorApi } from '../api/cliente';

/** Las fotos más pesadas que esto se achican antes de subir (las de celular suelen pesar 3 a 8 MB). */
const ACHICAR_DESDE = 1.5 * 1024 * 1024;
/** Lado más largo de la foto achicada: se sigue leyendo bien un comprobante o una captura. */
const LADO_MAXIMO = 2000;

/** Revisa tipo y tamaño antes de subir, para avisar enseguida y no gastar datos en un envío que la API va a rechazar. */
export function revisarArchivo(archivo: File, maximo: number): void {
  if (!(COMPROBANTE_TIPOS as readonly string[]).includes(archivo.type)) {
    throw new ErrorApi(400, 'El archivo tiene que ser una foto (JPG, PNG o WEBP) o un PDF.');
  }
  if (archivo.size > maximo) {
    // Redondea para arriba: un archivo apenas pasado del límite no tiene que decir "pesa 5,0 MB".
    const peso = (Math.ceil((archivo.size / (1024 * 1024)) * 10) / 10).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    throw new ErrorApi(400, `El archivo pesa ${peso} MB y el máximo es ${megas(maximo)}.`);
  }
}

/**
 * Prepara un adjunto: si es una foto pesada la achica (JPG, lado máximo 2000 px) y después revisa
 * tipo y tamaño. Los PDF y las fotos livianas van como están.
 */
export async function prepararArchivo(archivo: File, maximo: number): Promise<File> {
  let final = archivo;
  if (archivo.type.startsWith('image/') && archivo.size > ACHICAR_DESDE) {
    final = (await achicarFoto(archivo)) ?? archivo;
  }
  revisarArchivo(final, maximo);
  return final;
}

async function achicarFoto(archivo: File): Promise<File | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const imagen = await createImageBitmap(archivo);
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    const contexto = lienzo.getContext('2d');
    if (!contexto) return null;
    contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    imagen.close();
    const blob = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, 'image/jpeg', 0.85));
    if (!blob || blob.size >= archivo.size) return null;
    return new File([blob], archivo.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return null; // formato que el navegador no sabe abrir: se manda como está y decide la API
  }
}
