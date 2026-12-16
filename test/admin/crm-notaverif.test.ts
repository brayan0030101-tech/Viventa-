/**
 * La nota de «Revisar en el futuro» viaja dentro de la transición de Zoho y a veces tarda: a los 6 min se comprueba y, si falta, el CRM la escribe.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { Db } from "../../src/db/client";
import { SettingsRepo } from "../../src/db/settings";
import { anotarNotaFuturo, runVerificarNotasFuturo, huella } from "../../member/crm-notaverif.local";
import type { Env } from "../../src/env";

let env: Env;
let db: Db;
const LEAD = "2259602000010000001";
const NOW = Date.UTC(2026, 11, 15, 19, 0);
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
let notasEnZoho: Array<{ Note_Title: string | null; Note_Content: string; Created_Time: string }> = [];
const escrituras: Array<{ url: string; body: Record<string, any> }> = [];
const zoho = vi.fn(async (url: string, init?: RequestInit) => {
  const metodo = init?.method ?? "GET";
  if (url.includes("/oauth/v2/token")) return json({ access_token: "tok", expires_in: 3600 });
  if (url.includes("/users?type=CurrentUser")) return json({ users: [{ id: "555", full_name: "Maricela Naranjo" }] });
  if (/\/Leads\/\d+\?fields=Owner/.test(url)) return json({ data: [{ Owner: { id: "555", name: "Maricela Naranjo" } }] });
  if (metodo === "POST" && url.includes(`/Leads/${LEAD}/Notes`)) {
    escrituras.push({ url, body: (JSON.parse(String(init?.body)) as { data: Array<Record<string, any>> }).data[0]! });
    return json({ data: [{ status: "success", details: { id: "1" } }] });
  }
  if (url.includes(`/Leads/${LEAD}/Notes`)) return json({ data: notasEnZoho });
  return json({ message: "no existe" }, 404);
});

beforeEach(async () => {
  const mf = await createTestMiniflare();
  const d1 = (await mf.getD1Database("DB")) as any;
  db = new Db(d1);
  env = { DB: d1, ZOHO_CLIENT_ID: "id", ZOHO_CLIENT_SECRET: "sec", ZOHO_REFRESH_TOKEN: "ref" } as unknown as Env;
  await new SettingsRepo(db).set("zoho_escritura", "activo");
  notasEnZoho = [];
  escrituras.length = 0;
  zoho.mockClear();
});

const NOTA = "Lo pasé a Revisar en el futuro porque no responde desde hace 14 días.";

describe("red de seguridad de la nota de «Revisar en el futuro»", () => {
  it("la huella ignora HTML, tildes, signos y mayúsculas", () => {
    expect(huella("<b>Lo pasé</b> a «Revisar en el futuro»: no responde.")).toBe(huella("lo pase a revisar en el futuro no responde"));
  });
  it("antes de 6 minutos no toca nada (Zoho puede estar tardando)", async () => {
    await anotarNotaFuturo(env, LEAD, NOTA, NOW);
    const r = await runVerificarNotasFuturo(env, NOW + 5 * 60_000, zoho as never);
    expect(r).toEqual({ ok: 0, creadas: 0 });
    expect(zoho.mock.calls.some(([u]) => String(u).includes("/Notes"))).toBe(false);
  });
  it("si la nota ya está en la ficha, la da por buena y NO la duplica", async () => {
    await anotarNotaFuturo(env, LEAD, NOTA, NOW);
    notasEnZoho = [{ Note_Title: null, Note_Content: NOTA, Created_Time: "2026-12-15T20:03:00+01:00" }];
    expect(await runVerificarNotasFuturo(env, NOW + 7 * 60_000, zoho as never)).toEqual({ ok: 1, creadas: 0 });
    expect(escrituras).toHaveLength(0);
    expect(await runVerificarNotasFuturo(env, NOW + 14 * 60_000, zoho as never)).toEqual({ ok: 0, creadas: 0 });
  });
  it("si la nota NO aparece a los 6 minutos, el CRM la escribe él mismo, una sola vez", async () => {
    await anotarNotaFuturo(env, LEAD, NOTA, NOW);
    notasEnZoho = [{ Note_Title: "Seguimiento", Note_Content: "Otra nota cualquiera", Created_Time: "2026-12-14T10:00:00+01:00" }];
    expect(await runVerificarNotasFuturo(env, NOW + 7 * 60_000, zoho as never)).toEqual({ ok: 0, creadas: 1 });
    expect(escrituras).toHaveLength(1);
    expect(escrituras[0]!.body["Note_Content"]).toBe(NOTA);
    expect(await runVerificarNotasFuturo(env, NOW + 14 * 60_000, zoho as never)).toEqual({ ok: 0, creadas: 0 });
    expect(escrituras).toHaveLength(1);
  });
});
