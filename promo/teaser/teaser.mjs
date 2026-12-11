/* global URL, document -- script de Node con Playwright: document corre dentro del navegador. */
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const DIR = new URL('.', import.meta.url).pathname;
const OUT = DIR;
const b = await chromium.launch();
for (const v of ['algo-bueno', 'no-duerme', 'distinta', 'faltan-24']) {
  for (const [formato, alto] of [['cuadrado', 1080], ['vertical', 1920]]) {
    const p = await b.newPage({ viewport: { width: 1080, height: alto }, deviceScaleFactor: 1 });
    await p.goto(`file://${DIR}/teaser.html?v=${v}&formato=${formato}`);
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400);
    await p.screenshot({ path: `${OUT}/${v}-${formato}.png` });
    await p.close();
  }
}
await b.close();
