/**
 * Mensajes que YCloud aceptó pero WhatsApp rechazó después: nota en el hilo, sin repetirse.
 * 15 dic 2026: ya no se usa la LISTA de YCloud (405): cada envío del bot se anota y se consulta por su id.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { Db } from "../../src/db/client";
import { runFallosYCloud, motivoFallo } from "../../src/followup/fallosYCloud";
import { registrarEnvio } from "../../src/followup/enviosYCloud";
import type { Env } from "../../src/env";

let env: Env;
let db: Db;
const NOW = Date.UTC(2026, 9, 19, 15, 0);

/** YCloud de mentira: solo contesta por id (la lista da 405, como en producción). */
const ycloud = (porId: Record<string, Record<string, unknown>>) =>
  vi.fn(async (url: string) => {
    const m = /\/whatsapp\/messages\/([^/?]+)$/.exec(String(url));
    if (!m) return new Response(JSON.stringify({ error: { status: 405 } }), { status: 405 });
    const x = porId[decodeURIComponent(m[1]!)];
    return x ? new Response(JSON.stringify(x), { status: 200 }) : new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
const envio = async (id: string, tel: string, ts = NOW - 300_000) => {
  await registrarEnvio(env, new Response(JSON.stringify({ id, wamid: `wamid.${id}`, status: "accepted" }), { status: 200 }), `+${tel}`, "", "text", ts);
};

beforeEach(async () => {
  const mf = await createTestMiniflare();
  const d1 = (await mf.getD1Database("DB")) as any;
  db = new Db(d1);
  env = { DB: d1, YCLOUD_API_KEY: "k", YCLOUD_WA_FROM: "+34611688609" } as unknown as Env;
  await db.run("INSERT INTO conversations (id, channel, channel_user_id, display_name, started_at, last_message_at) VALUES (?,?,?,?,?,?)", ["ycloud:34656503601", "ycloud", "34656503601", "Wilder", NOW - 86_400_000, NOW - 86_400_000]);
});

describe("fallos de entrega de WhatsApp", () => {
  it("deja una nota en el hilo del cliente y no la repite en la siguiente pasada", async () => {
    await envio("m1", "34656503601");
    await envio("m2", "34656503601");
    const f = ycloud({ m1: { id: "m1", status: "failed", to: "+34656503601", errorCode: "131047", createTime: new Date(NOW - 300_000).toISOString() }, m2: { id: "m2", status: "read" } });
    expect((await runFallosYCloud(env, NOW, f)).nuevos).toBe(1);
    const notas = await db.all<{ content: string }>("SELECT content FROM messages WHERE conversation_id = 'ycloud:34656503601' AND role = 'note'");
    expect(notas).toHaveLength(1);
    expect(notas[0].content).toContain("NO LLEGÓ al cliente");
    expect(notas[0].content).toContain("24 horas");
    expect((await runFallosYCloud(env, NOW, f)).nuevos).toBe(0);
    expect(await db.all("SELECT id FROM messages WHERE role = 'note'")).toHaveLength(1);
  });
  it("no usa la lista de mensajes (405): solo consulta cada envío por su id", async () => {
    await envio("m1", "34656503601");
    const f = ycloud({ m1: { id: "m1", status: "delivered" } });
    await runFallosYCloud(env, NOW, f);
    for (const [url] of (f as any).mock.calls) expect(String(url)).toMatch(/\/whatsapp\/messages\/m1$/);
  });
  it("espera 90 s antes de mirar y sigue vigilando mientras el estado sea «sent», hasta 30 min", async () => {
    await envio("m1", "34656503601", NOW - 30_000); // muy reciente: aún no se mira
    const f = ycloud({ m1: { id: "m1", status: "sent" } });
    await runFallosYCloud(env, NOW, f);
    expect((f as any).mock.calls).toHaveLength(0);
    await runFallosYCloud(env, NOW + 120_000, f); // 2.5 min: se mira, sigue «sent» → sigue pendiente
    expect((f as any).mock.calls).toHaveLength(1);
    const falla = ycloud({ m1: { id: "m1", status: "failed", to: "+34656503601", errorCode: "131049" } });
    expect((await runFallosYCloud(env, NOW + 600_000, falla)).nuevos).toBe(1); // a los 10 min falla: se avisa
    expect((await db.all<{ content: string }>("SELECT content FROM messages WHERE role = 'note'"))[0]!.content).toContain("marketing");
  });
  it("tras 30 min sin fallo lo da por entregado y deja de consultarlo", async () => {
    await envio("m1", "34656503601", NOW - 31 * 60_000);
    const f = ycloud({ m1: { id: "m1", status: "sent" } });
    await runFallosYCloud(env, NOW, f);
    await runFallosYCloud(env, NOW + 300_000, f);
    expect((f as any).mock.calls).toHaveLength(1);
  });
  it("el registro de envíos guarda solo el id (nunca el texto) y registra las cotizaciones de ViveHome", async () => {
    const r = new Response(JSON.stringify({ id: "q1", wamid: "wamid.q1" }), { status: 200 });
    await registrarEnvio(env, r, "+34656503601", "Tu cotización: https://vivehome.viventa.co/quota-information?id=4453", "text", NOW);
    const fila = await db.first<Record<string, unknown>>("SELECT * FROM ycloud_enviados WHERE id = 'q1'");
    expect(Object.keys(fila!).sort()).toEqual(["id", "revisado", "tel", "tipo", "ts", "wamid"]);
    expect(await db.all<{ cot_id: string; tel: string }>("SELECT cot_id, tel FROM cotizaciones_enviadas")).toEqual([{ cot_id: "4453", tel: "34656503601" }]);
  });
  it("una respuesta rara de YCloud no rompe el envío", async () => {
    await expect(registrarEnvio(env, new Response("no es json", { status: 200 }), "+34656503601")).resolves.toBeUndefined();
  });
  it("explica el código 131047 en español", () => {
    expect(motivoFallo("131047", "")).toContain("24 horas");
  });
});
