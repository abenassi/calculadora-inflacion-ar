/**
 * Falla si el IPC nacional o la encuesta del REM del snapshot quedaron atrasados (ver
 * `datoAtrasado`).
 *
 * Corre al final del workflow del snapshot, después de commitear y publicar: un dato viejo
 * no tiene que frenar la actualización del resto de las series, sólo avisar. El job en rojo
 * es el aviso.
 */
import { readFileSync } from "node:fs";

import { aMes, esMesValido, nombrarMes } from "../src/engine/mes.js";
import { datoAtrasado } from "./frescura.js";

const DIAS_SIN_FECHA = 3;

const leer = <T>(archivo: string): T => JSON.parse(readFileSync(`public/data/${archivo}`, "utf8")) as T;

const hoy = aMes(new Date().toISOString());
const atrasados: string[] = [];

const ultimo = leer<{ ultimo_oficial?: string }>("meta.json").ultimo_oficial ?? "";
if (!esMesValido(ultimo)) {
  atrasados.push(`meta.json no trae un ultimo_oficial válido: "${ultimo}"`);
} else if (datoAtrasado(ultimo, hoy)) {
  atrasados.push(
    `el último IPC nacional es ${nombrarMes(ultimo)}: se perdió al menos una publicación del INDEC`,
  );
} else {
  console.log(`IPC nacional al día: último dato ${nombrarMes(ultimo)}.`);
}

// Sin REM no hay nada que envejezca: la interfaz esconde la opción, y los tests del snapshot
// ya fallan por eso antes de llegar acá.
const encuesta = leer<{ rem?: { mes?: string } }>("ipc.json").rem?.mes;
if (encuesta !== undefined) {
  if (!esMesValido(encuesta)) {
    atrasados.push(`ipc.json trae un REM con un mes de encuesta inválido: "${encuesta}"`);
  } else if (datoAtrasado(encuesta, hoy)) {
    atrasados.push(
      `la encuesta del REM es de ${nombrarMes(encuesta)}: el snapshot la viene conservando porque ` +
        "no se pudo bajar una más nueva",
    );
  } else {
    console.log(`REM al día: encuesta de ${nombrarMes(encuesta)}.`);
  }
}

// El IPC siguiente siempre está en el calendario oficial: unos días sin fecha es que el .ics
// cambió de formato o dejó de traerlo (ver `scripts/proximo-ipc.ts`). La línea del sitio sale
// igual, sin fecha; esto sólo avisa. Puede dar un falso rojo a fin de año si INDEC publica tarde
// el calendario del año siguiente: se confirma mirando el calendario de difusión de INDEC.
const sinFechaDesde = leer<{ sin_fecha_desde?: string | null }>("proximo-ipc.json").sin_fecha_desde;
if (sinFechaDesde != null && (typeof sinFechaDesde !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(sinFechaDesde))) {
  atrasados.push(`proximo-ipc.json trae un sin_fecha_desde inválido: "${String(sinFechaDesde)}"`);
} else if (typeof sinFechaDesde === "string" && Date.now() - Date.parse(`${sinFechaDesde}T03:00:00Z`) > DIAS_SIN_FECHA * 86_400_000) {
  atrasados.push(
    `la fecha del próximo IPC no sale del calendario del MCP desde el ${sinFechaDesde} ` +
      "(proximo-ipc.json): la calculadora muestra la línea sin fecha",
  );
}

if (atrasados.length > 0) {
  for (const a of atrasados) {
    console.log(`::error::Ya es ${nombrarMes(hoy)} y ${a}. Revisar si el MCP lo tiene.`);
  }
  process.exit(1);
}
