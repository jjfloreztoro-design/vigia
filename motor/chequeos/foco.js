// foco.js — chequeo 1: recorrido real con teclado.
// Tabula la pagina, registra cada parada (elemento, orden, si el foco se ve) y lo que quedo inalcanzable.
const { abrir, ir, sello } = require('../comun');
const fs = require('fs');
const path = require('path');

const CANDIDATOS = 'a[href], button, input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"], summary, audio[controls], video[controls]';

async function preparar(pagina) {
  return pagina.evaluate((sel) => {
    const visibles = (el) => {
      const r = el.getBoundingClientRect();
      const e = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && e.visibility !== 'hidden' && e.display !== 'none' && e.opacity !== '0';
    };
    const lista = Array.from(document.querySelectorAll(sel)).filter(visibles);
    lista.forEach((el, i) => el.setAttribute('data-motor-idx', String(i)));
    const base = lista.map((el) => {
      const e = getComputedStyle(el);
      return {
        idx: Number(el.getAttribute('data-motor-idx')),
        tag: el.tagName.toLowerCase(),
        tipo: el.getAttribute('type') || '',
        texto: (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' ').slice(0, 80),
        nombre_accesible: (el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 80),
        deshabilitado: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
        estilo: { outline: e.outlineStyle + ' ' + e.outlineWidth + ' ' + e.outlineColor, sombra: e.boxShadow, borde: e.borderTopWidth + ' ' + e.borderTopColor, fondo: e.backgroundColor },
      };
    });
    return { total: lista.length, base };
  }, CANDIDATOS);
}

async function leerFoco(pagina) {
  return pagina.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { enCuerpo: true };
    const leer = () => {
      const e = getComputedStyle(el);
      return { outline: e.outlineStyle + ' ' + e.outlineWidth + ' ' + e.outlineColor, sombra: e.boxShadow, borde: e.borderTopWidth + ' ' + e.borderTopColor, fondo: e.backgroundColor, color: e.color };
    };
    const conFoco = leer();
    el.blur();
    const sinFoco = leer();
    el.focus();
    const e = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    let idx = el.getAttribute('data-motor-idx');
    if (idx === null) {
      idx = 'n' + (window.__motorNuevos = (window.__motorNuevos || 0) + 1);
      el.setAttribute('data-motor-idx', idx);
      window.__motorNuevosSet = window.__motorNuevosSet || new Set();
      window.__motorNuevosSet.add(idx);
    }
    return {
      idx: String(idx),
      nuevo: String(idx).startsWith('n'),
      tag: el.tagName.toLowerCase(),
      tipo: el.getAttribute('type') || '',
      role: el.getAttribute('role') || '',
      nombre_accesible: (el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 90),
      texto: (el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 90),
      deshabilitado: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
      caja: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      en_viewport: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
      conFoco,
      sinFoco,
    };
  });
}

function focoVisible(actual) {
  const a = actual.conFoco, b = actual.sinFoco;
  if (!a || !b) return null;
  if (a.outline !== b.outline && !/^none 0px/.test(a.outline)) return true;
  if (a.sombra !== b.sombra) return true;
  if (a.borde !== b.borde) return true;
  if (a.fondo !== b.fondo) return true;
  if (a.color !== b.color) return true;
  return false;
}

async function medir(url, opciones = {}) {
  const tope = opciones.max || 60;
  const carpeta = opciones.salida || '/tmp/motor-salida';
  fs.mkdirSync(carpeta, { recursive: true });
  const { navegador, pagina } = await abrir(opciones);
  const t0 = Date.now();
  const resultado = { chequeo: 'foco', url, cuando: new Date().toISOString(), paradas: [], problemas: [] };
  try {
    resultado.estado_http = await ir(pagina, url);
    resultado.titulo = await pagina.title();
    const prep = await preparar(pagina);
    resultado.candidatos = prep.total;
    const basePorIdx = new Map(prep.base.map((b) => [b.idx, b]));
    const vistos = new Set();
    for (let i = 0; i < tope; i++) {
      await pagina.keyboard.press('Tab');
      await pagina.waitForTimeout(80);
      const f = await leerFoco(pagina);
      if (f.enCuerpo) { resultado.problemas.push({ tipo: 'foco_en_cuerpo', parada: i + 1 }); break; }
      const base = basePorIdx.get(f.idx) || null;
      const visible = focoVisible(f);
      const repite = vistos.has(f.idx);
      vistos.add(f.idx);
      const parada = {
        parada: i + 1,
        idx: f.idx,
        tag: f.tag,
        tipo: f.tipo,
        role: f.role,
        nombre: f.nombre_accesible,
        texto: f.texto,
        caja: f.caja,
        en_viewport: f.en_viewport,
        foco_visible: visible,
        repetido: repite,
        deshabilitado: f.deshabilitado,
        aparecio_al_tabular: f.nuevo,
      };
      resultado.paradas.push(parada);
      if (visible === false && !parada.deshabilitado) {
        resultado.problemas.push({ tipo: 'foco_sin_indicador', parada: i + 1, elemento: `${f.tag}${f.tipo ? '[' + f.tipo + ']' : ''}`, nombre: f.nombre_accesible, texto: f.texto });
        if (!resultado.captura) {
          const archivo = path.join(carpeta, `foco-sin-indicador-${sello()}.png`);
          await pagina.screenshot({ path: archivo });
          resultado.captura = archivo;
        }
      }
      if (repite) resultado.problemas.push({ tipo: 'parada_repetida', parada: i + 1, elemento: f.tag, nombre: f.nombre_accesible });
      if (!f.en_viewport) resultado.problemas.push({ tipo: 'foco_fuera_de_vista', parada: i + 1, elemento: f.tag, nombre: f.nombre_accesible });
      if (i > 3 && f.idx === '0') { resultado.problemas.push({ tipo: 'ciclo_cerrado', parada: i + 1 }); break; }
    }
    const inalcanzables = prep.base.filter((b) => !vistos.has(String(b.idx)) && !b.deshabilitado);
    resultado.inalcanzables = inalcanzables.map((b) => ({ idx: b.idx, tag: b.tag, tipo: b.tipo, nombre: b.nombre_accesible }));
    resultado.resumen = {
      paradas: resultado.paradas.length,
      candidatos: prep.total,
      alcanzados: vistos.size,
      sin_indicador: resultado.problemas.filter((p) => p.tipo === 'foco_sin_indicador').length,
      inalcanzables: resultado.inalcanzables.length,
      duracion_ms: Date.now() - t0,
    };
  } catch (e) {
    resultado.error = String(e && e.message ? e.message : e);
  } finally {
    await navegador.close();
  }
  const archivo = path.join(carpeta, `foco-${sello()}.json`);
  fs.writeFileSync(archivo, JSON.stringify(resultado, null, 2));
  resultado.archivo = archivo;
  return resultado;
}

module.exports = { medir, nombre: 'foco', descripcion: 'Recorrido real con teclado: foco por parada, orden, indicador visible e inalcanzables' };
