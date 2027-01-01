#!/usr/bin/env node
// medir.js — corre un chequeo suelto.  uso: node medir.js foco <url> [--max=60] [--salida=dir]
const path = require('path');
const chequeos = { foco: require('./chequeos/foco') };
const args = process.argv.slice(2);
const nombre = args[0];
const url = args[1];
if (!nombre || !url || !chequeos[nombre]) {
  console.error('uso: node medir.js <chequeo> <url> [--max=60] [--salida=dir]');
  console.error('chequeos disponibles: ' + Object.keys(chequeos).join(', '));
  process.exit(2);
}
const opciones = {};
for (const a of args.slice(2)) {
  const m = a.match(/^--([^=]+)=(.*)$/);
  if (m) opciones[m[1]] = m[2];
}
if (opciones.max) opciones.max = Number(opciones.max);
chequeos[nombre].medir(url, opciones).then((r) => {
  console.log(JSON.stringify({ resumen: r.resumen, problemas: r.problemas.slice(0, 12), archivo: r.archivo, captura: r.captura, error: r.error }, null, 2));
}).catch((e) => { console.error('FALLO:', e.message); process.exit(1); });
