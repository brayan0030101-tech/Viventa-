// Canal WhatsApp por YCLOUD — BSP oficial de WhatsApp con COEXISTENCIA y zero-markup.
//
// Como Kapso, conserva la app de WhatsApp Business en el mismo número (coexistencia
// de Meta): el negocio sigue respondiendo a mano desde su app y el bot también
// contesta. Diferencias con Kapso que marcan este adapter:
//  • Enviar:  POST api.ycloud.com/v2/whatsapp/messages/sendDirectly con X-API-Key.
//             El emisor es el NÚMERO en E.164 (`from`), NO un phone_number_id.
//  • Recibir: eventos YCloud. El media NO es público ni viene transcrito: los
//             `link` de audio/imagen exigen X-API-Key para descargar → los servimos
//             por un proxy FIRMADO (como el Cloud API), y Forja transcribe el audio.
//  • Firma:   YCloud-Signature: t=<unix>,s=<hex>, s = HMAC-SHA256(secret, "<t>.<body>")
//             — tipo Stripe, con validación de timestamp (anti-replay).
//
// COEXISTENCIA: cuando el dueño responde a un cliente DESDE SU APP, YCloud emite el
// evento `whatsapp.smb.message.echoes` (el tipo de evento YA identifica que es del
// business app — los mensajes que el bot manda por la API generan
// `whatsapp.message.updated` de status, no echoes). El adapter pausa esa conversación
// (takeover), igual que en Kapso.
import { separarEnlaces } from "../lib/enlaces";
import type { ChannelAdapter, IncomingMessage, OutgoingReply, SendOptions } from "./shared";
import { reportSendFailure } from "./shared";
import type { Env } from "../env";
import { Db } from "../db/client";
import { ConversationsRepo } from "../db/conversations";
import { resolveTakeoverMs } from "../db/settings";

const YCLOUD_BASE = "https://api.ycloud.com/v2";
const MEDIA_TTL_MS = 10 * 60 * 1000; // la URL firmada del proxy vive 10 min
const MEDIA_RETRY_MS = [800, 1600, 3200];
const SIG_TOLERANCE_S = 5 * 60; // ±5 min de tolerancia para el timestamp de la firma

interface YCloudMedia {
  link?: string;
  id?: string;
  caption?: string;
  mime_type?: string;
}

interface YCloudInboundMessage {
  id?: string;
  wamid?: string;
  from?: string;
  to?: string;
  type?: string;
  text?: { body?: string };
  // Toque de un botón (reply buttons) o de una lista interactiva.
  interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  // Toque de un botón de una PLANTILLA (type "button"): llega distinto al de un mensaje interactivo.
  button?: { payload?: string; text?: string };
  image?: YCloudMedia;
  audio?: YCloudMedia;
  document?: YCloudMedia & { filename?: string };
  fromUserId?: string;
  customerProfile?: { name?: string; username?: string };
}

interface YCloudEchoMessage {
  wamid?: string;
  from?: string; // negocio
  to?: string; // cliente
  type?: string;
  text?: { body?: string };
  customerProfile?: { name?: string };
  // Solo en echoes de audio (confirmado contra la doc oficial de YCloud,
  // docs.ycloud.com/reference/whatsapp-business-app-sent-message-sync-webhook-examples):
  // los echoes de TEXTO no traen el cuerpo del mensaje, pero los de audio sí traen
  // este objeto — permite transcribir y guardar en memoria lo que el dueño dijo.
  audio?: { id?: string; link?: string; mime_type?: string };
}

interface YCloudWebhookBody {
  id?: string;
  type?: string; // whatsapp.inbound_message.received | whatsapp.smb.message.echoes | …
  apiVersion?: string;
  whatsappInboundMessage?: YCloudInboundMessage;
  whatsappMessage?: YCloudEchoMessage;
}

/**
 * Usuarios de WhatsApp con nombre de usuario (BSUID, p. ej. «CO.2588780288309047»): YCloud no manda su teléfono (`from` falta) sino
 * `fromUserId`, y para escribirles se usa `recipient` en vez de `to` (docs.ycloud.com/reference/bsuid). El 19 oct 2026 estos mensajes
 * se descartaban en silencio y el cliente quedaba sin respuesta.
 */
const ES_BSUID = /^[A-Za-z]{2}\.[A-Za-z0-9]{1,128}$/;
/**
 * REGLA FIJA (Brayan, 21 oct 2026): el bot NUNCA escribe ni responde a números colombianos (+57…, o usuarios de WhatsApp con BSUID «CO.…»).
 * Vale para todo: respuestas del bot, plantillas, recordatorios, retomar y cotizaciones. Los mensajes que lleguen de esos números se ignoran.
 */
export function esNumeroColombiano(id: string | undefined | null): boolean {
  const t = String(id ?? "").trim();
  if (!t) return false;
  if (ES_BSUID.test(t)) return /^co\./i.test(t);
  return /^57\d{9,10}$/.test(t.replace(/\D/g, ""));
}

export function destinoYCloud(id: string): { to: string } | { recipient: string } {
  return ES_BSUID.test(id) ? { recipient: id } : { to: id.startsWith("+") ? id : `+${id}` };
}

/** Número → solo dígitos, para un channelUserId estable entre recibir y enviar. */
function normPhone(p: string | undefined | null): string {
  return (p ?? "").replace(/[^\d]/g, "");
}

export function isForThisNumber(businessNumber: string | undefined | null, env: Env): boolean {
  const mine = normPhone(env.YCLOUD_WA_FROM);
  const theirs = normPhone(businessNumber);
  return !mine || !theirs || mine === theirs;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verifica la firma del webhook de YCloud (tipo Stripe). Header:
 * `YCloud-Signature: t=<unix_s>,s=<hex>`, con s = HMAC-SHA256(secret, "<t>.<rawBody>").
 * Fail-closed: sin secret/header, o con timestamp fuera de tolerancia (anti-replay), false.
 * Verifica SIEMPRE contra los bytes crudos, antes de parsear el JSON.
 */
export async function verifyYCloudSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string | undefined,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!secret || !header) return false;
  const parts: Record<string, string> = {};
  for (const kv of header.split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
  }
  const t = parts.t;
  const s = parts.s;
  if (!t || !s) return false;
  const ts = Number(t);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > SIG_TOLERANCE_S) return false; // replay
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  return timingSafeEqual(expected, s);
}

/** Host desde el que YCloud sirve el media entrante (el único que el proxy acepta como `src`). */
const YCLOUD_MEDIA_HOST = "api.ycloud.com";

function isYCloudMediaLink(src: string | null | undefined): src is string {
  if (!src) return false;
  try {
    const u = new URL(src);
    return u.protocol === "https:" && u.hostname === YCLOUD_MEDIA_HOST;
  } catch {
    return false;
  }
}

/**
 * Construye la URL firmada del proxy para un media id (o null si no hay secret/base).
 *
 * `link` = el enlace de descarga que YCloud manda en el evento
 * (`https://api.ycloud.com/v2/whatsapp/media/download/<id>?sig=…&payload=…`).
 * El id SOLO no basta: sin el `sig`/`payload` del enlace YCloud rechaza la
 * descarga (era la causa de los audios "(no pude entender el audio)"). La firma
 * del proxy cubre también el `src`, así que nadie puede cambiarlo.
 */
export async function signedMediaUrl(mediaId: string, env: Env, origin: string, link?: string | null): Promise<string | null> {
  const secret = env.YCLOUD_WEBHOOK_SECRET || env.YCLOUD_API_KEY || "";
  const base = (origin || env.DASHBOARD_BASE_URL || "").replace(/\/$/, "");
  if (!secret || !base) return null;
  const exp = Date.now() + MEDIA_TTL_MS;
  const src = isYCloudMediaLink(link) ? link : null;
  const sig = await hmacHex(secret, src ? `${mediaId}.${exp}.${src}` : `${mediaId}.${exp}`);
  return `${base}/webhooks/ycloud/media/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sig}${src ? `&src=${encodeURIComponent(src)}` : ""}`;
}

/** Baja un audio de YCloud directo (con la llave), sin pasar por la URL firmada del propio worker. Lanza con el estado HTTP real si falla. */
export async function descargarMediaYCloud(env: Env, mediaId: string, link?: string | null): Promise<{ buffer: ArrayBuffer; mime: string }> {
  const apiKey = env.YCLOUD_API_KEY;
  if (!apiKey) throw new Error("sin YCLOUD_API_KEY");
  const intentos = [link && isYCloudMediaLink(link) ? link : null, `${YCLOUD_BASE}/whatsapp/media/download/${encodeURIComponent(mediaId)}`].filter(Boolean) as string[];
  let ultimo = "";
  for (const url of intentos) {
    const res = await fetch(url, { headers: { "X-API-Key": apiKey } });
    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    if (res.ok && !/^(text\/html|application\/json|text\/plain)/.test(ct)) return { buffer: await res.arrayBuffer(), mime: ct || "audio/ogg" };
    ultimo = `http_${res.status} ${ct} (${url === link ? "enlace" : "por id"})`;
  }
  throw new Error(`descarga directa falló: ${ultimo}`);
}

/**
 * Sirve el media entrante de YCloud: valida la firma HMAC + expiración, descarga el
 * archivo de YCloud (`/whatsapp/media/download/<id>` con X-API-Key) y devuelve los
 * bytes. Público pero firmado — el X-API-Key nunca sale del server. Lo usa la ruta
 * GET /webhooks/ycloud/media/:id (ver index.ts).
 */
export async function serveYCloudMedia(
  mediaId: string,
  exp: string | null,
  sig: string | null,
  env: Env,
  src: string | null = null,
): Promise<Response> {
  const secret = env.YCLOUD_WEBHOOK_SECRET || env.YCLOUD_API_KEY || "";
  const apiKey = env.YCLOUD_API_KEY;
  if (!secret || !apiKey) return new Response("not configured", { status: 404 });
  const expNum = Number(exp);
  if (!exp || !sig || !Number.isFinite(expNum)) return new Response("bad request", { status: 400 });
  if (Date.now() > expNum) return new Response("expired", { status: 410 });
  if (src && !isYCloudMediaLink(src)) return new Response("bad request", { status: 400 });
  const expected = await hmacHex(secret, src ? `${mediaId}.${exp}.${src}` : `${mediaId}.${exp}`);
  if (!timingSafeEqual(expected, sig)) return new Response("bad signature", { status: 403 });

  // Con `src` se baja el enlace COMPLETO del evento (trae la firma de YCloud); sin él, el camino viejo por id.
  // El aviso llega antes de que YCloud termine de guardar el archivo: los primeros intentos dan 404 y el tercero o cuarto ya lo trae.
  let res: Response;
  for (let i = 0; ; i++) {
    res = await fetch(src ?? `${YCLOUD_BASE}/whatsapp/media/download/${encodeURIComponent(mediaId)}`, {
      headers: { "X-API-Key": apiKey },
    });
    const vale = res.status === 404 || res.status === 429 || res.status >= 500;
    if (res.ok || !vale || i >= MEDIA_RETRY_MS.length) break;
    await res.body?.cancel();
    await new Promise((r) => setTimeout(r, MEDIA_RETRY_MS[i]));
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    console.error(
      `[ycloud media] descarga falló · id=${mediaId} · http_${res.status} · content-type=${res.headers.get("content-type") ?? "-"} · ${detail}`,
    );
    return new Response("media download failed", { status: 502 });
  }
  const contentType = res.headers.get("content-type") || "application/octet-stream";
  return new Response(res.body, { status: 200, headers: { "Content-Type": contentType } });
}

/**
 * Normaliza el cuerpo del webhook a una lista de eventos. YCloud manda un evento por
 * POST (sin buffering), pero por robustez toleramos un array o `{ items: [...] }` sin
 * perder mensajes en silencio.
 */
export function normalizeYCloudEvents(body: unknown): YCloudWebhookBody[] {
  if (Array.isArray(body)) return body as YCloudWebhookBody[];
  const b = body as { items?: unknown } | null;
  if (b && Array.isArray(b.items)) return b.items as YCloudWebhookBody[];
  return [body as YCloudWebhookBody];
}

/**
 * Convierte un evento `whatsapp.inbound_message.received` de YCloud en 0..1 mensajes
 * entrantes (texto, imagen, audio). Otros tipos (echoes, status, …) devuelven [].
 * `origin` es la base pública del worker, para firmar las URLs de media entrante.
 */
export async function parseYCloudEvents(
  body: YCloudWebhookBody,
  env: Env,
  origin: string,
): Promise<IncomingMessage[]> {
  if (body.type && body.type !== "whatsapp.inbound_message.received") return [];
  const m = body.whatsappInboundMessage;
  if (!m) return [];
  if (!isForThisNumber(m.to, env)) {
    console.log("ycloud: evento de otro número ignorado", JSON.stringify({ type: body.type, businessNumber: normPhone(m.to) }));
    return [];
  }
  // Sin teléfono (usuario de WhatsApp con nombre de usuario): se identifica por su BSUID.
  const bsuid = ES_BSUID.test(String(m.fromUserId ?? "")) ? String(m.fromUserId) : "";
  const from = normPhone(m.from) || bsuid;
  if (!from) return [];
  if (esNumeroColombiano(from) || esNumeroColombiano(bsuid)) {
    console.log("ycloud: mensaje de número colombiano ignorado (regla fija)");
    return [];
  }

  let text: string | undefined;
  let audioUrl: string | undefined;
  let imageUrl: string | undefined;
  let fileUrl: string | undefined;

  if (m.type === "text") {
    text = m.text?.body || undefined;
  } else if (m.type === "interactive") {
    text = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || undefined;
  } else if (m.type === "button") {
    text = m.button?.text || m.button?.payload || undefined;
  } else if (m.type === "image" && m.image?.id) {
    imageUrl = (await signedMediaUrl(m.image.id, env, origin, m.image.link)) ?? undefined;
    text = m.image.caption || undefined;
  } else if (m.type === "audio" && m.audio?.id) {
    audioUrl = (await signedMediaUrl(m.audio.id, env, origin, m.audio.link)) ?? undefined;
  } else if (m.type === "document" && m.document?.id) {
    // Documento/PDF: el bot no lo lee, pero se archiva y escala a una persona.
    fileUrl = (await signedMediaUrl(m.document.id, env, origin, m.document.link)) ?? undefined;
    text = m.document.caption || undefined;
  } else if (m.type === "interactive") {
    const tap = m.interactive?.button_reply ?? m.interactive?.list_reply;
    text = tap?.title || tap?.id || undefined;
  } else if (m.type === "button") {
    text = m.button?.text || m.button?.payload || undefined;
  } else {
    return []; // video/location/… no soportados aún
  }

  if (!text && !audioUrl && !imageUrl && !fileUrl) return [];

  console.log(
    "ycloud in:",
    JSON.stringify({ from, type: m.type, hasText: !!text, hasAudio: !!audioUrl, hasImage: !!imageUrl, hasFile: !!fileUrl }),
  );

  return [
    {
      channel: "ycloud",
      channelUserId: from,
      displayName: m.customerProfile?.name || (m.customerProfile?.username ? `@${m.customerProfile.username}` : undefined),
      text,
      audioUrl,
      imageUrl,
      fileUrl,
      fileName: m.document?.filename,
      fileMime: m.document?.mime_type,
      isOwnerMessage: false,
      receivedAt: Date.now(),
      rawPayload: m,
      providerMessageId: m.wamid || m.id,
    },
  ];
}

/**
 * COEXISTENCIA. Evento `whatsapp.smb.message.echoes`: el dueño respondió a un cliente
 * DESDE SU APP de WhatsApp Business. Pausa esa conversación (takeover), igual que el
 * panel — para que el bot no responda encima. El cliente es `whatsappMessage.to`.
 *
 * Además (pedido del dueño, 2026-09-29): guarda en la memoria del bot lo que el
 * dueño dijo, no solo que "alguien respondió" — mismo rol "owner" que una
 * respuesta desde el panel (ver admin/routes.ts). YCloud NO manda el texto en
 * los echoes de tipo texto (confirmado contra su documentación oficial), así que
 * ahí seguimos sin poder capturarlo — pero los echoes de AUDIO sí traen un link
 * descargable, y lo transcribimos con el mismo pipeline que usamos para audios
 * entrantes de clientes. Best-effort: si la transcripción falla, la pausa ya
 * se aplicó de todos modos.
 *
 * Devuelve true si pausó.
 */
export async function ycloudOwnerTakeover(body: YCloudWebhookBody, env: Env, origin: string): Promise<boolean> {
  if (body.type !== "whatsapp.smb.message.echoes") return false;
  if (!isForThisNumber(body.whatsappMessage?.from, env)) {
    console.log("ycloud: evento de otro número ignorado", JSON.stringify({ type: body.type, businessNumber: normPhone(body.whatsappMessage?.from) }));
    return false;
  }
  const phone = normPhone(body.whatsappMessage?.to);
  if (!phone) return false;
  // YCloud puede repetir el mismo aviso: sin este filtro cada repetición alargaba la pausa (arreglo de Forja 1.0.78).
  const wamidVisto = body.whatsappMessage?.wamid;
  if (wamidVisto) {
    const { seenBefore } = await import("../db/dedup");
    if (await seenBefore(new Db(env.DB), `eco:${wamidVisto}`).catch(() => false)) return true;
  }
  const convs = new ConversationsRepo(new Db(env.DB));
  const conv = await convs.getOrCreate("ycloud", phone, body.whatsappMessage?.customerProfile?.name);
  await convs.setPausedUntil(conv.id, Date.now() + (await resolveTakeoverMs(env)));
  console.log("ycloud coexistence: owner replied from app → paused", JSON.stringify({ phone }));

  // Los echoes de texto vienen sin el cuerpo: se anota el wamid y `sincronizarApp` (cron de 5 min) trae el texto desde YCloud
  // para que lo que el equipo escribe en WhatsApp Business también se vea en el hilo del panel.
  if (body.whatsappMessage?.type === "text" && body.whatsappMessage.wamid) {
    try {
      const { anotarEcho } = await import("../followup/sincronizarApp");
      await anotarEcho(env, body.whatsappMessage.wamid, conv.id);
    } catch (e) {
      console.warn("[ycloud coexistence] no se pudo anotar el echo:", e);
    }
  }

  // Nota de voz del equipo desde la app: se transcribe para que se vea (y el bot la lea) en el hilo. El audio puede traer `id`, solo `link`, o nada:
  // se usa lo que haya; si no se puede ahora, el cron de sincronización la pide por su wamid y lo reintenta (antes se perdía en silencio).
  const audio = body.whatsappMessage?.audio;
  const wamidEcho = body.whatsappMessage?.wamid;
  if (body.whatsappMessage?.type === "audio" || audio) {
    let guardado = false;
    try {
      const audioId = audio?.id ?? (audio?.link ? /\/download\/([^/?]+)/.exec(audio.link)?.[1] : undefined) ?? wamidEcho;
      if (audioId && audio?.link) {
        const { transcribeAudio } = await import("../media/transcribe");
        const result = await transcribeAudio("", env, await descargarMediaYCloud(env, audioId, audio.link));
        if (result.text?.trim()) {
          const { MessagesRepo } = await import("../db/messages");
          await new MessagesRepo(new Db(env.DB)).append(conv.id, "owner", `🎤 ${result.text.trim()}`);
          guardado = true;
        }
      }
    } catch (e) {
      console.warn("[ycloud coexistence] no se pudo transcribir/guardar el audio del dueño:", e);
    }
    if (!guardado && wamidEcho) {
      try {
        const { anotarEcho } = await import("../followup/sincronizarApp");
        await anotarEcho(env, wamidEcho, conv.id);
      } catch (e) {
        console.warn("[ycloud coexistence] no se pudo anotar el audio del dueño:", e);
      }
    }
  }

  return true;
}

async function registrarFallo(env: Env, telefono: string, detalle: string): Promise<void> {
  try {
    const db = new Db(env.DB);
    await db.run("CREATE TABLE IF NOT EXISTS envios_fallidos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, canal TEXT NOT NULL, destino TEXT NOT NULL, detalle TEXT NOT NULL)");
    await db.run("INSERT INTO envios_fallidos (ts, canal, destino, detalle) VALUES (?,?,?,?)", [Date.now(), "ycloud", telefono, detalle.slice(0, 500)]);
  } catch {
    /* el registro nunca debe tumbar el envío */
  }
}

/** Si un mensaje del bot NO sale por WhatsApp, avisa al equipo (máx. una vez cada 30 min, para no inundar si el problema es general). */
async function alertarFalloEnvio(env: Env, telefono: string, detalle: string): Promise<void> {
  try {
    // Registro permanente del fallo (para poder diagnosticar después: qué número, cuándo y qué respondió WhatsApp).
    const db = new Db(env.DB);
    await db.run("CREATE TABLE IF NOT EXISTS envios_fallidos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, canal TEXT NOT NULL, destino TEXT NOT NULL, detalle TEXT NOT NULL)");
    await db.run("INSERT INTO envios_fallidos (ts, canal, destino, detalle) VALUES (?,?,?,?)", [Date.now(), "ycloud", telefono, detalle.slice(0, 500)]);
    const { SettingsRepo } = await import("../db/settings");
    const settings = new SettingsRepo(db);
    const ultimo = Number((await settings.get("ycloud_alerta_envio")) ?? 0) || 0;
    if (Date.now() - ultimo < 30 * 60_000) return;
    await settings.set("ycloud_alerta_envio", String(Date.now()));
    const { notifyCamila } = await import("../lib/camila");
    await notifyCamila(env, {
      heading: "⚠️ Un mensaje del bot no salió por WhatsApp",
      body: /BALANCE_INSUFFICIENT/i.test(detalle)
        ? `🔴 El saldo de YCloud se acabó: el bot NO puede mandar mensajes por WhatsApp (último intento al +${telefono}). Recarga en ycloud.com → Recargar. Mientras tanto los clientes de WhatsApp no reciben respuesta.`
        : `No se pudo enviar al +${telefono}: ${detalle}. Puede ser la ventana de 24 horas o un error de WhatsApp. Revisa YCloud → Mensajes.`,
    }).catch(() => false);
  } catch {
    /* el aviso nunca debe tumbar el envío */
  }
}

export const ycloudAdapter: ChannelAdapter = {
  // Existe por la interfaz ChannelAdapter; la ruta /webhooks/ycloud usa
  // parseYCloudEvents directamente (y desvía los echoes a ycloudOwnerTakeover).
  async parseIncoming(request: Request, env: Env): Promise<IncomingMessage> {
    const body = (await request.json()) as YCloudWebhookBody;
    const origin = new URL(request.url).origin;
    const [first] = await parseYCloudEvents(body, env, origin);
    if (!first) throw new Error("ycloud webhook sin mensaje procesable");
    return first;
  },

  async sendReply(reply: OutgoingReply, env: Env, opts?: SendOptions): Promise<void> {
    if (esNumeroColombiano(reply.channelUserId)) return; // regla fija: nunca a números colombianos
    reply = { ...reply, chunks: reply.chunks.map(separarEnlaces) };
    const from = env.YCLOUD_WA_FROM;
    const apiKey = env.YCLOUD_API_KEY;
    if (!from || !apiKey) {
      throw new Error("YCloud: falta YCLOUD_WA_FROM o YCLOUD_API_KEY.");
    }
    const url = `${YCLOUD_BASE}/whatsapp/messages/sendDirectly`;
    for (let i = 0; i < reply.chunks.length; i++) {
      const delay = i === 0 ? 0 : reply.interChunkDelayMs ?? 1000;
      if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      // Botones: el ÚLTIMO chunk sale como mensaje interactivo (máx 3, títulos
      // ≤20; el body de WhatsApp tope a 1024). Si no cabe, lista numerada.
      const esUltimo = i === reply.chunks.length - 1;
      const conBotones = esUltimo && !!reply.buttons?.length && reply.chunks[i].length <= 1024;
      const cuerpo =
        esUltimo && !!reply.buttons?.length && !conBotones
          ? `${reply.chunks[i]}\n\n${reply.buttons.map((b, n) => `${n + 1}) ${b.title}`).join("\n")}`
          : reply.chunks[i];
      let res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
        body: JSON.stringify(
          conBotones
            ? {
                from,
                ...destinoYCloud(reply.channelUserId),
                type: "interactive",
                interactive: {
                  type: "button",
                  body: { text: reply.chunks[i] },
                  action: {
                    buttons: reply.buttons!.slice(0, 3).map((b, n) => ({
                      type: "reply",
                      reply: { id: (b.payload || `btn:${n}`).slice(0, 256), title: b.title.slice(0, 20) },
                    })),
                  },
                },
              }
            : { from, ...destinoYCloud(reply.channelUserId), type: "text", text: { body: cuerpo } },
        ),
      });
      // Fuera de la ventana de 24h Meta rechaza texto libre (pide plantilla HSM):
      // logéalo con el cuerpo para ver el motivo exacto, no lo tragues en
      // silencio. En strict además lanza para que la app pinte el motivo.
      if (!res.ok && conBotones) {
        // Si WhatsApp rechaza el mensaje con botones, se reenvía como texto con las opciones numeradas:
        // mejor un mensaje menos bonito que un cliente al que no le llegó nada.
        const motivoBotones = (await res.clone().text().catch(() => "")).slice(0, 300);
        console.error(`ycloud sendReply con botones falló (${res.status}): ${motivoBotones.slice(0, 200)} → reintento como texto`);
        // Se deja constancia aunque el reintento salga bien: así se sabe POR QUÉ falló el mensaje con botones.
        await registrarFallo(env, reply.channelUserId, `botones rechazados ${res.status}: ${motivoBotones}`);
        // Error 131000 «Something went wrong» de Meta (HTTP 500): es AMBIGUO, el mensaje con botones suele llegar igual. Reenviarlo como texto lo duplicaba
        // (11 nov 2026: la clienta recibió el estudio de viabilidad dos veces). Si de verdad no llega, el vigilante de fallos de YCloud lo avisa al equipo.
        if (res.status >= 500 && /131000|Something went wrong/i.test(motivoBotones)) continue;
        res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
          body: JSON.stringify({ from, ...destinoYCloud(reply.channelUserId), type: "text", text: { body: `${reply.chunks[i]}\n\n${reply.buttons!.map((b, n) => `${n + 1}) ${b.title}`).join("\n")}` } }),
        });
      }
      if (!res.ok) {
        await alertarFalloEnvio(env, reply.channelUserId, `${res.status} ${(await res.clone().text().catch(() => "")).slice(0, 160)}`);
        await reportSendFailure("ycloud sendReply", res, opts);
      } else {
        // Se anota el id para que el vigilante compruebe después si WhatsApp lo entregó (y se registren las cotizaciones de ViveHome).
        await (await import("../followup/enviosYCloud")).registrarEnvio(env, res, reply.channelUserId, reply.chunks[i]);
      }
    }
    // Galería: cada archivo va como mensaje propio DESPUÉS del texto (YCloud
    // espeja la Cloud API: image jpg/png ≤5MB, audio aac/mp3/ogg ≤16MB, por link).
    for (const m of reply.media ?? []) {
      const payload =
        m.kind === "image"
          ? { from, ...destinoYCloud(reply.channelUserId), type: "image", image: { link: m.url, ...(m.caption ? { caption: m.caption } : {}) } }
          : m.kind === "video"
            ? { from, ...destinoYCloud(reply.channelUserId), type: "video", video: { link: m.url, ...(m.caption ? { caption: m.caption } : {}) } }
            : m.kind === "file"
              ? { from, ...destinoYCloud(reply.channelUserId), type: "document", document: { link: m.url, ...(m.filename ? { filename: m.filename } : {}), ...(m.caption ? { caption: m.caption } : {}) } }
              : { from, ...destinoYCloud(reply.channelUserId), type: "audio", audio: { link: m.url } };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
        body: JSON.stringify(payload),
      });
      if (!res.ok) await reportSendFailure("ycloud media send", res, opts);
      else await (await import("../followup/enviosYCloud")).registrarEnvio(env, res, reply.channelUserId, "", m.kind);
    }
  },
};

// Envío de PLANTILLA HSM por YCloud (para reenganchar fuera de la ventana de 24h).
// Referencia por nombre + idioma (igual que la Cloud API). `bodyParams` llena
// {{1}}, {{2}}… en orden; la convención de Forja es {{1}} = nombre del cliente.
export async function sendYCloudTemplate(
  env: Env,
  to: string,
  name: string,
  lang: string,
  bodyParams: string[] = [],
): Promise<void> {
  if (esNumeroColombiano(to)) return; // regla fija: nunca a números colombianos
  const from = env.YCLOUD_WA_FROM;
  const apiKey = env.YCLOUD_API_KEY;
  if (!from || !apiKey) {
    throw new Error("YCloud: falta YCLOUD_WA_FROM o YCLOUD_API_KEY.");
  }
  const components = bodyParams.length
    ? [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: t })) }]
    : [];
  const res = await fetch(`${YCLOUD_BASE}/whatsapp/messages/sendDirectly`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
    body: JSON.stringify({
      from,
      ...destinoYCloud(to),
      type: "template",
      template: {
        name,
        language: { code: lang || "es" },
        ...(components.length ? { components } : {}),
      },
    }),
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw new Error(`ycloud template ${res.status}: ${errBody}`);
  }
  await (await import("../followup/enviosYCloud")).registrarEnvio(env, res, to, "", "template");
}
