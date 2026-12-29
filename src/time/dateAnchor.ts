import type { Env } from "../env";
import { isValidTimezone } from "../businessContext";
import { Db } from "../db/client";
import { SettingsRepo, SETTING_KEYS } from "../db/settings";
import { addDays, businessTimeZone, todayInTz, weekdayName } from "./resolveDate";

/** Los próximos 14 días con su día de la semana: el modelo lee, no cuenta. */
export function upcomingDays(timeZone: string, now: Date, days = 14): string {
  const today = todayInTz(timeZone, now);
  return Array.from({ length: days }, (_, i) => addDays(today, i))
    .map((iso) => `${weekdayName(iso)} ${iso}`)
    .join(" | ");
}

/**
 * Zona horaria efectiva del bot para resolver fechas. Prioridad:
 * BOT_TIMEZONE (explícita) → CALCOM_TIMEZONE (bots con agenda) →
 * member/config.local.ts → CDMX (default).
 */
export function botTimezone(env: Env, override?: string): string {
  // `override` = la timezone que el dueño eligió en "Disponibilidad" (setting
  // business_hours.timezone). Si no hay, cae al env como siempre.
  return (override && override.trim()) || env.BOT_TIMEZONE || businessTimeZone(env);
}

/** Zona que el dueño eligió en Disponibilidad (setting business_hours), si es válida. */
export async function ownerTimeZone(env: Env): Promise<string | undefined> {
  try {
    const raw = await new SettingsRepo(new Db(env.DB)).get(SETTING_KEYS.businessHours);
    const tz = raw ? JSON.parse(raw)?.timezone : undefined;
    return isValidTimezone(tz) ? tz : undefined;
  } catch {
    return undefined; // setting ausente o malformado: cae al env
  }
}

/**
 * Bloque <fecha_actual> que ancla al bot en el día de hoy.
 *
 * Sin esto, el modelo resolvía las fechas relativas o incompletas del cliente
 * ("el jueves 27", "mañana", "el viernes") desde su entrenamiento e inventaba el
 * AÑO: en un caso real mandó fecha 2025 en vez de 2026 → la agenda devolvió cero
 * horarios (día ya pasado) → el bot escaló en vez de agendar. Pega a todos los
 * giros con fecha (citas, reservas, visitas, eventos). Reportado en producción.
 *
 * Va como bloque de sistema SIN cachear (ver agent.ts, igual que la memoria del
 * cliente): así el prompt grande cacheado no se invalida al cambiar el día.
 *
 * `now` es inyectable para tests; en producción es el instante del turno.
 */
export function dateAnchorBlock(env: Env, now: Date = new Date(), tzOverride?: string): string {
  const tz = botTimezone(env, tzOverride);
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // AAAA-MM-DD, el ancla que jamás falla

  let legible = iso;
  try {
    legible = new Intl.DateTimeFormat(env.BOT_LANGUAGE || "es-MX", {
      timeZone: tz,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(now);
  } catch {
    /* locale inválido (p. ej. BOT_LANGUAGE="catalán"): nos quedamos con el ISO */
  }

  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);

  return (
    `<fecha_actual>\n` +
    `Hoy es ${legible} (${iso}, zona horaria ${tz}). La hora actual es ${hora}: úsala para saludar y para reglas de anticipación. ` +
    `Próximos días (lee aquí el día de la semana, no lo calcules): ${upcomingDays(tz, now)}. ` +
    `Resuelve SIEMPRE las fechas relativas o incompletas del cliente ("hoy", "mañana", "el viernes", "el 27") contra esta fecha de hoy. ` +
    `Usa el año en curso salvo que el cliente indique otro; NUNCA agendes ni consultes una fecha en el pasado. ` +
    `Cuando llames una tool con fecha, mándala ya resuelta en formato AAAA-MM-DD.\n` +
    `</fecha_actual>`
  );
}
