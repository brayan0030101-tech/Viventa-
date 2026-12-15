/**
 * Mensajes que YCloud ACEPTÓ pero WhatsApp RECHAZÓ después.
 * `sendDirectly` contesta 200 en cuanto YCloud recibe el mensaje; si Meta lo rechaza (típico: 131047, pasaron más de
 * 24 h desde que el cliente escribió) el fallo llega minutos después solo como estado `failed`. El panel ya había
 * guardado el mensaje como enviado y nadie se enteraba de que el cliente nunca lo recibió (19 oct 2026).
 * Cada pasada de 5 min consulta, UNO POR UNO, los mensajes que el bot mandó (`ycloud_enviados`, ver enviosYCloud.ts): por cada uno fallado deja una
 * nota en el hilo y avisa al equipo una sola vez.
 * 15 dic 2026: antes miraba la LISTA de mensajes de YCloud, que dejó de aceptarse (405) y el vigilante quedó ciego; ahora usa GET /whatsapp/messages/{id}.
 */
import type { Env } from "../env";
import { Db } from "../db/client";
import { SettingsRepo } from "../db/settings";
import { MessagesRepo } from "../db/messages";

const DIA = 86_400_000;
const MIN_ESPERA_MS = 90_000; // WhatsApp tarda unos segundos en marcar el fallo
const MAX_ESPERA_MS = 30 * 60_000; // pasado este tiempo sin fallo se da por entregado
const MAX_POR_PASADA = 30;

interface MsgYCloud {
  id?: string;
  status?: string;
  from?: string;
  to?: string;
  errorCode?: string | number;
  errorMessage?: string;
  whatsappApiError?: { code?: string | number; message?: string };
  createTime?: string;
}

const soloDigitos = (s: string | undefined | null): string => (s ?? "").replace(/\D/g, "");

export function motivoFallo(codigo: string, detalle: string): string {
  if (codigo === "131047") return "pasaron más de 24 horas desde que el cliente escribió: WhatsApp solo deja mandar una plantilla aprobada o escribirle desde la app de WhatsApp Business";
  if (codigo === "131026") return "ese número no tiene WhatsApp o no pudo recibirlo";
  if (codigo === "131049") return "WhatsApp frenó el envío para proteger al cliente de mensajes de marketing (límite por cliente)";
  return detalle ? detalle.slice(0, 140) : `código ${codigo || "desconocido"}`;
}

export async function runFallosYCloud(env: Env, now = Date.now(), f: typeof fetch = fetch): Promise<{ nuevos: number }> {
  if (!env.YCLOUD_API_KEY) return { nuevos: 0 };
  const db = new Db(env.DB);
  const { asegurarTablaEnvios } = await import("./enviosYCloud");
  await asegurarTablaEnvios(db);
  const pendientes = await db.all<{ id: string; tel: string; ts: number }>(
    "SELECT id, tel, ts FROM ycloud_enviados WHERE revisado = 0 AND ts <= ? ORDER BY ts ASC LIMIT ?",
    [now - MIN_ESPERA_MS, MAX_POR_PASADA],
  );
  if (pendientes.length === 0) return { nuevos: 0 };

  const fallados: Array<{ m: MsgYCloud; tel: string }> = [];
  for (const p of pendientes) {
    let m: MsgYCloud | null = null;
    try {
      const res = await f(`https://api.ycloud.com/v2/whatsapp/messages/${encodeURIComponent(p.id)}`, { headers: { "X-API-Key": env.YCLOUD_API_KEY } });
      if (res.ok) m = (await res.json()) as MsgYCloud;
      else console.error(`[fallos-ycloud] http ${res.status} (${p.id.slice(-6)})`);
    } catch (e) {
      console.error("[fallos-ycloud]", e instanceof Error ? e.message : e);
    }
    const estado = String(m?.status ?? "").toLowerCase();
    if (estado === "failed" && m) {
      fallados.push({ m, tel: p.tel || soloDigitos(m.to) });
      await db.run("UPDATE ycloud_enviados SET revisado = 1 WHERE id = ?", [p.id]);
    } else if (estado === "delivered" || estado === "read" || now - p.ts > MAX_ESPERA_MS) {
      await db.run("UPDATE ycloud_enviados SET revisado = 1 WHERE id = ?", [p.id]); // entregado (o ya pasó el tiempo en el que podía fallar)
    }
  }
  if (fallados.length === 0) return { nuevos: 0 };

  const msgs = new MessagesRepo(db);
  const lineas: string[] = [];
  for (const { m, tel } of fallados) {
    const codigo = String(m.errorCode ?? m.whatsappApiError?.code ?? "");
    const motivo = motivoFallo(codigo, m.errorMessage ?? m.whatsappApiError?.message ?? "");
    const conv = await db.first<{ id: string; display_name: string | null }>("SELECT id, display_name FROM conversations WHERE channel = 'ycloud' AND channel_user_id = ? LIMIT 1", [tel]);
    if (conv) await msgs.append(conv.id, "note", `⚠️ NO LLEGÓ al cliente: WhatsApp rechazó un mensaje enviado ${m.createTime ? `el ${new Date(m.createTime).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""} — ${motivo}.`).catch(() => {});
    lineas.push(`• ${conv?.display_name || "Cliente"} (+${tel})`);
  }
  try {
    const { notifyCamila } = await import("../lib/camila");
    await notifyCamila(env, {
      heading: `⚠️ ${fallados.length} mensaje${fallados.length === 1 ? "" : "s"} NO llegó al cliente`,
      body: `WhatsApp rechazó estos envíos (lo más común: pasaron más de 24 h desde que el cliente escribió). Escríbeles desde la app de WhatsApp Business o con una plantilla aprobada:\n${lineas.slice(0, 10).join("\n")}${lineas.length > 10 ? `\n… y ${lineas.length - 10} más` : ""}`,
      url: `${env.DASHBOARD_BASE_URL || ""}/admin`,
    }).catch(() => false);
  } catch (e) {
    console.error("[fallos-ycloud] aviso:", e);
  }
  return { nuevos: fallados.length };
}
