#!/usr/bin/env node
// Vigía — trabajos programados que corren gratis en GitHub Actions, sin el Mac de John.
// Modos:
//   node vigia.mjs a11y     audita accesibilidad con axe-core en un Chrome headless
//   node vigia.mjs panel    arma el panel (_site/) que se publica en GitHub Pages
//
// La disponibilidad de los sitios NO vive acá: la vigila el Worker de Cloudflare
// (repositorio privado vigia-worker), con su propio panel y su aviso por correo.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const MODO = process.argv[2] || 'uptime';
const DATOS = 'datos';
const SALIDA = '_site';
const TZ = 'America/Bogota';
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
  const dirA11y = join(DATOS, 'accesibilidad');
  const informes = existsSync(dirA11y) ? readdirSync(dirA11y).filter((f) => f.endsWith('.json')).sort() : [];
  const a11y = informes.length ? leerJSON(join(dirA11y, informes[informes.length - 1]), null) : null;

  const paginasOk = a11y ? a11y.paginas.filter((p) => p.ok).length : 0;
  const caidas = a11y ? a11y.paginas.length - paginasOk : 0;
  const totalWcag = a11y ? a11y.paginas.reduce((n, p) => n + (p.ok ? p.total : 0), 0) : 0;
  const color = !a11y ? '#4b5563' : caidas ? '#991b1b' : totalWcag ? '#92400e' : '#166534';
  const fondoTarjeta = !a11y ? '#f3f4f6' : caidas ? '#fee2e2' : totalWcag ? '#fef3c7' : '#dcfce7';
  const titulo = !a11y
    ? 'Todavía sin datos'
    : caidas
      ? `${caidas} página(s) no se pudieron auditar`
      : totalWcag
        ? `${totalWcag} elemento(s) con fallas de WCAG A/AA`
        : 'Sin fallas de WCAG A/AA';
  const cuando = a11y
    ? 'Última auditoría: ' + fechaHora(a11y.ts) + ' (hora de Bogotá)'
    : 'La primera auditoría corre a las 6:17 a.m. (hora de Bogotá).';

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
  <h1>Accesibilidad</h1>
  <p>Lo que corre solo, sin el Mac prendido: una auditoría de accesibilidad con axe-core sobre las páginas de claroygrande.com, todos los días a las 6:17 a.m. (hora de Bogotá).</p>
  <p>La disponibilidad de los sitios no vive acá: tiene su propio panel en <a href="https://vigia.enrutador-john.workers.dev/">vigia.enrutador-john.workers.dev</a>, que revisa cada 30 minutos y avisa por correo.</p>

  <div class="tarjeta" role="status">
    <p class="estado">${esc(titulo)}</p>
    <p class="cuando">${cuando}</p>
  </div>

  <h2>La última auditoría</h2>
  ${bloqueA11y}

  <div class="pie">
    <h2 style="margin-top:0">Cómo funciona</h2>
    <ul>
      <li>Corre en <a href="https://github.com/jjfloreztoro-design/vigia/actions">GitHub Actions</a>, en un repositorio público: los minutos de máquina son gratis e ilimitados en repositorios públicos, así que no hay techo mensual ni cobro.</li>
      <li>Motor: <a href="https://github.com/dequelabs/axe-core">axe-core</a> sobre Chrome sin interfaz, con las reglas WCAG 2.0, 2.1 y 2.2 niveles A y AA, más las de buenas prácticas aparte.</li>
      <li>Páginas auditadas: <a href="https://github.com/jjfloreztoro-design/vigia/blob/main/sitios.json">sitios.json</a> (lista «accesibilidad»). Informes crudos: <a href="datos/accesibilidad/">datos/accesibilidad/</a>.</li>
      <li>El horario diario lo dispara GitHub; si algún día se atrasa, el panel muestra la fecha real de la última auditoría, no la que debería haber sido.</li>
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
const modos = { a11y: auditar, panel };
if (!modos[MODO]) {
  console.error(`Modo desconocido: ${MODO}. Usá uptime, a11y o panel.`);
  process.exit(2);
}
await modos[MODO]();
