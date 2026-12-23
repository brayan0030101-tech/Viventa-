// member/crm-navidad.local.ts — Saludo de Navidad de Maricela a sus candidatos y contactos de Zoho (pedido de Brayan, 23 dic 2026).
// Plantilla de Meta `viventa_navidad_2026` (MARKETING, sin variables, aprobada). APAGADO salvo `viventa_navidad_masivo = activo`.
// De a poco: 10 por pasada (cada ~15 min), tope por día (`viventa_navidad_max_dia`, 100 por defecto), de 9 a 21 h del cliente, una sola vez por persona,
// nunca números de Colombia, nunca a quien pidió no ser contactado ni a quien dijo «No me interesa» a la oferta de seguros.
// Se detiene sola si el saldo de YCloud baja de 3 USD. NO escribe nada en Zoho (ni notas ni tareas).
import type { Env } from "../src/env";
import { Db } from "../src/db/client";
import { SettingsRepo } from "../src/db/settings";
import { ConversationsRepo } from "../src/db/conversations";
import { MessagesRepo } from "../src/db/messages";
import { puedeEscribirAhora } from "../src/lib/horarioCliente";
import { esNumeroColombiano } from "../src/channels/ycloud";
import { enviarACliente } from "../src/followup/sistemaViventa";
import { hoyMadrid } from "./crm-seguimientos.local";
import { telefonoInternacional } from "./crm-reactivacion.local";
import { MOTIVO_EXCLUYE } from "./crm-seguros.local";
import { coql, duenoZoho, zohoGet, zohoListo, type FetchFn } from "./crm-zohoapi.local";

export const AJUSTE_NAVIDAD = "viventa_navidad_masivo";
export const AJUSTE_NAVIDAD_MAX = "viventa_navidad_max_dia";
export const TPL_NAVIDAD = "viventa_navidad_2026";
export const IDIOMA_NAVIDAD = "es";
const MAX_POR_PASADA = 10; // la pasada corre cada ~15 min: con 10 y el tope diario salen ~240 al día
const MAX_DIA_DEFECTO = 100;
const SALDO_MINIMO = 3;
const DIA = 86_400_000;

export const TEXTO_NAVIDAD =
  "🎄✨ ¡Feliz Navidad!\n\nQuienes vivimos lejos de Colombia sabemos que estas fechas tienen un significado especial. Extrañamos los abrazos, nuestras tradiciones y esos pequeños momentos que nos hacen sentir en casa. 🇨🇴❤️\n\n" +
  "Quiero agradecerte por haberme permitido conocer un poquito de tus sueños y desearte una Navidad llena de amor, salud y esperanza.\n\n" +
  "Que el 2027 sea un año de nuevas oportunidades, metas cumplidas y que ese sueño de tener tu vivienda en Colombia esté cada vez más cerca de hacerse realidad. 🏡\n\n" +
  "¡Un abrazo enorme y muchas bendiciones para ti y tu familia!\n\nCon cariño,\nMaricela Naranjo\nTu asesora inmobiliaria de Viventa.";

async function asegurar(db: Db): Promise<void> {
  await db.run(
    "CREATE TABLE IF NOT EXISTS crm_navidad (tel TEXT PRIMARY KEY, zoho_id TEXT NOT NULL DEFAULT '', modulo TEXT NOT NULL DEFAULT '', nombre TEXT NOT NULL DEFAULT '', con_conv INTEGER NOT NULL DEFAULT 0, enviado_en INTEGER, resultado TEXT NOT NULL DEFAULT '')",
  );
}

interface Fila { id: string; nombre: string; movil: string; telefono: string; pais: string; modulo: "Leads" | "Contacts" }

async function pedirTodos(env: Env, modulo: "Leads" | "Contacts", filtroExtra: string, f?: FetchFn, now?: number): Promise<Fila[]> {
  const dueno = await duenoZoho(env, f, now);
  const campos = modulo === "Leads" ? "id, First_Name, Last_Name, Mobile, Phone" : "id, First_Name, Last_Name, Mobile, Phone";
  const out: Fila[] = [];
  for (const orden of ["asc", "desc"]) {
    for (let off = 0; off < 2000; off += 200) {
      const filas = await coql(env, `select ${campos} from ${modulo} where (Owner = '${dueno.id}'${filtroExtra}) order by Created_Time ${orden} limit ${off}, 200`, f, now).catch((e) => {
        throw new Error(`${modulo}${filtroExtra}: ${e instanceof Error ? e.message : e}`);
      });
      for (const r of filas) out.push({ id: String(r["id"]), nombre: [r["First_Name"], r["Last_Name"]].filter(Boolean).join(" "), movil: String(r["Mobile"] ?? ""), telefono: String(r["Phone"] ?? ""), pais: String(r["Mailing_Country"] ?? ""), modulo });
      if (filas.length < 200) break;
    }
    if (out.length < 2000) break; // si cabía todo en el primer recorrido, no hace falta el inverso
  }
  return out;
}

/** Llena (una vez) la lista de destinatarios: candidatos y contactos de Maricela con teléfono internacional válido, sin Colombia, sin repetidos. */
export async function prepararAudiencia(env: Env, f?: FetchFn, now = Date.now()): Promise<{ total: number; colombia: number; sinTelefono: number; conConversacion: number }> {
  const db = new Db(env.DB);
  await asegurar(db);
  const dueno = await duenoZoho(env, f, now);
  let estados: string[] = [];
  try {
    const g = await coql(env, `select Lead_Status, count(id) from Leads where Owner = '${dueno.id}' group by Lead_Status`, f, now);
    estados = g.map((r) => String(r["Lead_Status"] ?? "")).filter(Boolean);
  } catch { /* sin agrupar: se pide todo de una vez */ }
  const filas: Fila[] = [];
  if (estados.length) for (const e of estados) filas.push(...(await pedirTodos(env, "Leads", ` and Lead_Status = '${e.replace(/['\\]/g, "")}'`, f, now)));
  else filas.push(...(await pedirTodos(env, "Leads", "", f, now)));
  filas.push(...(await pedirTodos(env, "Contacts", "", f, now)));
  let colombia = 0, sinTelefono = 0, conConversacion = 0;
  const vistos = new Set<string>();
  for (const x of filas) {
    const tel = telefonoInternacional(x.movil, x.telefono, x.pais);
    if (!tel) { sinTelefono++; continue; }
    if (esNumeroColombiano(tel)) { colombia++; continue; }
    if (vistos.has(tel)) continue;
    vistos.add(tel);
    const c = await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND role = 'user'", [`ycloud:${tel}`]);
    const con = (c?.n ?? 0) > 0 ? 1 : 0;
    conConversacion += con;
    await db.run("INSERT OR IGNORE INTO crm_navidad (tel, zoho_id, modulo, nombre, con_conv) VALUES (?,?,?,?,?)", [tel, x.id, x.modulo, x.nombre, con]);
  }
  const total = (await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM crm_navidad"))?.n ?? 0;
  return { total, colombia, sinTelefono, conConversacion };
}

async function saldoYCloud(env: Env): Promise<number | null> {
  if (!env.YCLOUD_API_KEY) return null;
  try {
    const r = await fetch("https://api.ycloud.com/v2/balance", { headers: { "X-API-Key": env.YCLOUD_API_KEY } });
    const j = (await r.json()) as { amount?: number };
    return typeof j.amount === "number" ? j.amount : null;
  } catch {
    return null;
  }
}

async function excluidoEnZoho(env: Env, fila: { zoho_id: string; modulo: string }, f?: FetchFn, now?: number): Promise<boolean> {
  try {
    const j = (await zohoGet(env, `/${fila.modulo}/${fila.zoho_id}`, f, now)) as { data?: Array<Record<string, unknown>> };
    const d = j.data?.[0] ?? {};
    return Object.entries(d).some(([k, v]) => /motiv|raz[oó]n|reason|descart|perdid/i.test(k) && typeof v === "string" && MOTIVO_EXCLUYE.test(v));
  } catch {
    return true; // ante la duda, no se escribe
  }
}

export async function runNavidadMasivo(env: Env, now = Date.now(), f?: FetchFn): Promise<{ sent: number; omitidos: number; fallos: number }> {
  const out = { sent: 0, omitidos: 0, fallos: 0 };
  const db = new Db(env.DB);
  const settings = new SettingsRepo(db);
  if (((await settings.get(AJUSTE_NAVIDAD)) ?? "").trim().toLowerCase() !== "activo") return out;
  if (!zohoListo(env)) return out;
  await asegurar(db);
  if (!(await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM crm_navidad"))?.n) await prepararAudiencia(env, f, now).catch((e) => console.error("[navidad] audiencia:", e));
  const maxDia = Math.max(1, Number(((await settings.get(AJUSTE_NAVIDAD_MAX)) ?? "").trim()) || MAX_DIA_DEFECTO);
  const hoy = await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM crm_navidad WHERE enviado_en > ?", [now - DIA]);
  let cupo = Math.min(MAX_POR_PASADA, maxDia - (hoy?.n ?? 0));
  if (cupo <= 0) return out;
  const saldo = await saldoYCloud(env);
  if (saldo != null && saldo < SALDO_MINIMO) {
    const aviso = (await settings.get("viventa_navidad_aviso_saldo")) ?? "";
    if (aviso !== hoyMadrid(now)) {
      await settings.set("viventa_navidad_aviso_saldo", hoyMadrid(now));
      const { notifyCamila } = await import("../src/lib/camila");
      await notifyCamila(env, { heading: "⚠️ Saldo de YCloud bajo", body: `El saludo de Navidad se detuvo: el saldo de YCloud es ${saldo.toFixed(2)} USD. Recarga para seguir.` }).catch(() => false);
    }
    return out;
  }
  const pendientes = await db.all<{ tel: string; zoho_id: string; modulo: string; nombre: string }>(
    "SELECT tel, zoho_id, modulo, nombre FROM crm_navidad WHERE enviado_en IS NULL AND resultado = '' ORDER BY con_conv DESC, rowid ASC LIMIT 40",
  );
  const convs = new ConversationsRepo(db);
  let seguidosFallidos = 0;
  for (const p of pendientes) {
    if (cupo <= 0 || seguidosFallidos >= 2) break;
    const conv = await convs.getOrCreate("ycloud", p.tel, p.nombre);
    if (conv.taken_by) {
      await db.run("UPDATE crm_navidad SET resultado = 'atendido_por_persona' WHERE tel = ?", [p.tel]);
      out.omitidos++;
      continue;
    }
    const ref = { id: conv.id, channel: conv.channel, channel_user_id: conv.channel_user_id, display_name: conv.display_name };
    if (!(await puedeEscribirAhora(db, ref, now))) continue; // fuera del horario del cliente: se reintenta en otra pasada
    const no = await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='crm_seguros'");
    const rechazo = no?.n ? await db.first<{ resultado: string }>("SELECT resultado FROM crm_seguros WHERE tel = ? AND resultado = 'no_interesa'", [p.tel]) : null;
    if (rechazo || (await excluidoEnZoho(env, p, f, now))) {
      await db.run("UPDATE crm_navidad SET resultado = 'excluido' WHERE tel = ?", [p.tel]);
      out.omitidos++;
      continue;
    }
    const ult = await db.first<{ t: number | null }>("SELECT MAX(created_at) AS t FROM messages WHERE conversation_id = ? AND role = 'user'", [conv.id]);
    // Se reserva ANTES de enviar: si algo falla a mitad, nunca se le escribe dos veces.
    await db.run("UPDATE crm_navidad SET resultado = 'enviando' WHERE tel = ?", [p.tel]);
    try {
      await db.run("UPDATE conversations SET metadata = json_set(COALESCE(metadata,'{}'),'$.zoho_nota_seguimiento', ?) WHERE id = ?", [hoyMadrid(now), conv.id]).catch(() => undefined);
      const via = await enviarACliente(env, db, ref, TEXTO_NAVIDAD, { setting: "viventa_tpl_navidad", params: [], lang: IDIOMA_NAVIDAD }, ult?.t ?? null, now);
      await new MessagesRepo(db).append(conv.id, "note", `Saludo de Navidad de Maricela enviado ${via === "plantilla" ? "con la plantilla" : "como texto"}. Es solo un saludo: si responde, contéstale con calidez y sigue la conversación normal.`);
      await db.run("UPDATE crm_navidad SET enviado_en = ?, resultado = 'enviado' WHERE tel = ?", [now, p.tel]);
      out.sent++;
      cupo--;
      seguidosFallidos = 0;
    } catch (e) {
      console.error("[navidad] envío:", e instanceof Error ? e.message : e);
      await db.run("UPDATE crm_navidad SET resultado = 'fallo' WHERE tel = ?", [p.tel]);
      out.fallos++;
      seguidosFallidos++;
    }
  }
  return out;
}
