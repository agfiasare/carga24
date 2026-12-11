import { readFileSync } from 'node:fs';

/**
 * Versión de la app: una sola, en el package.json raíz del repositorio (ver CHANGELOG.md).
 * src/version.ts y dist/version.js quedan a la misma altura, así que la ruta sirve en ambos.
 * El commit lo pone el deploy (COMMIT, argumento de la imagen de Docker).
 */
function leerVersion(): string {
  try {
    return (JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? 'desconocida';
  } catch {
    return 'desconocida';
  }
}

export const VERSION_APP = leerVersion();
export const COMMIT_APP = process.env.COMMIT ?? '';
