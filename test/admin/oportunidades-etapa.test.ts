/**
 * Pasar una oportunidad a «revisar a futuro» / «cliente perdido» desde su tarea en Seguimientos (blueprint de Deals).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { SettingsRepo } from "../../src/db/settings";
import { Db } from "../../src/db/client";
import { aplicarEtapa, formularioEtapa, transicionesPermitidas } from "../../member/crm-oportunidades.local";
import type { Env } from "../../src/env";

let env: Env;
const NOW = Date.UTC(2026, 10, 27, 10, 0);
const SV = "2259602000010000001";
const VC = "2259602000010000002";
const CONT = "2259602000020000001";
const T1 = "2259602000030000001";
const YO = "555";
let duenoVC = YO;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const puts: Array<{ url: string; body: any }> = [];
const otros: Array<{ url: string; method: string }> = [];
const deal = (id: string, nombre: string, tipo: string, pipeline: string | null, owner: string, extra: Record<string, unknown> = {}) => ({
  id, Deal_Name: nombre, Type: tipo, Pipeline: pipeline, Stage: "Nuevo", Owner: { id: owner, name: owner === YO ? "Maricela Naranjo" : "Otra Asesora" }, Contact_Name: { id: CONT }, Link_Oportunidad_SV: null, Link_Oportunidad_Vivecasa: null, Modified_Time: "2026-11-20T10:00:00+01:00", ...extra,
});
const BP_SV = { blueprint: { transitions: [
  { id: "2259602000050000001", name: "Negocio Perdido", next_field_value: "Negocio Perdido", criteria_matched: true, fields: [] },
  { id: "2259602000050000002", name: "Enviar a Revisara en el futuro", next_field_value: "Revisar en el Futuro", criteria_matched: true, fields: [] },
  { id: "2259602000050000003", name: "Otra cosa", next_field_value: "Ganado", criteria_matched: true, fields: [] },
] } };
const BP_VC = { blueprint: { transitions: [
  { id: "2259602000060000001", name: "Negocio perdido", next_field_value: "Negocio Perdido", criteria_matched: true, fields: [
    { api_name: "Sub_etapa", data_type: "picklist", mandatory: true, pick_list_values: [{ display_value: "Dejo de responder", actual_value: "Dejo de responder" }] },
    { api_name: "Fecha_de_Desistimiento", data_type: "date", mandatory: true } ] },
  { id: "2259602000060000002", name: "Revisar en el Futuro", next_field_value: "Revisar en el Futuro", criteria_matched: true, fields: [{ api_name: "Notes", data_type: "notes", mandatory: true }] },
] } };

const zoho = vi.fn(async (url: string, init?: RequestInit) => {
  const metodo = init?.method ?? "GET";
  if (url.includes("/oauth/v2/token")) return json({ access_token: "tok", expires_in: 3600 });
  if (url.includes("/users?type=CurrentUser")) return json({ users: [{ id: YO, full_name: "Maricela Naranjo" }] });
  if (url.includes("/actions/blueprint")) {
    if (metodo === "PUT") { puts.push({ url, body: JSON.parse(String(init?.body)) }); return json({ data: [{ status: "success" }] }); }
    return json(url.includes(`/Deals/${SV}/`) ? BP_SV : BP_VC);
  }
  if (metodo !== "GET" && !url.endsWith("/coql")) { otros.push({ url, method: metodo }); return json({ data: [{ status: "success", details: { id: "1" } }] }); }
  if (url.endsWith("/coql")) {
    const q = String(JSON.parse(String(init?.body)).select_query);
    if (q.includes(`from Tasks where id = '${T1}'`) && q.includes("What_Id, $se_module") && !q.includes("Subject")) return json({ data: [{ What_Id: { id: SV }, $se_module: "Deals" }] });
    if (q.includes(`from Tasks where id = '${T1}'`)) return json({ data: [{ id: T1, Subject: "Llamar", Due_Date: "2026-11-27", Status: "No Iniciada", What_Id: { id: SV }, Who_Id: null, $se_module: "Deals" }] });
    if (q.includes("from Deals where Contact_Name")) return json({ data: [deal(SV, "Ana - SV", "Servicio Viventa", null, YO), deal(VC, "Ana - Vivecasa", "Preventa", "Standard (Vivecasa)", duenoVC)] });
    return json({ data: [] });
  }
  if (url.includes(`/crm/v6/Deals/${SV}`)) return json({ data: [deal(SV, "Ana - SV", "Servicio Viventa", null, YO, { Link_Oportunidad_Vivecasa: { id: VC, name: "Ana - Vivecasa" } })] });
  if (url.includes(`/crm/v6/Deals/${VC}`)) return json({ data: [deal(VC, "Ana - Vivecasa", "Preventa", "Standard (Vivecasa)", duenoVC)] });
  return json({ message: "no existe" }, 404);
});

beforeEach(async () => {
  const mf = await createTestMiniflare();
  const d1 = (await mf.getD1Database("DB")) as any;
  env = { DB: d1, BUSINESS_NAME: "Viventa", BOT_TIER: "pro", ZOHO_CLIENT_ID: "id", ZOHO_CLIENT_SECRET: "sec", ZOHO_REFRESH_TOKEN: "ref" } as unknown as Env;
  puts.length = 0; otros.length = 0; duenoVC = YO; zoho.mockClear();
  await new SettingsRepo(new Db(d1)).set("zoho_escritura", "activo");
});

describe("oportunidades: pasar a futuro / perdido", () => {
  it("solo ofrece futuro, perdido o cancelado (no «Ganado»)", () => {
    const ts = transicionesPermitidas([{ id: "1", nombre: "Otra", destino: "Ganado", campos: [] }, { id: "2", nombre: "x", destino: "Revisar en el Futuro", campos: [] }]);
    expect(ts.map((t) => t.id)).toEqual(["2"]);
  });

  it("el formulario muestra las opciones y los campos extra de Vivecasa", async () => {
    const html = await formularioEtapa(env, T1, NOW, zoho);
    expect(html).toContain("Revisar a futuro");
    expect(html).toContain("Cliente perdido");
    expect(html).not.toContain("Otra cosa");
  });

  it("pasa a futuro con la nota, completa la tarea y no toca otras cosas", async () => {
    const r = await aplicarEtapa(env, T1, { trans: "2259602000050000002", nota: "Prefiere esperar a 2027.", completar: "1" }, NOW, zoho);
    expect(r.ok).toBe(true);
    expect(puts).toHaveLength(1);
    expect(puts[0]!.url).toContain(`/Deals/${SV}/`);
    expect(puts[0]!.body.blueprint[0].transition_id).toBe("2259602000050000002");
    // la nota se deja aparte porque esa transición no la pide
    expect(otros.some((o) => o.url.includes(`/Deals/${SV}/Notes`))).toBe(true);
    expect(otros.some((o) => o.url.includes("/Tasks") || o.url.includes(`/Tasks/${T1}`))).toBe(true);
  });

  it("en la pareja Vivecasa pide Sub_etapa y fecha: si faltan, no cambia nada", async () => {
    const r = await aplicarEtapa(env, T1, { trans: "2259602000050000001", nota: "x", pareja: "1" }, NOW, zoho);
    expect(r.ok).toBe(false);
    expect(puts).toHaveLength(0);
  });

  it("«Revisar a futuro» en las dos: la nota va dentro de la transición de Vivecasa", async () => {
    const r = await aplicarEtapa(env, T1, { trans: "2259602000050000002", nota: "Más adelante.", pareja: "1" }, NOW, zoho);
    expect(r.ok).toBe(true);
    expect(puts.map((p) => p.url.match(/Deals\/(\d+)\//)![1]).sort()).toEqual([SV, VC]);
    const vc = puts.find((p) => p.url.includes(VC))!;
    expect(vc.body.blueprint[0].data.Notes).toBe("Más adelante.");
  });

  it("no toca una pareja que es de otra asesora", async () => {
    duenoVC = "999";
    const r = await aplicarEtapa(env, T1, { trans: "2259602000050000002", nota: "x", pareja: "1" }, NOW, zoho);
    expect(r.ok).toBe(false);
    expect(puts).toHaveLength(0);
  });
});
