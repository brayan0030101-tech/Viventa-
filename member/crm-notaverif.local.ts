// member/crm-notaverif.local.ts — red de seguridad de la nota de «Revisar en el futuro».
// Esa nota viaja DENTRO de la transición de Zoho y Zoho a veces tarda minutos en guardarla (15 dic 2026: Maricela miró justo antes y creyó que no se dejó; en un caso
// tardó ~3 min). Se anota cada traspaso y, a los 6 minutos, se comprueba que la nota esté en la ficha; si no está, el CRM la escribe él mismo (una sola vez).
import type { Env } from "../src/env";
import { Db } from "../src/db/client";
import { crearNota, notasDe, OtraAsesoraError, type FetchFn } from "./crm-zohoapi.local";
import { escrituraActiva } from "./crm-seguimientos.local";

const MIN = 60_000;
const ESPERA = 6 * MIN;
const MAX_VIDA = 2 * 24 * 60 * MIN;

async function asegurar(db: Db): Promise<void> {
  await db.run("CREATE TABLE IF NOT EXISTS crm_nota_verif (lead_id TEXT NOT NULL, nota TEXT NOT NULL, creado INTEGER NOT NULL, estado TEXT NOT NULL DEFAULT '', PRIMARY KEY (lead_id, creado))");
}

/** Huella para comparar la nota enviada con la guardada (sin HTML, tildes, signos ni mayúsculas). */
export const huella = (t: string): string =>
  t
    .replace(/<[^>]*>/g, " ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim()
    .slice(0, 40);

export async function anotarNotaFuturo(env: Env, leadId: string, nota: string, now = Date.now()): Promise<void> {
  if (!nota.trim() || !/^\d{6,30}$/.test(leadId)) return;
  const db = new Db(env.DB);
  await asegurar(db);
  await db.run("INSERT OR IGNORE INTO crm_nota_verif (lead_id, nota, creado, estado) VALUES (?,?,?,'')", [leadId, nota.slice(0, 3000), now]);
}

export async function runVerificarNotasFuturo(env: Env, now = Date.now(), f?: FetchFn): Promise<{ ok: number; creadas: number }> {
  const out = { ok: 0, creadas: 0 };
  const db = new Db(env.DB);
  await asegurar(db);
  await db.run("DELETE FROM crm_nota_verif WHERE creado < ?", [now - MAX_VIDA]);
  const filas = await db.all<{ lead_id: string; nota: string; creado: number }>("SELECT lead_id, nota, creado FROM crm_nota_verif WHERE estado = '' AND creado <= ? ORDER BY creado ASC LIMIT 10", [now - ESPERA]);
  for (const r of filas) {
    try {
      const notas = await notasDe(env, r.lead_id, 8, f, now);
      const h = huella(r.nota);
      if (h && notas.some((n) => huella(`${n.texto}`).includes(h) || huella(`${n.titulo} ${n.texto}`).includes(h))) {
        await db.run("UPDATE crm_nota_verif SET estado = 'ok' WHERE lead_id = ? AND creado = ?", [r.lead_id, r.creado]);
        out.ok++;
        continue;
      }
      if (!(await escrituraActiva(env))) continue;
      await crearNota(env, r.lead_id, r.nota, f, now);
      await db.run("UPDATE crm_nota_verif SET estado = 'creada' WHERE lead_id = ? AND creado = ?", [r.lead_id, r.creado]);
      out.creadas++;
    } catch (e) {
      if (e instanceof OtraAsesoraError) await db.run("UPDATE crm_nota_verif SET estado = 'otra' WHERE lead_id = ? AND creado = ?", [r.lead_id, r.creado]);
      else console.error("[notaverif]", e instanceof Error ? e.message : e);
    }
  }
  return out;
}
