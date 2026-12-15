/**
 * Lo escrito o grabado desde WhatsApp Business se guarda en el hilo del panel (contenido traído de YCloud por wamid).
 * 15 dic 2026: YCloud dejó de aceptar la LISTA de mensajes (405); ahora se pide cada mensaje por su wamid.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { Db } from "../../src/db/client";
import { anotarEcho, runSincronizarApp } from "../../src/followup/sincronizarApp";
import type { Env } from "../../src/env";

let env: Env;
let db: Db;
const NOW = Date.UTC(2026, 9, 20, 15, 0);
/** Un YCloud de mentira: solo contesta por wamid (la lista da 405, como en producción). */
const ycloud = (porWamid: Record<string, unknown>) =>
  vi.fn(async (url: string) => {
    const m = /\/whatsapp\/messages\/([^/?]+)$/.exec(String(url));
    if (!m) return new Response(JSON.stringify({ error: { status: 405 } }), { status: 405 });
    const x = porWamid[decodeURIComponent(m[1]!)];
    return x ? new Response(JSON.stringify(x), { status: 200 }) : new Response(JSON.stringify({ error: { status: 404 } }), { status: 404 });
  }) as unknown as typeof fetch;
const msgs = () => db.all<{ role: string; content: string; created_at: number }>("SELECT role, content, created_at FROM messages WHERE conversation_id = 'ycloud:34600000001' ORDER BY created_at");

beforeEach(async () => {
  const mf = await createTestMiniflare();
  const d1 = (await mf.getD1Database("DB")) as any;
  db = new Db(d1);
  env = { DB: d1, YCLOUD_API_KEY: "k" } as unknown as Env;
  await db.run("INSERT INTO conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES (?,?,?,?,?)", ["ycloud:34600000001", "ycloud", "34600000001", NOW, NOW]);
});

describe("sincronizar WhatsApp Business → panel", () => {
  it("guarda el texto del echo como mensaje del equipo, una sola vez, con la hora real del mensaje", async () => {
    await anotarEcho(env, "wamid.A", "ycloud:34600000001", NOW);
    const f = ycloud({ "wamid.A": { wamid: "wamid.A", type: "text", text: { body: "Hola, ¿sigues interesado?" }, sendTime: "2026-10-20T14:58:00.000Z" } });
    expect((await runSincronizarApp(env, NOW, f)).guardados).toBe(1);
    expect((await runSincronizarApp(env, NOW, f)).guardados).toBe(0);
    expect(await msgs()).toEqual([{ role: "owner", content: "Hola, ¿sigues interesado?", created_at: Date.parse("2026-10-20T14:58:00.000Z") }]);
  });
  it("no usa la lista de mensajes (que YCloud rechaza con 405)", async () => {
    await anotarEcho(env, "wamid.A", "ycloud:34600000001", NOW);
    const f = ycloud({ "wamid.A": { type: "text", text: "ok" } });
    await runSincronizarApp(env, NOW, f);
    for (const [url] of (f as any).mock.calls) expect(String(url)).toMatch(/\/whatsapp\/messages\/wamid\.A$/);
  });
  it("si el mensaje aún no aparece en YCloud, queda pendiente para la siguiente pasada", async () => {
    await anotarEcho(env, "wamid.B", "ycloud:34600000001", NOW);
    expect((await runSincronizarApp(env, NOW, ycloud({}))).guardados).toBe(0);
    const f = ycloud({ "wamid.B": { type: "text", text: "Listo, gracias" } });
    expect((await runSincronizarApp(env, NOW + 300_000, f)).guardados).toBe(1);
  });
  it("descarta pendientes de más de 2 días", async () => {
    await anotarEcho(env, "wamid.C", "ycloud:34600000001", NOW - 3 * 86_400_000);
    await runSincronizarApp(env, NOW, ycloud({ "wamid.C": { type: "text", text: "viejo" } }));
    expect(await db.all("SELECT id FROM messages")).toHaveLength(0);
  });
  it("una nota de voz del equipo sin enlace de descarga queda visible como tal (nunca se pierde)", async () => {
    await anotarEcho(env, "wamid.D", "ycloud:34600000001", NOW);
    const f = ycloud({ "wamid.D": { wamid: "wamid.D", type: "audio", sendTime: "2026-10-20T14:50:00.000Z" } });
    expect((await runSincronizarApp(env, NOW, f)).guardados).toBe(1);
    const m = await msgs();
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ role: "owner", content: expect.stringContaining("🎤 Nota de voz") });
    expect(await db.all("SELECT wamid FROM ycloud_echo_pendientes")).toHaveLength(0);
  });
  it("las cotizaciones de ViveHome mandadas desde el teléfono cuentan como enviadas", async () => {
    await anotarEcho(env, "wamid.E", "ycloud:34600000001", NOW);
    const f = ycloud({ "wamid.E": { wamid: "wamid.E", type: "text", to: "+34600000001", sendTime: "2026-10-20T14:50:00.000Z", text: { body: "https://vivehome.viventa.co/quota-information?id=4453" } } });
    await runSincronizarApp(env, NOW, f);
    const c = await db.all<{ cot_id: string; tel: string }>("SELECT cot_id, tel FROM cotizaciones_enviadas");
    expect(c).toEqual([{ cot_id: "4453", tel: "34600000001" }]);
  });
});
