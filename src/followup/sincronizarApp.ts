/**
 * Lo que el equipo escribe o GRABA desde la app de WhatsApp Business (coexistencia) no trae el contenido completo en el webhook, así que el panel
 * no lo mostraba y Maricela y Camila escribían desde el panel para ver todo junto — y fuera de las 24 h esos mensajes no llegaban (19 oct 2026).
 * Aquí: el webhook anota el wamid del echo y cada 5 min se pide ese mensaje a YCloud para guardarlo en el hilo como mensaje del equipo (rol owner):
 * el texto tal cual y, si es una nota de voz, su transcripción con 🎤.
 *
 * 15 dic 2026: YCloud dejó de aceptar la LISTA de mensajes (GET /whatsapp/messages → 405) y esto se quedó parado desde el 14 dic 12:15 UTC (57 mensajes
 * atascados; los audios de Maricela nunca aparecían). Ahora se pide cada mensaje por su wamid (GET /whatsapp/messages/{wamid}, que sí funciona).
 */
import { SettingsRepo } from "../db/settings";
import type { Env } from "../env";
import { Db } from "../db/client";
import { MessagesRepo } from "../db/messages";
import { signedMediaUrl } from "../channels/ycloud";

const DIA = 86_400_000;
const MAX_POR_PASADA = 40;

interface MensajeYCloud {
  wamid?: string;
  type?: string;
  to?: string;
  status?: string;
  text?: unknown;
  createTime?: string;
  sendTime?: string;
  audio?: { id?: string; link?: string; mime_type?: string };
}

async function asegurarTabla(db: Db): Promise<void> {
  await db.run("CREATE TABLE IF NOT EXISTS ycloud_echo_pendientes (wamid TEXT PRIMARY KEY, conv_id TEXT NOT NULL, creado INTEGER NOT NULL)");
}

export async function anotarEcho(env: Env, wamid: string, convId: string, now = Date.now()): Promise<void> {
  const db = new Db(env.DB);
  await asegurarTabla(db);
  await db.run("INSERT OR IGNORE INTO ycloud_echo_pendientes (wamid, conv_id, creado) VALUES (?,?,?)", [wamid, convId, now]);
}

export async function runSincronizarApp(env: Env, now = Date.now(), f: typeof fetch = fetch): Promise<{ guardados: number }> {
  if (!env.YCLOUD_API_KEY) return { guardados: 0 };
  const db = new Db(env.DB);
  await asegurarTabla(db);
  await db.run("DELETE FROM ycloud_echo_pendientes WHERE creado < ?", [now - 2 * DIA]);
  const pendientes = await db.all<{ wamid: string; conv_id: string; creado: number }>("SELECT wamid, conv_id, creado FROM ycloud_echo_pendientes ORDER BY creado ASC LIMIT ?", [MAX_POR_PASADA]);
  if (pendientes.length === 0) return { guardados: 0 };

  const msgs = new MessagesRepo(db);
  let guardados = 0;
  let origin = "";
  for (const p of pendientes) {
    let m: MensajeYCloud;
    try {
      const res = await f(`https://api.ycloud.com/v2/whatsapp/messages/${encodeURIComponent(p.wamid)}`, { headers: { "X-API-Key": env.YCLOUD_API_KEY } });
      if (res.status === 404) continue; // aún no aparece: se reintenta en la próxima pasada
      if (!res.ok) {
        console.error(`[sincronizar-app] http ${res.status} (${p.wamid.slice(-8)})`);
        continue;
      }
      m = (await res.json()) as MensajeYCloud;
    } catch (e) {
      console.error("[sincronizar-app]", e);
      continue;
    }
    const cuando = Date.parse(m.sendTime ?? m.createTime ?? "");
    const opts = Number.isFinite(cuando) ? { createdAt: cuando } : {};
    let contenido = "";
    if (m.type === "audio") {
      contenido = "🎤 Nota de voz (no se pudo transcribir; escúchala en WhatsApp)";
      try {
        const link = m.audio?.link;
        const audioId = m.audio?.id ?? (link ? /\/download\/([^/?]+)/.exec(link)?.[1] : undefined) ?? p.wamid;
        const diag = { claves: Object.keys(m), audio: m.audio ? Object.keys(m.audio) : null, tieneLink: !!link, tipo: m.type };
        if (!link) await new SettingsRepo(db).set("sync_audio_diag", JSON.stringify({ ...diag, cuando: new Date(now).toISOString(), paso: "sin enlace" })).catch(() => {});
        if (link) {
          if (!origin) origin = await (await import("../lib/self-origin")).selfOrigin(env);
          const url = await signedMediaUrl(audioId, env, origin, link);
          if (!url) await new SettingsRepo(db).set("sync_audio_diag", JSON.stringify({ ...diag, cuando: new Date(now).toISOString(), paso: "sin url firmada" })).catch(() => {});
          if (url) {
            const { transcribeAudio } = await import("../media/transcribe");
            const r = await transcribeAudio(url, env);
            if (r.text?.trim()) contenido = `🎤 ${r.text.trim()}`;
          }
        }
      } catch (e) {
        console.error("[sincronizar-app] audio:", e instanceof Error ? e.message : e);
        await new SettingsRepo(db).set("sync_audio_diag", JSON.stringify({ paso: "error", error: e instanceof Error ? e.message.slice(0, 300) : String(e), cuando: new Date(now).toISOString() })).catch(() => {});
      }
    } else {
      const t = m.text as { body?: string } | string | undefined;
      contenido = (typeof t === "string" ? t : t?.body ?? "").trim();
      // Las cotizaciones de ViveHome que Maricela manda desde su teléfono también cuentan como enviadas.
      if (contenido.includes("quota-information")) {
        try {
          const { guardarCotizaciones } = await import("./cotizaciones");
          await guardarCotizaciones(env, [{ wamid: p.wamid, to: m.to, status: m.status, createTime: m.sendTime ?? m.createTime, text: m.text }]);
        } catch (e) {
          console.error("[sincronizar-app] cotización:", e instanceof Error ? e.message : e);
        }
      }
    }
    if (contenido) {
      await msgs.append(p.conv_id, "owner", contenido, opts);
      guardados++;
    }
    await db.run("DELETE FROM ycloud_echo_pendientes WHERE wamid = ?", [p.wamid]);
  }
  return { guardados };
}
