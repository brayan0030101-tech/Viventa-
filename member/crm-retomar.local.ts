// member/crm-retomar.local.ts — Envío masivo (autorizado por Brayan el 20 oct 2026) de la plantilla «viventa_retomar_interes» a los clientes de WhatsApp
// que quedaron fuera de la ventana de 24 h sin agendar: se quedaron a medias en el guion, terminaron y no eligieron día, o escribieron y nadie les contestó.
// Arranca solo cuando Meta aprueba la plantilla, de a pocos por pasada y en el horario de cada cliente. Salta a quien ya tiene cita, a quien atendió una persona
// (también desde la app de WhatsApp Business: se compara con lo que YCloud registró) y a quien ya se le mandó.
import type { Env } from "../src/env";
import { notaSeguimientoZoho } from "./crm-zohoseguimiento.local";
import { Db } from "../src/db/client";
import { SettingsRepo } from "../src/db/settings";
import { MessagesRepo } from "../src/db/messages";
import { puedeEscribirAhora } from "../src/lib/horarioCliente";
import { dijoQueNo } from "../src/vivehome/cola";

export const AJUSTE_RETOMAR = "viventa_retomar_masivo";
export const TPL_RETOMAR = "viventa_retomar_interes";
export const TEXTO_RETOMAR =
  "Hola 😊 Hace unos días nos escribiste porque estabas interesado/a en comprar vivienda en Colombia.\n\nQuería saber si todavía te gustaría recibir información.\n\nSi quieres, podemos continuar por aquí de forma muy sencilla.\n\n¿Sigues interesado/a?\n\n[Opciones: Sí, quiero continuar · Más adelante · Ya no estoy interesado/a]";

const H = 3_600_000;
const DIA = 24 * H;
const MAX_POR_PASADA = 8;

type FetchFn = typeof fetch;

export async function estadoPlantilla(env: Env, nombre: string, f: FetchFn = fetch): Promise<string> {
  if (!env.YCLOUD_API_KEY) return "";
  try {
    const h = { "X-API-Key": env.YCLOUD_API_KEY };
    const numeros = (await (await f("https://api.ycloud.com/v2/whatsapp/phoneNumbers?limit=20", { headers: h })).json()) as { items?: Array<{ phoneNumber?: string; wabaId?: string }> };
    const mio = (numeros.items ?? []).find((n) => String(n.phoneNumber ?? "").replace(/\D/g, "") === (env.YCLOUD_WA_FROM ?? "").replace(/\D/g, "")) ?? numeros.items?.[0];
    if (!mio?.wabaId) return "";
    const t = (await (await f(`https://api.ycloud.com/v2/whatsapp/templates?limit=100&filter.wabaId=${encodeURIComponent(mio.wabaId)}`, { headers: h })).json()) as { items?: Array<{ name?: string; status?: string }> };
    return (t.items ?? []).find((x) => x.name === nombre)?.status ?? "";
  } catch (e) {
    console.error("[retomarMasivo] estado de la plantilla:", e);
    return "";
  }
}

/**
 * ¿Alguien del equipo ya le contestó desde la app de WhatsApp Business después del último mensaje del cliente? Se mira lo guardado en el panel
 * (`owner`, que `sincronizarApp` trae de YCloud) y los avisos de la app que aún esperan sincronizarse. Antes se contaban los mensajes de la LISTA de
 * YCloud, que dejó de aceptarse (405, 15 dic 2026) y esta protección quedó apagada.
 */
async function atendidoDesdeLaApp(db: Db, convId: string, desde: number): Promise<boolean> {
  const dueno = await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND role = 'owner' AND created_at > ?", [convId, desde]);
  if ((dueno?.n ?? 0) > 0) return true;
  const pend = await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'ycloud_echo_pendientes'");
  if (!pend?.n) return false;
  const e = await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM ycloud_echo_pendientes WHERE conv_id = ?", [convId]);
  return (e?.n ?? 0) > 0;
}

export async function runRetomarMasivo(env: Env, now = Date.now(), f: FetchFn = fetch): Promise<{ sent: number; omitidos: number; fallos: number }> {
  const out = { sent: 0, omitidos: 0, fallos: 0 };
  const db = new Db(env.DB);
  const st = new SettingsRepo(db);
  if (((await st.get(AJUSTE_RETOMAR)) ?? "").trim().toLowerCase() !== "activo") return out;
  if (!env.YCLOUD_API_KEY) return out;
  const estado = await estadoPlantilla(env, TPL_RETOMAR, f);
  if (estado !== "APPROVED") {
    // Aviso una sola vez cuando Meta responde (aprobada o rechazada).
    if (/REJECTED|PAUSED|DISABLED/.test(estado) && ((await st.get("viventa_retomar_aviso")) ?? "") !== estado) {
      await st.set("viventa_retomar_aviso", estado);
      try {
        const { notifyCamila } = await import("../src/lib/camila");
        await notifyCamila(env, { heading: "⚠️ Meta NO aprobó la plantilla de retomar", body: `«${TPL_RETOMAR}» quedó en estado ${estado}. No se enviará nada hasta crear otra versión.` }).catch(() => false);
      } catch {
        /* sin aviso */
      }
    }
    return out;
  }
  if (((await st.get("viventa_retomar_aviso")) ?? "") !== "APPROVED") {
    await st.set("viventa_retomar_aviso", "APPROVED");
    try {
      const { notifyCamila } = await import("../src/lib/camila");
      await notifyCamila(env, { heading: "✅ Meta aprobó la plantilla de retomar", body: "El bot empieza a escribirles a los clientes que quedaron fuera de la ventana de 24 h (de a 8 cada 15 min, de 9 a 21 h de cada cliente)." }).catch(() => false);
    } catch {
      /* sin aviso */
    }
  }

  const candidatos = await db.all<{ id: string; channel_user_id: string; display_name: string | null; ult_cli: number }>(
    `SELECT c.id, c.channel_user_id, c.display_name,
            (SELECT MAX(created_at) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS ult_cli
       FROM conversations c
      WHERE c.channel = 'ycloud' AND c.channel_user_id NOT LIKE '57%' AND c.channel_user_id NOT LIKE 'CO.%' AND c.last_message_at >= ?
        AND (c.paused_until IS NULL OR c.paused_until < ?)
        AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_retomar') IS NULL
        AND COALESCE(json_extract(c.metadata, '$.crm_etapa'), '') NOT IN ('perdido', 'cerrado')
        AND json_extract(COALESCE(c.metadata, '{}'), '$.crm_descarte') IS NULL
        AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.conversation_id = c.id AND l.intent LIKE 'Cita ·%')
        AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'owner')
        AND (SELECT MAX(created_at) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user') < ?
      ORDER BY ult_cli DESC LIMIT 40`,
    [now - 30 * DIA, now, now - DIA],
  );
  const reactivados = new Set((await db.all<{ conv_id: string }>("SELECT conv_id FROM crm_reactiva WHERE conv_id IS NOT NULL").catch(() => [])).map((r) => r.conv_id));
  const { sendYCloudTemplate } = await import("../src/channels/ycloud");
  let seguidosFallidos = 0;
  const marca = (id: string, v: string) => db.run("UPDATE conversations SET metadata = json_set(COALESCE(metadata, '{}'), '$.viventa_retomar', ?) WHERE id = ?", [v, id]);
  for (const c of candidatos) {
    if (out.sent >= MAX_POR_PASADA || seguidosFallidos >= 2) break;
    if (reactivados.has(c.id)) {
      await marca(c.id, "reactivacion");
      continue;
    }
    // Quien ya dijo que no (o «por el momento no») no recibe el mensaje de retomar (Maricela, 28 oct 2026).
    if (await dijoQueNo(db, c.id)) {
      await marca(c.id, "dijo-que-no");
      out.omitidos++;
      continue;
    }
    if (!(await puedeEscribirAhora(db, { id: c.id, channel: "ycloud", channel_user_id: c.channel_user_id }, now))) {
      out.omitidos++;
      continue;
    }
    // ¿Alguien del equipo ya le contestó desde la app de WhatsApp Business?
    if (await atendidoDesdeLaApp(db, c.id, c.ult_cli)) {
      await marca(c.id, "ya-atendido-desde-la-app");
      out.omitidos++;
      continue;
    }
    try {
      await sendYCloudTemplate(env, c.channel_user_id, TPL_RETOMAR, "es_ES", []);
      await new MessagesRepo(db).append(c.id, "assistant", TEXTO_RETOMAR, { createdAt: now });
      await notaSeguimientoZoho(env, c.id, "ycloud", TEXTO_RETOMAR, now);
      await marca(c.id, new Date(now).toISOString());
      out.sent++;
      seguidosFallidos = 0;
    } catch (e) {
      out.fallos++;
      seguidosFallidos++;
      console.error(`[retomarMasivo] ${c.id}:`, e);
    }
  }
  // SEGUNDO INTENTO (reunión del 21 oct): a quien no contestó a la plantilla en 3 días se le escribe UNA vez más; si tampoco contesta, pasa a «Esperando un humano» en el CRM.
  if (out.sent < MAX_POR_PASADA && seguidosFallidos < 2) {
    const segundos = await db.all<{ id: string; channel_user_id: string; marca: string; ult_cli: number | null }>(
      `SELECT c.id, c.channel_user_id, json_extract(c.metadata, '$.viventa_retomar') AS marca,
              (SELECT MAX(created_at) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS ult_cli
         FROM conversations c
        WHERE c.channel = 'ycloud' AND c.channel_user_id NOT LIKE '57%' AND c.channel_user_id NOT LIKE 'CO.%' AND (c.paused_until IS NULL OR c.paused_until < ?)
          AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_retomar') LIKE '20%'
          AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_retomar2') IS NULL
          AND COALESCE(json_extract(c.metadata, '$.crm_etapa'), '') NOT IN ('perdido', 'cerrado')
          AND json_extract(COALESCE(c.metadata, '{}'), '$.crm_descarte') IS NULL
          AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.conversation_id = c.id AND l.intent LIKE 'Cita ·%')
          AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'owner')
        LIMIT 60`,
      [now],
    );
    for (const c of segundos) {
      if (out.sent >= MAX_POR_PASADA || seguidosFallidos >= 2) break;
      const enviadoEn = Date.parse(c.marca);
      if (!Number.isFinite(enviadoEn) || now - enviadoEn < 3 * DIA) continue;
      if ((c.ult_cli ?? 0) > enviadoEn) {
        // Contestó: ya no hace falta el segundo intento.
        await db.run("UPDATE conversations SET metadata = json_set(COALESCE(metadata, '{}'), '$.viventa_retomar2', 'contesto') WHERE id = ?", [c.id]);
        continue;
      }
      if (!(await puedeEscribirAhora(db, { id: c.id, channel: "ycloud", channel_user_id: c.channel_user_id }, now))) continue;
      try {
        await sendYCloudTemplate(env, c.channel_user_id, TPL_RETOMAR, "es_ES", []);
        await new MessagesRepo(db).append(c.id, "assistant", TEXTO_RETOMAR, { createdAt: now });
        await notaSeguimientoZoho(env, c.id, "ycloud", TEXTO_RETOMAR, now);
        await db.run("UPDATE conversations SET metadata = json_set(COALESCE(metadata, '{}'), '$.viventa_retomar2', ?) WHERE id = ?", [new Date(now).toISOString(), c.id]);
        out.sent++;
        seguidosFallidos = 0;
      } catch (e) {
        out.fallos++;
        seguidosFallidos++;
        console.error(`[retomarMasivo] 2.º intento ${c.id}:`, e);
      }
    }
  }
  if (out.sent > 0 || out.fallos > 0) {
    try {
      const { notifyCamila } = await import("../src/lib/camila");
      await notifyCamila(env, {
        heading: out.fallos ? "⚠️ Retomar clientes: hubo envíos que fallaron" : "🔁 Retomar clientes",
        body: `El bot les escribió a ${out.sent} cliente(s) que estaban fuera de la ventana de 24 h (plantilla «¿Sigues interesado/a?»).${out.fallos ? ` ${out.fallos} fallaron.` : ""} Cuando respondan, el bot sigue la conversación.`,
      }).catch(() => false);
    } catch {
      /* sin aviso */
    }
  }
  return out;
}
