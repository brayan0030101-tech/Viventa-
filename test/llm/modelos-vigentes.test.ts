import { afterEach, describe, expect, it, vi } from "vitest";
import { generateText, tool } from "ai";
import { z } from "zod";
import { createModel, CURATED_MODELS } from "../../src/llm/provider";
import { modeloVigente } from "../../src/llm/retirados";
import { ratesFor } from "../../src/pricing";
import type { Env } from "../../src/env";

// Con los SDK reales y la red simulada: se revisa lo que de verdad sale hacia el
// proveedor, que es donde un modelo nuevo rechaza parámetros que el viejo aceptaba.
const env = { ANTHROPIC_API_KEY: "sk-ant-x", OPENAI_API_KEY: "sk-x", XAI_API_KEY: "xai-x", GOOGLE_API_KEY: "AIza-x" } as unknown as Env;

afterEach(() => vi.unstubAllGlobals());

async function loQueSale(modelo: string, provider: string) {
  const salidas: { url: string; body: any }[] = [];
  vi.stubGlobal("fetch", async (input: any, init: any) => {
    const req = input instanceof Request ? input : null;
    const texto = req ? await req.clone().text() : String(init?.body ?? "");
    salidas.push({ url: req?.url ?? String(input), body: JSON.parse(texto) });
    return new Response(JSON.stringify({ error: { message: "simulado", type: "x" } }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  });
  const r = createModel(env, "smart", { provider, model: modelo } as any);
  await generateText({
    model: r.model,
    maxRetries: 0,
    maxOutputTokens: 900,
    temperature: 0.4,
    messages: [{ role: "user", content: "hola" }],
    tools: { buscar: tool({ description: "busca", inputSchema: z.object({ q: z.string() }), execute: async () => "ok" }) },
  } as any).catch(() => {});
  expect(salidas).toHaveLength(1);
  return { ...salidas[0]!, modelId: r.modelId };
}

describe("modelos retirados", () => {
  it.each([
    ["claude-sonnet-4-5-20250929", "anthropic", "claude-sonnet-5"],
    ["gpt-4o", "openai", "gpt-6-luna"],
    ["gpt-4o-mini", "openai", "gpt-6-luna"],
    ["grok-4", "xai", "grok-4.3"],
    ["gemini-2.5-flash", "google", "gemini-3.5-flash-lite"],
  ])("%s guardado en el panel llama al reemplazo", async (viejo, provider, nuevo) => {
    const s = await loQueSale(viejo, provider);
    expect(s.modelId).toBe(nuevo);
    expect(JSON.stringify([s.url, s.body.model])).toContain(nuevo);
  });

  it("también cuando viene de una variable de entorno", () => {
    const r = createModel({ ...env, LLM_PROVIDER: "openai", OPENAI_MODEL_SMART: "gpt-4o" } as Env, "smart");
    expect(r.modelId).toBe("gpt-6-luna");
  });

  it("el panel no ofrece modelos retirados y todos tienen tarifa", () => {
    for (const m of CURATED_MODELS) {
      expect(modeloVigente(m.id)).toBe(m.id);
      expect(ratesFor(m.id), m.id).toBeTruthy();
    }
  });
});

describe("parámetros que aceptan los modelos nuevos", () => {
  it.each(["claude-sonnet-5", "claude-sonnet-5-6", "claude-opus-5-6", "claude-haiku-5-5"])(
    "%s va sin temperature",
    async (id) => {
      const { body } = await loQueSale(id, "anthropic");
      expect(body.temperature).toBeUndefined();
      expect(body.tools).toHaveLength(1);
    },
  );

  it.each(["gpt-6-luna", "gpt-6.1-terra"])("%s va por la Responses API, sin temperature", async (id) => {
    const { url, body } = await loQueSale(id, "openai");
    expect(url).toContain("/responses");
    expect(body.temperature).toBeUndefined();
    expect(body.tools).toHaveLength(1);
  });
});
