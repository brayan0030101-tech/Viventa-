// Los canales reenvían el webhook si tardamos o si respondemos con error. Sin
// esto, el cliente recibe la misma respuesta dos veces y se paga doble.
import { Db } from "./client";

const KEEP_MS = 24 * 60 * 60 * 1000;

// La tabla también está en schema.sql. Se crea aquí por si el bot se actualizó
// sin volver a aplicar el esquema.
let ensured = false;
async function ensure(db: Db): Promise<void> {
  if (ensured) return;
  await db.run(
    "CREATE TABLE IF NOT EXISTS processed_messages (id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL)",
  );
  ensured = true;
}

/**
 * Marca el mensaje como visto y dice si ya lo estaba. Si D1 falla responde
 * false: es preferible contestar dos veces que perder el mensaje.
 */
export async function seenBefore(db: Db, providerMessageId: string): Promise<boolean> {
  const id = String(providerMessageId).trim();
  if (!id) return false;
  try {
    await ensure(db);
    const res = await db.run("INSERT OR IGNORE INTO processed_messages (id, seen_at) VALUES (?, ?)", [id, Date.now()]);
    return res.meta?.changes === 0;
  } catch (e) {
    ensured = false;
    console.error("dedup:", e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * Quita la marca de «ya procesado». Se usa cuando el mensaje se marcó pero NO llegó a procesarse (falló la entrega al agente):
 * sin esto el proveedor reintenta y el reintento se descarta como duplicado → mensaje perdido (19 oct 2026: un cliente pulsó el
 * botón del día de la videollamada y el bot nunca lo vio).
 */
export async function olvidarMensaje(db: Db, providerMessageId: string): Promise<void> {
  const id = String(providerMessageId).trim();
  if (!id) return;
  await db.run("DELETE FROM processed_messages WHERE id = ?", [id]).catch(() => {});
}

/** No se pudo procesar: se quita la marca para que el reenvío del canal sí entre. */
export async function forgetSeen(db: Db, id: string): Promise<void> {
  await db.run("DELETE FROM processed_messages WHERE id = ?", [id]).catch(() => {});
}

export async function purgeSeen(db: Db): Promise<void> {
  await db.run("DELETE FROM processed_messages WHERE seen_at < ?", [Date.now() - KEEP_MS]).catch(() => {});
}
