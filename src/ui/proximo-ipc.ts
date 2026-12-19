/**
 * La línea bajo el resultado: "El IPC de diciembre sale el 14/1. Recibilo por mail ese día".
 *
 * La fecha es la del calendario oficial (ver `scripts/proximo-ipc.ts`, que escribe
 * `data/proximo-ipc.json` en el snapshot diario). Si el archivo no se pudo leer, no trae fecha, o la
 * fecha ya pasó o es de un mes que ya se publicó (snapshot viejo), la línea sale sin fecha: nunca
 * una fecha estimada ni una vencida presentada como la oficial.
 *
 * El link lleva `?ref=calculadora`, que el MCP conserva hasta el alta del reporte; el clic se mide
 * con el `clic_mcp` de `analytics.ts` (destino `/reportes/indec`).
 */

import { compararMeses, esMesValido, soloMes, sumarMeses } from "../engine/mes.js";
import type { Mes } from "../engine/types.js";

export const URL_REPORTE_INDEC = "https://argentinadata.mymcps.dev/reportes/indec?ref=calculadora";

export type LineaProximoIpc = { antes: string; link: string; despues: string };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** `"2027-01-14"` → `"14/1"`. */
function diaMes(fecha: string): string {
  return `${Number(fecha.slice(8, 10))}/${Number(fecha.slice(5, 7))}`;
}

/**
 * Arma la línea. `datos` es el contenido de `proximo-ipc.json` (null si no se pudo bajar): su
 * `ultimo_oficial` (el último mes publicado del IPC nacional) nombra el mes cuando no hay fecha.
 * `hoy` es la fecha de Buenos Aires (YYYY-MM-DD).
 */
export function lineaProximoIpc(datos: unknown, hoy: string): LineaProximoIpc {
  const d = (datos && typeof datos === "object" ? datos : {}) as { ultimo_oficial?: unknown; proximo?: unknown };
  const ultimo = typeof d.ultimo_oficial === "string" && esMesValido(d.ultimo_oficial) ? d.ultimo_oficial : null;

  const p = (d.proximo && typeof d.proximo === "object" ? d.proximo : null) as { mes?: unknown; fecha?: unknown } | null;
  const conFecha =
    p &&
    typeof p.mes === "string" &&
    esMesValido(p.mes) &&
    typeof p.fecha === "string" &&
    FECHA.test(p.fecha) &&
    p.fecha >= hoy &&
    (!ultimo || compararMeses(p.mes, ultimo) > 0)
      ? { mes: p.mes as Mes, fecha: p.fecha }
      : null;

  if (conFecha) {
    const cuando = conFecha.fecha === hoy ? "sale hoy" : `sale el ${diaMes(conFecha.fecha)}`;
    return {
      antes: `El IPC de ${soloMes(conFecha.mes)} ${cuando}. `,
      link: "Recibilo por mail ese día",
      despues: ", con el número en el asunto.",
    };
  }
  if (!ultimo) {
    return { antes: "El IPC del INDEC: ", link: "recibilo por mail el día que sale", despues: ", con el número en el asunto." };
  }
  // La mañana siguiente a una publicación el snapshot todavía no corrió: la fecha ya pasó y
  // `ultimo_oficial` sigue en el mes anterior. Lo que sale ahora es el mes siguiente al publicado.
  const publicado =
    p && typeof p.mes === "string" && esMesValido(p.mes) && typeof p.fecha === "string" && p.fecha < hoy &&
    compararMeses(p.mes, ultimo) > 0
      ? (p.mes as Mes)
      : ultimo;
  return {
    antes: `El IPC de ${soloMes(sumarMeses(publicado, 1))}: `,
    link: "recibilo por mail el día que sale",
    despues: ", con el número en el asunto.",
  };
}

/** Hoy en Buenos Aires, YYYY-MM-DD, sin depender del huso del navegador. */
export function hoyEnBuenosAires(ahora = new Date()): string {
  return new Date(ahora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
}
