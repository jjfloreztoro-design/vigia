# Accesibilidad — Claro y Grande

Audita cada día, con axe-core, las páginas de claroygrande.com (WCAG 2.0/2.1/2.2, niveles A y AA) y publica el resultado en el panel: https://jjfloreztoro-design.github.io/vigia/

La disponibilidad de los sitios no vive acá: la vigila el Worker de Cloudflare del repositorio privado `vigia-worker`, con su propio panel y su aviso por correo.

## Cambiar las páginas auditadas

Editar `sitios.json`, lista `accesibilidad`.

## Correrlo a mano

Pestaña **Actions** → «Accesibilidad — auditoría diaria» → **Run workflow**.

## Qué cuesta

Nada: repositorio público, minutos de GitHub Actions gratis e ilimitados, y GitHub Pages incluido.

## Archivos

- `vigia.mjs` — modos `a11y` (audita) y `panel` (arma la página).
- `sitios.json` — qué páginas se auditan.
- `datos/accesibilidad/` — los últimos 30 informes diarios.
