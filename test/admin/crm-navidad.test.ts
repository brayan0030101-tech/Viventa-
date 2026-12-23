import { describe, it, expect, beforeEach } from "vitest";
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { Db } from "../../src/db/client";
import type { Env } from "../../src/env";
import { runNavidadMasivo, TEXTO_NAVIDAD } from "../../member/crm-navidad.local";

let db: Db;
let env: Env;
beforeEach(async () => {
  const mf = await createTestMiniflare();
  const d1 = (await mf.getD1Database("DB")) as any;
  db = new Db(d1);
  env = { DB: d1, ZOHO_CLIENT_ID: "i", ZOHO_CLIENT_SECRET: "s", ZOHO_REFRESH_TOKEN: "r" } as unknown as Env;
});

describe("saludo de Navidad", () => {
  it("apagado por defecto: no hace nada", async () => {
    expect(await runNavidadMasivo(env, Date.now())).toEqual({ sent: 0, omitidos: 0, fallos: 0 });
  });

  it("el texto cabe en Meta y es el aprobado (sin variables)", () => {
    expect(TEXTO_NAVIDAD.length).toBeLessThanOrEqual(1024);
    expect(TEXTO_NAVIDAD).not.toMatch(/\{\{\d+\}\}/);
    expect(TEXTO_NAVIDAD).toContain("Feliz Navidad");
  });

  it("no escribe en Zoho (ni notas ni tareas)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("member/crm-navidad.local.ts", "utf8");
    expect(src).not.toMatch(/crearNota|crearTarea|escrituraActiva/);
  });
});
