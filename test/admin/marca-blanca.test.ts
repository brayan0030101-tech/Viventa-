import { describe, expect, it } from "vitest";
import { layout } from "../../src/admin/views/layout";
import { traductor } from "../../src/admin/i18n";
import type { Env } from "../../src/env";

const envDe = (over: Record<string, string> = {}) => ({ BOT_TIER: "pro", ...over }) as unknown as Env;
const pagina = (over: Record<string, string>) =>
  layout({ title: "T", activeTab: "leads", body: "", env: envDe(over) });

describe("marca blanca", () => {
  it.each(["nimbus", "onyx", "terra"])("%s no pisa a la fuerza el borde ni el fondo de la opción elegida", (estilo) => {
    const html = pagina({ BRAND_STYLE: estilo });
    expect(html).not.toMatch(/\.border-line\{[^}]*!important/);
    expect(html).not.toMatch(/\.bg-panel2\{[^}]*!important/);
    // Las clases de Tailwind siguen al tema porque leen sus variables.
    expect(html).toContain('panel2: "var(--panel2)"');
    expect(html).toContain('line: "var(--line)"');
  });

  it.each(["es", "en", "pt"])("con BRAND_HIDE_FORJA los textos del panel (%s) no nombran a Forja ni a Claude Code", (idioma) => {
    const t = traductor(envDe({ BRAND_HIDE_FORJA: "on", BOT_LANGUAGE: idioma }));
    for (const clave of [
      "kb.promptClaudeCode", "kb.guiaParrafo2", "kb.promptAyuda", "conexiones.promptConectarCanal",
      "conexiones.promptAyuda", "campanas.promptConfig", "campanas.promptAyuda", "cobros.promptConfig",
      "cobros.promptAyuda", "costs.promptConfig", "reviews.promptConfig", "reviews.vacioPromptClaude",
      "prompt.titulo", "needsAiKey.prompt", "needsAiKey.opcion2Titulo", "control.avisosAyuda",
    ] as const) {
      expect(t(clave), clave).not.toMatch(/Forja|Claude Code/);
    }
  });

  it("sin la opción, los textos quedan como siempre", () => {
    expect(traductor(envDe())("kb.promptClaudeCode")).toContain("Forja");
  });

  it("LEADS_LABEL renombra la pestaña y se escapa", () => {
    expect(pagina({ LEADS_LABEL: "Citas" })).toContain("</i> Citas");
    expect(pagina({ LEADS_LABEL: "<b>x" })).not.toContain("<b>x");
  });
});
