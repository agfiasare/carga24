import { describe, expect, it } from 'vitest';
import { prepararArchivo, revisarArchivo } from './archivos';

const MB = 1024 * 1024;
const archivo = (bytes: number, tipo: string, nombre = 'x') => new File([new Uint8Array(bytes)], nombre, { type: tipo });

describe('revisarArchivo', () => {
  it('acepta fotos y PDF hasta el máximo', () => {
    expect(() => revisarArchivo(archivo(MB, 'image/jpeg'), 5 * MB)).not.toThrow();
    expect(() => revisarArchivo(archivo(5 * MB, 'application/pdf'), 5 * MB)).not.toThrow();
  });

  it('rechaza otros tipos y lo que pasa del máximo, con un mensaje claro', () => {
    expect(() => revisarArchivo(archivo(10, 'text/plain'), 5 * MB)).toThrow('El archivo tiene que ser una foto (JPG, PNG o WEBP) o un PDF.');
    expect(() => revisarArchivo(archivo(12 * MB, 'image/png'), 10 * MB)).toThrow('El archivo pesa 12,0 MB y el máximo es 10 MB.');
  });
});

describe('prepararArchivo', () => {
  it('sin poder achicar la foto (navegador viejo), la revisa como está', async () => {
    const liviana = archivo(1000, 'image/png');
    expect(await prepararArchivo(liviana, 5 * MB)).toBe(liviana);
    await expect(prepararArchivo(archivo(6 * MB, 'image/png'), 5 * MB)).rejects.toThrow('máximo es 5 MB');
  });
});
