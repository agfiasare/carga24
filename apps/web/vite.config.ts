/// <reference types="vitest/config" />
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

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
      const version = process.env.VERSION_APP ?? new Date().toISOString();
      writeFileSync(archivo, readFileSync(archivo, 'utf8').replace('__VERSION__', version));
    },
  };
}

export default defineConfig({
  plugins: [react(), versionServiceWorker()],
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
