#!/usr/bin/env node
/**
 * Publica una versión nueva de Carga24 (una sola versión para toda la app).
 *
 *   npm run version:parche     0.8.0 → 0.8.1   (arreglos)
 *   npm run version:menor      0.8.0 → 0.9.0   (funciones nuevas)
 *   npm run version:mayor      0.8.0 → 1.0.0
 *
 * Hace: sube el número del package.json raíz (y su entrada en package-lock.json), pasa lo anotado en
 * "## Sin publicar" del CHANGELOG.md a la versión nueva, y crea el commit y la etiqueta vX.Y.Z.
 * Con --sin-git solo cambia los archivos.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ruta = (p) => resolve(raiz, p);
// La versión vive solo en el package.json raíz: los paquetes internos se referencian entre sí por su
// propia versión (^0.1.0) y no se publican, así que no se tocan.

function salir(mensaje) {
  console.error(`Error: ${mensaje}`);
  process.exit(1);
}

const [tipo, ...resto] = process.argv.slice(2);
const sinGit = resto.includes('--sin-git');
if (!['mayor', 'menor', 'parche'].includes(tipo)) salir('indicá mayor, menor o parche.');

const actual = JSON.parse(readFileSync(ruta('package.json'), 'utf8')).version;
const partes = /^(\d+)\.(\d+)\.(\d+)$/.exec(actual ?? '');
if (!partes) salir(`la versión actual del package.json raíz no es válida: ${actual}`);
const [mayor, menor, parche] = partes.slice(1).map(Number);
const nueva =
  tipo === 'mayor' ? `${mayor + 1}.0.0` : tipo === 'menor' ? `${mayor}.${menor + 1}.0` : `${mayor}.${menor}.${parche + 1}`;

// El registro de cambios tiene que tener algo anotado para esta versión.
const changelog = readFileSync(ruta('CHANGELOG.md'), 'utf8');
const marca = '## Sin publicar';
const inicio = changelog.indexOf(marca);
if (inicio === -1) salir('CHANGELOG.md no tiene la sección "## Sin publicar".');
const finMarca = inicio + marca.length;
const siguiente = changelog.indexOf('\n## ', finMarca);
const notas = changelog.slice(finMarca, siguiente === -1 ? undefined : siguiente).trim();
if (!notas) salir('anotá los cambios en "## Sin publicar" del CHANGELOG.md antes de publicar la versión.');

if (!sinGit) {
  const pendientes = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: raiz, encoding: 'utf8' })
    .split('\n')
    .filter((l) => l && !l.endsWith('CHANGELOG.md'));
  if (pendientes.length) salir('hay cambios sin commitear (además del CHANGELOG). Commitealos antes.');
}

const hoy = new Date().toISOString().slice(0, 10);
const resto2 = siguiente === -1 ? '' : changelog.slice(siguiente);
writeFileSync(ruta('CHANGELOG.md'), `${changelog.slice(0, finMarca)}\n\n## [${nueva}] - ${hoy}\n\n${notas}\n${resto2}`);

const paquete = JSON.parse(readFileSync(ruta('package.json'), 'utf8'));
paquete.version = nueva;
writeFileSync(ruta('package.json'), `${JSON.stringify(paquete, null, 2)}\n`);

const lock = JSON.parse(readFileSync(ruta('package-lock.json'), 'utf8'));
lock.version = nueva;
if (lock.packages?.['']) lock.packages[''].version = nueva;
writeFileSync(ruta('package-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);

console.log(`Versión ${actual} → ${nueva}`);
if (sinGit) process.exit(0);

execFileSync('git', ['add', 'CHANGELOG.md', 'package.json', 'package-lock.json'], { cwd: raiz, stdio: 'inherit' });
execFileSync('git', ['commit', '-m', `Versión ${nueva}`], { cwd: raiz, stdio: 'inherit' });
execFileSync('git', ['tag', '-a', `v${nueva}`, '-m', `Versión ${nueva}\n\n${notas}`], { cwd: raiz, stdio: 'inherit' });
console.log(`\nListo: commit y etiqueta v${nueva}. Para subirlos:\n  git push --follow-tags`);
