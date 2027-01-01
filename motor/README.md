# motor-accesibilidad

Motor de medicion de accesibilidad de Claro y Grande. Corre por trabajo, no por sesion.

## Que mide
Seis comprobaciones, cada una sola y con evidencia:
1. `foco` — recorrido real con teclado: foco por parada, orden, indicador visible e inalcanzables. **Hecha.**
2. reflujo al 200 % en 320 px — pendiente
3. contraste sobre imagen por muestreo de pixeles — pendiente
4. nombres y roles del arbol de accesibilidad — pendiente
5. formularios con datos invalidos — pendiente
6. orden de lectura — pendiente

## Como se corre
- En GitHub: Actions > medir > Run workflow, con la URL y el chequeo.
- En local: `npm install playwright && node medir.js foco https://ejemplo.com --max=60`

Cada corrida deja en `/tmp/motor-salida/` un JSON con las paradas y las capturas de evidencia.

## Regla de la casa
Si el trabajo se puede hacer en una maquina de GitHub, no se hace en la Mac.
