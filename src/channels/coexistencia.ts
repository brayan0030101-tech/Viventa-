import type { ChannelId } from "./shared";
import type { Env } from "../env";
import { Db } from "../db/client";
import { ConversationsRepo } from "../db/conversations";
import { MessagesRepo } from "../db/messages";
import { seenBefore } from "../db/dedup";
import { resolveTakeoverMs } from "../db/settings";

export const ECHO_PLACEHOLDER = "(Respondiste desde tu WhatsApp)";

/**
 * El dueño contestó desde la app de WhatsApp Business: el bot se hace a un lado
 * y la respuesta queda en el hilo. El proveedor puede repetir el mismo aviso;
 * sin el dedup cada repetición alargaba la pausa otra hora (ticket 6A0B7E).
 */
export async function ownerRepliedFromApp(
  env: Env,
  echo: { channel: ChannelId; phone: string; name?: string; text?: string; messageId?: string },
): Promise<boolean> {
  const db = new Db(env.DB);
  if (echo.messageId && (await seenBefore(db, `eco:${echo.messageId}`))) return false;
  const convs = new ConversationsRepo(db);
  const conv = await convs.getOrCreate(echo.channel, echo.phone, echo.name);
  await convs.setPausedUntil(conv.id, Date.now() + (await resolveTakeoverMs(env)));
  try {
    await new MessagesRepo(db).append(conv.id, "owner", echo.text?.trim() || ECHO_PLACEHOLDER);
    await convs.touchLastMessage(conv.id);
  } catch (e) {
    console.error(`[${echo.channel}] no se guardó tu respuesta en el hilo:`, e);
  }
  return true;
}
