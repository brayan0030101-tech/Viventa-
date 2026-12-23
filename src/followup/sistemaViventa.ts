/**
 * Sistema de atención Viventa — automatismos del embudo (cron cada 5 min):
 *
 *  1. Seguimiento del guion: si un lead dejó de responder en medio del guion de
 *     calificación, UN solo recordatorio suave + aviso a Camila. Se manda entre
 *     las 20 h y las 23,5 h del último mensaje del cliente (no a las 24 h justas:
 *     la ventana de WhatsApp se cierra a las 24 h y el texto libre rebotaría).
 *  2. Seguimiento de proyectos: Camila envía los proyectos desde su app (queda
 *     como mensaje "owner" tras el traspaso "Lead calificado"). Si el lead no
 *     responde en 48 h, UN seguimiento suave + aviso a Camila. A esa altura la
 *     ventana de 24 h ya está cerrada: en WhatsApp necesita plantilla aprobada
 *     (setting viventa_tpl_seguimiento); sin ella no se envía y se avisa.
 *  3. Videollamada con Maricela: recordatorio al cliente 24 h y 1 h antes (hora
 *     de España) y resumen del lead para Maricela 1 h antes. Las citas salen de
 *     los leads "Cita ·" reservados en Cal.com (metadata.calStart, instante exacto).
 *  4. Teléfono de Instagram: Instagram no entrega el número. A quien escribió por
 *     Instagram y no lo ha dado, UN mensaje (texto de Maricela) pidiéndolo y la
 *     hora para llamarle; así ella puede escribirle por WhatsApp. Solo dentro de
 *     la ventana de 24 h de Instagram y en horario de España.
 *  5. Datos que faltan para el formulario de Zoho: a quien ya terminó el guion y le
 *     falta apellido, correo, teléfono o ciudades, UN mensaje pidiendo solo eso.
 *  6. Aviso de llamada agendada: cuando el bot reserva una videollamada en Cal.com,
 *     Camila y Maricela reciben un aviso con quién es y cuándo (hora de España).
 *
 * Todos reclaman antes de enviar (marca en metadata) → imposible duplicar.
 * Best-effort: un candidato que falla no frena a los demás.
 */
import { esNumeroColombiano } from "../channels/ycloud";
import { puedeEscribirAhora } from "../lib/horarioCliente";
import type { Env } from "../env";
import { Db } from "../db/client";
import { MessagesRepo } from "../db/messages";
import { ConversationsRepo } from "../db/conversations";
import { SettingsRepo } from "../db/settings";
import { botTimezone } from "../time/dateAnchor";
import { selfOrigin } from "../lib/self-origin";
import { camilaConfigured, notifyCamila, leadFicha } from "../lib/camila";
import { messageOwner } from "../tools/handoffHuman";
import { sendOutbound } from "./send";
import { sendYCloudTemplate } from "../channels/ycloud";
import { botonesApagados } from "../lib/botones";
import { estadoReserva } from "../integrations/calcom";

const H = 3600_000;
const MIN = 60_000;
/** Ventana de servicio de WhatsApp con 5 min de margen. */
const WINDOW_MS = 24 * H - 5 * MIN;

export const TPL_SEGUIMIENTO = "viventa_tpl_seguimiento";
export const TPL_RECORDATORIO = "viventa_tpl_recordatorio";
export const TPL_OFERTA = "viventa_tpl_oferta";
export const TPL_REACTIVACION = "viventa_tpl_reactivacion";
export const TPL_REACTIVACION_TEXTO = "viventa_tpl_reactivacion_texto";
const TPL_LANG = "viventa_tpl_lang";

export interface ConvRef {
  id: string;
  channel: string;
  channel_user_id: string;
  display_name: string | null;
}

function primerNombre(...candidatos: Array<string | null | undefined>): string {
  for (const c of candidatos) {
    const n = (c ?? "").trim().split(/\s+/)[0];
    // Un usuario de Instagram («carolcooper1709», «jhon_f») no es un nombre: se salta al siguiente candidato.
    if (n && !/[\d_.@]/.test(n)) return n;
  }
  return "";
}

function horaEs(iso: number, tz: string): string {
  return new Intl.DateTimeFormat("es-ES", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(
    new Date(iso),
  );
}

function fechaEs(iso: number, tz: string): string {
  return new Intl.DateTimeFormat("es-ES", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(
    new Date(iso),
  );
}

/** Reclama una marca JSON en `table.metadata`; true solo para quien la ganó. */
async function claim(db: Db, table: "conversations" | "leads", id: string, key: string, now: number): Promise<boolean> {
  const path = `$.${key}`;
  const res = await db.run(
    `UPDATE ${table}
        SET metadata = json_set(COALESCE(metadata, '{}'), '${path}', ?)
      WHERE id = ? AND json_extract(COALESCE(metadata, '{}'), '${path}') IS NULL`,
    [new Date(now).toISOString(), id],
  );
  return (res.meta?.changes ?? 0) > 0;
}

type SendResult = "libre" | "plantilla";

/**
 * Envía a un cliente. WhatsApp (ycloud) fuera de la ventana de 24 h solo admite
 * plantilla aprobada; el resto de canales va en texto libre. Lanza
 * "sin_plantilla" si hace falta plantilla y no está configurada.
 */
export async function enviarACliente(
  env: Env,
  db: Db,
  conv: ConvRef,
  text: string,
  plantilla: { setting: string; params: string[]; lang?: string } | null,
  lastUserAt: number | null,
  now: number,
  buttons?: { title: string; payload: string }[],
): Promise<SendResult> {
  const conVentana = conv.channel === "ycloud";
  const dentro = lastUserAt != null && now - lastUserAt < WINDOW_MS;
  if (!conVentana || dentro) {
    await sendOutbound(env, { conversationId: conv.id, channel: conv.channel, channelUserId: conv.channel_user_id, text, buttons }, now);
    return "libre";
  }
  const settings = new SettingsRepo(db);
  const nombre = plantilla ? ((await settings.get(plantilla.setting)) ?? "").trim() : "";
  if (!plantilla || !nombre) throw new Error("sin_plantilla");
  const lang = plantilla.lang || ((await settings.get(TPL_LANG)) ?? "").trim() || "es";
  await sendYCloudTemplate(env, conv.channel_user_id, nombre, lang, plantilla.params);
  await new MessagesRepo(db).append(conv.id, "assistant", text);
  await new ConversationsRepo(db).touchLastMessage(conv.id, now);
  const { notaSeguimientoZoho } = await import("../../member/crm-zohoseguimiento.local");
  await notaSeguimientoZoho(env, conv.id, conv.channel, text, now);
  return "plantilla";
}

async function avisarEquipo(env: Env, heading: string, body: string): Promise<void> {
  const url = `${await selfOrigin(env)}/admin`;
  await notifyCamila(env, { heading, body, url }).catch(() => false);
}

// ─── 1. Seguimiento del guion (≈24 h sin respuesta) ────────────────────────────

interface GuionRow extends ConvRef {
  last_user_at: number | null;
  last_role: string | null;
}

/**
 * IMPORTANTE (límite de lecturas de D1): estas consultas corren en el cron y NO
 * pueden hacer subconsultas correlacionadas por conversación (un EXISTS sobre
 * `tickets`, que no tiene índice por conversación, leía ~60 mil filas por
 * pasada y agotó el cupo diario de D1). Aquí: una consulta acotada por índice
 * para las conversaciones, una sobre los mensajes de las últimas 30 h
 * (índice created_at) y una sobre los tickets "Lead calificado" recientes; el
 * cruce se hace en memoria.
 */
export async function runGuionSeguimiento(env: Env, now = Date.now()): Promise<{ sent: number }> {
  const db = new Db(env.DB);
  const convs = await db.all<ConvRef>(
    `SELECT c.id, c.channel, c.channel_user_id, c.display_name
       FROM conversations c
      WHERE c.last_message_at > ?
        AND c.channel IN ('ycloud', 'zernio')
        AND c.open_ticket_id IS NULL
        AND (c.paused_until IS NULL OR c.paused_until < ?)
        AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_guion24') IS NULL
        AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_pidetel') IS NULL`,
    [now - 30 * H, now],
  );
  if (convs.length === 0) return { sent: 0 };

  const recientes = await db.all<{ conversation_id: string; role: string; created_at: number }>(
    "SELECT conversation_id, role, created_at FROM messages WHERE created_at > ? ORDER BY created_at ASC",
    [now - 30 * H],
  );
  const calificados = new Set(
    (
      await db.all<{ conversation_id: string }>(
        "SELECT DISTINCT conversation_id FROM tickets WHERE created_at > ? AND summary LIKE '[Lead calificado%'",
        [now - 14 * 24 * H],
      )
    ).map((r) => r.conversation_id),
  );
  const porConv = new Map<string, { lastUser: number | null; lastRole: string | null; owner: boolean }>();
  for (const m of recientes) {
    const e = porConv.get(m.conversation_id) ?? { lastUser: null, lastRole: null, owner: false };
    if (m.role === "user") e.lastUser = m.created_at;
    if (m.role === "owner") e.owner = true;
    e.lastRole = m.role;
    porConv.set(m.conversation_id, e);
  }
  const rows: GuionRow[] = convs
    .filter((c) => !calificados.has(c.id) && !porConv.get(c.id)?.owner)
    .map((c) => ({ ...c, last_user_at: porConv.get(c.id)?.lastUser ?? null, last_role: porConv.get(c.id)?.lastRole ?? null }));

  let sent = 0;
  for (const c of rows) {
    if (c.last_role !== "assistant" || c.last_user_at == null) continue;
    const idle = now - c.last_user_at;
    if (idle < 20 * H || idle > 23.5 * H) continue;
    if (!(await puedeEscribirAhora(db, c, now))) continue; // de madrugada (hora del cliente) no se escribe; se reintenta en la próxima pasada
    if (!(await claim(db, "conversations", c.id, "viventa_guion24", now))) continue;

    const nombre = primerNombre(c.display_name);
    const text =
      `Hola${nombre ? ` ${nombre}` : ""} 😊 ¿Seguimos con las preguntas? ` +
      `Me faltan pocas para que el equipo comercial de Maricela pueda orientarte mejor.`;
    try {
      await enviarACliente(env, db, c, text, null, c.last_user_at, now);
      sent++;
      await avisarEquipo(
        env,
        "⏰ Seguimiento enviado (sin respuesta en el guion)",
        `${nombre || c.channel_user_id} no respondió en ~24 h durante las preguntas. Le mandé un recordatorio suave.\n\n${await leadFicha(db, c.id)}`,
      );
    } catch (e) {
      console.error(`[sistemaViventa] seguimiento guion ${c.id}:`, e);
    }
  }
  return { sent };
}

// ─── 2. Seguimiento de proyectos (48 h sin respuesta) ──────────────────────────

interface ProyectosRow extends ConvRef {
  projects_at: number | null;
  last_user_at: number | null;
}

export async function runSeguimientoProyectos(env: Env, now = Date.now()): Promise<{ sent: number; sinPlantilla: number }> {
  const db = new Db(env.DB);
  // Primero los tickets "Lead calificado" de la última semana (tabla chica); de ahí
  // salen las pocas conversaciones a revisar — consultas por clave primaria/índice.
  const tickets = await db.all<{ conversation_id: string; t: number }>(
    `SELECT conversation_id, MIN(created_at) AS t FROM tickets
      WHERE created_at > ? AND conversation_id IS NOT NULL AND summary LIKE '[Lead calificado%'
      GROUP BY conversation_id`,
    [now - 9 * 24 * H],
  );
  const rows: ProyectosRow[] = [];
  for (const tk of tickets) {
    const conv = await db.first<ConvRef & { metadata: string | null }>(
      "SELECT id, channel, channel_user_id, display_name, metadata FROM conversations WHERE id = ?",
      [tk.conversation_id],
    );
    if (!conv || (conv.channel !== "ycloud" && conv.channel !== "zernio")) continue;
    if (/"viventa_proy48"/.test(conv.metadata ?? "")) continue;
    const proy = await db.first<{ t: number | null }>(
      "SELECT MIN(created_at) AS t FROM messages WHERE conversation_id = ? AND created_at > ? AND role = 'owner'",
      [conv.id, tk.t],
    );
    if (proy?.t == null) continue;
    const usr = await db.first<{ t: number | null }>(
      "SELECT MAX(created_at) AS t FROM messages WHERE conversation_id = ? AND created_at > ? AND role = 'user'",
      [conv.id, tk.t - 24 * H],
    );
    rows.push({
      id: conv.id,
      channel: conv.channel,
      channel_user_id: conv.channel_user_id,
      display_name: conv.display_name,
      projects_at: proy.t,
      last_user_at: usr?.t ?? null,
    });
  }

  let sent = 0;
  let sinPlantilla = 0;
  for (const c of rows) {
    if (c.projects_at == null) continue;
    const desde = now - c.projects_at;
    if (desde < 48 * H || desde > 7 * 24 * H) continue;
    if (c.last_user_at != null && c.last_user_at > c.projects_at) continue; // ya respondió
    if (!(await puedeEscribirAhora(db, c, now))) continue;
    if (!(await claim(db, "conversations", c.id, "viventa_proy48", now))) continue;

    const nombre = primerNombre(c.display_name);
    const text =
      `Hola${nombre ? ` ${nombre}` : ""} 😊 Te escribo para saber si pudiste revisar las opciones de proyectos que te enviamos. ` +
      `¿Te quedó alguna duda o quieres que agendemos tu videollamada con Maricela?`;
    try {
      const via = await enviarACliente(env, db, c, text, { setting: TPL_SEGUIMIENTO, params: [nombre || "hola"] }, c.last_user_at, now);
      sent++;
      await avisarEquipo(
        env,
        "⏰ Seguimiento a 48 h enviado",
        `${nombre || c.channel_user_id} no respondió en 48 h tras recibir los proyectos. Le mandé un seguimiento suave (${via}).\n\n${await leadFicha(db, c.id)}`,
      );
    } catch (e) {
      if ((e as Error).message === "sin_plantilla") {
        sinPlantilla++;
        await avisarEquipo(
          env,
          "⚠️ Seguimiento a 48 h NO enviado",
          `${nombre || c.channel_user_id} no respondió en 48 h tras los proyectos, pero WhatsApp ya cerró la ventana de 24 h y falta la plantilla aprobada de seguimiento. Escríbele tú, por favor.\n\n${await leadFicha(db, c.id)}`,
        );
      } else {
        console.error(`[sistemaViventa] seguimiento proyectos ${c.id}:`, e);
      }
    }
  }
  return { sent, sinPlantilla };
}

// ─── 3. Videollamada: recordatorios 24 h / 1 h y resumen para Maricela ─────────

interface CitaRow {
  id: string;
  conversation_id: string | null;
  name: string | null;
  created_at: number;
  metadata: string | null;
}

/** El cliente pide cambiar o cancelar la videollamada (también el botón «Reprogramar» del recordatorio). */
const RE_PIDIO_CAMBIO = /\breprogram|\bcancel|\b(cambiar|mover|aplazar|posponer)(la|le)?\b/i;

export async function runRecordatoriosLlamada(
  env: Env,
  now = Date.now(),
): Promise<{ r24: number; r1: number; resumenes: number }> {
  const db = new Db(env.DB);
  const tz = botTimezone(env);
  // Primero se pone al día con Cal.com: una cita cancelada no recibe recordatorios y una reprogramada los recibe en la fecha NUEVA.
  const { sincronizarCitas } = await import("./sincronizarCitas");
  await sincronizarCitas(env, now).catch((e) => console.error("[sistemaViventa] sincronizar citas:", e));
  const rows = await db.all<CitaRow>(
    `SELECT id, conversation_id, name, created_at, metadata FROM leads
      WHERE intent LIKE 'Cita ·%'
        AND json_extract(COALESCE(metadata, '{}'), '$.estado') = 'Reservada (Cal.com)'
        AND json_extract(COALESCE(metadata, '{}'), '$.calStart') IS NOT NULL
        AND created_at > ?`,
    [now - 45 * 24 * H],
  );

  const out = { r24: 0, r1: 0, resumenes: 0 };
  for (const lead of rows) {
    let meta: Record<string, string> = {};
    try {
      meta = lead.metadata ? JSON.parse(lead.metadata) : {};
    } catch {
      continue;
    }
    const inicio = Date.parse(meta.calStart ?? "");
    if (!Number.isFinite(inicio)) continue;
    const falta = inicio - now;
    if (falta <= 0 || falta > 25 * H) continue;

    // Si la cita ya no existe en Cal.com (Maricela la canceló o la quitó del calendario, o se acordó otra fecha por chat), NO se avisa a nadie:
    // el 10 nov 2026 una clienta que había quedado para enero recibió los recordatorios de la cita vieja.
    if (meta.calBookingUid && (!meta.viventa_r1 || !meta.viventa_r24 || !meta.viventa_resumen) && (await estadoReserva(env, meta.calBookingUid)) === "cancelada") {
      await db.run("UPDATE leads SET metadata = json_set(COALESCE(metadata,'{}'), '$.estado', 'Cancelada (Cal.com)') WHERE id = ?", [lead.id]);
      continue;
    }

    const conv = lead.conversation_id ? await new ConversationsRepo(db).getById(lead.conversation_id) : null;
    const lastUser = conv
      ? ((await db.first<{ t: number | null }>(
          "SELECT MAX(created_at) AS t FROM messages WHERE conversation_id = ? AND role = 'user'",
          [conv.id],
        ))?.t ?? null)
      : null;
    const nombre = primerNombre(lead.name, conv?.display_name);
    const hora = horaEs(inicio, tz);
    // Cliente fuera de España: se le dice también su hora local.
    const local = meta.zonaCliente && meta.zonaCliente !== "Europe/Madrid" && meta.zonaEtiqueta
      ? `; ${new Intl.DateTimeFormat("es-ES", { timeZone: meta.zonaCliente, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(inicio))} en ${meta.zonaEtiqueta}`
      : "";

    // Resumen del lead para Maricela, ~1 h antes (entre 70 y 10 min).
    if (falta <= 70 * MIN && falta > 10 * MIN && (await claim(db, "leads", lead.id, "viventa_resumen", now))) {
      try {
        const ficha = await leadFicha(db, lead.conversation_id);
        const aviso = {
          heading: `📞 Videollamada a las ${hora} (hora de España)`,
          body: `Cliente: ${nombre || "(sin nombre)"}\nFecha: ${fechaEs(inicio, tz)}\n\n${ficha}`,
          url: `${await selfOrigin(env)}/admin`,
        };
        // El resumen es para Maricela (y Camila): van al equipo comercial; si no
        // hay equipo configurado, al dueño como antes.
        if (camilaConfigured(env)) await notifyCamila(env, aviso);
        else await messageOwner(env, aviso);
        out.resumenes++;
      } catch (e) {
        console.error(`[sistemaViventa] resumen ${lead.id}:`, e);
      }
    }

    if (!conv) continue;
    const ref: ConvRef = { id: conv.id, channel: conv.channel, channel_user_id: conv.channel_user_id, display_name: conv.display_name };

    // Recordatorio 24 h (confirmación): también para citas agendadas a última hora, siempre que hayan pasado ≥ 2 h desde que se agendó
    // (así el cliente no recibe dos avisos seguidos). Dice «hoy» o «mañana» según el día de España.
    if (falta <= 24 * H && falta > 2 * H && lead.created_at <= now - 2 * H && (await puedeEscribirAhora(db, ref, now)) && (await claim(db, "leads", lead.id, "viventa_r24", now))) {
      const text =
        `¡Hola${nombre ? ` ${nombre}` : ""}! 😊 Te recuerdo que ${fechaEs(inicio, tz) === fechaEs(now, tz) ? "hoy" : "mañana"} tienes tu videollamada con Maricela a las ${hora} (hora de España${local}). ` +
        `¿Sigue en pie, o prefieres reprogramarla?` +
        (meta.calMeetingUrl ? `\n\nEste es tu enlace para entrar: ${meta.calMeetingUrl}` : "");
      try {
        // La plantilla dice «a las {{2}} hora de España»: sin el día, la clienta creyó que la llamada era hoy (Lisandra, 27 oct 2026, era el 28).
        const diaTxt = fechaEs(inicio, tz) === fechaEs(now, tz) ? "de hoy" : `del ${fechaEs(inicio, tz).replace(",", "")}`;
        await enviarACliente(env, db, ref, text, { setting: TPL_RECORDATORIO, params: [nombre || "hola", `${hora} ${diaTxt}`] }, lastUser, now, [
          { title: "Confirmo", payload: "btn:Confirmo" },
          { title: "Reprogramar", payload: "btn:Reprogramar" },
        ]);
        out.r24++;
      } catch (e) {
        await falloRecordatorio(env, "24 h", nombre || ref.channel_user_id, hora, e);
      }
    }

    // Si después del recordatorio de 24 h el cliente pidió reprogramar o cancelar y la cita SIGUE activa (nadie la movió), no se le manda «en una hora te esperamos»:
    // se avisa al equipo una vez (20 nov 2026: a Álvaro le llegó el aviso después de tocar «Reprogramar»).
    const r24ms = Date.parse(meta.viventa_r24 ?? "");
    if (falta <= H && Number.isFinite(r24ms)) {
      const msgs = await db.all<{ c: string }>("SELECT content AS c FROM messages WHERE conversation_id = ? AND role = 'user' AND created_at > ? ORDER BY created_at DESC LIMIT 12", [conv.id, r24ms]);
      if (msgs.some((m) => RE_PIDIO_CAMBIO.test(m.c)) && (await claim(db, "leads", lead.id, "viventa_r1", now))) {
        await avisarEquipo(env, "📅 Pidió reprogramar o cancelar y la cita sigue activa", `${nombre || ref.channel_user_id} escribió que quiere reprogramar o cancelar su videollamada de las ${hora} (hora de España), pero en Cal.com sigue vigente. No se le mandó el recordatorio de 1 hora. Muévela o cancélala en Cal.com y el sistema ajusta los recordatorios.`);
        continue;
      }
    }

    // Recordatorio 1 h antes.
    if (falta <= H && lead.created_at <= inicio - H && (await claim(db, "leads", lead.id, "viventa_r1", now))) {
      const text =
        `¡Hola${nombre ? ` ${nombre}` : ""}! 😊 En una hora, a las ${hora} (hora de España${local}), es tu videollamada con Maricela. ¡Te esperamos!` +
        (meta.calMeetingUrl ? `\n\nEntra aquí: ${meta.calMeetingUrl}` : "");
      try {
        await enviarACliente(env, db, ref, text, { setting: TPL_RECORDATORIO, params: [nombre || "hola", hora] }, lastUser, now);
        out.r1++;
      } catch (e) {
        await falloRecordatorio(env, "1 h", nombre || ref.channel_user_id, hora, e);
      }
    }
  }
  return out;
}

async function falloRecordatorio(env: Env, cuando: string, quien: string, hora: string, e: unknown): Promise<void> {
  const motivo =
    (e as Error).message === "sin_plantilla"
      ? "WhatsApp ya cerró la ventana de 24 h y falta la plantilla aprobada de recordatorio"
      : String((e as Error).message ?? e);
  console.error(`[sistemaViventa] recordatorio ${cuando} a ${quien}: ${motivo}`);
  await messageOwner(env, {
    heading: `⚠️ Recordatorio de ${cuando} NO enviado`,
    body: `Cliente: ${quien}\nVideollamada a las ${hora} (hora de España)\nMotivo: ${motivo}.\nAvísale tú, por favor.`,
  }).catch(() => undefined);
  await avisarEquipo(env, `⚠️ Recordatorio de ${cuando} NO enviado`, `Cliente: ${quien} · videollamada a las ${hora} (hora de España). ${motivo}.`);
}

/** Corre los tres automatismos; cada uno es independiente. */
// ─── 4. Pedir el teléfono a quien escribió por Instagram ───────────────────────

/** Texto de Maricela (sin cambios) para pedir el número y la hora de la llamada. */
export const TEXTO_PEDIR_TELEFONO =
  "Hola 😊 Muchas gracias por escribirme y por tu interés en comprar vivienda en Colombia 🇨🇴🏡.\n\n" +
  "Quiero llamarte mañana para conocerte mejor, resolver tus dudas y orientarte sobre las opciones disponibles.\n\n" +
  "📞 Si aún no me has compartido tu número de teléfono, ¿me lo puedes enviar por aquí, por favor? " +
  "Y dime qué hora te viene bien mañana para dejar la llamada agendada 😊.";

const RE_TELEFONO = /\+?\d[\d\s().-]{6,}\d/;
const RE_PIDE_TEL = /(n[uú]mero|tel[eé]fono|whats\s?app)/i;
/** Espera mínima desde el último mensaje del cliente: no interrumpe una charla activa. */
const IDLE_MIN_TEL = 45 * MIN;
/** Instagram bloquea el texto libre pasadas 24 h; se corta antes con margen. */
const MAX_IDLE_TEL = 22 * H;
/** Tope por pasada (cada 15 min): enviar de a poco, no una ráfaga que parezca spam. */
const MAX_POR_PASADA_TEL = 5;

export async function runPedirTelefono(env: Env, now = Date.now()): Promise<{ sent: number }> {
  const horaMadrid = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hour12: false }).format(new Date(now)),
  );
  if (horaMadrid < 9 || horaMadrid >= 21) return { sent: 0 };

  const db = new Db(env.DB);
  const convs = await db.all<ConvRef>(
    `SELECT c.id, c.channel, c.channel_user_id, c.display_name
       FROM conversations c
      WHERE c.last_message_at > ?
        AND c.channel = 'zernio'
        AND (c.paused_until IS NULL OR c.paused_until < ?)
        AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_pidetel') IS NULL
        AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_guion24') IS NULL`,
    [now - 30 * H, now],
  );
  if (convs.length === 0) return { sent: 0 };

  const recientes = await db.all<{ conversation_id: string; role: string; content: string; created_at: number }>(
    "SELECT conversation_id, role, content, created_at FROM messages WHERE created_at > ? ORDER BY created_at ASC",
    [now - 30 * H],
  );
  const porConv = new Map<string, { lastUser: number | null; lastRole: string | null; lastAsst: string; owner: boolean; tel: boolean }>();
  for (const m of recientes) {
    const e = porConv.get(m.conversation_id) ?? { lastUser: null, lastRole: null, lastAsst: "", owner: false, tel: false };
    if (m.role === "user") {
      e.lastUser = m.created_at;
      if (RE_TELEFONO.test(m.content)) e.tel = true;
    }
    if (m.role === "owner") e.owner = true;
    if (m.role === "assistant") e.lastAsst = m.content;
    e.lastRole = m.role;
    porConv.set(m.conversation_id, e);
  }

  const candidatos = convs.filter((c) => {
    const e = porConv.get(c.id);
    if (!e || e.lastUser == null || e.owner || e.tel) return false;
    const idle = now - e.lastUser;
    if (idle < IDLE_MIN_TEL || idle > MAX_IDLE_TEL) return false;
    // Si lo último que dijo el bot fue pedir el número, ya está esperando respuesta.
    if (e.lastRole === "assistant" && RE_PIDE_TEL.test(e.lastAsst)) return false;
    return true;
  });
  if (candidatos.length === 0) return { sent: 0 };

  // ¿Ya dejó un teléfono en su ficha? (leads es chica; solo se lee si hay candidatos)
  const conTelefono = new Set<string>();
  const leads = await db.all<{ conversation_id: string; contact: string | null }>(
    "SELECT conversation_id, contact FROM leads WHERE created_at > ? AND contact IS NOT NULL AND contact != ''",
    [now - 7 * 24 * H],
  );
  for (const l of leads) {
    if (l.contact && !l.contact.includes("@") && RE_TELEFONO.test(l.contact)) conTelefono.add(l.conversation_id);
  }

  let sent = 0;
  for (const c of candidatos) {
    if (conTelefono.has(c.id)) continue;
    if (sent >= MAX_POR_PASADA_TEL) break;
    if (!(await claim(db, "conversations", c.id, "viventa_pidetel", now))) continue;
    try {
      await enviarACliente(env, db, c, TEXTO_PEDIR_TELEFONO, null, porConv.get(c.id)?.lastUser ?? null, now);
      sent++;
    } catch (e) {
      console.error(`[sistemaViventa] pedir teléfono ${c.id}:`, e);
    }
  }
  if (sent > 0) {
    await avisarEquipo(env, "📞 Pedí el teléfono por Instagram", `Le escribí a ${sent} cliente(s) de Instagram que no habían dado su número, para poder llamarles/escribirles por WhatsApp. Cuando respondan, el número queda en su ficha y en el Excel.`);
  }
  return { sent };
}

// ─── 5. Pedir los datos que faltan para registrar en Zoho ──────────────────────

const PIDE: Record<string, string> = {
  apellido: "tu apellido",
  correo: "tu correo electrónico",
  "teléfono": "tu número de WhatsApp con el indicativo del país",
  "ciudad donde quiere comprar": "la ciudad de Colombia donde te gustaría comprar",
  "ciudad donde vive": "el país y la ciudad donde vives",
};

export function textoPedirDatos(nombre: string, faltan: string[]): string {
  const items = faltan.map((f) => PIDE[f] ?? f);
  const lista = items.length > 1 ? `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}` : items[0];
  return (
    `Hola${nombre ? ` ${nombre}` : ""} 😊 Para dejar registrada tu solicitud con el equipo comercial de Maricela ` +
    `me falta confirmar ${lista}. ¿Me lo compartes por aquí, por favor?`
  );
}

const MAX_POR_PASADA_DATOS = 5;
/** Ventana de texto libre con margen: WhatsApp 24 h, Instagram 22 h. */
const VENTANA_DATOS: Record<string, number> = { ycloud: 23 * H, zernio: 22 * H };

export async function runPedirDatos(env: Env, now = Date.now()): Promise<{ sent: number }> {

  const db = new Db(env.DB);
  const { leadsPendientes, faltantes, enlaceRegistro } = await import("./resumenDia");
  const todos = (await leadsPendientes(db, now)).filter(({ conv }) => conv.channel === "ycloud" || conv.channel === "zernio");
  const marca = (meta: string | null, k: string): boolean => {
    try {
      return Boolean(JSON.parse(meta ?? "{}")[k]);
    } catch {
      return false;
    }
  };

  // Ya se les pidió y completaron lo que faltaba → aviso inmediato con el enlace listo.
  for (const { conv, lead } of todos) {
    if (!marca(conv.metadata, "viventa_pidedatos") || marca(conv.metadata, "viventa_completo")) continue;
    if (faltantes(lead).length > 0) continue;
    if (!(await claim(db, "conversations", conv.id, "viventa_completo", now))) continue;
    await avisarEquipo(env, "✅ Cliente completó sus datos", `${lead.nombre} ya respondió. Listo para registrar.\n\n${await enlaceRegistro(env, db, conv.id)}`);
  }

  const pend = todos.filter(({ conv }) => !marca(conv.metadata, "viventa_pidedatos"));
  if (pend.length === 0) return { sent: 0 };

  const ids = pend.map((p) => p.conv.id);
  const recientes = await db.all<{ conversation_id: string; role: string; created_at: number }>(
    `SELECT conversation_id, role, created_at FROM messages WHERE created_at > ? AND conversation_id IN (${ids.map(() => "?").join(",")}) ORDER BY created_at ASC`,
    [now - 30 * H, ...ids],
  );
  const ult = new Map<string, { user: number | null; owner: boolean }>();
  for (const m of recientes) {
    const e = ult.get(m.conversation_id) ?? { user: null, owner: false };
    if (m.role === "user") e.user = m.created_at;
    if (m.role === "owner") e.owner = true;
    ult.set(m.conversation_id, e);
  }

  let sent = 0;
  for (const { conv, lead } of pend) {
    if (sent >= MAX_POR_PASADA_DATOS) break;
    const u = ult.get(conv.id);
    if (!u || u.user == null || u.owner) continue;
    const idle = now - u.user;
    if (idle < 45 * MIN || idle > VENTANA_DATOS[conv.channel]) continue;
    let falta = faltantes(lead);
    let yaPidioTel = false;
    try {
      yaPidioTel = Boolean(JSON.parse(conv.metadata ?? "{}").viventa_pidetel);
    } catch { /* metadata rota */ }
    if (yaPidioTel) falta = falta.filter((f) => f !== "teléfono");
    if (falta.length === 0) continue;
    if (!(await puedeEscribirAhora(db, conv, now))) continue;
    if (!(await claim(db, "conversations", conv.id, "viventa_pidedatos", now))) continue;
    try {
      await enviarACliente(env, db, conv, textoPedirDatos(primerNombre(lead.nombre, conv.display_name), falta), null, u.user, now);
      sent++;
    } catch (e) {
      console.error(`[sistemaViventa] pedir datos ${conv.id}:`, e);
    }
  }
  if (sent > 0) {
    await avisarEquipo(env, "📝 Pedí datos que faltaban", `Le escribí a ${sent} cliente(s) para completar lo que exige el formulario de Zoho. Cuando respondan, el aviso con el enlace listo les llega a Camila y Maricela.`);
  }
  return { sent };
}

// ─── 6. Avisar al equipo de las llamadas que el bot agenda ─────────────────────

export async function runAvisoLlamadas(env: Env, now = Date.now()): Promise<{ sent: number }> {
  const db = new Db(env.DB);
  const rows = await db.all<{ id: string; conversation_id: string | null; name: string | null; metadata: string | null }>(
    "SELECT id, conversation_id, name, metadata FROM leads WHERE intent LIKE 'Cita ·%' AND updated_at > ? AND json_extract(COALESCE(metadata, '{}'), '$.viventa_avisada') IS NULL",
    [now - 2 * 24 * H],
  );
  const { formatoLlamada, origenCliente } = await import("./resumenDia").then(async (m) => ({
    formatoLlamada: m.formatoLlamada,
    origenCliente: (await import("../lib/camila")).origenCliente,
  }));
  let sent = 0;
  for (const r of rows) {
    let m: { calStart?: string; estado?: string } = {};
    try {
      m = JSON.parse(r.metadata ?? "{}");
    } catch { /* metadata rota */ }
    const t = m.calStart ? Date.parse(m.calStart) : NaN;
    if (m.estado !== "Reservada (Cal.com)" || !Number.isFinite(t) || t <= now) continue;
    if (!(await claim(db, "leads", r.id, "viventa_avisada", now))) continue;
    const origen = await origenCliente(db, r.conversation_id);
    await avisarEquipo(
      env,
      "📞 Llamada agendada",
      `${origen ? `${origen}\n` : ""}${r.name ?? "Cliente"}: ${formatoLlamada(t)} (hora de España). Ya está en el Google Calendar de Maricela.\n\n${await leadFicha(db, r.conversation_id)}`,
    );
    sent++;
  }
  return { sent };
}

// ─── 5. Oferta de videollamada a clientes calificados que aún no tienen llamada ──

const MAX_POR_PASADA_OFERTA = 5;

/**
 * Escribe UNA vez a los clientes calificados de una lista aprobada (setting
 * `viventa_oferta_lista`, ids de conversación separados por coma) para ofrecerles
 * la videollamada con botones de día. Apagado por defecto: solo corre con
 * `viventa_oferta_llamada = activo` Y `viventa_llamada_modo = activo`. Solo a quien
 * escribió hace menos de 22 h (ventana libre), de 9 a 21 h locales del cliente, sin llamada
 * ya agendada y sin que una persona del equipo esté hablando con él.
 */
export async function runOfertaLlamada(env: Env, now = Date.now()): Promise<{ sent: number }> {
  const db = new Db(env.DB);
  const settings = new SettingsRepo(db);
  if (((await settings.get("viventa_oferta_llamada")) ?? "").trim().toLowerCase() !== "activo") return { sent: 0 };
  if (((await settings.get("viventa_llamada_modo")) ?? "").trim().toLowerCase() !== "activo") return { sent: 0 };
  const ids = ((await settings.get("viventa_oferta_lista")) ?? "").split(/[,;\s]+/).filter(Boolean).filter((x) => !esNumeroColombiano(x.replace(/^\w+:/, "")));
  if (ids.length === 0) return { sent: 0 };

  const marcas = ids.map(() => "?").join(",");
  const convs = await db.all<ConvRef & { taken_by: string | null; metadata: string | null }>(
    `SELECT id, channel, channel_user_id, display_name, taken_by, metadata FROM conversations
      WHERE id IN (${marcas}) AND channel IN ('ycloud', 'zernio')`,
    ids,
  );
  const pendientes = convs.filter((c) => {
    if (c.taken_by) return false;
    try {
      return !(c.metadata && JSON.parse(c.metadata).viventa_oferta);
    } catch {
      return true;
    }
  });
  if (pendientes.length === 0) return { sent: 0 };

  const { diasParaOferta, botonDia } = await import("../../member/llamada.local");
  const dias = await diasParaOferta(env, now);
  if (dias.length === 0) return { sent: 0 };
  const botones = dias.slice(0, 3).map((d) => {
    const t = botonDia(d.opciones[0].startTime);
    return { title: t, payload: `btn:${t}` };
  });
  const yaTienen = await llamadasAgendadasDe(db, now);

  let sent = 0;
  for (const c of pendientes) {
    if (sent >= MAX_POR_PASADA_OFERTA) break;
    if (yaTienen.has(c.id)) continue;
    const ult = await db.first<{ t: number | null; owner: number }>(
      `SELECT MAX(CASE WHEN role = 'user' THEN created_at END) AS t,
              MAX(CASE WHEN role = 'owner' AND created_at > ? THEN 1 ELSE 0 END) AS owner
         FROM messages WHERE conversation_id = ? AND created_at > ?`,
      [now - 30 * H, c.id, now - 30 * H],
    );
    if (ult?.owner) continue;
    const ventanaAbierta = !!ult?.t && now - ult.t < 22 * H;
    // WhatsApp fuera de ventana: solo con la plantilla aprobada (setting viventa_tpl_oferta).
    const porPlantilla = !ventanaAbierta && c.channel === "ycloud" && !!((await settings.get(TPL_OFERTA)) ?? "").trim();
    if (!ventanaAbierta && !porPlantilla) continue;
    if (!(await puedeEscribirAhora(db, c, now))) continue;
    if (!(await claim(db, "conversations", c.id, "viventa_oferta", now))) continue;
    const leadName = (await db.first<{ name: string | null }>("SELECT name FROM leads WHERE conversation_id = ? AND name IS NOT NULL AND intent NOT LIKE 'Cita ·%' ORDER BY created_at DESC LIMIT 1", [c.id]))?.name;
    const nombre = primerNombre(leadName, c.display_name);
    const { listaDeDias } = await import("../../member/llamada.local");
    const sinBotones = await botonesApagados(env);
    // Sin botones los días van dentro de la frase (si no, el mensaje no diría qué días hay).
    const text =
      `¡Hola${nombre ? ` ${nombre}` : ""}! 😊 Maricela puede llamarte en una videollamada para orientarte con tu caso. ` +
      (sinBotones ? `Tengo espacio ${listaDeDias(dias.slice(0, 3).map((d) => d.opciones[0].startTime))}. ¿Qué día te queda mejor? (hora de España)` : `¿Qué día te queda mejor? (hora de España)`);
    try {
      // La conversación quedó pausada al pasar al equipo: se reactiva para que el bot atienda la respuesta.
      await db.run("UPDATE conversations SET paused_until = NULL WHERE id = ?", [c.id]);
      if (porPlantilla) {
        await enviarACliente(
          env, db, c,
          `¡Hola${nombre ? ` ${nombre}` : ""}! 😊 Maricela puede llamarte en una videollamada de 30 minutos para orientarte con tu caso. ¿Te gustaría agendarla? Responde SÍ y te muestro los horarios.`,
          { setting: TPL_OFERTA, params: [nombre || "hola"] }, null, now,
        );
      } else {
        await enviarACliente(env, db, c, text, null, ult!.t, now, botones);
      }
      sent++;
    } catch (e) {
      console.error(`[sistemaViventa] oferta llamada ${c.id}:`, e);
    }
  }
  if (sent > 0) {
    await avisarEquipo(env, "📞 Ofrecí la videollamada", `Le escribí a ${sent} cliente(s) calificado(s) ofreciéndoles agendar su videollamada con Maricela (botones de día). Las que se agenden aparecerán en el calendario.`);
  }
  return { sent };
}

async function llamadasAgendadasDe(db: Db, now: number): Promise<Set<string>> {
  const { llamadasAgendadas } = await import("./resumenDia");
  return new Set((await llamadasAgendadas(db, now)).keys());
}

// ─── 6. Confirmación de la videollamada: red de seguridad ─────────────────────

/**
 * Si un cliente agendó su videollamada y el bot NO le mandó la confirmación (el
 * Blindaje la silenció, el modelo cerró sin texto, un error…), se la manda aquí,
 * con el día, la hora y el enlace. Corre en cada cron de 5 min. Una sola vez por
 * cita (marca `viventa_confirmada` en la cita); no actúa hasta 2 min después de
 * reservar para no pisar la respuesta normal del bot.
 */
export async function runConfirmacionesCitas(env: Env, now = Date.now()): Promise<{ sent: number }> {
  const db = new Db(env.DB);
  const rows = await db.all<{ id: string; conversation_id: string | null; created_at: number; metadata: string | null }>(
    `SELECT id, conversation_id, created_at, metadata FROM leads
      WHERE intent LIKE 'Cita · Videollamada%' AND created_at > ? AND created_at < ?
        AND json_extract(COALESCE(metadata, '{}'), '$.estado') = 'Reservada (Cal.com)'
        AND json_extract(COALESCE(metadata, '{}'), '$.viventa_confirmada') IS NULL`,
    [now - 12 * H, now - 2 * MIN],
  );
  let sent = 0;
  const { textoConfirmacion } = await import("../lib/confirmacionLlamada");
  for (const r of rows) {
    if (!r.conversation_id) continue;
    let m: Record<string, string> = {};
    try {
      m = r.metadata ? JSON.parse(r.metadata) : {};
    } catch {
      continue;
    }
    if (!m.calMeetingUrl || !m.calStart) continue;
    if (!(await claim(db, "leads", r.id, "viventa_confirmada", now))) continue;
    // ¿Ya le llegó la confirmación (o el enlace) después de reservar?
    const ya = await db.first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND role = 'assistant' AND created_at > ? AND (content LIKE ? OR content LIKE '%agendada%')",
      [r.conversation_id, r.created_at - 60_000, `%${m.calMeetingUrl}%`],
    );
    if ((ya?.n ?? 0) > 0) continue;
    const conv = await new ConversationsRepo(db).getById(r.conversation_id);
    if (!conv) continue;
    const lastUser = (await db.first<{ t: number | null }>(
      "SELECT MAX(created_at) AS t FROM messages WHERE conversation_id = ? AND role = 'user'",
      [conv.id],
    ))?.t ?? null;
    const local = m.zonaCliente && m.zonaCliente !== "Europe/Madrid" && m.zonaEtiqueta
      ? `${new Intl.DateTimeFormat("es-ES", { timeZone: m.zonaCliente, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(m.calStart))} en ${m.zonaEtiqueta}`
      : undefined;
    const ref: ConvRef = { id: conv.id, channel: conv.channel, channel_user_id: conv.channel_user_id, display_name: conv.display_name };
    try {
      await enviarACliente(env, db, ref, textoConfirmacion({ startTime: m.calStart, enlace: m.calMeetingUrl, horaLocal: local }), null, lastUser, now);
      sent++;
    } catch (e) {
      console.error(`[sistemaViventa] confirmación cita ${r.id}:`, e);
      await avisarEquipo(env, "⚠️ No pude confirmarle la videollamada a un cliente", `${conv.display_name || conv.channel_user_id} agendó su llamada pero no se le pudo enviar la confirmación (¿pasó la ventana de 24 h de WhatsApp?). Escríbele con el enlace: ${m.calMeetingUrl}`);
    }
  }
  if (sent > 0) {
    await avisarEquipo(env, "✅ Confirmación enviada", `Le mandé la confirmación de la videollamada a ${sent} cliente(s) que ya habían agendado y no la habían recibido.`);
  }
  return { sent };
}

// ─── Oferta de videollamada sin elegir día (pedido de Maricela, 20 oct 2026) ─────

const RE_OFERTA_DIAS = /Qué día te queda mejor/i;

/**
 * Clientes a los que el bot les ofreció la videollamada con los botones de día y no eligieron ninguno. Pasadas 4 h (y antes de que se
 * cierre la ventana de 24 h) se les escribe una vez: si prefieren que Maricela los llame, o qué les impide agendar. No se escribe a
 * quien ya tiene cita ni a quien tiene a una persona del equipo atendiéndolo.
 */
export async function runSeguimientoOferta(env: Env, now = Date.now()): Promise<{ sent: number }> {
  const db = new Db(env.DB);
  const convs = await db.all<ConvRef>(
    `SELECT c.id, c.channel, c.channel_user_id, c.display_name
       FROM conversations c
      WHERE c.last_message_at > ?
        AND c.channel IN ('ycloud', 'zernio')
        AND (c.paused_until IS NULL OR c.paused_until < ?)
        AND json_extract(COALESCE(c.metadata, '{}'), '$.viventa_oferta_seg') IS NULL`,
    [now - 30 * H, now],
  );
  if (convs.length === 0) return { sent: 0 };

  const recientes = await db.all<{ conversation_id: string; role: string; content: string; created_at: number }>(
    "SELECT conversation_id, role, content, created_at FROM messages WHERE created_at > ? ORDER BY created_at ASC",
    [now - 30 * H],
  );
  const porConv = new Map<string, { lastUser: number | null; lastRole: string | null; lastAsst: string; lastAsstAt: number; owner: boolean }>();
  for (const m of recientes) {
    const e = porConv.get(m.conversation_id) ?? { lastUser: null, lastRole: null, lastAsst: "", lastAsstAt: 0, owner: false };
    if (m.role === "user") e.lastUser = m.created_at;
    if (m.role === "owner") e.owner = true;
    if (m.role === "assistant") {
      e.lastAsst = m.content;
      e.lastAsstAt = m.created_at;
    }
    e.lastRole = m.role;
    porConv.set(m.conversation_id, e);
  }
  const candidatos = convs.filter((c) => {
    const e = porConv.get(c.id);
    if (!e || e.lastUser == null || e.owner || e.lastRole !== "assistant" || !RE_OFERTA_DIAS.test(e.lastAsst)) return false;
    return now - e.lastAsstAt >= 4 * H && now - e.lastUser < 23 * H;
  });
  if (candidatos.length === 0) return { sent: 0 };

  const conCita = new Set(
    (
      await db.all<{ conversation_id: string }>("SELECT DISTINCT conversation_id FROM leads WHERE intent LIKE 'Cita ·%' AND created_at > ?", [now - 30 * H])
    ).map((r) => r.conversation_id),
  );
  let sent = 0;
  for (const c of candidatos) {
    if (conCita.has(c.id)) continue;
    if (!(await puedeEscribirAhora(db, c, now))) continue;
    if (!(await claim(db, "conversations", c.id, "viventa_oferta_seg", now))) continue;
    const nombre = primerNombre(c.display_name);
    const text =
      `Hola${nombre ? ` ${nombre}` : ""} 😊 Vi que no alcanzaste a elegir un día para la videollamada. ` +
      `¿Prefieres que Maricela te llame directamente, o hay algo que no te deja agendarla? Cuéntame y lo resolvemos.`;
    try {
      await enviarACliente(env, db, c, text, null, porConv.get(c.id)?.lastUser ?? null, now);
      sent++;
    } catch (e) {
      console.error(`[sistemaViventa] seguimiento oferta ${c.id}:`, e);
    }
  }
  return { sent };
}

export async function runSistemaViventa(env: Env, now = Date.now()): Promise<void> {
  await runGuionSeguimiento(env, now).catch((e) => console.error("[sistemaViventa] guion:", e));
  await runSeguimientoProyectos(env, now).catch((e) => console.error("[sistemaViventa] proyectos:", e));
  await runRecordatoriosLlamada(env, now).catch((e) => console.error("[sistemaViventa] llamada:", e));
  // Apagado el 13 oct 2026: el guion nuevo ya pide el teléfono en el mensaje 2 (Instagram); este envío le
  // hablaba de "llamarte mañana" a quien aún no había autorizado sus datos y dejaba la conversación a medias.
  // await runPedirTelefono(env, now).catch((e) => console.error("[sistemaViventa] teléfono:", e));
  await runPedirDatos(env, now).catch((e) => console.error("[sistemaViventa] datos:", e));
  await runAvisoLlamadas(env, now).catch((e) => console.error("[sistemaViventa] aviso llamadas:", e));
  await runOfertaLlamada(env, now).catch((e) => console.error("[sistemaViventa] oferta llamada:", e));
  await runSeguimientoOferta(env, now).catch((e) => console.error("[sistemaViventa] seguimiento oferta:", e));
  // Envío masivo de reactivación a «Revisar en el futuro» (apagado salvo viventa_reactivacion_masiva = activo).
  const { runReactivacionMasiva } = await import("../../member/crm-reactivacion.local");
  await runReactivacionMasiva(env, now).catch((e) => console.error("[sistemaViventa] reactivación masiva:", e));
  const { runSegurosMasivo, runRespuestasSeguros } = await import("../../member/crm-seguros.local");
  await runSegurosMasivo(env, now).catch((e) => console.error("[sistemaViventa] seguros masivo:", e));
  await runRespuestasSeguros(env, now).catch((e) => console.error("[sistemaViventa] respuestas seguros:", e));
  const { runNavidadMasivo } = await import("../../member/crm-navidad.local");
  await runNavidadMasivo(env, now).catch((e) => console.error("[sistemaViventa] navidad masivo:", e));
  const { runAvisoRespuestasReactivacion } = await import("../../member/crm-reactivacion.local");
  await runAvisoRespuestasReactivacion(env, now).catch((e) => console.error("[sistemaViventa] aviso de respuestas a la reactivación:", e));
  const { runCotizaciones } = await import("./cotizaciones");
  await runCotizaciones(env).catch((e) => console.error("[sistemaViventa] cotizaciones:", e));
  const { runPuenteRecordatorio } = await import("../../member/puente-whatsapp.local");
  await runPuenteRecordatorio(env, now).catch((e) => console.error("[sistemaViventa] puente WhatsApp:", e));
  const { runGuardianInstrucciones } = await import("./guardianInstrucciones");
  await runGuardianInstrucciones(env, now).catch((e) => console.error("[sistemaViventa] guardián de instrucciones:", e));
  const { runSubidaZoho } = await import("../../member/crm-zohosubida.local");
  await runSubidaZoho(env, now).catch((e) => console.error("[sistemaViventa] subida a Zoho:", e));
  const { runSincronizarEstadosZoho } = await import("../../member/crm-zohosubida.local");
  await runSincronizarEstadosZoho(env, now).catch((e) => console.error("[sistemaViventa] estados de Zoho:", e));
  // La viabilidad pendiente corre aparte, cada 5 min (src/index.ts).
  const { runVigilanteZoho } = await import("../../member/crm-zohovigilante.local");
  await runVigilanteZoho(env, now).catch((e) => console.error("[sistemaViventa] vigilante de Zoho:", e));
  const { runVigilanteMisCandidatos } = await import("../../member/crm-zohovigilante.local");
  await runVigilanteMisCandidatos(env, now).catch((e) => console.error("[sistemaViventa] vigilante de mis candidatos:", e));
  const { prepararBorradoresPendientes } = await import("../../member/crm-seguimientos.local");
  await prepararBorradoresPendientes(env, now).catch((e) => console.error("[sistemaViventa] mensajes de seguimiento:", e));
  const { runRetomarMasivo } = await import("../../member/crm-retomar.local");
  await runRetomarMasivo(env, now).catch((e) => console.error("[sistemaViventa] retomar masivo:", e));
  const { runAnalisisSemanal } = await import("../../member/crm-ia.local");
  await runAnalisisSemanal(env, now).catch((e) => console.error("[sistemaViventa] análisis semanal:", e));
  const { runResumenDia, runExcelListos } = await import("./resumenDia");
  await runResumenDia(env, now).catch((e) => console.error("[sistemaViventa] resumen:", e));
  await runExcelListos(env, now).catch((e) => console.error("[sistemaViventa] excel:", e));
}
