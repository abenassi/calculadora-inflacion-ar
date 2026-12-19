import { afterEach, describe, expect, it, vi } from "vitest";

import { armarArchivoProximoIpc, proximoIpcDeIcs, traerProximoIpc } from "../scripts/proximo-ipc.js";
import { hoyEnBuenosAires, lineaProximoIpc, URL_REPORTE_INDEC } from "../src/ui/proximo-ipc.js";

// Recorte del `.ics` real del MCP (2026-12-19), con el plegado de líneas de RFC 5545.
const ICS = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:feriado-2026-12-25@argentinadata.mymcps.dev",
  "DTSTART;VALUE=DATE:20261225",
  "SUMMARY:Feriado: Navidad",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:indec-2027-02-11-ipc@argentinadata.mymcps.dev",
  "DTSTART:20270211T190000Z",
  "SUMMARY:INDEC: Índice de precios al consumidor (IPC). Cobertura nacional. ",
  " Enero de 2027",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:indec-2027-01-14-ipc@argentinadata.mymcps.dev",
  "DTSTART:20270114T190000Z",
  "SUMMARY:INDEC: Índice de precios al consumidor (IPC). Cobertura nacional. ",
  " Diciembre de 2026",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20270115T190000Z",
  "SUMMARY:INDEC: Índice de precios mayoristas. Diciembre de 2026",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("proximoIpcDeIcs: la fecha sale del calendario oficial", () => {
  it("toma la primera publicación del IPC nacional desde hoy, con su mes, en hora argentina", () => {
    expect(proximoIpcDeIcs(ICS, "2026-12-19")).toEqual({ mes: "2026-12", fecha: "2027-01-14" });
    expect(proximoIpcDeIcs(ICS, "2027-01-15")).toEqual({ mes: "2027-01", fecha: "2027-02-11" });
  });

  it("sin la publicación del IPC (o con un calendario ilegible) da null", () => {
    expect(proximoIpcDeIcs(ICS, "2027-03-01")).toBeNull();
    expect(proximoIpcDeIcs("<html>error</html>", "2026-12-19")).toBeNull();
  });

  it("una hora UTC de madrugada cae el día anterior en Buenos Aires", () => {
    const ics = ICS.replace("DTSTART:20270114T190000Z", "DTSTART:20270114T020000Z");
    expect(proximoIpcDeIcs(ics, "2026-12-19")?.fecha).toBe("2027-01-13");
  });
});

describe("lineaProximoIpc: la línea bajo el resultado", () => {
  const datos = { ultimo_oficial: "2026-11", proximo: { mes: "2026-12", fecha: "2027-01-14" } };
  const texto = (l: ReturnType<typeof lineaProximoIpc>) => `${l.antes}${l.link}${l.despues}`;

  it("con la fecha del calendario oficial", () => {
    expect(texto(lineaProximoIpc(datos, "2026-12-19"))).toBe(
      "El IPC de diciembre sale el 14/1. Recibilo por mail ese día, con el número en el asunto.",
    );
    expect(lineaProximoIpc(datos, "2027-01-14").antes).toBe("El IPC de diciembre sale hoy. ");
  });

  it("sin fecha cuando el calendario no se pudo leer", () => {
    expect(texto(lineaProximoIpc({ ultimo_oficial: "2026-11", proximo: null }, "2026-12-19"))).toBe(
      "El IPC de diciembre: recibilo por mail el día que sale, con el número en el asunto.",
    );
    // El archivo no llegó.
    expect(lineaProximoIpc(null, "2026-12-19").antes).toBe("El IPC del INDEC: ");
    expect(lineaProximoIpc({ ultimo_oficial: 3, proximo: "x" }, "2026-12-19").link).toBe("recibilo por mail el día que sale");
  });

  it("nunca una fecha vencida o de un mes ya publicado (snapshot viejo)", () => {
    // La mañana siguiente, antes del snapshot: diciembre ya salió, lo que viene es enero.
    expect(lineaProximoIpc(datos, "2027-01-15").antes).toBe("El IPC de enero: ");
    const yaPublicado = { ultimo_oficial: "2026-12", proximo: { mes: "2026-12", fecha: "2027-01-14" } };
    expect(lineaProximoIpc(yaPublicado, "2027-01-14").antes).toBe("El IPC de enero: ");
  });

  it("el link va al reporte de INDEC con ref=calculadora", () => {
    expect(URL_REPORTE_INDEC).toBe("https://argentinadata.mymcps.dev/reportes/indec?ref=calculadora");
  });

  it("hoy se cuenta en Buenos Aires", () => {
    expect(hoyEnBuenosAires(new Date("2027-01-14T02:00:00Z"))).toBe("2027-01-13");
  });
});

describe("armarArchivoProximoIpc: qué queda en proximo-ipc.json", () => {
  const ayer = { ultimo_oficial: "2026-11", proximo: { mes: "2026-12", fecha: "2027-01-14" }, sin_fecha_desde: null };

  it("con el calendario leído, la fecha nueva", () => {
    const leido = { proximo: { mes: "2026-12" as const, fecha: "2027-01-13" }, fallo: false };
    expect(armarArchivoProximoIpc(ayer, leido, "2026-11", "2026-12-20")).toEqual({
      ultimo_oficial: "2026-11",
      proximo: { mes: "2026-12", fecha: "2027-01-13" },
      sin_fecha_desde: null,
    });
  });

  it("si el calendario no se pudo leer, conserva la fecha de ayer mientras siga vigente", () => {
    expect(armarArchivoProximoIpc(ayer, { proximo: null, fallo: true }, "2026-11", "2026-12-20").proximo).toEqual(ayer.proximo);
    // Vencida, o de un mes ya publicado: no se conserva.
    expect(armarArchivoProximoIpc(ayer, { proximo: null, fallo: true }, "2026-11", "2027-01-15").proximo).toBeNull();
    expect(armarArchivoProximoIpc(ayer, { proximo: null, fallo: true }, "2026-12", "2026-12-20").proximo).toBeNull();
  });

  it("si el calendario se leyó y no trae el IPC, queda sin fecha y anota desde cuándo", () => {
    const hoy = armarArchivoProximoIpc(ayer, { proximo: null, fallo: false }, "2026-11", "2026-12-20");
    expect(hoy).toMatchObject({ proximo: null, sin_fecha_desde: "2026-12-20" });
    // Al día siguiente conserva el primer día sin fecha, para que la alerta mida cuánto lleva.
    expect(armarArchivoProximoIpc(hoy, { proximo: null, fallo: true }, "2026-11", "2026-12-21").sin_fecha_desde).toBe("2026-12-20");
  });
});

describe("traerProximoIpc: separa no poder leer de no encontrar", () => {
  afterEach(() => vi.unstubAllGlobals());
  const responder = (cuerpo: string, status = 200) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cuerpo, { status })));

  it("un HTTP de error o algo que no es un calendario es fallo (se conserva la fecha de ayer)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    responder("caído", 503);
    expect(await traerProximoIpc("2026-12-19")).toEqual({ proximo: null, fallo: true });
    responder("<html>desafío</html>");
    expect(await traerProximoIpc("2026-12-19")).toEqual({ proximo: null, fallo: true });
  });

  it("un calendario leído sin el IPC no es fallo (queda sin fecha y cuenta para la alerta)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    responder("BEGIN:VCALENDAR\nEND:VCALENDAR\n");
    expect(await traerProximoIpc("2026-12-19")).toEqual({ proximo: null, fallo: false });
    responder(ICS);
    expect(await traerProximoIpc("2026-12-19")).toEqual({ proximo: { mes: "2026-12", fecha: "2027-01-14" }, fallo: false });
  });
});
