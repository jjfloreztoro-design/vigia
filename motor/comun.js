// comun.js — base del motor de medicion de accesibilidad de la casa.
// Corre igual en la Mac (Chrome for Testing) y en GitHub Actions (Chromium de Playwright).
const fs = require('fs');

function cargarPlaywright() {
  const rutas = [
    'playwright',
    process.env.PLAYWRIGHT_PATH,
    (process.env.HOME || '') + '/.local/npm/lib/node_modules/playwright',
  ].filter(Boolean);
  for (const r of rutas) {
    try { return require(r); } catch (e) { /* siguiente */ }
  }
  throw new Error('no encontre playwright; instale con: npm install playwright');
}

const CHROME_MAC = '/Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const CHROME = process.env.CHROME_PATH || CHROME_MAC;

async function abrir(opciones = {}) {
  const { chromium } = cargarPlaywright();
  const lanzar = { headless: true, args: ['--force-device-scale-factor=1'] };
  if (fs.existsSync(CHROME)) lanzar.executablePath = CHROME;
  const navegador = await chromium.launch(lanzar);
  const contexto = await navegador.newContext({
    viewport: opciones.viewport || { width: 1280, height: 900 },
    deviceScaleFactor: 1,
    locale: 'es-CO',
  });
  const pagina = await contexto.newPage();
  return { navegador, contexto, pagina };
}

async function ir(pagina, url) {
  const resp = await pagina.goto(url, { waitUntil: 'load', timeout: 45000 });
  await pagina.waitForTimeout(600);
  return resp ? resp.status() : null;
}

function sello() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

module.exports = { abrir, ir, sello, CHROME };
