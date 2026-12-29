import { describe, it, expect, vi, afterEach } from "vitest";
import {
  calcomConfigured,
  calcomTimeZone,
  resolveEventTypeId,
  getAvailableSlots,
  createBooking,
  DEFAULT_TZ,
} from "../../src/integrations/calcom";
import type { Env } from "../../src/env";

// Las pruebas de Forja asumen un negocio sin zona propia; la de Viventa (member/config) no debe cambiar los valores por defecto.
vi.mock("../../member/config.local", () => ({ memberConfig: {} }));

const env = (over: Partial<Env> = {}) => ({ ...over }) as unknown as Env;

afterEach(() => vi.restoreAllMocks());

describe("calcomConfigured", () => {
  it("false sin API key", () => {
    expect(calcomConfigured(env({ CALCOM_EVENT_TYPE_ID: "1" }))).toBe(false);
  });
  it("false con key pero sin event type", () => {
    expect(calcomConfigured(env({ CALCOM_API_KEY: "cal_x" }))).toBe(false);
  });
  it("true con key + event type id", () => {
    expect(calcomConfigured(env({ CALCOM_API_KEY: "cal_x", CALCOM_EVENT_TYPE_ID: "12" }))).toBe(true);
  });
  it("true con key + mapa de event types", () => {
    expect(calcomConfigured(env({ CALCOM_API_KEY: "cal_x", CALCOM_EVENT_TYPES: '{"corte":10}' }))).toBe(true);
  });
});

describe("calcomTimeZone", () => {
  it("default America/Mexico_City", () => {
    expect(calcomTimeZone(env())).toBe(DEFAULT_TZ);
  });
  it("respeta CALCOM_TIMEZONE", () => {
    expect(calcomTimeZone(env({ CALCOM_TIMEZONE: "America/Bogota" }))).toBe("America/Bogota");
  });
});

describe("resolveEventTypeId", () => {
  it("usa el default numérico", () => {
    expect(resolveEventTypeId(env({ CALCOM_EVENT_TYPE_ID: "99" }))).toBe(99);
  });
  it("hace match por palabra en el mapa", () => {
    const e = env({ CALCOM_EVENT_TYPES: '{"corte":10,"barba":20}' });
    expect(resolveEventTypeId(e, "quiero un corte + barba")).toBe(10);
    expect(resolveEventTypeId(e, "arreglo de barba")).toBe(20);
  });
  it("sin match usa el primero del mapa", () => {
    expect(resolveEventTypeId(env({ CALCOM_EVENT_TYPES: '{"corte":10}' }), "algo raro")).toBe(10);
  });
  it("null sin config", () => {
    expect(resolveEventTypeId(env(), "corte")).toBeNull();
  });
});

describe("getAvailableSlots", () => {
  it("arma la URL, manda la versión correcta y aplana los slots", async () => {
    const fetchMock = vi.fn(async (_url: any, _init: any) =>
      new Response(
        JSON.stringify({
          status: "success",
          data: {
            "2026-07-20": [
              { start: "2026-07-20T09:00:00.000-06:00" },
              { start: "2026-07-20T10:00:00.000-06:00" },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await getAvailableSlots(env({ CALCOM_API_KEY: "cal_x" }), 10, "2026-07-20", "America/Mexico_City");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.slots).toEqual(["2026-07-20T09:00:00.000-06:00", "2026-07-20T10:00:00.000-06:00"]);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/v2/slots?eventTypeId=10");
    expect(String(url)).toContain("start=2026-07-20");
    expect(String(url)).toContain("end=2026-07-21"); // ventana de un día
    expect((init as any).headers["cal-api-version"]).toBe("2024-09-04");
  });

  it("ignora los slots del día siguiente que Cal.com incluye por la fecha final inclusiva", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            data: {
              "2026-10-06": [{ start: "2026-10-06T18:00:00.000+02:00" }],
              "2026-10-07": [{ start: "2026-10-07T10:00:00.000+02:00" }],
            },
          }),
          { status: 200 },
        ),
      ),
    );
    const res = await getAvailableSlots(env({ CALCOM_API_KEY: "cal_x" }), 10, "2026-10-06", "Europe/Madrid");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.slots).toEqual(["2026-10-06T18:00:00.000+02:00"]);
  });

  it("devuelve error si la API falla", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const res = await getAvailableSlots(env({ CALCOM_API_KEY: "cal_x" }), 10, "2026-07-20", "UTC");
    expect(res.ok).toBe(false);
  });

  it("no llama a la API sin key", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await getAvailableSlots(env(), 10, "2026-07-20", "UTC");
    expect(res.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("createBooking", () => {
  it("hace POST con la versión de bookings y regresa el id", async () => {
    const fetchMock = vi.fn(async (_url: any, _init: any) =>
      new Response(JSON.stringify({ status: "success", data: { id: 555, uid: "abc", status: "accepted" } }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await createBooking(env({ CALCOM_API_KEY: "cal_x" }), {
      eventTypeId: 10,
      start: "2026-07-20T15:00:00Z",
      name: "Ana",
      email: "ana@example.com",
      timeZone: "America/Mexico_City",
      phone: "+52 55 000",
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.bookingId).toBe(555);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/v2/bookings");
    expect((init as any).method).toBe("POST");
    expect((init as any).headers["cal-api-version"]).toBe("2026-02-25");
    const body = JSON.parse((init as any).body);
    expect(body.eventTypeId).toBe(10);
    expect(body.attendee.email).toBe("ana@example.com");
    expect(body.attendee.phoneNumber).toBe("+52 55 000");
  });

  it("error http → ok:false", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad", { status: 400 })));
    const res = await createBooking(env({ CALCOM_API_KEY: "cal_x" }), {
      eventTypeId: 10,
      start: "2026-07-20T15:00:00Z",
      name: "Ana",
      email: "ana@example.com",
      timeZone: "UTC",
    });
    expect(res.ok).toBe(false);
  });
});

describe("días bloqueados (viventa_dias_bloqueados)", () => {
  // Base falsa (solo responde la lectura del ajuste): así se puede espiar fetch sin romper la base.
  async function conBloqueo(valor: string) {
    const db = { prepare: () => ({ bind: () => ({ first: async () => (valor ? { value: valor } : null) }) }) };
    return env({ DB: db as never, CALCOM_API_KEY: "cal_x", CALCOM_EVENT_TYPE_ID: "1" });
  }
  const slotsRespuesta = { data: { "2026-10-15": [{ start: "2026-10-15T10:00:00.000+02:00" }], "2026-10-16": [{ start: "2026-10-16T10:00:00.000+02:00" }] } };

  it("un día bloqueado no devuelve horarios, el siguiente sí", async () => {
    const e = await conBloqueo("2026-10-15");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(slotsRespuesta), { status: 200 }));
    const { getAvailableSlots, getAvailableSlotsRange } = await import("../../src/integrations/calcom");
    expect(await getAvailableSlots(e, 1, "2026-10-15", "Europe/Madrid")).toEqual({ ok: true, slots: [] });
    const r = await getAvailableSlots(e, 1, "2026-10-16", "Europe/Madrid");
    expect(r.ok && r.slots).toHaveLength(1);
    const rango = await getAvailableSlotsRange(e, 1, "2026-10-15", "2026-10-16", "Europe/Madrid");
    expect(rango.ok && Object.keys(rango.byDate)).toEqual(["2026-10-16"]);
  });

  it("no se puede reservar en un día bloqueado ni se llama a Cal.com", async () => {
    const e = await conBloqueo("2026-10-15, 2026-10-22");
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));
    f.mockClear();
    const r = await createBooking(e, { eventTypeId: 1, start: "2026-10-15T10:00:00.000+02:00", name: "A", email: "a@b.co", timeZone: "Europe/Madrid" });
    expect(r).toEqual({ ok: false, reason: "dia_bloqueado" });
    expect(f).not.toHaveBeenCalled();
  });

  it("sin ajuste (o sin base de datos) no bloquea nada", async () => {
    const e = await conBloqueo("");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify(slotsRespuesta), { status: 200 }));
    const { getAvailableSlots } = await import("../../src/integrations/calcom");
    const r = await getAvailableSlots(e, 1, "2026-10-15", "Europe/Madrid");
    expect(r.ok && r.slots).toHaveLength(1);
    const sinDb = await getAvailableSlots(env({ CALCOM_API_KEY: "cal_x" }), 1, "2026-10-15", "Europe/Madrid");
    expect(sinDb.ok && sinDb.slots).toHaveLength(1);
  });
});

describe("cancelBooking — siempre manda motivo (ticket A6DBF0)", () => {
  it.each([[undefined, "Cancelada por el cliente desde el chat"], ["Se enfermó", "Se enfermó"]])("%s", async (motivo, esperado) => {
    const { cancelBooking } = await import("../../src/integrations/calcom");
    const spy = vi.fn(async (_u: string, _i: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", spy);
    await cancelBooking({ CALCOM_API_KEY: "x" } as any, "uid1", motivo);
    expect(JSON.parse(String(spy.mock.calls[0][1].body)).cancellationReason).toBe(esperado);
    vi.unstubAllGlobals();
  });
});
