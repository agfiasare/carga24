/// <reference types="vitest/config" />
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Versión de la app: una sola, en el package.json raíz (ver CHANGELOG.md y scripts/version.mjs). */
const VERSION_APP: string = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

/** Commit del build: lo pasa el deploy (COMMIT); en local se lee de git. Vacío si no hay ninguno. */
function commitActual(): string {
  if (process.env.COMMIT) return process.env.COMMIT;
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}
const COMMIT = commitActual();
/** "prueba" en el servidor de prueba (lo pasa deploy/carga24.sh con MODO=interno): muestra la franja de aviso. */
const ENTORNO = process.env.ENTORNO ?? '';

/** Pone una versión única en dist/sw.js: cada build es un service worker nuevo (aviso de actualización). */
function versionServiceWorker(): Plugin {
  let salida = 'dist';
  return {
    name: 'carga24-version-sw',
    apply: 'build',
    configResolved(config) {
      salida = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const archivo = resolve(salida, 'sw.js');
      // Con commit, la misma versión de código da el mismo service worker; sin commit, cada build es nuevo.
      const version = `${VERSION_APP}+${COMMIT || new Date().toISOString()}`;
      writeFileSync(archivo, readFileSync(archivo, 'utf8').replace('__VERSION__', version));
    },
  };
}

export default defineConfig({
  plugins: [react(), versionServiceWorker()],
  define: {
    __VERSION_APP__: JSON.stringify(VERSION_APP),
    __COMMIT__: JSON.stringify(COMMIT),
    __ENTORNO__: JSON.stringify(ENTORNO),
  },
  server: {
    port: 5173,
    proxy: {
      // En desarrollo, /api va al backend NestJS local.
      '/api': 'http://localhost:3000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
