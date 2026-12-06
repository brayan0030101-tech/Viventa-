// member/crm-resumen.local.ts — el resumen que aparece en la tarjeta de bienvenida del CRM: lo de hoy, los logros de la semana y las celebraciones.
// Solo LEE (Zoho, Cal.com y la base del bot): no escribe nada en Zoho. Se pide al abrir la tarjeta, sin frenar la página, y se recuerda 10 minutos.
import type { Env } from "../src/env";
import { Db } from "../src/db/client";
import { SettingsRepo } from "../src/db/settings";
import { coql, duenoZoho, prioridadDeZoho, zohoListo, type FetchFn } from "./crm-zohoapi.local";
import { hoyMadrid } from "./crm-seguimientos.local";
import { primerNombre } from "./crm-personal.local";

const DIA = 86_400_000;
const TTL = 10 * 60_000;
/** Etapas de una oportunidad ganada (se celebran una sola vez). */
export const ETAPAS_GANADAS = ["Pre-Venta Ganada", "Pre-Venta ganada no facturada", "Facturado"];

export interface DatosResumen {
  tareas: number | null;
  altas: number | null;
  llamadasHoy: number | null;
  seguimientosSemana: number;
  racha: number;
  conversacionesSemana: number | null;
}

const esc = (v: string): string => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Días seguidos (hasta hoy o ayer) con al menos un seguimiento hecho desde el CRM. */
export function calcularRacha(fechas: string[], hoy: string): number {
  const set = new Set(fechas);
  const dia = (iso: string, d: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) + d * DIA).toISOString().slice(0, 10);
  let cursor = set.has(hoy) ? hoy : dia(hoy, -1);
  let n = 0;
  while (set.has(cursor)) {
    n++;
    cursor = dia(cursor, -1);
  }
  return n;
}

const fechaMadrid = (ms: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

async function datosLocales(env: Env, now: number): Promise<Pick<DatosResumen, "seguimientosSemana" | "racha" | "conversacionesSemana">> {
  const db = new Db(env.DB);
  const desde = now - 7 * DIA;
  const fechas: string[] = [];
  let seguimientosSemana = 0;
  for (const sql of [
    "SELECT creado FROM crm_seg_hecho WHERE completo = 1 AND creado > ?",
    "SELECT creado FROM crm_op_hecho WHERE pasos LIKE '%\"completada\":true%' AND creado > ?",
  ]) {
    const rs = await db.all<{ creado: number }>(sql, [now - 30 * DIA]).catch(() => []);
    for (const r of rs) {
      fechas.push(fechaMadrid(r.creado));
      if (r.creado > desde) seguimientosSemana++;
    }
  }
  const c = await db.first<{ n: number }>("SELECT COUNT(*) AS n FROM conversations WHERE last_message_at > ?", [desde]).catch(() => null);
  return { seguimientosSemana, racha: calcularRacha(fechas, hoyMadrid(now)), conversacionesSemana: c?.n ?? null };
}

async function datosZoho(env: Env, now: number, f?: FetchFn): Promise<Pick<DatosResumen, "tareas" | "altas" | "llamadasHoy">> {
  const out: Pick<DatosResumen, "tareas" | "altas" | "llamadasHoy"> = { tareas: null, altas: null, llamadasHoy: null };
  if (zohoListo(env)) {
    try {
      const yo = await duenoZoho(env, f, now);
      const hoy = hoyMadrid(now);
      let tareas = 0;
      let altas = 0;
      for (let off = 0; off < 600; off += 200) {
        const r = await coql(env, `select Priority from Tasks where ((Owner = '${yo.id}' and Status not in ('Completa','Completed')) and Due_Date <= '${hoy}') limit ${off}, 200`, f, now);
        tareas += r.length;
        altas += r.filter((t) => prioridadDeZoho(t["Priority"]) === "alta").length;
        if (r.length < 200) break;
      }
      out.tareas = tareas;
      out.altas = altas;
    } catch (e) {
      console.error("[resumen] tareas:", e instanceof Error ? e.message : e);
    }
  }
  try {
    const { cargarLlamadas } = await import("./crm-calendario.local");
    const ini = new Date(now);
    ini.setUTCHours(0, 0, 0, 0);
    const fin = ini.getTime() + DIA;
    out.llamadasHoy = (await cargarLlamadas(env, now)).filter((l) => l.estado === "agendada" && l.inicio >= now - 3_600_000 && l.inicio < fin + 6 * 3_600_000).length;
  } catch (e) {
    console.error("[resumen] llamadas:", e instanceof Error ? e.message : e);
  }
  return out;
}

export async function datosResumen(env: Env, usuarioId: string, now = Date.now(), f?: FetchFn): Promise<DatosResumen> {
  const st = new SettingsRepo(new Db(env.DB));
  const clave = `crm_resumen:${usuarioId}`;
  try {
    const c = JSON.parse((await st.get(clave)) || "null") as { t: number; d: DatosResumen } | null;
    if (c && now - c.t < TTL) return c.d;
  } catch {
    /* se rehace */
  }
  const [z, l] = await Promise.all([datosZoho(env, now, f), datosLocales(env, now)]);
  const d: DatosResumen = { ...z, ...l };
  await st.set(clave, JSON.stringify({ t: now, d })).catch(() => undefined);
  return d;
}

/** Oportunidades que pasaron a una etapa ganada en los últimos 3 días y todavía no se celebraron. Se marcan como celebradas al devolverlas. */
export async function ventasParaCelebrar(env: Env, usuarioId: string, now = Date.now(), f?: FetchFn): Promise<string[]> {
  if (!zohoListo(env)) return [];
  const st = new SettingsRepo(new Db(env.DB));
  const clave = `crm_celebrados:${usuarioId}`;
  try {
    const yo = await duenoZoho(env, f, now);
    const etapas = ETAPAS_GANADAS.map((e) => `'${e}'`).join(",");
    const filas = await coql(env, `select id, Deal_Name, Stage, Modified_Time from Deals where (Owner = '${yo.id}' and Stage in (${etapas})) order by Modified_Time desc limit 0, 10`, f, now);
    const ya = new Set((((await st.get(clave)) ?? "") as string).split(",").filter(Boolean));
    const nuevas = filas.filter((r) => !ya.has(String(r["id"])) && now - Date.parse(String(r["Modified_Time"] ?? "")) < 3 * DIA);
    if (nuevas.length) await st.set(clave, [...nuevas.map((r) => String(r["id"])), ...ya].slice(0, 200).join(","));
    return nuevas.slice(0, 2).map((r) => `${String(r["Deal_Name"] ?? "").slice(0, 80)} pasó a «${String(r["Stage"] ?? "")}»`);
  } catch (e) {
    console.error("[resumen] ventas:", e instanceof Error ? e.message : e);
    return [];
  }
}

const num = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

export function htmlResumen(d: DatosResumen, ventas: string[], nombre: string): string {
  const lineas: string[] = [];
  for (const v of ventas) lineas.push(`<div style="color:var(--accent);font-weight:600">🎉 ¡Felicidades, ${esc(primerNombre(nombre))}! ${esc(v)}.</div>`);
  if (d.tareas === 0) lineas.push(`<div>🌿 <b style="color:var(--cream)">Día despejado:</b> no tienes tareas vencidas ni para hoy. ¡Buen trabajo!</div>`);
  else if (d.tareas != null) lineas.push(`<div>📋 Hoy tienes <b style="color:var(--cream)">${num(d.tareas, "tarea", "tareas")}</b> por hacer${d.altas ? ` (<b style="color:var(--bad)">${d.altas} de prioridad alta</b>)` : ""}. <a href="/crm/seguimientos">Ir a Seguimientos →</a></div>`);
  if (d.llamadasHoy != null && d.llamadasHoy > 0) lineas.push(`<div>📅 <b style="color:var(--cream)">${num(d.llamadasHoy, "videollamada", "videollamadas")}</b> hoy. <a href="/crm/plan">Ver el plan del día →</a></div>`);
  const semana: string[] = [];
  if (d.seguimientosSemana > 0) semana.push(`<b style="color:var(--cream)">${num(d.seguimientosSemana, "seguimiento hecho", "seguimientos hechos")}</b> desde el CRM`);
  if (d.conversacionesSemana) semana.push(`<b style="color:var(--cream)">${num(d.conversacionesSemana, "conversación activa", "conversaciones activas")}</b> con clientes`);
  if (semana.length) lineas.push(`<div>📈 Esta semana: ${semana.join(" · ")}.</div>`);
  if (d.racha >= 2) lineas.push(`<div>🔥 Racha de <b style="color:var(--cream)">${d.racha} días</b> haciendo seguimientos. ¡Sigue así!</div>`);
  return lineas.length ? lineas.join("") : `<span class="text-dim">Que sea un gran día.</span>`;
}
