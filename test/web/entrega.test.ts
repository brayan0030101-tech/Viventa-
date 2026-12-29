import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("agents", () => ({ Agent: class {} }));

import worker from "../../src/index";
import { buildTools } from "../../src/tools";
import { createTestMiniflare } from "../helpers/miniflareSetup";

// El canal web entrega por sondeo: lo que el poll no devuelve, el cliente no lo
// ve nunca (issues 57, ticket F126BE).
describe("lo que recibe el visitante", () => {
  let mf: Awaited<ReturnType<typeof createTestMiniflare>>;
  let env: any;
  const get = (p: string) =>
    worker.fetch(new Request(`https://bot.dev${p}`, { headers: { Origin: "https://negocio.com" } }), env, {} as any);

  beforeEach(async () => {
    mf = await createTestMiniflare();
    env = { ...(await mf.getBindings()), WEB_SITES: "negocio.com", DEMO_MODE: "on" };
    await env.DB.batch([
      env.DB.prepare("INSERT INTO conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES ('c1','web','s1',1,1)"),
      ...[
        ["m1", "user", "hola", 10],
        ["m2", "assistant", "Te paso con alguien", 20],
        ["m3", "owner", "Soy Ana, dime", 30],
        ["m4", "assistant", "", 40],
      ].map((m) =>
        env.DB.prepare("INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, 'c1', ?, ?, ?)").bind(...m),
      ),
    ]);
  });
  afterEach(() => mf.dispose());

  it("el widget entrega lo que el dueño contesta desde el panel y omite turnos vacíos", async () => {
    const d: any = await (await get("/web/poll?session=s1&after=0")).json();
    expect(d.messages.map((m: any) => m.content)).toEqual(["Te paso con alguien", "Soy Ana, dime"]);
  });

  it("la demo también, y arranca del reloj del servidor", async () => {
    const d: any = await (await get("/demo/poll?session=s1&after=20")).json();
    expect(d.messages.map((m: any) => m.text)).toEqual(["Soy Ana, dime"]);
    const ahora: any = await (await get("/demo/poll?session=s1&after=now")).json();
    expect(Math.abs(ahora.now - Date.now())).toBeLessThan(5000);
    expect(await (await get("/demo")).text()).not.toContain("since=Date.now()");
  });

  it("en la demo no se ofrece pausar por sospecha de bot", () => {
    const ctx = (e: any) => ({ env: e, getConversationId: () => "c1" }) as any;
    expect(buildTools(ctx(env))).not.toHaveProperty("pauseSuspectedBot");
    expect(buildTools(ctx({ ...env, DEMO_MODE: "off" }))).toHaveProperty("pauseSuspectedBot");
  });
});
