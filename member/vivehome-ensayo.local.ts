// Ensayo de una cotización en ViveHome (no crea nada): si el ajuste `vivehome_ensayo` trae la lista de inmuebles en JSON
// ([{proyecto, valor}]), se recorre el asistente hasta el último paso y se deja el resultado en `vivehome_ensayo_resultado`.
import type { Env } from "../src/env";
import { Db } from "../src/db/client";
import { SettingsRepo } from "../src/db/settings";

export async function runEnsayoViveHome(env: Env): Promise<void> {
  const s = new SettingsRepo(new Db(env.DB));
  const pedido = ((await s.get("vivehome_ensayo")) ?? "").trim();
  if (!pedido || !env.BROWSER) return;
  await s.set("vivehome_ensayo", "");
  const inicio = Date.now();
  let salida: Record<string, unknown>;
  let browser: { close: () => Promise<void> } | null = null;
  try {
    const items = JSON.parse(pedido) as Array<{ proyecto: string; valor: number }>;
    const N = await import("../src/vivehome/navegador");
    const { launch } = await import("@cloudflare/playwright");
    const b = await launch(env.BROWSER as never);
    browser = b;
    const page = await b.newPage({ viewport: { width: 1400, height: 1000 } } as never);
    try {
      await N.entrar(page, env.VIVEHOME_USER ?? "", env.VIVEHOME_PASSWORD ?? "");
      const r = await N.crearCotizacion(page, { nombre: "Prueba Ensayo", correo: "prueba@example.com", telefono: "+34600000000", items }, { ensayo: true });
      salida = { ok: true, resumen: r.resumen.slice(0, 600) };
    } catch (e) {
      const texto = String(await (page as any).innerText("body").catch(() => "")).replace(/\s+/g, " ");
      salida = { ok: false, error: e instanceof Error ? e.message.slice(0, 300) : String(e), pantalla: texto.slice(Math.max(0, texto.indexOf("Selecciona hasta 3")), Math.max(0, texto.indexOf("Selecciona hasta 3")) + 300), tarjetas: texto.includes("Filtros Avanzados") ? texto.slice(-900) : "" };
    }
  } catch (e) {
    salida = { ok: false, error: e instanceof Error ? e.message.slice(0, 300) : String(e) };
  } finally {
    await browser?.close().catch(() => undefined);
  }
  await s.set("vivehome_ensayo_resultado", JSON.stringify({ ...salida, segundos: Math.round((Date.now() - inicio) / 1000) }));
}
