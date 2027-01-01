#!/usr/bin/env node
// autoprueba.js — el motor contra una pagina con defectos conocidos y contados.
// Uso: node prueba/autoprueba.js [ruta-html]
const path = require('path');
const fs = require('fs');
const foco = require('../chequeos/foco');

// Lo que TIENE que encontrar el chequeo de foco en autoprueba.html, y nada mas.
const ESPERADO = {
  foco: {
    foco_sin_indicador: 1,
    foco_inalcanzable: 1,
  },
};

(async () => {
  const archivo = process.argv[2] || path.join(__dirname, 'autoprueba.html');
  const url = 'file://' + path.resolve(archivo);
  const salida = '/tmp/motor-autoprueba';
  const r = await foco.medir(url, { max: 40, salida });
  const problemas = r.problemas || [];
  const sinIndicador = problemas.filter((p) => p.tipo === 'foco_sin_indicador').length;
  const inalcanzables = (r.inalcanzables || []).length;
  const obtenido = { foco_sin_indicador: sinIndicador, foco_inalcanzable: inalcanzables };
  const esperado = ESPERADO.foco;
  const fallos = [];
  for (const clave of Object.keys(esperado)) {
    if ((obtenido[clave] || 0) !== esperado[clave]) {
      fallos.push(`${clave}: esperaba ${esperado[clave]}, encontro ${obtenido[clave] || 0}`);
    }
  }
  const informe = {
    chequeo: 'foco',
    pagina: url,
    esperado,
    obtenido,
    paradas: r.resumen ? r.resumen.paradas : null,
    candidatos: r.resumen ? r.resumen.candidatos : null,
    veredicto: fallos.length === 0 ? 'PASA' : 'FALLA',
    fallos,
    detalle: problemas,
    inalcanzables: r.inalcanzables,
    evidencia: r.archivo,
  };
  fs.mkdirSync(salida, { recursive: true });
  fs.writeFileSync(path.join(salida, 'autoprueba.json'), JSON.stringify(informe, null, 2));
  console.log(JSON.stringify(informe, null, 2));
  process.exit(fallos.length === 0 ? 0 : 1);
})();
