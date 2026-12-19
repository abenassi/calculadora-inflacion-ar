/**
 * La fecha de la próxima publicación del IPC nacional, del calendario oficial del MCP.
 *
 * Sale del `.ics` público de Argentina Data MCP (`/calendario/argentina.ics`), que trae sólo las
 * publicaciones de INDEC con fecha **oficial** (las del calendario de difusión): nunca una fecha
 * estimada por la regularidad de la serie. No se usa la tool `calendario_publicaciones` porque está
 * en el canal beta y la key de este sitio es stable; el `.ics` sale de esa misma tool y no gasta
 * cuota. El `?o=calculadora` hace que esta bajada no cuente como una descarga del calendario.
 *
 * Si el calendario no se puede leer o no trae el IPC, el archivo queda con `proximo: null` y la
 * línea del sitio sale sin fecha (ver `src/ui/proximo-ipc.ts`).
 */

import { esMesValido, soloMes } from "../src/engine/mes.js";
import type { Mes } from "../src/engine/types.js";
import { hoyEnBuenosAires } from "../src/ui/proximo-ipc.js";

export const URL_CALENDARIO = "https://argentinadata.mymcps.dev/calendario/argentina.ics?o=calculadora";

export type ProximoIpc = { mes: Mes; fecha: string };

/**
 * Lo que se escribe en `public/data/proximo-ipc.json`. Sin `actualizado`: no es una serie.
 * `sin_fecha_desde` es el primer día (Buenos Aires) en que quedó sin fecha: el IPC siguiente
 * siempre está en el calendario publicado, así que si dura más de unos días es que algo se rompió
 * (ver `scripts/verificar-frescura.ts`).
 */
export type ArchivoProximoIpc = { ultimo_oficial: Mes; proximo: ProximoIpc | null; sin_fecha_desde: string | null };

/** Lo que devolvió la bajada: `fallo` si el calendario no se pudo leer (red, HTTP, no es un .ics). */
export type LecturaProximoIpc = { proximo: ProximoIpc | null; fallo: boolean };

const TITULO_IPC = /Índice de precios al consumidor \(IPC\)\. Cobertura nacional\. (\p{L}+) de (\d{4})/iu;

/** `"diciembre"` → 12. Arma el inverso de `soloMes` para no duplicar la lista de nombres. */
function numeroDeMes(nombre: string): number | null {
  const buscado = nombre.toLowerCase();
  for (let n = 1; n <= 12; n++) {
    if (soloMes(`2000-${String(n).padStart(2, "0")}` as Mes) === buscado) return n;
  }
  return null;
}

/** RFC 5545: una línea que empieza con espacio o tab continúa la anterior. */
function desplegar(ics: string): string[] {
  return ics.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

/**
 * `DTSTART` a fecha de Buenos Aires (UTC-3, sin horario de verano). `20270114T190000Z` es el 14 a
 * las 16; `20270114` (día entero) es el 14.
 */
function fechaArt(valor: string): string | null {
  const conHora = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(valor);
  if (conHora) {
    const [, a, m, d, h, mi, s] = conHora;
    const utc = Date.UTC(+a!, +m! - 1, +d!, +h!, +mi!, +s!);
    return new Date(utc - 3 * 3600_000).toISOString().slice(0, 10);
  }
  const dia = /^(\d{4})(\d{2})(\d{2})$/.exec(valor);
  return dia ? `${dia[1]}-${dia[2]}-${dia[3]}` : null;
}

/**
 * La primera publicación del IPC nacional desde `hoy` (YYYY-MM-DD, Buenos Aires), con el mes que
 * publica. Null si el calendario no la trae o si su título no dice de qué mes es.
 */
export function proximoIpcDeIcs(ics: string, hoy: string): ProximoIpc | null {
  const candidatos: ProximoIpc[] = [];
  let resumen: string | null = null;
  let inicio: string | null = null;
  for (const linea of desplegar(ics)) {
    if (linea === "BEGIN:VEVENT") {
      resumen = null;
      inicio = null;
    } else if (linea.startsWith("SUMMARY:")) {
      resumen = linea.slice("SUMMARY:".length);
    } else if (/^DTSTART[;:]/.test(linea)) {
      inicio = linea.slice(linea.lastIndexOf(":") + 1).trim();
    } else if (linea === "END:VEVENT") {
      const titulo = resumen ? TITULO_IPC.exec(resumen) : null;
      const fecha = inicio ? fechaArt(inicio) : null;
      const n = titulo ? numeroDeMes(titulo[1]!) : null;
      const mes = titulo && n ? `${titulo[2]}-${String(n).padStart(2, "0")}` : null;
      if (fecha && mes && esMesValido(mes) && fecha >= hoy) candidatos.push({ mes, fecha });
    }
  }
  candidatos.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return candidatos[0] ?? null;
}

/** Baja el calendario y devuelve la próxima publicación. Nunca tira. */
export async function traerProximoIpc(hoy = hoyEnBuenosAires()): Promise<LecturaProximoIpc> {
  let ics: string;
  try {
    const r = await fetch(URL_CALENDARIO, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    ics = await r.text();
    if (!ics.startsWith("BEGIN:VCALENDAR")) throw new Error("la respuesta no es un calendario");
  } catch (e: unknown) {
    console.warn(`::warning::próximo IPC: no se pudo leer el calendario (${(e as Error).message})`);
    return { proximo: null, fallo: true };
  }
  const proximo = proximoIpcDeIcs(ics, hoy);
  if (!proximo) {
    // Distinto de "no hay IPC": si hay un evento que lo nombra y no se pudo leer, cambió el formato.
    const nombraIpc = desplegar(ics).some((l) => l.startsWith("SUMMARY:") && /precios al consumidor|\bIPC\b/i.test(l));
    console.warn(
      nombraIpc
        ? "::warning::próximo IPC: el calendario trae el IPC pero no se pudo leer su título o su fecha (¿cambió el formato del .ics?)"
        : "::warning::próximo IPC: el calendario no trae ninguna publicación futura del IPC",
    );
  }
  return { proximo, fallo: false };
}

/**
 * El archivo nuevo a partir del anterior y de la lectura de hoy. Si el calendario no se pudo leer
 * (una caída de un día), se conserva la fecha anterior mientras siga siendo futura y de un mes
 * todavía sin publicar: es la misma fecha oficial de ayer. Si se leyó y no trae el IPC, queda sin
 * fecha.
 */
export function armarArchivoProximoIpc(
  anterior: unknown,
  lectura: LecturaProximoIpc,
  ultimoOficial: Mes,
  hoy: string,
): ArchivoProximoIpc {
  const previo = (anterior && typeof anterior === "object" ? anterior : {}) as Partial<ArchivoProximoIpc>;
  const p = previo.proximo;
  const previoVigente =
    p && typeof p.mes === "string" && esMesValido(p.mes) && typeof p.fecha === "string" && p.fecha >= hoy && p.mes > ultimoOficial
      ? { mes: p.mes, fecha: p.fecha }
      : null;
  const proximo = lectura.proximo ?? (lectura.fallo ? previoVigente : null);
  const desde = typeof previo.sin_fecha_desde === "string" ? previo.sin_fecha_desde : null;
  return { ultimo_oficial: ultimoOficial, proximo, sin_fecha_desde: proximo ? null : (desde ?? hoy) };
}
