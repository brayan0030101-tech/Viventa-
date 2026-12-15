/**
 * Registro de lo que el bot manda por YCloud, para poder comprobar después si WhatsApp lo entregó.
 * 15 dic 2026: YCloud dejó de aceptar la LISTA de mensajes (GET /whatsapp/messages → 405), que usaban el vigilante de entregas fallidas y el registro
 * de cotizaciones. Ahora, al enviar, se guarda el `id` que devuelve YCloud (`ycloud_enviados`); `runFallosYCloud` consulta cada uno por su id
 * (GET /whatsapp/messages/{id}, que sí funciona). Las cotizaciones de ViveHome se registran en el mismo momento del envío.
 */
import type { Env } from "../env";
import { Db } from "../db/client";

const DIA = 86_400_000;

export async function asegurarTablaEnvios(db: Db): Promise<void> {
  await db.run("CREATE TABLE IF NOT EXISTS ycloud_enviados (id TEXT PRIMARY KEY, wamid TEXT, tel TEXT NOT NULL, ts INTEGER NOT NULL, tipo TEXT NOT NULL DEFAULT 'text', revisado INTEGER NOT NULL DEFAULT 0)");
}

/**
 * Anota un envío que YCloud aceptó (`res` = su respuesta, ya con status 2xx). Nunca lanza: un fallo aquí no debe afectar al envío.
 * `texto` solo sirve para detectar cotizaciones de ViveHome; no se guarda.
 */
export async function registrarEnvio(env: Env, res: Response, destino: string, texto = "", tipo = "text", now = Date.now()): Promise<void> {
  try {
    const j = (await res.clone().json().catch(() => null)) as { id?: string; wamid?: string; status?: string; to?: string; createTime?: string } | null;
    const tel = destino.replace(/\D/g, "");
    if (j?.id) {
      const db = new Db(env.DB);
      await asegurarTablaEnvios(db);
      await db.run("INSERT OR IGNORE INTO ycloud_enviados (id, wamid, tel, ts, tipo, revisado) VALUES (?,?,?,?,?,0)", [j.id, j.wamid ?? null, tel, now, tipo]);
      if (Math.random() < 0.02) await db.run("DELETE FROM ycloud_enviados WHERE ts < ?", [now - 3 * DIA]).catch(() => undefined);
    }
    if (texto.includes("quota-information") && tel) {
      const { guardarCotizaciones } = await import("./cotizaciones");
      await guardarCotizaciones(env, [{ id: j?.id, wamid: j?.wamid, to: `+${tel}`, status: "accepted", createTime: new Date(now).toISOString(), text: texto }]);
    }
  } catch (e) {
    console.warn("[registrarEnvio]", e instanceof Error ? e.message : e);
  }
}
