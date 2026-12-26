#!/usr/bin/env node
// Vigía — trabajos programados que corren gratis en GitHub Actions, sin el Mac de John.
// Modos:
//   node vigia.mjs uptime   comprueba que los sitios respondan y muestren lo que deben
//   node vigia.mjs a11y     audita accesibilidad con axe-core en un Chrome headless
//   node vigia.mjs panel    arma el panel (_site/) que se publica en GitHub Pages
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const MODO = process.argv[2] || 'uptime';
const DATOS = 'datos';
const SALIDA = '_site';
const TZ = 'America/Bogota';
const MAX_HISTORIAL = 500; // ~10 días a una revisión cada 30 minutos
const MAX_INFORMES = 30;

const sitiosConf = JSON.parse(readFileSync('sitios.json', 'utf8'));
const ahora = () => new Date().toISOString();
const fechaHora = (iso) =>
  new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }).format(new Date(iso));
const soloHora = (iso) =>
  new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
const normal = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const asegurar = (d) => { if (!existsSync(d)) mkdirSync(d, { recursive: true }); };
const leerJSON = (ruta, porDefecto) => { try { return JSON.parse(readFileSync(ruta, 'utf8')); } catch { return porDefecto; } };
const escribirJSON = (ruta, obj) => { asegurar(join(ruta, '..')); writeFileSync(ruta, JSON.stringify(obj, null, 2) + '\n'); };

// ---------------------------------------------------------------- uptime
async function revisar() {
  const ts = ahora();
  const resultados = [];

  for (const s of sitiosConf.sitios) {
    const t0 = Date.now();
    let status = 0;
    let motivo = '';
    let cuerpo = '';
    try {
      const r = await fetch(s.url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(20000),
        headers: { 'user-agent': 'Vigia-Claro-y-Grande/1.0 (+https://claroygrande.com)' },
      });
      status = r.status;
      cuerpo = await r.text();
    } catch (e) {
      motivo = e.name === 'TimeoutError' ? 'sin respuesta en 20 s' : (e.cause && e.cause.code) || e.message;
    }
    const ms = Date.now() - t0;
    let ok = !motivo && status >= 200 && status < 300;
    if (ok && s.debe_contener && !normal(cuerpo).includes(normal(s.debe_contener))) {
      ok = false;
      motivo = `no aparece el texto esperado: "${s.debe_contener}"`;
    }
    if (!ok && !motivo) motivo = `HTTP ${status}`;
    resultados.push({ nombre: s.nombre, url: s.url, ok, status, ms, motivo });
  }

  const fallos = resultados.filter((r) => !r.ok);
  const estado = { ts, ok: fallos.length === 0, total: resultados.length, fallos: fallos.length, sitios: resultados };

  asegurar(DATOS);
  escribirJSON(join(DATOS, 'estado.json'), estado);

  const historial = leerJSON(join(DATOS, 'historial.json'), []);
  historial.push({
    ts,
    ok: estado.ok,
    fallos: fallos.map((f) => f.nombre),
    ms: Object.fromEntries(resultados.map((r) => [r.nombre, r.ms])),
  });
  escribirJSON(join(DATOS, 'historial.json'), historial.slice(-MAX_HISTORIAL));

  const lineas = resultados.map(
    (r) => `${r.ok ? 'OK   ' : 'FALLA'}  ${String(r.status).padEnd(3)} ${String(r.ms).padStart(6)} ms  ${r.nombre}${r.motivo ? ' — ' + r.motivo : ''}`
  );
  console.log(`Revisión ${fechaHora(ts)} (hora de Bogotá)`);
  console.log(lineas.join('\n'));

  if (fallos.length) {
    const cuerpoAviso = [
      `**${fallos.length} de ${resultados.length} sitios no respondieron bien.**`,
      '',
      `Revisión: ${fechaHora(ts)} (hora de Bogotá)`,
      '',
      '| Sitio | Qué pasó |',
      '| --- | --- |',
      ...fallos.map((f) => `| ${f.nombre} | ${f.motivo} |`),
      '',
      'El detalle completo queda en `datos/estado.json` y el historial en `datos/historial.json`.',
      '',
      'Esta revisión vuelve a correr sola en 30 minutos. Si ya se arregló, el aviso se cierra solo en la siguiente revisión en verde.',
    ].join('\n');
    writeFileSync(join(DATOS, 'aviso.md'), cuerpoAviso + '\n');
    console.log(`\n${fallos.length} sitio(s) con problemas: la ejecución se marca como fallida y se abre un aviso.`);
    process.exitCode = 1;
  } else {
    rmSync(join(DATOS, 'aviso.md'), { force: true });
    console.log('\nTodo en orden.');
  }
}

// ---------------------------------------------------------------- accesibilidad
const PESO = { critical: 4, serious: 3, moderate: 2, minor: 1 };
const NOMBRE_IMPACTO = { critical: 'crítico', serious: 'grave', moderate: 'moderado', minor: 'leve' };

async function auditar() {
  const puppeteer = (await import('puppeteer-core')).default;
  const axeFuente = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
  const candidatos = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/google/chrome/chrome'].filter(Boolean);
  const exe = candidatos.find((p) => existsSync(p));
  if (!exe) throw new Error('No encontré Chrome. Definí CHROME_PATH.');

  const navegador = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const hoy = new Date().toISOString().slice(0, 10);
  const informe = { fecha: hoy, ts: ahora(), motor: 'axe-core (WCAG 2.0/2.1/2.2 niveles A y AA)', paginas: [] };

  try {
    for (const url of sitiosConf.accesibilidad) {
      const pagina = await navegador.newPage();
      await pagina.setViewport({ width: 1280, height: 900 });
      const fila = { url, ok: false, error: '', total: 0, bp: 0, porImpacto: {}, reglas: [], reglasBp: [] };
      try {
        await pagina.goto(url, { waitUntil: 'networkidle2', timeout: 45000 });
        await pagina.evaluate(axeFuente);
        const res = await pagina.evaluate(async () => {
          const simplificar = (violations) =>
            violations.map((v) => ({ id: v.id, impact: v.impact || 'minor', help: v.help, nodos: v.nodes.length, ayuda: v.helpUrl }));
          const wcag = await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          });
          const bp = await window.axe.run(document, { runOnly: { type: 'tag', values: ['best-practice'] } });
          return { wcag: simplificar(wcag.violations), bp: simplificar(bp.violations) };
        });
        fila.ok = true;
        fila.total = res.wcag.reduce((n, v) => n + v.nodos, 0);
        fila.bp = res.bp.reduce((n, v) => n + v.nodos, 0);
        for (const v of res.wcag) {
          fila.porImpacto[v.impact] = (fila.porImpacto[v.impact] || 0) + v.nodos;
        }
        fila.reglas = res.wcag.sort((a, b) => (PESO[b.impact] - PESO[a.impact]) || (b.nodos - a.nodos));
        fila.reglasBp = res.bp.sort((a, b) => b.nodos - a.nodos);
      } catch (e) {
        fila.error = e.message.split('\n')[0];
      }
      informe.paginas.push(fila);
      console.log(
        `${fila.ok ? 'OK   ' : 'FALLA'} ${fila.ok ? fila.total + ' de WCAG A/AA, ' + fila.bp + ' de buenas prácticas' : fila.error}  ${url}`
      );
      await pagina.close();
    }
  } finally {
    await navegador.close();
  }

  asegurar(join(DATOS, 'accesibilidad'));
  escribirJSON(join(DATOS, 'accesibilidad', `${hoy}.json`), informe);

  // conservar solo los últimos MAX_INFORMES días
  const archivos = readdirSync(join(DATOS, 'accesibilidad')).filter((f) => f.endsWith('.json')).sort();
  for (const viejo of archivos.slice(0, Math.max(0, archivos.length - MAX_INFORMES))) {
    rmSync(join(DATOS, 'accesibilidad', viejo), { force: true });
  }

  const caidas = informe.paginas.filter((p) => !p.ok);
  if (caidas.length) {
    console.log(`\n${caidas.length} página(s) no se pudieron auditar.`);
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- panel
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function panel() {
  const estado = leerJSON(join(DATOS, 'estado.json'), null);
  const historial = leerJSON(join(DATOS, 'historial.json'), []);
  const dirA11y = join(DATOS, 'accesibilidad');
  const informes = existsSync(dirA11y) ? readdirSync(dirA11y).filter((f) => f.endsWith('.json')).sort() : [];
  const a11y = informes.length ? leerJSON(join(dirA11y, informes[informes.length - 1]), null) : null;

  const ok = estado ? estado.ok : false;
  const color = estado ? (ok ? '#166534' : '#991b1b') : '#4b5563';
  const fondoTarjeta = estado ? (ok ? '#dcfce7' : '#fee2e2') : '#f3f4f6';
  const titulo = !estado ? 'Todavía sin datos' : ok ? 'Todo responde bien' : `${estado.fallos} sitio(s) con problemas`;

  const filas = (estado?.sitios || [])
    .map(
      (s) => `<tr>
      <td>${esc(s.nombre)}</td>
      <td><span class="pildora ${s.ok ? 'bien' : 'mal'}">${s.ok ? 'Responde' : 'Falla'}</span></td>
      <td class="num">${s.status || '—'}</td>
      <td class="num">${s.ms} ms</td>
      <td class="detalle">${esc(s.motivo || '')}</td>
    </tr>`
    )
    .join('\n');

  const ultimas = historial.slice(-48);
  const tiras = ultimas
    .map(
      (h) =>
        `<span class="tira ${h.ok ? 'bien' : 'mal'}" title="${esc(fechaHora(h.ts))}${h.fallos && h.fallos.length ? ' — falló: ' + esc(h.fallos.join(', ')) : ''}"></span>`
    )
    .join('');

  let bloqueA11y = '<p class="detalle">Todavía no corrió la auditoría de accesibilidad. Corre todos los días a las 6:17 a.m. (hora de Bogotá).</p>';
  if (a11y) {
    const paginas = a11y.paginas
      .map((p) => {
        const reglas = (p.reglas || [])
          .slice(0, 5)
          .map((r) => `<li><strong>${esc(r.id)}</strong> (${NOMBRE_IMPACTO[r.impact] || r.impact}, ${r.nodos} ${r.nodos === 1 ? 'elemento' : 'elementos'}) — ${esc(r.help)}</li>`)
          .join('');
        const reglasBp = (p.reglasBp || [])
          .slice(0, 4)
          .map((r) => `<li><strong>${esc(r.id)}</strong> (${r.nodos} ${r.nodos === 1 ? 'elemento' : 'elementos'}) — ${esc(r.help)}</li>`)
          .join('');
        const listas = [
          reglas ? `<p style="margin:8px 0 2px"><strong>Fallas de WCAG A/AA:</strong></p><ul class="reglas">${reglas}</ul>` : '',
          reglasBp ? `<p style="margin:8px 0 2px"><strong>Mejoras de buenas prácticas (no son fallas de WCAG):</strong></p><ul class="reglas">${reglasBp}</ul>` : '',
        ].join('');
        return `<tr>
          <td>${esc(p.url.replace('https://', ''))}</td>
          <td class="num">${p.ok ? p.total : '—'}</td>
          <td class="num">${p.ok ? p.bp ?? 0 : '—'}</td>
          <td>${p.ok ? '<span class="pildora bien">Auditada</span>' : `<span class="pildora mal">No cargó</span><div class="detalle">${esc(p.error)}</div>`}</td>
        </tr>${listas ? `<tr><td colspan="4">${listas}</td></tr>` : ''}`;
      })
      .join('');
    bloqueA11y = `
      <p>Última auditoría: <strong>${esc(fechaHora(a11y.ts))}</strong> · motor: ${esc(a11y.motor)}</p>
      <table>
        <thead><tr><th>Página</th><th class="num">WCAG A/AA</th><th class="num">Buenas prácticas</th><th>Estado</th></tr></thead>
        <tbody>${paginas}</tbody>
      </table>
      <p class="detalle">Cuenta elementos afectados, no páginas perfectas. Cero en WCAG A/AA significa que axe no encontró incumplimientos del nivel que se exige por ley; las buenas prácticas son recomendaciones, no obligaciones. Informe completo: <a href="datos/accesibilidad/${esc(informes[informes.length - 1])}">datos/accesibilidad/${esc(informes[informes.length - 1])}</a>.</p>`;
  }

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vigía — lo que corre solo</title>
<style>
  :root { --azul:#1d4ed8; --marron:#B45309; --suave:#F5A96E; --tinta:#111827; --gris:#4b5563; --linea:#d1d5db; }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px 20px 64px; font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
         font-size:19px; line-height:1.55; color:var(--tinta); background:#fff; }
  .ancho { max-width: 980px; margin: 0 auto; }
  h1 { font-size:2rem; line-height:1.2; margin:0 0 6px; color:var(--azul); }
  h2 { font-size:1.4rem; margin:44px 0 12px; padding-bottom:6px; border-bottom:3px solid var(--suave); }
  p { margin: 10px 0; }
  a { color: var(--azul); text-decoration-thickness: 2px; }
  a:focus-visible, button:focus-visible { outline: 4px solid var(--marron); outline-offset: 2px; }
  .tarjeta { background:${fondoTarjeta}; border-left:10px solid ${color}; border-radius:14px; padding:18px 22px; margin:20px 0 8px; }
  .tarjeta .estado { font-size:1.7rem; font-weight:700; color:${color}; margin:0; }
  .tarjeta .cuando { margin:6px 0 0; color:#1f2937; }
  table { width:100%; border-collapse:collapse; margin:14px 0; }
  th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--linea); vertical-align:top; }
  th { background:#f9fafb; font-size:1rem; }
  .num { text-align:right; font-variant-numeric: tabular-nums; white-space:nowrap; }
  .detalle { color:var(--gris); font-size:0.95rem; }
  .pildora { display:inline-block; padding:3px 12px; border-radius:999px; font-weight:700; font-size:0.9rem; }
  .pildora.bien { background:#166534; color:#fff; }
  .pildora.mal { background:#991b1b; color:#fff; }
  .tiras { display:flex; flex-wrap:wrap; gap:5px; margin:10px 0 4px; }
  .tira { width:22px; height:22px; border-radius:5px; display:inline-block; }
  .tira.bien { background:#16a34a; }
  .tira.mal { background:#dc2626; }
  .reglas { margin:0 0 6px 0; padding-left:22px; }
  .reglas li { margin:4px 0; }
  .pie { margin-top:52px; padding-top:16px; border-top:1px solid var(--linea); }
  .leyenda { display:flex; gap:18px; flex-wrap:wrap; font-size:0.95rem; color:var(--gris); }
  .leyenda span { display:flex; align-items:center; gap:6px; }
  .leyenda i { width:14px; height:14px; border-radius:3px; display:inline-block; }
  @media (max-width: 640px) { body { font-size:18px; } .num, .detalle { white-space:normal; } }
</style>
</head>
<body>
<div class="ancho">
  <h1>Vigía</h1>
  <p>Lo que corre solo, sin el Mac prendido. Dos trabajos gratis en GitHub Actions: una revisión de los sitios cada 30 minutos y una auditoría de accesibilidad cada día.</p>

  <div class="tarjeta" role="status">
    <p class="estado">${esc(titulo)}</p>
    <p class="cuando">${estado ? 'Última revisión: ' + esc(fechaHora(estado.ts)) + ' (hora de Bogotá)' : 'La primera revisión corre al publicar esto.'}</p>
  </div>

  <h2>Los sitios, ahora</h2>
  <table>
    <thead><tr><th>Sitio</th><th>Estado</th><th class="num">Código</th><th class="num">Respuesta</th><th>Qué pasó</th></tr></thead>
    <tbody>${filas || '<tr><td colspan="5" class="detalle">Sin datos todavía.</td></tr>'}</tbody>
  </table>

  <h2>Las últimas 48 revisiones</h2>
  <div class="tiras">${tiras || '<span class="detalle">Sin historial todavía.</span>'}</div>
  <div class="leyenda"><span><i style="background:#16a34a"></i> respondió bien</span><span><i style="background:#dc2626"></i> falló</span></div>

  <h2>Accesibilidad</h2>
  ${bloqueA11y}

  <div class="pie">
    <h2 style="margin-top:0">Cómo funciona</h2>
    <ul>
      <li>Corre en <a href="https://github.com/jjfloreztoro-design/vigia/actions">GitHub Actions</a>, en un repositorio público: los minutos de máquina son gratis e ilimitados en repositorios públicos, así que no hay techo mensual ni cobro.</li>
      <li>Si un sitio falla, la revisión se marca en rojo y se abre un aviso (<em>issue</em>) en el repositorio, que GitHub manda por correo.</li>
      <li>Si GitHub desactiva el horario por 60 días sin actividad en el repositorio, cualquier cambio en el repositorio lo vuelve a encender. Las revisiones dejan un registro cada media hora, así que el repositorio nunca queda quieto.</li>
      <li>Lista de sitios: <a href="https://github.com/jjfloreztoro-design/vigia/blob/main/sitios.json">sitios.json</a>. Datos crudos: <a href="datos/estado.json">estado.json</a> · <a href="datos/historial.json">historial.json</a>.</li>
      <li>Hecho con herramientas gratuitas: <a href="https://github.com/dequelabs/axe-core">axe-core</a> (accesibilidad) y Chrome sin interfaz.</li>
    </ul>
    <p class="detalle">Generado solo, sin intervención. Última vez que se armó esta página: ${esc(fechaHora(ahora()))} (hora de Bogotá).</p>
  </div>
</div>
</body>
</html>
`;

  asegurar(SALIDA);
  writeFileSync(join(SALIDA, 'index.html'), html);
  if (existsSync(DATOS)) {
    asegurar(join(SALIDA, 'datos'));
    for (const f of readdirSync(DATOS)) {
      if (f.endsWith('.json') || f.endsWith('.md')) copyFileSync(join(DATOS, f), join(SALIDA, 'datos', f));
    }
    if (existsSync(dirA11y)) {
      asegurar(join(SALIDA, 'datos', 'accesibilidad'));
      for (const f of readdirSync(dirA11y)) copyFileSync(join(dirA11y, f), join(SALIDA, 'datos', 'accesibilidad', f));
    }
  }
  console.log(`Panel armado en ${SALIDA}/index.html`);
}

// ---------------------------------------------------------------- arranque
const modos = { uptime: revisar, a11y: auditar, panel };
if (!modos[MODO]) {
  console.error(`Modo desconocido: ${MODO}. Usá uptime, a11y o panel.`);
  process.exit(2);
}
await modos[MODO]();
