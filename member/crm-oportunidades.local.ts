// member/crm-oportunidades.local.ts — CRM de Viventa: «Oportunidades» (Zoho: módulo Deals).
// Recorrido del cliente en Zoho: Candidato (Leads) → Contacto (Contacts, cuando llena el formulario de viabilidad) → Oportunidad (Deals),
// que tiene dos ramas: SV = Servicio Viventa y VC = Vivecasa (pipeline «Standard (Vivecasa)»). Un solo tablero con la rama como etiqueta.
// También aporta las tareas pendientes de oportunidades y contactos a «Seguimientos» (antes solo se veían las de candidatos).
import type { Env } from "../src/env";
import { crmLayout } from "./crm-shell.local";
import { esc, ESTILO_CRM } from "./crm.local";
import { ZohoError, OtraAsesoraError, PRIORIDADES, urlFichaZoho, coql, duenoZoho, tareaPorId, completarTarea, ESTADOS_HECHOS, prioridadDeZoho, pesoPrioridad, zohoGet, zohoListo, dealPorId, dealsDeContacto, dealDeTarea, tareasAbiertasDeDeal, crearNotaDeal, crearTareaDeal, exigirDealDeMaricela, type DealZoho, type FetchFn, type Prioridad } from "./crm-zohoapi.local";
import { Db } from "../src/db/client";
import { transicionesDeDeal, ejecutarTransicionDeal, type TransicionDeal } from "./crm-zohoapi.local";
import { fechaDisponibleZoho } from "./crm-agenda.local";
import { ETIQ_PRIORIDAD, escrituraActiva, hoyMadrid, htmlPrioridad, masDias } from "./crm-seguimientos.local";

const DIA = 86_400_000;
export type Rama = "SV" | "VC";
export const PIPELINE_VC = "Standard (Vivecasa)";
/** Días sin actividad a partir de los cuales una oportunidad se marca en rojo. */
export const DIAS_SIN_ACTIVIDAD = 15;

/** Orden del recorrido (SV y VC mezclados); las etapas que no estén aquí van al final. */
export const ORDEN_ETAPAS = [
  "Nuevo", "SV por iniciar", "En Prospección", "En gestión comercial", "Consulta Centrales por Iniciar", "Resultado Consulta Centrales",
  "En Precalificación", "Selección de proceso de análisis de crédito", "Resultado de Precalificación", "Pre-Venta Ganada",
  "Pre-Venta ganada no facturada", "Facturado", "Verificación", "Seguimiento Post-Venta",
];

export interface TareaOp {
  id: string;
  asunto: string;
  vence: string;
  estado: string;
  prioridad: Prioridad;
}
export interface Oportunidad {
  id: string;
  nombre: string;
  rama: Rama;
  etapa: string;
  contactoId: string;
  contacto: string;
  telefono: string;
  /** Última actividad (ms) o, si no hay, la última modificación. */
  actividad: number;
  tareas: TareaOp[];
  tambienEn: Rama | null;
}

const refId = (v: unknown): string => (v && typeof v === "object" && "id" in v ? String((v as { id: unknown }).id ?? "") : "");
export const ramaDe = (pipeline: string, tipo = ""): Rama => (pipeline === PIPELINE_VC || /vivecasa/i.test(pipeline) || /preventa/i.test(tipo) ? "VC" : "SV");

async function todos(env: Env, consulta: (off: number) => string, f?: FetchFn, now = Date.now(), tope = 1000): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  for (let off = 0; off < tope; off += 200) {
    const r = await coql(env, consulta(off), f, now);
    out.push(...r);
    if (r.length < 200) break;
  }
  return out;
}

async function porIds(env: Env, modulo: "Contacts" | "Deals", ids: string[], campos: string, f?: FetchFn, now = Date.now()): Promise<Map<string, Record<string, unknown>>> {
  const mapa = new Map<string, Record<string, unknown>>();
  const unicos = [...new Set(ids.filter((i) => /^\d{6,30}$/.test(i)))];
  for (let i = 0; i < unicos.length; i += 100) {
    const lote = unicos.slice(i, i + 100);
    const j = (await zohoGet(env, `/${modulo}?ids=${lote.join(",")}&fields=${campos}`, f ?? fetch, now)) as { data?: Array<Record<string, unknown>> };
    for (const r of j.data ?? []) mapa.set(String(r["id"]), r);
  }
  return mapa;
}

/** Oportunidades de Maricela con su contacto y sus tareas pendientes. */
export async function cargarOportunidades(env: Env, now = Date.now(), f?: FetchFn): Promise<{ ops: Oportunidad[]; contactos: number }> {
  const dueno = await duenoZoho(env, f, now);
  const deals = await todos(
    env,
    (off) => `select id, Deal_Name, Stage, Type, Pipeline, Modified_Time, Last_Activity_Time, Contact_Name, Link_Oportunidad_SV, Link_Oportunidad_Vivecasa from Deals where Owner = '${dueno.id}' order by Modified_Time desc limit ${off}, 200`,
    f,
    now,
  );
  const tareasRaw = await todos(
    env,
    (off) => `select id, Subject, Due_Date, Status, Priority, What_Id, $se_module from Tasks where ((Owner = '${dueno.id}' and $se_module = 'Deals') and Status not in ('Completa','Completed')) order by Due_Date asc limit ${off}, 200`,
    f,
    now,
  ).catch(() => []);
  const tareasDe = new Map<string, TareaOp[]>();
  for (const t of tareasRaw) {
    const dealId = refId(t["What_Id"]);
    if (!dealId) continue;
    const a = tareasDe.get(dealId) ?? [];
    a.push({ id: String(t["id"]), asunto: String(t["Subject"] ?? ""), vence: String(t["Due_Date"] ?? ""), estado: String(t["Status"] ?? ""), prioridad: prioridadDeZoho(t["Priority"]) });
    tareasDe.set(dealId, a);
  }
  const contactosIds = deals.map((d) => refId(d["Contact_Name"]));
  const contactos = await porIds(env, "Contacts", contactosIds, "Full_Name,First_Name,Last_Name,Mobile,Phone", f, now).catch(() => new Map<string, Record<string, unknown>>());
  const ops: Oportunidad[] = deals.map((d) => {
    const cid = refId(d["Contact_Name"]);
    const c = contactos.get(cid);
    const nombreC = c ? String(c["Full_Name"] ?? ([c["First_Name"], c["Last_Name"]].filter(Boolean).join(" ") || "")) : "";
    const act = Date.parse(String(d["Last_Activity_Time"] ?? "")) || Date.parse(String(d["Modified_Time"] ?? "")) || 0;
    const rama = ramaDe(String(d["Pipeline"] ?? ""), String(d["Type"] ?? ""));
    const link = rama === "VC" ? d["Link_Oportunidad_SV"] : d["Link_Oportunidad_Vivecasa"];
    return {
      id: String(d["id"]),
      nombre: nombreC || String(d["Deal_Name"] ?? "Sin nombre"),
      rama,
      etapa: String(d["Stage"] ?? "(sin etapa)"),
      contactoId: cid,
      contacto: nombreC,
      telefono: c ? String(c["Mobile"] ?? c["Phone"] ?? "") : "",
      actividad: act,
      tareas: (tareasDe.get(String(d["id"])) ?? []).sort((a, b) => (a.vence < b.vence ? -1 : 1)),
      tambienEn: refId(link) ? (rama === "VC" ? "SV" : "VC") : null,
    };
  });
  const nContactos = (await todos(env, (off) => `select id from Contacts where Owner = '${dueno.id}' limit ${off}, 200`, f, now, 2000).catch(() => [])).length;
  void now;
  return { ops, contactos: nContactos };
}

export function columnasEtapas(ops: Oportunidad[]): string[] {
  const hay = new Set(ops.map((o) => o.etapa));
  const conocidas = ORDEN_ETAPAS.filter((e) => hay.has(e));
  const otras = [...hay].filter((e) => !ORDEN_ETAPAS.includes(e)).sort();
  return [...conocidas, ...otras];
}

// ─── Vista: tablero ──────────────────────────────────────────────────────────

const chipRama = (r: Rama): string =>
  `<span style="display:inline-block;padding:1px 7px;font-size:10.5px;font-weight:700;letter-spacing:.06em;border:1px solid ${r === "SV" ? "var(--info)" : "var(--accent-2)"};color:${r === "SV" ? "var(--info)" : "var(--accent-2)"}" title="${r === "SV" ? "Servicio Viventa" : "Vivecasa"}">${r}</span>`;

function tarjeta(o: Oportunidad, hoy: string, now: number): string {
  const dias = o.actividad ? Math.floor((now - o.actividad) / DIA) : null;
  const quieto = dias != null && dias >= DIAS_SIN_ACTIVIDAD;
  const vencidas = o.tareas.filter((t) => t.vence && t.vence <= hoy).length;
  const prox = o.tareas[0];
  return `<div class="pl-card op-card" data-rama="${o.rama}" data-q="${esc((o.nombre + " " + o.telefono).toLowerCase())}">
    <div style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start"><b style="font-size:13px;color:var(--cream);line-height:1.3">${esc(o.nombre)}</b>${chipRama(o.rama)}</div>
    ${o.telefono ? `<div class="text-dim" style="font-size:11px;margin-top:3px">${esc(o.telefono)}</div>` : ""}
    ${o.tambienEn ? `<div style="font-size:10.5px;color:var(--dim);margin-top:3px">↔ también tiene oportunidad ${o.tambienEn}</div>` : ""}
    <div style="font-size:11px;margin-top:5px;color:${quieto ? "var(--bad)" : "var(--dim)"};${quieto ? "font-weight:600" : ""}">${quieto ? "⚠ " : ""}${dias == null ? "Sin actividad registrada" : dias === 0 ? "Actividad hoy" : `Actividad hace ${dias} día${dias === 1 ? "" : "s"}`}</div>
    ${prox ? `<div style="font-size:11px;margin-top:3px;color:${vencidas ? "var(--bad)" : "var(--muted)"}">${vencidas ? "🔴" : "☑"} ${o.tareas.length} tarea${o.tareas.length === 1 ? "" : "s"} · próxima ${esc(prox.vence || "sin fecha")}${vencidas ? ` · ${vencidas} vencida${vencidas === 1 ? "" : "s"}` : ""}</div><div class="text-dim" style="font-size:10.5px;margin-top:2px">${esc(prox.asunto.slice(0, 70))}</div>` : `<div class="text-dim" style="font-size:11px;margin-top:3px">Sin tareas pendientes</div>`}
  </div>`;
}

export async function renderOportunidades(env: Env, opts: { rama?: string } = {}, now = Date.now(), f?: FetchFn): Promise<string> {
  let cuerpo: string;
  if (!zohoListo(env)) {
    cuerpo = `<div class="crm-card" style="padding:28px;text-align:center;color:var(--dim)">Zoho todavía no está conectado.</div>`;
  } else {
    try {
      const { ops, contactos } = await cargarOportunidades(env, now, f);
      const hoy = hoyMadrid(now);
      const sv = ops.filter((o) => o.rama === "SV").length;
      const vc = ops.length - sv;
      const conVencidas = ops.filter((o) => o.tareas.some((t) => t.vence && t.vence <= hoy)).length;
      const quietas = ops.filter((o) => o.actividad && (now - o.actividad) / DIA >= DIAS_SIN_ACTIVIDAD).length;
      const sinTarea = ops.filter((o) => o.tareas.length === 0).length;
      const ver = opts.rama === "SV" || opts.rama === "VC" ? opts.rama : "";
      const lista = ver ? ops.filter((o) => o.rama === ver) : ops;
      const cols = columnasEtapas(lista);
      const columnas = cols
        .map((e) => {
          const ts = lista.filter((o) => o.etapa === e).sort((a, b) => (b.tareas.some((t) => t.vence <= hoy) ? 1 : 0) - (a.tareas.some((t) => t.vence <= hoy) ? 1 : 0) || a.actividad - b.actividad);
          return `<div class="pl-col"><div class="pl-head"><span>${esc(e)}</span><b>${ts.length}</b></div><div class="pl-body">${ts.map((o) => tarjeta(o, hoy, now)).join("")}</div></div>`;
        })
        .join("");
      const kpi = (t: string, v: number, color = "", href = "") =>
        `<${href ? `a href="${href}"` : "div"} class="crm-kpi${href && ver === (href.split("=")[1] ?? "x") ? " on" : ""}"><div style="font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--dim)">${t}</div><div style="font-weight:700;font-size:24px;${color ? `color:${color}` : ""}">${v}</div></${href ? "a" : "div"}>`;
      const flujo = `<div class="crm-card" style="padding:12px 16px;margin-bottom:14px;font-size:12.5px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <b style="color:var(--cream)">Recorrido en Zoho:</b> <span>Candidato</span> <span class="text-dim">→ llena la viabilidad →</span> <span><b>Contacto</b> (${contactos})</span> <span class="text-dim">→</span> <span>Oportunidad: ${chipRama("SV")} Servicio Viventa <b>${sv}</b> · ${chipRama("VC")} Vivecasa <b>${vc}</b></span></div>`;
      cuerpo = `${flujo}
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:14px">
          ${kpi("Oportunidades", ops.length, "", "/crm/oportunidades")}
          ${kpi("SV · Servicio Viventa", sv, "var(--info)", "/crm/oportunidades?rama=SV")}
          ${kpi("VC · Vivecasa", vc, "var(--accent-2)", "/crm/oportunidades?rama=VC")}
          ${kpi("Con tareas vencidas", conVencidas, "var(--bad)")}
          ${kpi(`Sin actividad ${DIAS_SIN_ACTIVIDAD}+ días`, quietas, "var(--accent-2)")}
          ${kpi("Sin tarea pendiente", sinTarea)}</div>
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:10px;flex-wrap:wrap"><input id="op-q" class="crm-in" type="search" placeholder="Buscar por nombre o teléfono…" style="min-width:260px;padding:8px 10px;font-size:12.5px"><span class="text-dim" style="font-size:11.5px">${ver ? `Mostrando solo ${ver}. ` : ""}Las columnas siguen el recorrido de la oportunidad.</span></div>
        <style>.op-board{display:flex;gap:10px;overflow-x:auto;padding-bottom:12px;align-items:flex-start}.op-board .pl-col{min-width:230px;max-width:230px;flex:0 0 230px;min-height:120px}.op-card{cursor:default}</style>
        <div class="op-board">${columnas || `<div class="crm-card" style="padding:30px;color:var(--dim)">No hay oportunidades.</div>`}</div>
        <script>(function(){var q=document.getElementById('op-q');if(!q)return;q.addEventListener('input',function(){var v=q.value.toLowerCase().trim();document.querySelectorAll('.op-card').forEach(function(c){c.style.display=(!v||c.dataset.q.indexOf(v)>=0)?'':'none'})})})();</script>`;
    } catch (e) {
      console.error("[crm-oportunidades] cargar:", e);
      cuerpo = `<div class="crm-card" style="padding:24px;color:var(--bad)">${e instanceof ZohoError ? esc(e.message) : "No pude leer Zoho ahora. Inténtalo en unos minutos."}</div>`;
    }
  }
  const body = `${ESTILO_CRM}
    <div class="text-dim" style="font-size:12.5px;margin-bottom:14px">Las oportunidades de Maricela en Zoho, en un solo tablero. La etiqueta indica la rama: <b style="color:var(--cream)">SV</b> (Servicio Viventa) o <b style="color:var(--cream)">VC</b> (Vivecasa). Una oportunidad nace cuando el candidato llena la viabilidad y pasa a contacto.</div>
    ${cuerpo}`;
  return crmLayout({ title: "Oportunidades", activa: "oportunidades", body, env });
}

// ─── Para «Seguimientos»: tareas vencidas y de hoy de oportunidades ──────────

export interface FilaTareaOp {
  tarea: TareaOp;
  op: Oportunidad;
  atraso: number;
}

/** Tareas pendientes (vencidas o de hoy) de las oportunidades de Maricela, de la más atrasada a la de hoy. */
export async function tareasDeOportunidades(env: Env, now = Date.now(), f?: FetchFn): Promise<FilaTareaOp[]> {
  const hoy = hoyMadrid(now);
  const { ops } = await cargarOportunidades(env, now, f);
  const out: FilaTareaOp[] = [];
  for (const op of ops) for (const t of op.tareas) if (t.vence && t.vence <= hoy) out.push({ tarea: t, op, atraso: Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${t.vence}T12:00:00Z`)) / DIA) });
  // Primero la prioridad de la tarea (alta, media, baja) y dentro de cada una la más atrasada.
  return out.sort((a, b) => pesoPrioridad(a.tarea.prioridad) - pesoPrioridad(b.tarea.prioridad) || b.atraso - a.atraso);
}

/** Marca como «Completa» una tarea de oportunidad (solo si sigue pendiente). */
export async function completarTareaOp(env: Env, tareaId: string, now = Date.now(), f?: FetchFn): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await escrituraActiva(env))) return { ok: false, error: "Zoho está en modo solo lectura. Avísale a Brayan para activar la escritura." };
  try {
    const t = await tareaPorId(env, tareaId, f, now);
    if (!t) return { ok: false, error: "No encontré esa tarea en Zoho." };
    if (ESTADOS_HECHOS.includes(t.estado)) return { ok: true };
    await completarTarea(env, tareaId, f, now);
    return { ok: true };
  } catch (e) {
    console.error("[crm-oportunidades] completar:", e);
    return { ok: false, error: e instanceof ZohoError ? e.message : "No pude actualizar Zoho." };
  }
}

// ─── Nota y siguiente tarea en la oportunidad, copiadas a su pareja SV ↔ Vivecasa ──────────────────────────────
// Una persona suele tener dos oportunidades: «Nombre - SV» (Servicio Viventa) y «Nombre - Vivecasa». Pedido de Maricela (27 nov 2026):
// dejar la nota y la tarea en una y que se copien a la otra desde el CRM. Solo se escribe en oportunidades A NOMBRE DE MARICELA.

export const ramaDeDeal = (d: Pick<DealZoho, "pipeline" | "tipo">): Rama => ramaDe(d.pipeline, d.tipo);

export type Pareja = { ok: true; pareja: DealZoho } | { ok: false; motivo: string };

/** La otra oportunidad de la misma persona (la de la otra rama): primero por el enlace entre ambas y, si no, por el contacto. */
export async function parejaDe(env: Env, deal: DealZoho, f?: FetchFn, now = Date.now()): Promise<Pareja> {
  const rama = ramaDeDeal(deal);
  const otra = rama === "SV" ? "Vivecasa" : "Servicio Viventa";
  const linkId = rama === "SV" ? deal.linkVC : deal.linkSV;
  let pareja: DealZoho | null = null;
  if (linkId && linkId !== deal.id) pareja = await dealPorId(env, linkId, f, now).catch(() => null);
  if (!pareja && deal.contactoId) {
    const yo = await duenoZoho(env, f, now);
    const delContacto = (await dealsDeContacto(env, deal.contactoId, f, now).catch(() => [])).filter((d) => d.id !== deal.id && ramaDeDeal(d) !== rama);
    // Si hay varias (p. ej. «SV» y «SV 2»), se prefiere la de Maricela y, entre esas, la modificada más recientemente.
    pareja = delContacto.find((d) => d.ownerId === yo.id) ?? delContacto[0] ?? null;
  }
  if (!pareja) return { ok: false, motivo: `No encontré la oportunidad de ${otra} de esta persona.` };
  const yo = await duenoZoho(env, f, now);
  if (pareja.ownerId && pareja.ownerId !== yo.id) return { ok: false, motivo: `La oportunidad de ${otra} es de ${pareja.ownerNombre || "otra asesora"}: no se escribe en ella.` };
  return { ok: true, pareja };
}

export interface EntradaOp {
  nota: string;
  tareaSiguiente: string;
  /** Descripción de la siguiente tarea (campo «Descripción» de Zoho). */
  descripcion?: string;
  fecha: string;
  prioridad?: string;
  copiar: boolean;
  /** Cierra también las demás tareas vencidas (o de hoy) de Maricela en esta oportunidad y en su pareja. */
  cerrarVencidas?: boolean;
}
interface PasosOp {
  nota?: boolean;
  tarea?: boolean;
  notaPareja?: boolean;
  tareaPareja?: boolean;
  completada?: boolean;
  /** Ids de las tareas nuevas (no se cierran aunque venzan hoy) y de las vencidas ya cerradas. */
  nuevas?: string[];
  cerradas?: string[];
}
export type ResultadoOp = { ok: true; pasos: PasosOp; fecha: string; aviso: string; pareja: string } | { ok: false; error: string; pasos: PasosOp };

async function asegurarTablaOp(db: Db): Promise<void> {
  await db.run("CREATE TABLE IF NOT EXISTS crm_op_hecho (tarea_id TEXT PRIMARY KEY, creado INTEGER NOT NULL, pasos TEXT NOT NULL DEFAULT '{}')");
}

/** Tareas de Maricela vencidas o de hoy que siguen abiertas en una oportunidad (sin contar la que se está trabajando). Nunca de otra asesora. */
export async function vencidasDe(env: Env, dealId: string, hoy: string, excluir: string[], f?: FetchFn, now = Date.now()): Promise<Array<{ id: string; asunto: string; vence: string }>> {
  const yo = await duenoZoho(env, f, now);
  return (await tareasAbiertasDeDeal(env, dealId, f, now)).filter((t) => t.ownerId === yo.id && t.vence && t.vence <= hoy && !excluir.includes(t.id)).map(({ id, asunto, vence }) => ({ id, asunto, vence }));
}

/** Deja la nota y la siguiente tarea en la oportunidad (y en su pareja si se pide) y completa la tarea de hoy. Cada paso se recuerda: reintentar no duplica nada. */
export async function aplicarEnOportunidad(env: Env, tareaId: string, entrada: EntradaOp, now = Date.now(), f?: FetchFn): Promise<ResultadoOp> {
  if (!(await escrituraActiva(env))) return { ok: false, error: "Zoho está en modo solo lectura. Avísale a Brayan para activar la escritura.", pasos: {} };
  const nota = entrada.nota.replace(/\s+/g, " ").trim();
  const asunto = entrada.tareaSiguiente.replace(/\s+/g, " ").trim();
  const descripcion = (entrada.descripcion ?? "").replace(/\s+/g, " ").trim();
  if (!nota && !asunto) return { ok: false, error: "Escribe la nota o la siguiente tarea (o las dos).", pasos: {} };
  if (asunto && !/^\d{4}-\d{2}-\d{2}$/.test(entrada.fecha)) return { ok: false, error: "Elige la fecha de la siguiente tarea.", pasos: {} };
  const db = new Db(env.DB);
  await asegurarTablaOp(db);
  const previo = await db.first<{ pasos: string }>("SELECT pasos FROM crm_op_hecho WHERE tarea_id = ?", [tareaId]);
  const pasos: PasosOp = previo ? (JSON.parse(previo.pasos) as PasosOp) : {};
  const guardar = async () => db.run("INSERT OR REPLACE INTO crm_op_hecho (tarea_id, creado, pasos) VALUES (?,?,?)", [tareaId, now, JSON.stringify(pasos)]);
  let nombrePareja = "";
  let fechaFinal = entrada.fecha;
  let aviso = "";
  try {
    const dealId = await dealDeTarea(env, tareaId, f, now);
    if (!dealId) return { ok: false, error: "Esa tarea no es de una oportunidad.", pasos };
    const deal = await dealPorId(env, dealId, f, now);
    if (!deal) return { ok: false, error: "No encontré la oportunidad en Zoho.", pasos };
    await exigirDealDeMaricela(env, deal, f, now);
    const t = await tareaPorId(env, tareaId, f, now);
    if (!t) return { ok: false, error: "No encontré esa tarea en Zoho.", pasos };
    if (ESTADOS_HECHOS.includes(t.estado) && !pasos.nota && !pasos.tarea) return { ok: false, error: "Esa tarea ya está completa en Zoho: no cambié nada.", pasos };
    let pareja: DealZoho | null = null;
    if (entrada.copiar) {
      const p = await parejaDe(env, deal, f, now);
      if (!p.ok) return { ok: false, error: `${p.motivo} No cambié nada: desmarca «copiar» si quieres dejarlo solo aquí.`, pasos };
      pareja = p.pareja;
      nombrePareja = p.pareja.nombre;
    }
    const hoy = hoyMadrid(now);
    if (asunto && !pasos.tarea) {
      // Reglas de Maricela: ni sábados ni domingos y máximo de tareas por día (si no, el siguiente día con espacio).
      const disp = await fechaDisponibleZoho(env, entrada.fecha, hoy, f, now, false).catch(() => ({ fecha: entrada.fecha, motivo: "" }));
      fechaFinal = disp.fecha;
      aviso = disp.motivo;
    }
    const prio: Prioridad = PRIORIDADES.includes(entrada.prioridad as Prioridad) ? (entrada.prioridad as Prioridad) : "media";
    // Las tareas vencidas se listan ANTES de crear las nuevas, así nunca se cierra una recién creada.
    const aCerrar: Array<{ id: string; asunto: string; vence: string }> = [];
    if (entrada.cerrarVencidas) {
      const excl = [tareaId, ...(pasos.nuevas ?? [])];
      aCerrar.push(...(await vencidasDe(env, deal.id, hoy, excl, f, now)).slice(0, 20));
      if (pareja) aCerrar.push(...(await vencidasDe(env, pareja.id, hoy, excl, f, now)).slice(0, 20));
    }
    if (nota && !pasos.nota) { await crearNotaDeal(env, deal, nota, f, now); pasos.nota = true; await guardar(); }
    if (asunto && !pasos.tarea) { const nid = await crearTareaDeal(env, deal, { asunto, descripcion, fecha: fechaFinal, prioridad: prio }, f, now); pasos.tarea = true; pasos.nuevas = [...(pasos.nuevas ?? []), nid].filter(Boolean); await guardar(); }
    if (pareja) {
      if (nota && !pasos.notaPareja) { await crearNotaDeal(env, pareja, nota, f, now); pasos.notaPareja = true; await guardar(); }
      if (asunto && !pasos.tareaPareja) { const nid = await crearTareaDeal(env, pareja, { asunto, descripcion, fecha: fechaFinal, prioridad: prio }, f, now); pasos.tareaPareja = true; pasos.nuevas = [...(pasos.nuevas ?? []), nid].filter(Boolean); await guardar(); }
    }
    if (!pasos.completada && !ESTADOS_HECHOS.includes(t.estado)) { await completarTarea(env, tareaId, f, now); pasos.completada = true; await guardar(); }
    for (const v of aCerrar) {
      if ((pasos.cerradas ?? []).includes(v.id)) continue;
      await completarTarea(env, v.id, f, now);
      pasos.cerradas = [...(pasos.cerradas ?? []), v.id];
      await guardar();
    }
    return { ok: true, pasos, fecha: asunto ? fechaFinal : "", aviso, pareja: nombrePareja };
  } catch (e) {
    console.error("[crm-oportunidades] aplicar:", e);
    return { ok: false, error: e instanceof ZohoError ? e.message : "No pude actualizar Zoho. Inténtalo en unos minutos.", pasos };
  }
}

const resumenOp = (p: PasosOp, copiar: boolean): string =>
  [p.nota ? "nota creada" : "", p.tarea ? "siguiente tarea creada" : "", copiar && p.notaPareja ? "nota copiada a la otra oportunidad" : "", copiar && p.tareaPareja ? "tarea copiada a la otra oportunidad" : "", p.completada ? "tarea de hoy completa" : "", p.cerradas?.length ? `${p.cerradas.length} tarea${p.cerradas.length === 1 ? "" : "s"} vencida${p.cerradas.length === 1 ? "" : "s"} más cerrada${p.cerradas.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ") || "nada todavía";

export function tarjetaResultadoOp(r: ResultadoOp, copiar: boolean): string {
  if (!r.ok) return `<div style="border-left:4px solid var(--bad);padding:8px 10px;font-size:12px;margin-top:6px"><b style="color:var(--bad)">No se terminó.</b> ${esc(r.error)}<div class="text-dim" style="margin-top:4px">Hecho hasta ahora: ${esc(resumenOp(r.pasos, copiar))}. Si vuelves a pulsarlo, no se repite lo ya hecho.</div></div>`;
  return `<div style="border-left:4px solid var(--ok);padding:8px 10px;font-size:12px;margin-top:6px"><b style="color:var(--ok)">✔ Zoho actualizado.</b> ${esc(resumenOp(r.pasos, copiar))}${r.pareja ? ` (también en «${esc(r.pareja)}»)` : ""}.${r.fecha ? ` Siguiente tarea para el ${esc(r.fecha)}.${r.aviso ? ` ${esc(r.aviso)}` : ""}` : ""}<div class="text-dim" style="font-size:10.5px;margin-top:3px">Al recargar, la tarea sale de la lista.</div></div>`;
}

/** Formulario que se abre bajo la tarea: nota, siguiente tarea, fecha, prioridad y (si hay pareja de Maricela) casilla para copiar. */
export async function formularioOp(env: Env, tareaId: string, now = Date.now(), f?: FetchFn): Promise<string> {
  try {
    const dealId = await dealDeTarea(env, tareaId, f, now);
    const deal = dealId ? await dealPorId(env, dealId, f, now) : null;
    if (!deal) return `<span style="color:var(--bad);font-size:11px">No encontré la oportunidad de esta tarea en Zoho.</span>`;
    const p = await parejaDe(env, deal, f, now);
    const hoy = hoyMadrid(now);
    const rama = ramaDeDeal(deal);
    const otra = rama === "SV" ? "Vivecasa" : "SV";
    const copiar = p.ok
      ? `<label style="display:flex;gap:6px;align-items:flex-start;font-size:12px;margin:8px 0"><input type="checkbox" name="copiar" value="1" checked style="margin-top:2px"><span><b style="color:var(--cream)">Copiar la nota y la tarea también a «${esc(p.pareja.nombre)}»</b> (${otra}, también tuya)</span></label>`
      : `<div class="text-dim" style="font-size:11.5px;margin:8px 0">↔ ${esc(p.motivo)} Solo se deja en esta oportunidad.</div>`;
    const hoyF = hoyMadrid(now);
    const venc = [...(await vencidasDe(env, deal.id, hoyF, [tareaId], f, now).catch(() => [])), ...(p.ok ? await vencidasDe(env, p.pareja.id, hoyF, [tareaId], f, now).catch(() => []) : [])];
    const cerrar = venc.length
      ? `<label style="display:flex;gap:6px;align-items:flex-start;font-size:12px;margin:8px 0"><input type="checkbox" name="cerrar_vencidas" value="1" checked style="margin-top:2px"><span><b style="color:var(--cream)">Cerrar también ${venc.length} tarea${venc.length === 1 ? "" : "s"} vencida${venc.length === 1 ? "" : "s"} tuya${venc.length === 1 ? "" : "s"}</b> en ${p.ok ? "las dos oportunidades" : "esta oportunidad"}<br><span class="text-dim" style="font-size:10.5px">${venc.slice(0, 4).map((v) => `${esc(v.vence)} · ${esc(v.asunto.slice(0, 50))}`).join("<br>")}${venc.length > 4 ? `<br>…y ${venc.length - 4} más` : ""}</span></span></label>`
      : "";
    const idF = "fn-" + tareaId;
    return `<form id="${idF}" hx-post="/crm/oportunidades/nota-hecho" hx-target="#fo-${esc(tareaId)}" hx-swap="innerHTML" hx-disabled-elt="find button" hx-confirm="En Zoho se va a: dejar la nota, crear la siguiente tarea${p.ok ? " (también en la otra oportunidad si dejas marcada la casilla)" : ""}, marcar ESTA tarea como completa${venc.length ? " y cerrar las tareas vencidas que dejes marcadas" : ""}. ¿Confirmas?" style="margin:6px 0 0;text-align:left">
      <input type="hidden" name="tarea" value="${esc(tareaId)}">
      <div style="font-size:11px;color:var(--dim);margin-bottom:3px">Oportunidad: <b>${esc(deal.nombre)}</b> · ${chipRama(rama)}</div>
      <label style="font-size:11.5px;color:var(--cream)"><b>Nota</b> (primera persona: «Hablé con…»)</label>
      <textarea name="nota" rows="3" class="crm-in" style="width:100%;font-size:12px;margin:3px 0 6px" placeholder="Qué hice y en qué quedamos"></textarea>
      <label style="font-size:11.5px;color:var(--cream)"><b>Siguiente tarea</b></label>
      <input name="tarea_siguiente" class="crm-in" style="width:100%;font-size:12px;margin:3px 0 6px" placeholder="Llamarlo para…">
      <label style="font-size:11.5px;color:var(--cream)"><b>Descripción de la tarea</b> (opcional; en Zoho va en «Descripción»)</label>
      <textarea name="descripcion_siguiente" rows="2" class="crm-in" style="width:100%;font-size:12px;margin:3px 0 6px" placeholder="Qué reviso y qué hago según lo que encuentre"></textarea>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><input type="date" name="fecha" min="${esc(hoy)}" value="${esc(masDias(hoy, 3))}" class="crm-in" style="font-size:12px">
        <select name="prioridad" class="crm-in" style="font-size:12px">${PRIORIDADES.map((x) => `<option value="${x}"${x === "media" ? " selected" : ""}>${ETIQ_PRIORIDAD[x].txt}</option>`).join("")}</select></div>
      ${copiar}
      ${cerrar}
      <button class="bigbtn" style="cursor:pointer;padding:5px 12px;font-size:11.5px">✅ Guardar en Zoho y completar la tarea</button>
    </form>`;
  } catch (e) {
    console.error("[crm-oportunidades] formulario:", e);
    return `<span style="color:var(--bad);font-size:11px">${e instanceof ZohoError ? esc(e.message) : "No pude leer Zoho ahora."}</span>`;
  }
}

/** Destinos que Maricela puede pedir desde la tarea: futuro, perdido o cancelado. */
export const DESTINO_PERMITIDO = /futuro|perdid|cancel|desist/i;
const claseDestino = (t: { nombre: string; destino: string }): string => (/futuro/i.test(t.destino + t.nombre) ? "futuro" : /cancel/i.test(t.destino + t.nombre) ? "cancelado" : "perdido");

export const transicionesPermitidas = (ts: TransicionDeal[]): TransicionDeal[] => ts.filter((t) => DESTINO_PERMITIDO.test(t.destino) || DESTINO_PERMITIDO.test(t.nombre));

/** Formulario «Pasar a revisar a futuro / cliente perdido / cancelado» bajo la tarea. */
export async function formularioEtapa(env: Env, tareaId: string, now = Date.now(), f?: FetchFn): Promise<string> {
  try {
    const dealId = await dealDeTarea(env, tareaId, f, now);
    const deal = dealId ? await dealPorId(env, dealId, f, now) : null;
    if (!deal) return `<span style="color:var(--bad);font-size:11px">No encontré la oportunidad de esta tarea en Zoho.</span>`;
    await exigirDealDeMaricela(env, deal, f, now);
    const ts = transicionesPermitidas(await transicionesDeDeal(env, deal.id, f, now));
    if (ts.length === 0) return `<span class="text-dim" style="font-size:11.5px">Desde la etapa «${esc(deal.etapa)}» Zoho no permite pasarla a futuro, perdida o cancelada. Hazlo en Zoho o avísale a Brayan.</span>`;
    const p = await parejaDe(env, deal, f, now);
    const otra = ramaDeDeal(deal) === "SV" ? "Vivecasa" : "SV";
    const hoy = hoyMadrid(now);
    const ROT: Record<string, string> = { futuro: "🕐 Revisar a futuro", perdido: "❌ Cliente perdido", cancelado: "🚫 Cancelado" };
    const opciones = ts
      .map((t, i) => {
        const extra = t.campos
          .map((c) => {
            if (c.tipo === "notes") return "";
            if (c.opciones.length) return `<label style="font-size:11px;display:block;margin:3px 0 0 22px">${esc(c.etiqueta)}${c.obligatorio ? " *" : ""}<br><select name="c_${esc(t.id)}_${esc(c.api)}" class="crm-in" style="font-size:12px;max-width:100%"><option value="">— elige —</option>${c.opciones.map((o) => `<option>${esc(o)}</option>`).join("")}</select></label>`;
            if (/date/i.test(c.tipo)) return `<label style="font-size:11px;display:block;margin:3px 0 0 22px">${esc(c.etiqueta)}${c.obligatorio ? " *" : ""}<br><input type="date" name="c_${esc(t.id)}_${esc(c.api)}" value="${esc(hoy)}" class="crm-in" style="font-size:12px"></label>`;
            return c.obligatorio ? `<label style="font-size:11px;display:block;margin:3px 0 0 22px">${esc(c.etiqueta)} *<br><input name="c_${esc(t.id)}_${esc(c.api)}" class="crm-in" style="font-size:12px"></label>` : "";
          })
          .join("");
        return `<label style="display:block;font-size:12px;margin:6px 0"><input type="radio" name="trans" value="${esc(t.id)}"${i === 0 ? " checked" : ""}> <b style="color:var(--cream)">${ROT[claseDestino(t)]}</b> <span class="text-dim" style="font-size:10.5px">(${esc(t.destino || t.nombre)})</span></label>${extra}`;
      })
      .join("");
    const par = p.ok ? `<label style="display:flex;gap:6px;font-size:12px;margin:8px 0"><input type="checkbox" name="pareja" value="1" checked style="margin-top:2px"><span>Hacer lo mismo en la oportunidad de ${otra} («${esc(p.pareja.nombre)}»)</span></label>` : "";
    return `<form hx-post="/crm/oportunidades/etapa-hecho" hx-target="this" hx-swap="outerHTML" hx-disabled-elt="find button" hx-confirm="En Zoho se va a cambiar la etapa de la oportunidad${p.ok ? " (y la de la pareja si lo dejaste marcado)" : ""}. ¿Seguimos?" style="margin-top:6px;border:1px solid var(--line);padding:8px;border-radius:8px">
      <input type="hidden" name="tarea" value="${esc(tareaId)}">
      <div style="font-size:11px;color:var(--dim);margin-bottom:3px">Oportunidad: <b>${esc(deal.nombre)}</b> · etapa hoy: ${esc(deal.etapa)}</div>
      ${opciones}
      <label style="font-size:11.5px;color:var(--cream)"><b>Nota</b> (primera persona; Zoho la pide para «futuro»)</label>
      <textarea name="nota" rows="3" class="crm-in" style="width:100%;font-size:12px;margin:3px 0 6px" placeholder="Por qué lo paso así"></textarea>
      ${par}
      <label style="display:flex;gap:6px;font-size:12px;margin:6px 0"><input type="checkbox" name="completar" value="1" checked> Completar esta tarea</label>
      <button class="bigbtn" style="cursor:pointer;padding:5px 12px;font-size:11.5px">✅ Cambiar etapa en Zoho</button>
    </form>`;
  } catch (e) {
    console.error("[crm-oportunidades] formularioEtapa:", e);
    return `<span style="color:var(--bad);font-size:11px">${e instanceof ZohoError ? esc(e.message) : "No pude leer Zoho ahora."}</span>`;
  }
}

export type ResultadoEtapa = { ok: true; resumen: string[] } | { ok: false; error: string; resumen: string[] };

/** Datos para una transición: la nota, y los campos que ella pide (elegidos en el formulario). */
function datosDeTransicion(t: TransicionDeal, nota: string, form: Record<string, string>, hoy: string): { datos: Record<string, string>; falta: string } {
  const datos: Record<string, string> = {};
  let falta = "";
  for (const c of t.campos) {
    if (c.tipo === "notes") { if (nota) datos["Notes"] = nota; else if (c.obligatorio) falta = "la nota"; continue; }
    const v = (form[`c_${t.id}_${c.api}`] ?? "").trim() || (/date/i.test(c.tipo) && c.obligatorio ? hoy : "");
    if (v && (c.opciones.length === 0 || c.opciones.includes(v))) datos[c.api] = v;
    else if (c.obligatorio) falta = c.etiqueta;
  }
  return { datos, falta };
}

/** Pasa la oportunidad (y, si se pide, su pareja) a futuro / perdida / cancelada y completa la tarea. Solo oportunidades de Maricela. */
export async function aplicarEtapa(env: Env, tareaId: string, form: Record<string, string>, now = Date.now(), f?: FetchFn): Promise<ResultadoEtapa> {
  const resumen: string[] = [];
  if (!(await escrituraActiva(env))) return { ok: false, error: "Zoho está en modo solo lectura. Avísale a Brayan para activar la escritura.", resumen };
  const nota = (form["nota"] ?? "").replace(/\s+/g, " ").trim();
  try {
    const dealId = await dealDeTarea(env, tareaId, f, now);
    const deal = dealId ? await dealPorId(env, dealId, f, now) : null;
    if (!deal) return { ok: false, error: "No encontré la oportunidad en Zoho.", resumen };
    await exigirDealDeMaricela(env, deal, f, now);
    const ts = transicionesPermitidas(await transicionesDeDeal(env, deal.id, f, now));
    const t = ts.find((x) => x.id === form["trans"]);
    if (!t) return { ok: false, error: "Esa opción ya no está disponible para la etapa actual de la oportunidad. Recarga la página.", resumen };
    const hoy = hoyMadrid(now);
    const d = datosDeTransicion(t, nota, form, hoy);
    if (d.falta) return { ok: false, error: `Falta: ${d.falta}.`, resumen };
    let pareja: DealZoho | null = null;
    let tp: TransicionDeal | undefined;
    let dp: Record<string, string> = {};
    if (form["pareja"] === "1") {
      const p = await parejaDe(env, deal, f, now);
      if (!p.ok) return { ok: false, error: `${p.motivo} No cambié nada: desmarca la pareja si quieres hacerlo solo aquí.`, resumen };
      pareja = p.pareja;
      await exigirDealDeMaricela(env, pareja, f, now);
      const tsp = transicionesPermitidas(await transicionesDeDeal(env, pareja.id, f, now));
      tp = tsp.find((x) => claseDestino(x) === claseDestino(t));
      if (!tp) return { ok: false, error: `En «${pareja.nombre}» (etapa ${pareja.etapa}) Zoho no permite esa misma opción. No cambié nada: desmarca la pareja y hazlo solo aquí.`, resumen };
      // La pareja puede pedir otros campos: se completan con lo mismo que se eligió aquí; si falta algo, se avisa ANTES de tocar nada.
      const mismos: Record<string, string> = {};
      for (const c of tp.campos) { const v = form[`c_${t.id}_${c.api}`]; if (v) mismos[`c_${tp.id}_${c.api}`] = v; }
      const r = datosDeTransicion(tp, nota, mismos, hoy);
      if (r.falta) return { ok: false, error: `La otra oportunidad pide «${r.falta}» y aquí no lo elegiste. No cambié nada: haz este paso solo en una, o hazlo en Zoho.`, resumen };
      dp = r.datos;
    }
    await ejecutarTransicionDeal(env, deal, t.id, d.datos, f, now);
    resumen.push(`«${deal.nombre}» pasó a ${t.destino || t.nombre}`);
    if (pareja && tp) { await ejecutarTransicionDeal(env, pareja, tp.id, dp, f, now); resumen.push(`«${pareja.nombre}» también`); }
    if (nota && !t.campos.some((c) => c.tipo === "notes")) { await crearNotaDeal(env, deal, nota, f, now); resumen.push("nota creada"); }
    if (form["completar"] === "1") {
      const tarea = await tareaPorId(env, tareaId, f, now).catch(() => null);
      if (tarea && !ESTADOS_HECHOS.includes(tarea.estado)) { await completarTarea(env, tareaId, f, now); resumen.push("tarea completada"); }
    }
    return { ok: true, resumen };
  } catch (e) {
    console.error("[crm-oportunidades] aplicarEtapa:", e);
    return { ok: false, error: e instanceof ZohoError ? e.message : "No pude actualizar Zoho. Inténtalo en unos minutos.", resumen };
  }
}

export function tarjetaResultadoEtapa(r: ResultadoEtapa): string {
  const hecho = r.resumen.length ? `<div class="text-dim" style="margin-top:4px">Hecho: ${esc(r.resumen.join(" · "))}</div>` : "";
  return r.ok
    ? `<div style="border-left:4px solid var(--ok);padding:8px 10px;font-size:12px;margin-top:6px"><b style="color:var(--ok)">✔ Zoho actualizado.</b> ${esc(r.resumen.join(" · "))}. Al recargar sale de la lista.</div>`
    : `<div style="border-left:4px solid var(--bad);padding:8px 10px;font-size:12px;margin-top:6px"><b style="color:var(--bad)">No se terminó.</b> ${esc(r.error)}${hecho}</div>`;
}

export function htmlTareasOportunidades(filas: FilaTareaOp[], hoy: string, escritura: boolean, env?: Env): string {
  if (filas.length === 0) return `<div style="padding:24px 18px;text-align:center;color:var(--dim)">No hay tareas vencidas ni para hoy en tus oportunidades 🎉</div>`;
  const COLS = "130px minmax(160px,1fr) 80px minmax(150px,1fr) 260px";
  return `<div class="crm-row crm-head" style="grid-template-columns:${COLS}"><span>Vence</span><span>Cliente</span><span>Rama</span><span>Tarea · etapa</span><span></span></div>
    ${filas
      .map((x) => {
        const id = "fo-" + x.tarea.id;
        const atr = x.atraso > 0 ? `<b style="color:var(--bad)">Vencida hace ${x.atraso} día${x.atraso === 1 ? "" : "s"}</b>` : `<b style="color:var(--ok)">Hoy</b>`;
        return `<div class="crm-row" style="grid-template-columns:${COLS};align-items:start">
          <span style="font-size:12px">${atr}<br><span class="text-dim" style="font-size:10.5px">${esc(x.tarea.vence)}</span>${escritura ? htmlPrioridad(x.tarea.id, x.tarea.prioridad) : `<br><b style="font-size:11px">${ETIQ_PRIORIDAD[x.tarea.prioridad].txt}</b>`}</span>
          <span><b style="color:var(--cream)">${esc(x.op.nombre)}</b>${x.op.telefono ? `<br><span class="text-dim" style="font-size:11px">${esc(x.op.telefono)}</span>` : ""}<br><a href="${esc(urlFichaZoho(env ?? ({} as Env), x.op.id, "Deals"))}" target="_blank" rel="noopener" style="font-size:11px;color:var(--accent)">🔗 Abrir en Zoho</a>${(() => { const d = x.op.telefono.replace(/\D/g, ""); return d.length >= 9 ? `<br><a href="https://wa.me/${esc(d)}" target="_blank" rel="noopener" style="font-size:11px;color:var(--accent)">💬 Abrir en WhatsApp</a>` : ""; })()}</span>
          <span>${chipRama(x.op.rama)}</span>
          <span class="text-muted" style="font-size:12px">${esc(x.tarea.asunto || "Tarea")}<br><span class="text-dim" style="font-size:10.5px">${esc(x.op.etapa)}</span></span>
          <span><form hx-post="/crm/seguimientos/fecha" hx-target="#${id}" hx-swap="innerHTML" hx-disabled-elt="find button" style="margin:0 0 4px;display:flex;gap:4px;flex-wrap:wrap"><input type="hidden" name="tarea" value="${esc(x.tarea.id)}"><input type="date" name="fecha" min="${esc(hoy)}" required class="crm-in" style="font-size:11px;padding:3px 4px;width:118px"><button class="bigbtn" style="cursor:pointer;padding:3px 8px;font-size:11px">Cambiar fecha</button></form>
            ${escritura ? `<button type="button" class="ghostbtn" style="border:1px solid var(--line);padding:4px 10px;font-size:11px;cursor:pointer;background:none;color:var(--cream);font-family:inherit;margin-right:4px" hx-post="/crm/oportunidades/nota-form" hx-vals='{"tarea":"${esc(x.tarea.id)}"}' hx-target="#${id}" hx-swap="innerHTML" hx-disabled-elt="this">📝 Nota y siguiente tarea</button><button type="button" class="ghostbtn" style="border:1px solid var(--line);padding:4px 10px;font-size:11px;cursor:pointer;background:none;color:var(--cream);font-family:inherit;margin-right:4px" hx-post="/crm/oportunidades/etapa-form" hx-vals='{"tarea":"${esc(x.tarea.id)}"}' hx-target="#${id}" hx-swap="innerHTML" hx-disabled-elt="this">🔄 Futuro / perdido / cancelado</button><button class="bigbtn" style="cursor:pointer;padding:4px 10px;font-size:11px" hx-post="/crm/oportunidades/completar" hx-vals='{"tarea":"${esc(x.tarea.id)}"}' hx-target="#${id}" hx-swap="innerHTML" hx-disabled-elt="this" hx-confirm="¿Marcar esta tarea como completa en Zoho?">✔ Marcar completa</button>` : ""}
            <span id="${id}" style="display:block;margin-top:3px"></span></span></div>`;
      })
      .join("")}`;
}
