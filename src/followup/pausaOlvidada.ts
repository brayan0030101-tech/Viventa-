import type { Env } from "../env";
import { Db } from "../db/client";
import { createHandoffTicket } from "../tools/handoffHuman";

/**
 * Red de seguridad de la toma de control (ticket 6A0B7E): una persona del
 * negocio contestó, el bot se calló, el cliente siguió escribiendo y nadie le
 * respondió. Al vencer la pausa nada despierta al bot, así que ese cliente se
 * queda esperando para siempre. No contestamos por la persona: le avisamos.
 *
 * Solo aplica si la última respuesta fue de una PERSONA (rol owner): las pausas
 * por spam o por tope diario son a propósito.
 */
const WAIT_MS = 30 * 60_000;
const MAX_AGE_MS = 24 * 3_600_000;
const MAX_PER_RUN = 20;

export async function avisarPausasOlvidadas(env: Env, now = Date.now()): Promise<number> {
  const rows = await new Db(env.DB).all<{ id: string; display_name: string | null; waiting_since: number }>(
    `SELECT c.id, c.display_name, MIN(m.created_at) AS waiting_since
       FROM conversations c
       JOIN messages m ON m.conversation_id = c.id AND m.role = 'user'
      WHERE c.paused_until IS NOT NULL
        AND c.last_message_at > ?1
        AND m.created_at > ?1
        AND m.created_at > (SELECT MAX(o.created_at) FROM messages o WHERE o.conversation_id = c.id AND o.role = 'owner')
        AND NOT EXISTS (SELECT 1 FROM messages a WHERE a.conversation_id = c.id AND a.role = 'assistant'
                          AND a.created_at > (SELECT MAX(o.created_at) FROM messages o WHERE o.conversation_id = c.id AND o.role = 'owner'))
        AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.conversation_id = c.id AND (t.status != 'resolved' OR t.created_at > m.created_at))
      GROUP BY c.id
     HAVING MIN(m.created_at) < ?2
      LIMIT ${MAX_PER_RUN}`,
    [now - MAX_AGE_MS, now - WAIT_MS],
  );
  for (const r of rows) {
    const minutes = Math.round((now - r.waiting_since) / 60_000);
    await createHandoffTicket(env, {
      conversationId: r.id,
      reason: "cliente esperando",
      summary: `${r.display_name || "El cliente"} escribió después de que tomaste la conversación y lleva ${minutes} minutos sin respuesta. El bot no se metió porque la atendías tú.`,
      category: "other",
    });
  }
  return rows.length;
}
