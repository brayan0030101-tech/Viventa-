import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("../../src/mobile-push", () => ({ dispatchMobilePush: vi.fn() }));
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { Db } from "../../src/db/client";
import { ConversationsRepo } from "../../src/db/conversations";
import { MessagesRepo } from "../../src/db/messages";
import { TicketsRepo } from "../../src/db/tickets";
import { avisarPausasOlvidadas } from "../../src/followup/pausaOlvidada";
import { ownerRepliedFromApp, ECHO_PLACEHOLDER } from "../../src/channels/coexistencia";
import { pauseSuspectedBotTool } from "../../src/tools/pauseSuspectedBot";
import type { Env } from "../../src/env";

const MIN = 60_000;
let env: Env, db: Db, convs: ConversationsRepo, msgs: MessagesRepo;

beforeEach(async () => {
  const mf = await createTestMiniflare();
  env = { DB: await mf.getD1Database("DB"), BUSINESS_NAME: "X" } as unknown as Env;
  db = new Db(env.DB);
  convs = new ConversationsRepo(db);
  msgs = new MessagesRepo(db);
});

async function hilo(user: string, turnos: [("user" | "owner" | "assistant"), number][]) {
  const c = await convs.getOrCreate("ycloud", user, "Ana");
  await convs.setPausedUntil(c.id, Date.now() - MIN);
  for (const [role, ago] of turnos) await msgs.append(c.id, role, "hola", { createdAt: Date.now() - ago * MIN });
  return c.id;
}

describe("cliente esperando tras una toma de control (ticket 6A0B7E)", () => {
  it("avisa una sola vez", async () => {
    await hilo("1", [["owner", 90], ["user", 80], ["user", 40]]);
    expect(await avisarPausasOlvidadas(env)).toBe(1);
    expect(await avisarPausasOlvidadas(env)).toBe(0);
    const [t] = await new TicketsRepo(db).listOpen();
    expect(t.summary).toMatch(/80 minutos/);
    await new TicketsRepo(db).resolve(t.id, "yo");
    expect(await avisarPausasOlvidadas(env)).toBe(0);
  });

  it("calla si ya contestaron, si acaba de escribir o si la pausa no fue de una persona", async () => {
    await hilo("2", [["user", 80], ["owner", 60]]);
    await hilo("3", [["owner", 80], ["user", 5]]);
    await hilo("4", [["assistant", 80], ["user", 60]]);
    await hilo("5", [["owner", 90], ["user", 80], ["assistant", 70]]);
    expect(await avisarPausasOlvidadas(env)).toBe(0);
  });
});

describe("respuesta del dueño desde su WhatsApp", () => {
  it("queda en el hilo y el aviso repetido no alarga la pausa", async () => {
    const eco = { channel: "ycloud" as const, phone: "52", text: "Voy en camino", messageId: "wamid.1" };
    expect(await ownerRepliedFromApp(env, eco)).toBe(true);
    const until = (await convs.getById("ycloud:52"))!.paused_until;
    expect(await ownerRepliedFromApp(env, eco)).toBe(false);
    expect((await convs.getById("ycloud:52"))!.paused_until).toBe(until);
    await ownerRepliedFromApp(env, { ...eco, text: undefined, messageId: "wamid.2" });
    expect((await msgs.lastN("ycloud:52", 5)).map((m) => m.content)).toEqual(["Voy en camino", ECHO_PLACEHOLDER]);
  });
});

it("tres audios que no pudimos abrir no son un bot (ticket 85B86E)", async () => {
  const c = await convs.getOrCreate("zernio", "9", "Ana");
  for (let i = 0; i < 3; i++) await msgs.append(c.id, "user", "(no pude entender el audio)");
  const out: any = await (pauseSuspectedBotTool(env, () => c.id) as any).execute({ reason: "repite" });
  expect(out.error).toBe("no_es_bot");
  expect(await convs.isPaused(c.id)).toBe(false);
});
