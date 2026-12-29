import type { Env } from "../env";
import { Db } from "../db/client";
import { SettingsRepo } from "../db/settings";
import { businessTimeZone, DEFAULT_TZ } from "../time/resolveDate";

// Cliente de Cal.com API v2 para los nichos de cita. Dos capacidades:
//  - getAvailableSlots: horarios reales libres de un event type en un día.
//  - createBooking: reserva una cita en el calendario del dueño.
// Cada endpoint fija su cal-api-version (Cal.com versiona por endpoint).
// Docs: https://cal.com/docs/api-reference/v2

const CALCOM_API = "https://api.cal.com/v2";
const SLOTS_VERSION = "2024-09-04";
const BOOKINGS_VERSION = "2026-02-25";

export { DEFAULT_TZ };

/** ¿El dueño ya conectó Cal.com? (API key + al menos un event type). */
export function calcomConfigured(env: Env): boolean {
  return Boolean(env.CALCOM_API_KEY && (env.CALCOM_EVENT_TYPE_ID || env.CALCOM_EVENT_TYPES));
}

export function calcomTimeZone(env: Env): string {
  return businessTimeZone(env);
}

/**
 * Resuelve el eventTypeId para un servicio. Si hay un mapa CALCOM_EVENT_TYPES,
 * busca por coincidencia de palabra (case-insensitive); si no, usa el default.
 */
export function resolveEventTypeId(env: Env, servicio?: string): number | null {
  const map = parseEventTypes(env.CALCOM_EVENT_TYPES);
  if (map && servicio) {
    const s = servicio.toLowerCase();
    for (const [key, id] of Object.entries(map)) {
      if (s.includes(key.toLowerCase())) return id;
    }
  }
  if (map) {
    const first = Object.values(map)[0];
    if (typeof first === "number") return first;
  }
  const def = Number(env.CALCOM_EVENT_TYPE_ID);
  return Number.isFinite(def) && def > 0 ? def : null;
}

function parseEventTypes(raw?: string): Record<string, number> | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

interface Slot {
  start: string;
}

/**
 * Horarios libres de un event type para una fecha (YYYY-MM-DD, en la zona dada).
 * Devuelve los ISO `start` de los slots disponibles ese día.
 */
/**
 * Días en los que NO se ofrece ni se reserva ninguna cita nueva (ajuste `viventa_dias_bloqueados`, fechas
 * YYYY-MM-DD separadas por coma, en la zona de la agenda). Las citas que ya existían no se tocan.
 * Si no hay base de datos o el ajuste está vacío, no se bloquea nada.
 */
export async function diasBloqueados(env: Env): Promise<Set<string>> {
  try {
    if (!env.DB) return new Set();
    const raw = await new SettingsRepo(new Db(env.DB)).get("viventa_dias_bloqueados");
    return new Set((raw ?? "").split(/[,;\s]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)));
  } catch {
    return new Set();
  }
}

export async function getAvailableSlots(
  env: Env,
  eventTypeId: number,
  date: string,
  timeZone: string,
): Promise<{ ok: true; slots: string[] } | { ok: false; reason: string }> {
  if (!env.CALCOM_API_KEY) return { ok: false, reason: "not_configured" };
  if ((await diasBloqueados(env)).has(date)) return { ok: true, slots: [] };
  // Ventana [date, date+1día) para traer solo ese día.
  const end = nextDay(date);
  const url = `${CALCOM_API}/slots?eventTypeId=${eventTypeId}&start=${date}&end=${end}&timeZone=${encodeURIComponent(timeZone)}`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, "cal-api-version": SLOTS_VERSION },
    });
    if (!res.ok) {
      // El motivo real viene en el CUERPO (un 401 de /bookings con /slots en
      // 200 solo se entendió leyéndolo). Nunca trae la llave — va en cabecera.
      console.error(`[calcom] slots http_${res.status} · eventType=${eventTypeId} date=${date} · ${(await res.text().catch(() => "")).slice(0, 300)}`);
      return { ok: false, reason: `http_${res.status}` };
    }
    const body = (await res.json()) as { data?: Record<string, Slot[]> };
    const byDate = body.data ?? {};
    const slots = (byDate[date] ?? [])
      .map((s) => s?.start)
      .filter((s): s is string => typeof s === "string");
    return { ok: true, slots };
  } catch (e: any) {
    return { ok: false, reason: `transient:${String(e?.message ?? e)}` };
  }
}

/**
 * Horarios libres de varios días de una sola vez: { "YYYY-MM-DD": [ISO start, ...] }.
 * La fecha final cuenta como incluida (así responde Cal.com).
 */
export async function getAvailableSlotsRange(
  env: Env,
  eventTypeId: number,
  startDate: string,
  endDate: string,
  timeZone: string,
): Promise<{ ok: true; byDate: Record<string, string[]> } | { ok: false; reason: string }> {
  if (!env.CALCOM_API_KEY) return { ok: false, reason: "not_configured" };
  const url = `${CALCOM_API}/slots?eventTypeId=${eventTypeId}&start=${startDate}&end=${endDate}&timeZone=${encodeURIComponent(timeZone)}`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, "cal-api-version": SLOTS_VERSION },
    });
    if (!res.ok) {
      console.error(`[calcom] slots-range http_${res.status} · eventType=${eventTypeId} · ${(await res.text().catch(() => "")).slice(0, 300)}`);
      return { ok: false, reason: `http_${res.status}` };
    }
    const body = (await res.json()) as { data?: Record<string, Slot[]> };
    const byDate: Record<string, string[]> = {};
    for (const [date, list] of Object.entries(body.data ?? {})) {
      byDate[date] = (list ?? []).map((s) => s?.start).filter((s): s is string => typeof s === "string");
    }
    for (const d of await diasBloqueados(env)) delete byDate[d];
    return { ok: true, byDate };
  } catch (e: any) {
    return { ok: false, reason: `transient:${String(e?.message ?? e)}` };
  }
}

/**
 * Inicios (ISO) de las reservas futuras REALES del calendario. Solo el inicio:
 * la imagen de disponibilidad nunca necesita nombres ni datos de nadie.
 */
export async function getUpcomingBookingStarts(
  env: Env,
  eventTypeId?: number,
): Promise<{ ok: true; starts: string[] } | { ok: false; reason: string }> {
  if (!env.CALCOM_API_KEY) return { ok: false, reason: "not_configured" };
  const qs = `status=upcoming&take=100${eventTypeId ? `&eventTypeIds=${eventTypeId}` : ""}`;
  try {
    const res = await fetch(`${CALCOM_API}/bookings?${qs}`, {
      headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, "cal-api-version": BOOKINGS_VERSION },
    });
    if (!res.ok) {
      console.error(`[calcom] bookings-list http_${res.status} · ${(await res.text().catch(() => "")).slice(0, 300)}`);
      return { ok: false, reason: `http_${res.status}` };
    }
    const body = (await res.json()) as { data?: { start?: string; status?: string }[] };
    const starts = (body.data ?? [])
      .filter((b) => typeof b?.start === "string" && b.status !== "cancelled" && b.status !== "rejected")
      .map((b) => b.start as string);
    return { ok: true, starts };
  } catch (e: any) {
    return { ok: false, reason: `transient:${String(e?.message ?? e)}` };
  }
}

export async function createBooking(
  env: Env,
  args: {
    eventTypeId: number;
    start: string; // ISO
    name: string;
    email: string;
    timeZone: string;
    phone?: string;
    notes?: string;
  },
): Promise<
  | { ok: true; bookingId: number | string; uid?: string; status?: string; start?: string; meetingUrl?: string }
  | { ok: false; reason: string }
> {
  if (!env.CALCOM_API_KEY) return { ok: false, reason: "not_configured" };
  if ((await diasBloqueados(env)).has(args.start.slice(0, 10))) {
    console.warn(`[calcom] booking bloqueado: ${args.start.slice(0, 10)} está en viventa_dias_bloqueados`);
    return { ok: false, reason: "dia_bloqueado" };
  }
  try {
    const res = await fetch(`${CALCOM_API}/bookings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CALCOM_API_KEY}`,
        "cal-api-version": BOOKINGS_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        start: args.start,
        eventTypeId: args.eventTypeId,
        attendee: {
          name: args.name,
          email: args.email,
          timeZone: args.timeZone,
          ...(args.phone ? { phoneNumber: args.phone } : {}),
        },
        ...(args.notes ? { bookingFieldsResponses: { notes: args.notes } } : {}),
      }),
    });
    if (!res.ok) {
      console.error(`[calcom] booking http_${res.status} · eventType=${args.eventTypeId} start=${args.start} · ${(await res.text().catch(() => "")).slice(0, 300)}`);
      return { ok: false, reason: `http_${res.status}` };
    }
    const body = (await res.json()) as {
      data?: { id: number | string; uid?: string; status?: string; start?: string; meetingUrl?: string; location?: string };
    };
    const d = body.data;
    if (!d?.id) return { ok: false, reason: "no_booking_id" };
    // Enlace para entrar a la llamada: el que devuelve Cal.com (Google Meet o
    // Cal Video). Solo si la reserva es de Cal Video se arma con el uid; con
    // otra ubicación, un enlace armado sería falso.
    const esUrl = (v?: string) => (typeof v === "string" && /^https?:\/\//.test(v) ? v : undefined);
    const meetingUrl = esUrl(d.meetingUrl) ?? esUrl(d.location) ?? (d.uid && /cal-?video/i.test(d.location ?? "") ? `https://app.cal.com/video/${d.uid}` : undefined);
    return { ok: true, bookingId: d.id, uid: d.uid, status: d.status, start: d.start, meetingUrl };
  } catch (e: any) {
    return { ok: false, reason: `transient:${String(e?.message ?? e)}` };
  }
}

/**
 * Cancela una reserva. Cal.com cancela por `uid` (no por el id numérico) — por
 * eso createBooking lo devuelve y agendarCita lo persiste en el lead
 * (metadata.calBookingUid): sin uid, una cita creada hoy no se puede cancelar mañana.
 * Siempre va un motivo: hay calendarios que lo exigen y sin él responden 400.
 */
/**
 * Estado real de una reserva en Cal.com. «cancelada» = cancelada, rechazada o ya no existe (404): no se debe avisar al cliente de esa cita.
 * Ante cualquier duda (sin clave, error de red, respuesta rara) devuelve «desconocida» y el recordatorio sale como siempre.
 */
export async function estadoReserva(env: Env, uid: string): Promise<"activa" | "cancelada" | "desconocida"> {
  if (!env.CALCOM_API_KEY || !uid) return "desconocida";
  try {
    const res = await fetch(`${CALCOM_API}/bookings/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, "cal-api-version": BOOKINGS_VERSION },
    });
    if (res.status === 404) return "cancelada";
    if (!res.ok) return "desconocida";
    const body = (await res.json()) as { data?: { status?: string } };
    const st = String(body.data?.status ?? "").toLowerCase();
    if (st === "cancelled" || st === "canceled" || st === "rejected") return "cancelada";
    return st ? "activa" : "desconocida";
  } catch {
    return "desconocida";
  }
}

export interface ReservaCal {
  uid: string;
  /** accepted, cancelled, rejected, pending… (en minúsculas). */
  status: string;
  /** Inicio ISO (UTC). */
  start: string;
  meetingUrl?: string;
  /** Si es el resultado de reprogramar otra reserva: la anterior. */
  rescheduledFromUid?: string;
  /** Si esta reserva se reprogramó: la nueva. */
  rescheduledToUid?: string;
  /** Correos de los asistentes (en minúsculas; solo para emparejar, nunca se muestran). */
  emails: string[];
}

const aReserva = (b: Record<string, unknown>): ReservaCal => ({
  uid: String(b["uid"] ?? ""),
  status: String(b["status"] ?? "").toLowerCase(),
  start: String(b["start"] ?? ""),
  meetingUrl: typeof b["meetingUrl"] === "string" ? (b["meetingUrl"] as string) : undefined,
  rescheduledFromUid: typeof b["rescheduledFromUid"] === "string" ? (b["rescheduledFromUid"] as string) : undefined,
  rescheduledToUid: typeof b["rescheduledToUid"] === "string" ? (b["rescheduledToUid"] as string) : undefined,
  emails: (Array.isArray(b["attendees"]) ? (b["attendees"] as Array<Record<string, unknown>>) : []).map((a) => String(a?.["email"] ?? "").toLowerCase()).filter(Boolean),
});

/** Datos de UNA reserva de Cal.com (para saber si se canceló o se reprogramó). `claves` = nombres de campos que trae (diagnóstico). */
export async function detalleReserva(env: Env, uid: string): Promise<{ ok: true; reserva: ReservaCal; claves: string[] } | { ok: false; reason: string }> {
  if (!env.CALCOM_API_KEY || !uid) return { ok: false, reason: "not_configured" };
  try {
    const res = await fetch(`${CALCOM_API}/bookings/${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, "cal-api-version": BOOKINGS_VERSION } });
    if (res.status === 404) return { ok: false, reason: "not_found" };
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const b = ((await res.json()) as { data?: Record<string, unknown> }).data ?? {};
    return { ok: true, reserva: aReserva(b), claves: Object.keys(b) };
  } catch (e: any) {
    return { ok: false, reason: `transient:${String(e?.message ?? e)}` };
  }
}

/** Reservas próximas (vigentes) de Cal.com. */
export async function reservasProximas(env: Env, take = 100): Promise<{ ok: true; reservas: ReservaCal[] } | { ok: false; reason: string }> {
  if (!env.CALCOM_API_KEY) return { ok: false, reason: "not_configured" };
  try {
    const res = await fetch(`${CALCOM_API}/bookings?status=upcoming&take=${take}`, { headers: { Authorization: `Bearer ${env.CALCOM_API_KEY}`, "cal-api-version": BOOKINGS_VERSION } });
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    const lista = ((await res.json()) as { data?: Record<string, unknown>[] }).data ?? [];
    return { ok: true, reservas: lista.map(aReserva) };
  } catch (e: any) {
    return { ok: false, reason: `transient:${String(e?.message ?? e)}` };
  }
}

export async function cancelBooking(
  env: Env,
  uid: string,
  reason?: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!env.CALCOM_API_KEY) return { ok: false, reason: "not_configured" };
  try {
    const res = await fetch(`${CALCOM_API}/bookings/${encodeURIComponent(uid)}/cancel`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CALCOM_API_KEY}`,
        "cal-api-version": BOOKINGS_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ cancellationReason: reason?.trim() || "Cancelada por el cliente desde el chat" }),
    });
    if (!res.ok) {
      console.error(`[calcom] cancel http_${res.status} · uid=${uid} · ${(await res.text().catch(() => "")).slice(0, 300)}`);
      return { ok: false, reason: `http_${res.status}` };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, reason: `transient:${String(e?.message ?? e)}` };
  }
}

/** YYYY-MM-DD del día siguiente (para la ventana de slots). */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
