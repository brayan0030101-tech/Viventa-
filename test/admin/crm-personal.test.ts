/**
 * Personalización del CRM: foto, saludo según la hora, frase del día y «Mi perfil» (por usuario).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { Hono } from "hono";
import { createTestMiniflare } from "../helpers/miniflareSetup";
import { crmApp, crearInvitacion, __reiniciarTabla } from "../../member/crm-app.local";
import { FRASES, fraseDelDia, limpiarFrases, fotoValida, fechaLarga, tarjetaBienvenida, bloqueSaludoMenu, primerNombre, celebracionDelDia, cumpleValido, estiloColor, colorValido } from "../../member/crm-personal.local";
import { calcularRacha, htmlResumen } from "../../member/crm-resumen.local";
import type { Env } from "../../src/env";

let env: Env;
let raiz: Hono<{ Bindings: Env }>;
const pedir = (ruta: string, init: RequestInit = {}, cookie?: string) =>
  raiz.request(`https://bot.example${ruta}`, { ...init, headers: { ...(init.headers as Record<string, string>), ...(cookie ? { cookie } : {}) } }, env);
const form = (o: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o).toString() });
const cookieDe = (r: Response) => (r.headers.get("set-cookie") ?? "").split(";")[0];
async function usuario(correo: string, nombre: string): Promise<string> {
  const inv = await crearInvitacion(env, { correo, nombre, rol: "equipo" });
  if (!inv.ok) throw new Error(inv.error);
  return cookieDe(await pedir(`/crm/invitacion/${inv.token}`, form({ nombre, clave: "una-clave-larga-1" })));
}
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

beforeEach(async () => {
  __reiniciarTabla();
  const mf = await createTestMiniflare();
  const d1 = (await mf.getD1Database("DB")) as any;
  env = { DB: d1, BUSINESS_NAME: "Viventa", BOT_TIER: "pro", CRM_SESSION_SECRET: "secreto-de-prueba-largo-123456" } as unknown as Env;
  raiz = new Hono<{ Bindings: Env }>();
  raiz.route("/crm", crmApp());
});

describe("piezas de la personalización", () => {
  it("la frase del día es la misma todo el día y cambia con la fecha; las propias se mezclan", () => {
    expect(fraseDelDia("2026-12-06")).toBe(fraseDelDia("2026-12-06"));
    const distintas = new Set(Array.from({ length: 20 }, (_, i) => fraseDelDia(`2026-12-${String(i + 1).padStart(2, "0")}`)));
    expect(distintas.size).toBeGreaterThan(8);
    expect(FRASES.length).toBeGreaterThanOrEqual(50);
    expect(new Set(FRASES).size).toBe(FRASES.length);
    const propia = "Hoy cierro dos ventas";
    const dias = Array.from({ length: 30 }, (_, i) => fraseDelDia(`2026-11-${String(i + 1).padStart(2, "0")}`, [propia]));
    expect(dias).toContain(propia); // una de cada tres jornadas sale una frase suya
    expect(dias.filter((f) => f !== propia).length).toBeGreaterThan(10);
  });
  it("limpia las frases propias", () => {
    expect(limpiarFrases("  Hola  mundo \n\n\nOtra\n")).toEqual(["Hola mundo", "Otra"]);
    expect(limpiarFrases("x".repeat(500))[0]!.length).toBe(200);
    expect(limpiarFrases(Array.from({ length: 80 }, (_, i) => `f${i}`).join("\n"))).toHaveLength(40);
  });
  it("valida la foto: solo imágenes pequeñas", () => {
    expect(fotoValida(PNG).ok).toBe(true);
    expect(fotoValida("data:text/html;base64,PGgxPg==").ok).toBe(false);
    expect(fotoValida("javascript:alert(1)").ok).toBe(false);
    expect(fotoValida(`data:image/jpeg;base64,${"A".repeat(250_000)}`).ok).toBe(false);
  });
  it("saluda con el nombre y la hora de España; escapa el nombre", () => {
    const tarde = Date.parse("2026-12-06T15:00:00Z");
    const h = bloqueSaludoMenu({ nombre: "Maricela Naranjo", tieneFoto: false, propias: [] }, tarde);
    expect(h).toContain("Buenas tardes");
    expect(h).toContain("Maricela 👋");
    expect(h).toContain("MN"); // sin foto: iniciales
    expect(bloqueSaludoMenu({ nombre: "<script>x", tieneFoto: false, propias: [] }, tarde)).not.toContain("<script>x");
    expect(primerNombre("  Ana María Pérez")).toBe("Ana");
    expect(fechaLarga(Date.parse("2026-12-06T10:00:00Z"))).toBe("domingo 6 de diciembre");
  });
  it("la bienvenida se puede desactivar y no cuela HTML en las frases propias", () => {
    expect(tarjetaBienvenida({ nombre: "Ana", tieneFoto: false, propias: [], sinBienvenida: true })).toBe("");
    const h = tarjetaBienvenida({ nombre: "Ana", tieneFoto: false, propias: ["</script><b>hola"] }, Date.parse("2026-12-06T09:00:00Z"));
    expect(h).not.toContain("</script><b>hola");
    expect(h).toContain("Empezar el día");
  });
});

describe("el CRM saluda y guarda la foto de cada persona", () => {
  it("al entrar se ve el saludo con su nombre, la tarjeta de bienvenida y el enlace a «Mi perfil»", async () => {
    const cookie = await usuario("maricela@viventa.co", "Maricela Naranjo");
    const html = await (await pedir("/crm", {}, cookie)).text();
    expect(html).toContain("Maricela 👋");
    expect(html).toContain('id="bienvenida"');
    expect(html).toContain("/crm/perfil");
    expect(html).not.toContain("CRM_SALUDO");
    expect(html).not.toContain("CRM_BIENVENIDA");
  });
  it("sube una foto, se muestra en el menú y se sirve solo a su dueña; otra persona no la ve", async () => {
    const cookie = await usuario("maricela@viventa.co", "Maricela Naranjo");
    const otra = await usuario("brayan@viventa.co", "Brayan Marín");
    expect((await pedir("/crm/foto", {}, cookie)).status).toBe(404);
    const malo = await pedir("/crm/perfil/foto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ foto: "data:text/html;base64,AAAA" }) }, cookie);
    expect(malo.status).toBe(400);
    const ok = await pedir("/crm/perfil/foto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ foto: PNG }) }, cookie);
    expect(ok.status).toBe(200);
    const img = await pedir("/crm/foto", {}, cookie);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect((await img.arrayBuffer()).byteLength).toBeGreaterThan(20);
    expect(await (await pedir("/crm", {}, cookie)).text()).toContain("/crm/foto?v=");
    expect((await pedir("/crm/foto", {}, otra)).status).toBe(404);
    expect(await (await pedir("/crm", {}, otra)).text()).not.toContain("/crm/foto?v=");
    expect((await pedir("/crm/foto")).status).toBe(302); // sin sesión no se ve
    await pedir("/crm/perfil/foto/borrar", { method: "POST" }, cookie);
    expect((await pedir("/crm/foto", {}, cookie)).status).toBe(404);
  });
  it("guarda sus frases propias y puede quitar la bienvenida", async () => {
    const cookie = await usuario("maricela@viventa.co", "Maricela Naranjo");
    const r = await pedir("/crm/perfil/frases", form({ frases: "Hoy cierro dos ventas\n\nSoy constante", sin_bienvenida: "1" }), cookie);
    expect(r.status).toBe(302);
    const perfil = await (await pedir("/crm/perfil", {}, cookie)).text();
    expect(perfil).toContain("Hoy cierro dos ventas");
    expect(perfil).toContain("Soy constante");
    expect(await (await pedir("/crm", {}, cookie)).text()).not.toContain('id="bienvenida"');
  });
});

describe("cumpleaños, colores, resumen y despedida", () => {
  it("felicita en el cumpleaños y en fechas señaladas, y solo ese día", () => {
    expect(celebracionDelDia("2026-12-06", "12-06", "Maricela Naranjo")?.texto).toMatch(/Feliz cumpleaños, Maricela/);
    expect(celebracionDelDia("2026-12-07", "12-06", "Maricela")).toBeNull();
    expect(celebracionDelDia("2026-12-25", "", "Ana")?.emoji).toBe("🎄");
    expect(celebracionDelDia("2027-01-01", undefined, "Ana")?.texto).toMatch(/año nuevo/);
    expect(celebracionDelDia("2026-03-08", "", "Ana")?.texto).toMatch(/Día de la Mujer/);
  });
  it("valida el cumpleaños", () => {
    expect(cumpleValido("6", "12")).toBe("12-06");
    expect(cumpleValido("31", "4")).toBe("");
    expect(cumpleValido("29", "2")).toBe("02-29");
    expect(cumpleValido("", "3")).toBe("");
    expect(cumpleValido("x", "y")).toBe("");
  });
  it("el color rosa de Viventa no añade estilo; los demás cambian el acento en claro y oscuro", () => {
    expect(estiloColor("rosa")).toBe("");
    expect(estiloColor(undefined)).toBe("");
    const azul = estiloColor("azul");
    expect(azul).toContain("--accent:#3B82F6");
    expect(azul).toContain('html[data-tema="claro"]{--accent:#2563EB');
    expect(colorValido("<script>")).toBe("rosa");
  });
  it("la racha cuenta días seguidos hasta hoy o ayer", () => {
    expect(calcularRacha(["2026-12-04", "2026-12-05", "2026-12-06"], "2026-12-06")).toBe(3);
    expect(calcularRacha(["2026-12-04", "2026-12-05"], "2026-12-06")).toBe(2); // hoy aún no, ayer sí
    expect(calcularRacha(["2026-12-03"], "2026-12-06")).toBe(0);
    expect(calcularRacha(["2026-12-06", "2026-12-04"], "2026-12-06")).toBe(1);
  });
  it("el resumen muestra lo de hoy, la semana, la racha y felicita las ventas; nunca inventa lo que no sabe", () => {
    const d = { tareas: 12, altas: 3, llamadasHoy: 2, seguimientosSemana: 9, racha: 4, conversacionesSemana: 30 };
    const h = htmlResumen(d, ["Ana Pérez - SV pasó a «Facturado»"], "Maricela Naranjo");
    expect(h).toContain("12 tareas");
    expect(h).toContain("3 de prioridad alta");
    expect(h).toContain("2 videollamadas");
    expect(h).toContain("9 seguimientos hechos");
    expect(h).toContain("Racha de");
    expect(h).toContain("¡Felicidades, Maricela!");
    expect(htmlResumen({ ...d, tareas: 0 }, [], "Ana")).toContain("Día despejado");
    const sinDatos = htmlResumen({ tareas: null, altas: null, llamadasHoy: null, seguimientosSemana: 0, racha: 0, conversacionesSemana: null }, [], "Ana");
    expect(sinDatos).not.toMatch(/tarea|videollamada/);
    expect(htmlResumen({ ...d, racha: 1, llamadasHoy: 0 }, [], "Ana")).not.toMatch(/Racha|videollamada/);
    expect(htmlResumen({ ...d, tareas: 1 }, [], "<b>Ana")).not.toContain("<b>Ana");
  });
  it("guarda su color y su cumpleaños, aplica el color y felicita ese día", async () => {
    const cookie = await usuario("maricela@viventa.co", "Maricela Naranjo");
    await pedir("/crm/perfil/frases", form({ frases: "", color: "morado", cumple_dia: "6", cumple_mes: "12" }), cookie);
    const html = await (await pedir("/crm", {}, cookie)).text();
    expect(html).toContain('id="crm-color"');
    expect(html).toContain("--accent:#8B5CF6");
    const perfil = await (await pedir("/crm/perfil", {}, cookie)).text();
    expect(perfil).toMatch(/value="morado" checked/);
    expect(perfil).toMatch(/<option value="6" selected>/);
    const raro = await pedir("/crm/perfil/frases", form({ frases: "", color: "<x>", cumple_dia: "40", cumple_mes: "13" }), cookie);
    expect(raro.status).toBe(302);
    expect(await (await pedir("/crm", {}, cookie)).text()).not.toContain('id="crm-color"');
  });
  it("el resumen del día responde sin Zoho conectado y pide sesión", async () => {
    const cookie = await usuario("maricela@viventa.co", "Maricela Naranjo");
    const r = await pedir("/crm/resumen-dia", {}, cookie);
    expect(r.status).toBe(200);
    expect((await r.text()).length).toBeGreaterThan(5);
    expect((await pedir("/crm/resumen-dia")).status).toBe(302);
  });
  it("al cerrar sesión se despide por su nombre", async () => {
    const cookie = await usuario("maricela@viventa.co", "Maricela Naranjo");
    const r = await pedir("/crm/salir", {}, cookie);
    expect(r.headers.get("location")).toBe("/crm/login?chao=Maricela");
    expect(await (await pedir("/crm/login?chao=Maricela")).text()).toContain("Hasta pronto, Maricela");
    expect(await (await pedir("/crm/login?chao=%3Cb%3E")).text()).not.toContain("<b>");
  });
});
