# Vigía

Trabajos que corren solos, gratis, sin el Mac prendido. Viven en GitHub Actions y publican un panel en GitHub Pages.

- **Cada 30 minutos** (`vigilancia.yml`): revisa que los sitios respondan, que devuelvan 200 y que muestren el texto esperado. Si algo falla, marca la ejecución en rojo, abre un aviso en *Issues* (GitHub lo manda por correo) y lo cierra solo cuando todo vuelve a estar bien.
- **Cada día a las 6:17 a.m. de Bogotá** (`accesibilidad.yml`): audita con axe-core las páginas de `sitios.json` → `accesibilidad`, cuenta incumplimientos WCAG A/AA y mejoras de buenas prácticas, y guarda el informe en `datos/accesibilidad/`.
- **El panel**: https://jjfloreztoro-design.github.io/vigia/ — se rearma en cada revisión.

## Cambiar la lista de sitios

Editar `sitios.json`. Cada sitio tiene `nombre`, `url` y `debe_contener` (un texto que tiene que aparecer en la página; si no aparece, se cuenta como falla). Las páginas que se auditan están en `accesibilidad`.

## Correrlo a mano

Pestaña **Actions** → elegir el trabajo → **Run workflow**.

## Qué cuesta

Nada. Los minutos de máquina de GitHub Actions son gratis e ilimitados en repositorios públicos, y GitHub Pages también. No hay tarjeta asociada ni límite mensual que se pueda agotar.

## Archivos

- `vigia.mjs` — los tres modos: `uptime`, `a11y`, `panel`.
- `sitios.json` — qué se vigila.
- `datos/estado.json` — la última revisión.
- `datos/historial.json` — las últimas 500 revisiones.
- `datos/accesibilidad/` — los últimos 30 informes diarios.
