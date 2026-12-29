import type { Env } from "../env";
import { botTimezone } from "../time/dateAnchor";
import { DEFAULT_TZ, todayInTz } from "../time/resolveDate";
import { isValidTimezone } from "../businessContext";
import { localePanel, type LocalePanel } from "./i18n";

// El Worker corre en UTC: sin `timeZone` explícito, cada fecha del panel sale
// corrida (6 h en México). Todo lo que el panel enseña pasa por aquí.

export const LOCALE_FECHA: Record<LocalePanel, string> = {
  "es-419": "es-MX",
  "es-ES": "es-ES",
  en: "en-US",
  "pt-BR": "pt-BR",
};

/** Zona del panel: la de Disponibilidad (el middleware la deja en PANEL_TZ) o la del bot. */
export function panelTimeZone(env: Env): string {
  const tz = botTimezone(env, (env as { PANEL_TZ?: string }).PANEL_TZ);
  return isValidTimezone(tz) ? tz : DEFAULT_TZ;
}

export function fmtDateTime(ts: number, opts: Intl.DateTimeFormatOptions, env: Env): string {
  return new Date(ts).toLocaleString(LOCALE_FECHA[localePanel(env)], { ...opts, timeZone: panelTimeZone(env) });
}

export function fmtDate(ts: number, env: Env): string {
  return new Date(ts).toLocaleDateString(LOCALE_FECHA[localePanel(env)], { timeZone: panelTimeZone(env) });
}

/** "YYYY-MM-DD" y "HH:MM" de un instante en la zona dada (para exportar). */
export function isoDateTime(ts: number, timeZone: string): { date: string; time: string } {
  const at = new Date(ts);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return { date: todayInTz(timeZone, at), time: time.format(at) };
}

/**
 * Segundos que hay que sumarle a UTC para agrupar por día u hora local en SQL
 * (D1 no conoce zonas). Usa la diferencia de hoy: con cambio de horario, los
 * días de antes del cambio quedan corridos una hora.
 */
export function tzOffsetSeconds(env: Env, now = Date.now()): number {
  const { date, time } = isoDateTime(now, panelTimeZone(env));
  const local = Date.parse(`${date}T${time}:00Z`);
  return Math.round((local - Math.floor(now / 60_000) * 60_000) / 1000);
}
