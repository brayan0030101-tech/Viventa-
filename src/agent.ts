import { Agent } from "agents";
import { applyLanguage } from "./idioma";
import { streamText } from "ai";
import type { SystemModelMessage } from "ai";
import type { Env } from "./env";
import { Db } from "./db/client";
import { ConversationsRepo, type Conversation } from "./db/conversations";
import { MessagesRepo, usableHistory } from "./db/messages";
import { llmFailureReply } from "./failureReply";
import { isSilentTurn, writeClosingText, type ClosingToolResult } from "./llm/closingText";
import { isPro } from "./config";
import { resolveAgentConfig } from "./settings-loader";
import { SETTING_KEYS, SettingsRepo } from "./db/settings";
import { maskTelegramToken, unmaskTelegramToken } from "./telegramFiles";
import { buildTools } from "./tools";
import {
  AUDIO_EMPTY,
  AUDIO_NOT_UNDERSTOOD,
  IMAGE_NO_CAPTION,
  PHOTO_UNREADABLE_NOTE,
  imageTurn,
} from "./media/inbound";
import { chunkReply, stripMarkdown } from "./replies/chunker";
import { joinStepTexts } from "./llm/stepText";
import { pickAdapter } from "./replies/sender";
import { selectModel } from "./upgrade/modelSelector";
import type { Tier } from "./upgrade/modelSelector";
import { dateAnchorBlock, ownerTimeZone } from "./time/dateAnchor";
import { monthIaCostUsd, applyBudgetGuard } from "./budget";
import { CustomerFactsRepo } from "./db/facts";
import { createModel } from "./llm/provider";
import { costOfUsage } from "./pricing";
import { effortOptions, systemCacheOptions, withCacheBreakpoint } from "./llm/cache";
import { recordIaUsage } from "./db/ia-usage";
import type { ChannelId } from "./channels/shared";
import type { SearchKbResult } from "./tools/searchKb";
import { dispatchMobilePush } from "./mobile-push";
import { renderPush } from "./lib/push-templates";
import { TEST_CHANNEL } from "./db/testFilter";
import { mapMessageToAiTurn } from "./history";
import { maskContact } from "./lib/mask";

// El AI SDK's APICallError trae statusCode/responseBody/url como propiedades
// propias, pero `console.error("texto", e)` con el objeto Error solo imprime
// "Nombre: mensaje" en los logs de Cloudflare — el detalle real (por qué
// Anthropic devolvió 403 "Forbidden", por ejemplo) se pierde. Esto lo saca a
// la superficie para poder diagnosticar sin depender de capturar el tail en
// el segundo exacto que pasa (2026-09-25: varios "Forbidden" intermitentes
// sin poder ver el cuerpo real de la respuesta).
function describeApiError(e: unknown): Record<string, unknown> {
  if (!e || typeof e !== "object") return { error: String(e) };
  const anyE = e as any;
  return {
    name: anyE.name,
    message: anyE.message,
    statusCode: anyE.statusCode,
    url: anyE.url,
    responseBody:
      typeof anyE.responseBody === "string" ? anyE.responseBody.slice(0, 1000) : anyE.responseBody,
    responseHeaders: anyE.responseHeaders,
    cause: anyE.cause ? String(anyE.cause) : undefined,
  };
}

// El cliente mandó un archivo (PDF/doc) sin nada escrito. El bot no lo lee: se
// lo pasa a una persona y se lo dice, para no dejarlo en visto.
const FILE_RECEIVED_REPLY =
  "Recibí tu archivo 📄 — se lo paso a una persona del equipo para revisarlo.";

// Máx 1 push tipo `message` (Forja Inbox móvil, conversación pausada) cada
// este intervalo — evita que una ráfaga de mensajes del cliente (15 seguidos)
// mande 15 notificaciones seguidas. Mismo espíritu que HOT_PUSH_THROTTLE_MS
// en db/leads.ts, pero por-conversación vía estado del DO (ver lastMessagePushAt).
const MESSAGE_PUSH_THROTTLE_MS = 2 * 60 * 1000;
// Preview del mensaje del cliente en el push: recortado, NUNCA el transcript
// completo — mismo largo que usa el preview de la lista de conversaciones
// (api-inbox.ts GET /conversations).
const MESSAGE_PUSH_PREVIEW_LEN = 140;

export interface SupportAgentState {
  conversationId: string | null;
  channel: string;
  channelUserId: string;
  pendingMessages: { text: string; receivedAt: number }[];
  lastAlarmAt: number;
  lastUserLang: string;
  toolCallsInLast2Turns: number;
  lastSearchKbScore: number;
  imageRetryCount: number;
  /** Último push tipo `message` (Forja Inbox móvil) mandado mientras esta
   *  conversación estaba pausada. Throttle: máx 1 cada MESSAGE_PUSH_THROTTLE_MS
   *  para que 15 mensajes seguidos del cliente no manden 15 notificaciones. Vive
   *  en el estado del DO (uno por conversación — misma llave channel+channelUserId
   *  que usa agentStub) en vez de D1: no hace falta tabla nueva y ya es
   *  inherentemente por-conversación. */
  lastMessagePushAt: number;
  /** Filas de `media` capturadas para el turno que está en el buffer. Se ligan
   *  al mensaje `user` en processBuffer (el id del mensaje no existe cuando se
   *  captura el archivo). */
  pendingMediaIds: string[];
}

export interface AgentIncomingPayload {
  channel: string;
  channelUserId: string;
  displayName?: string;
  text?: string;
  audioUrl?: string;
  imageUrl?: string;
  /** Duración de la nota de voz, cuando el canal la da (Telegram). */
  audioDurationS?: number;
  /** Documento/PDF del cliente: el bot no lo lee, lo escala a una persona. */
  fileUrl?: string;
  fileName?: string;
  fileMime?: string;
  isOwnerMessage?: boolean;
}

interface ProcessedMedia {
  processedText: string;
  hasImage: boolean;
  /** Ids de `media` capturados en este payload. */
  mediaIds: string[];
  /** Llegó un documento que el bot no puede leer. */
  fileReceived: boolean;
  /** El documento venía con texto propio (caption) → el bot sí contesta eso. */
  fileHasText: boolean;
}

export class SupportAgent extends Agent<Env, SupportAgentState> {
  /** Turnos en fila: el siguiente espera a que termine el anterior. */
  private turnChain: Promise<void> = Promise.resolve();

  initialState: SupportAgentState = {
    conversationId: null,
    channel: "",
    channelUserId: "",
    pendingMessages: [],
    lastAlarmAt: 0,
    lastUserLang: "es",
    toolCallsInLast2Turns: 0,
    lastSearchKbScore: 1,
    imageRetryCount: 0,
    lastMessagePushAt: 0,
    pendingMediaIds: [],
  };

  /**
   * Called by the Worker fetch handler when a webhook arrives for this user.
   * Buffers the message, schedules/resets an alarm.
   */
  async ingest(payload: AgentIncomingPayload): Promise<{ acknowledged: true }> {
    // El DO del chat corre en su propio env y NO pasa por el middleware del
    // Worker: aplicamos el tier efectivo aquí para que Forja+ (visión, tools
    // Pro, Blindaje) se prenda/apague en el chat también. Cache 30s por isolate.
    const { applyTier } = await import("./tier");
    await applyTier(this.env);
    await applyLanguage(this.env);

    const db = new Db(this.env.DB);
    const convs = new ConversationsRepo(db);
    // Capturado ANTES de getOrCreate: si la fila ya existía, su started_at es
    // de antes de este instante; si se acaba de crear ahora, started_at cae
    // DESPUÉS de este timestamp. Así distinguimos "cliente nuevo" de "cliente
    // con historia" sin tocar ConversationsRepo ni el schema — ver más abajo.
    const antesDeGetOrCreate = Date.now();
    const conv = await convs.getOrCreate(
      payload.channel,
      payload.channelUserId,
      payload.displayName,
    );
    this.setState({
      ...this.state,
      channel: payload.channel,
      channelUserId: payload.channelUserId,
      conversationId: conv.id,
    });

    // NOTA: antes, un mensaje del dueño (isOwnerMessage) auto-pausaba la
    // conversación 60 min. Pero ese flag SOLO lo pone el canal de Telegram, y
    // solo cuando el remitente es el propio dueño (channelUserId ==
    // OWNER_TELEGRAM_CHAT_ID). En Telegram 1-a-1 el dueño no puede escribir en
    // el hilo de un cliente, así que ese flag nunca es una intervención real:
    // siempre es el dueño PROBANDO su bot como si fuera cliente. Auto-pausar ahí
    // creaba un ciclo — reanudar → probar → re-pausa (reportado 30-jul-2026).
    //
    // La pausa por intervención real se hace desde el panel (inbox → responder /
    // Pausar), que sí respeta takeover_minutes. Aquí el mensaje del dueño sigue
    // su curso normal para que el bot le responda y pueda probarlo.

    // Media se procesa ANTES de las pausas: una conversación en pausa igual debe
    // dejar el mensaje del cliente en el panel, y legible — la transcripción de la
    // nota de voz, no "(audio)".
    const media = await this.processMedia(payload, db, conv.id);
    const { processedText, hasImage } = media;

    // ── Freno urgente (2026-09-28, pedido del dueño): el bot estaba
    // interviniendo en conversaciones que Maricela YA lleva a mano y dañando
    // el trato con clientes antiguos (Requerimientos_chat_bot.pdf §2). Mientras
    // se arma el flujo completo del documento (detección fina de "cliente
    // nuevo" con lead/ticket/cita, prospección guiada, etc.), este freno usa
    // lo único que hace falta para resolver el daño real: si la conversación
    // YA EXISTÍA antes de este mensaje (cliente con historia previa), el bot
    // se calla — igual que una pausa manual — y Maricela sigue por WhatsApp
    // sin que el bot se le cruce. Con alguien que escribe por primera vez,
    // el bot sigue funcionando normal. Toggle por si hace falta apagarlo:
    // settings.mute_clientes_antiguos = '0' lo desactiva sin redeploy.
    const esClienteAntiguo = conv.started_at < antesDeGetOrCreate;
    // .all() (no .get) a propósito: es el mismo método bulk que ya usa
    // resolveAgentConfig() para leer settings, y el que los tests stubean
    // (stubSettings/SettingsRepo.prototype.all) — .get() pega directo a D1 y
    // rompe en los tests que corren con env.DB de mentira.
    const settingsAll = await new SettingsRepo(db).all();
    const muteClientesAntiguos = settingsAll["mute_clientes_antiguos"] !== "0";

    // Conversación en pausa (un humano tomó el control) O cliente antiguo con
    // el freno activo: el bot se calla, pero el mensaje del cliente DEBE
    // registrarse — si no, nunca aparece en el panel y el equipo no tiene qué
    // contestar a mano (que es el punto de pausar). Visto en prod (2026-07-29).
    // Reportado por conconfianza.
    if ((await convs.isPaused(conv.id)) || (esClienteAntiguo && muteClientesAntiguos)) {
      await this.recordWithoutReplying(db, conv.id, processedText, media.mediaIds);
      // El cliente escribió mientras un humano atiende: justo cuando quiere enterarse.
      await this.pushIncoming(conv, payload, processedText);
      return { acknowledged: true };
    }

    // Keyword del modo evento (QUIERO/RECURSOS): se cuenta para el embudo y el
    // mensaje SIGUE su camino al agente (LLM) — el playbook de qué hacer con la
    // keyword vive en el system prompt. Solo le quitamos la espera del buffer.
    // El chat de prueba NO ensucia el embudo del evento: la keyword se ignora
    // para keyword_hits (el mensaje sigue su camino normal al agente).
    let isEventKeyword = false;
    if (payload.text && !payload.audioUrl && !payload.imageUrl && payload.channel !== TEST_CHANNEL) {
      const { logKeywordHit } = await import("./tools/masterclass");
      isEventKeyword = (await logKeywordHit(this.env, payload.text, conv.id)) !== null;
    }

    // Guardrail anti-abuso. El tope diario de turnos aplica a TODO mensaje que
    // produce un turno (texto, AUDIO e IMAGEN incluidos) — una ráfaga de notas
    // de voz también quema la llave de IA del miembro, así que cuenta igual. El
    // anti-repetición sí es solo-texto (necesita texto para detectar la copia).
    // Las keywords del evento quedan exentas del anti-repetición.
    if (!isEventKeyword) {
      try {
        const { isRepeatSpam, SPAM_SNOOZE_MS, isOverDailyCap, DAILY_CAP_SNOOZE_MS, DAILY_CAP_MESSAGE } =
          await import("./spam");
        // Anti-repetición (solo texto).
        if (payload.text && !payload.audioUrl && !payload.imageUrl && (await isRepeatSpam(db, conv.id, payload.text))) {
          await convs.setPausedUntil(conv.id, Date.now() + SPAM_SNOOZE_MS);
          await this.recordWithoutReplying(db, conv.id, processedText);
          // Quien repite un mensaje casi nunca es un bot: suele ser alguien con
          // prisa que cree que no le leyeron. Callar sin avisar era indistinguible
          // de un bot roto (reporte de Eduardo Cume) — el tope diario sí se
          // despide; este guard ahora también, y deja ticket para que la pausa
          // aparezca en el panel de alguien. Best-effort: si algo falla, la
          // pausa aplica igual.
          const { REPEAT_PAUSE_MESSAGE } = await import("./spam");
          try {
            const channel = payload.channel as ChannelId;
            await new MessagesRepo(db).append(conv.id, "assistant", REPEAT_PAUSE_MESSAGE);
            await pickAdapter(channel).sendReply(
              { channel, channelUserId: payload.channelUserId, chunks: [REPEAT_PAUSE_MESSAGE] },
              this.env,
            );
            const { createHandoffTicket } = await import("./tools/handoffHuman");
            await createHandoffTicket(this.env, {
              conversationId: conv.id,
              reason: "conversación pausada (mensajes repetidos)",
              summary: `El cliente mandó el mismo mensaje varias veces ("${payload.text.slice(0, 120)}") y la conversación quedó en pausa 1 hora. Puede ser alguien con prisa: échale un ojo y contéstale tú si hace falta.`,
              category: "other",
            });
          } catch (e) {
            console.warn("[spam-guard] aviso/ticket del anti-repetición falló:", e);
          }
          console.warn(`[spam-guard] conv ${conv.id} en cooldown 1h (mensaje repetido) — cliente avisado + ticket`);
          return { acknowledged: true };
        }
        // Tope diario de turnos (texto + media): despedida amable UNA vez +
        // descanso 12h. La pausa garantiza que no se repita (los siguientes
        // mensajes mueren en isPaused antes de llegar aquí).
        if (await isOverDailyCap(db, conv.id)) {
          await convs.setPausedUntil(conv.id, Date.now() + DAILY_CAP_SNOOZE_MS);
          await this.recordWithoutReplying(db, conv.id, processedText);
          await new MessagesRepo(db).append(conv.id, "assistant", DAILY_CAP_MESSAGE);
          const channel = payload.channel as ChannelId;
          await pickAdapter(channel).sendReply(
            { channel, channelUserId: payload.channelUserId, chunks: [DAILY_CAP_MESSAGE] },
            this.env,
          );
          console.warn(`[spam-guard] conv ${conv.id} tope diario de turnos → descanso 12h`);
          return { acknowledged: true };
        }
      } catch (e) {
        // El guard es un extra, nunca la ruta crítica: si falla, se responde normal.
        console.warn("[spam-guard] check failed:", e);
      }
    }

    // (media ya se procesó arriba, antes de las pausas — ver processMedia)

    // Archivo del cliente (PDF/doc): el bot no puede leerlo, así que lo escala a
    // una persona. El contenido del archivo JAMÁS llega al LLM.
    if (media.fileReceived) {
      await this.handleIncomingFile(db, conv, payload);
      // Solo el archivo (sin nada escrito): no hay nada que contestarle al LLM.
      // Se registra el mensaje, se le avisa al cliente con una línea fija y se
      // corta aquí — sin armar la alarma del buffer.
      if (!media.fileHasText) {
        await this.recordWithoutReplying(db, conv.id, processedText, media.mediaIds);
        try {
          const channel = payload.channel as ChannelId;
          await new MessagesRepo(db).append(conv.id, "assistant", FILE_RECEIVED_REPLY);
          await pickAdapter(channel).sendReply(
            { channel, channelUserId: payload.channelUserId, chunks: [FILE_RECEIVED_REPLY] },
            this.env,
          );
        } catch (e) {
          console.error("[ingest] aviso de archivo recibido falló:", e);
        }
        return { acknowledged: true };
      }
    }

    // Resolve effective config (D1 settings overlaid on env defaults).
    // We need at least bot_paused (to decide whether to reply) and the buffer.
    const cfg = await resolveAgentConfig(this.env, []);

    // Bot apagado desde el panel: el mensaje se registra (el dueño lo tiene que
    // poder leer) y no se responde. No entra al buffer: ya quedó en D1, y al
    // reanudar se guardaría y contestaría por segunda vez.
    if (cfg.botPaused) {
      await this.recordWithoutReplying(db, conv.id, processedText, media.mediaIds);
      // Con el bot apagado contesta una persona: sin aviso, nadie se entera.
      await this.pushIncoming(conv, payload, processedText);
      return { acknowledged: true };
    }

    if (cfg.pushAllMessages) await this.pushIncoming(conv, payload, processedText);

    // Append to buffer (we always persist the client's message)
    const pending = [
      ...this.state.pendingMessages,
      { text: processedText, receivedAt: Date.now() },
    ];
    this.setState({
      ...this.state,
      pendingMessages: pending,
      imageRetryCount: hasImage ? 0 : this.state.imageRetryCount,
      // Se acumulan igual que pendingMessages: el turno puede juntar varios
      // payloads (foto + texto) antes de que la alarma dispare.
      // `?? []`: un DO creado antes de esta versión trae el estado viejo, sin
      // el campo — leerlo a secas revienta con "not iterable".
      pendingMediaIds: [...(this.state.pendingMediaIds ?? []), ...media.mediaIds],
    });

    // Keyword del evento → fast lane: procesa casi al instante (el cierre en
    // vivo no puede esperar el buffer completo).
    // Rescate de mensajes varados: una alarma de Cloudflare puede fallar en
    // silencio y dejar el mensaje del cliente esperando hasta que reescriba
    // (vimos a un cliente esperar 11 min y escribir "¿Hola?"). Si el más viejo del
    // buffer ya rebasó 2x el tiempo normal, no esperes otra ventana entera.
    // Reportado por conconfianza.
    // Chat de prueba → misma fast lane: el instalador está viendo la pantalla y
    // no debe esperar BUFFER_SECONDS para saber si su bot responde.
    const oldestAt = pending[0]?.receivedAt ?? Date.now();
    const hasStranded = Date.now() - oldestAt > cfg.bufferMs * 2;
    const isTestChat = payload.channel === TEST_CHANNEL;
    const alarmAt = Date.now() + (isEventKeyword || hasStranded || isTestChat ? 500 : cfg.bufferMs);
    await this.programarBuffer(alarmAt);
    // Candado barato contra la alarma perdida: si no quedó armada, reintenta una
    // vez y deja rastro en el log.
    if ((await this.ctx.storage.getAlarm()) === null) {
      console.error("[ingest] alarm was not armed — retrying");
      await this.ctx.storage.setAlarm(alarmAt);
    }
    this.setState({ ...this.state, lastAlarmAt: alarmAt });

    return { acknowledged: true };
  }

  /**
   * Audio → transcripción; imagen → marcador multimodal Pro; documento → nada al
   * LLM (ver handleIncomingFile). En los tres casos, si el bot tiene bucket R2
   * (binding MEDIA) el archivo se COPIA ahí antes de que la URL del proveedor
   * expire — las de WhatsApp mueren en 10 min y las de Telegram en ~1h, así que
   * sin esa copia el hilo móvil enseñaría enlaces muertos.
   *
   * OJO con el gating: la Bóveda (setting) controla la GALERÍA del panel; el
   * hilo móvil necesita el archivo aunque el superpoder esté apagado, así que
   * el opt-in de facto es tener el binding. Fail-open — jamás bloquea el ingest.
   *
   * Extraído de ingest() para que los caminos en pausa puedan registrar un
   * mensaje LEGIBLE (la transcripción, no un placeholder).
   */
  private async processMedia(
    payload: AgentIncomingPayload,
    db: Db,
    conversationId: string,
  ): Promise<ProcessedMedia> {
    let processedText = payload.text ?? "";
    let hasImage = false;
    const mediaIds: string[] = [];
    const { captureIncomingMedia } = await import("./media/boveda");
    const { mediaMarker, fileMarker } = await import("./lib/media-markers");

    if (payload.audioUrl) {
      // Copia primero (la URL está lo más fresca posible), transcribe después.
      const audioId = await captureIncomingMedia(this.env, db, {
        conversationId,
        url: payload.audioUrl,
        kind: "audio",
        durationS: payload.audioDurationS,
      });
      if (audioId) mediaIds.push(audioId);
      // Dos intentos: un fallo puntual (la descarga por el proxy firmado, Workers AI) no debe dejar al cliente sin respuesta.
      let motivoFallo = "";
      try {
        const { transcribeAudio } = await import("./media/transcribe");
        let result: { text: string } | null = null;
        for (let intento = 1; intento <= 2 && !result; intento++) {
          try {
            result = await transcribeAudio(payload.audioUrl, this.env);
          } catch (e) {
            if (intento >= 2) throw e;
            console.warn("[ingest] transcripción falló, reintentando:", e instanceof Error ? e.message : e);
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
        processedText = result?.text || AUDIO_EMPTY;
        if (!result?.text) motivoFallo = "la transcripción salió vacía";
      } catch (e) {
        console.error("[ingest] transcription failed:", e);
        processedText = AUDIO_NOT_UNDERSTOOD;
        motivoFallo = e instanceof Error ? e.message.slice(0, 120) : "error técnico";
      }
      if (motivoFallo) {
        // Nunca en silencio: queda un hallazgo en «Auditoría» para que alguien escuche el audio y le conteste al cliente.
        try {
          const { registrarHallazgo } = await import("./followup/auditor");
          await registrarHallazgo(this.env, {
            tipo: "mensaje_ilegible",
            convId: `${payload.channel}:${payload.channelUserId}`,
            clave: `audio:${Date.now()}`,
            detalle: `Un audio del cliente no se pudo transcribir (${motivoFallo}). Escúchalo en WhatsApp y respóndele.`,
          });
        } catch {
          /* el aviso nunca tumba el mensaje */
        }
      }
      if (audioId) processedText = `${processedText}\n${mediaMarker(audioId)}`;
    }

    if (payload.imageUrl) {
      hasImage = true;
      const imageId = await captureIncomingMedia(this.env, db, {
        conversationId,
        url: payload.imageUrl,
        caption: payload.text ?? undefined,
        kind: "image",
      });
      if (imageId) mediaIds.push(imageId);
      // Pro-only: if free tier, strip the image and inform the bot owner-side
      if (!isPro(this.env)) {
        processedText =
          (processedText || "") +
          "\n(El cliente mandó una imagen, pero tu plan no soporta análisis de imágenes.)";
      } else {
        processedText =
          (processedText || IMAGE_NO_CAPTION) +
          // Enmascara el token: una file URL de Telegram lo lleva dentro, y este
          // marcador se persiste en D1 (y se ve en el panel y en los exports).
          // Ver src/telegramFiles.ts. Reportado por conconfianza.
          `\n[IMAGE_URL: ${maskTelegramToken(payload.imageUrl)}]`;
      }
      // El marcador de archivo va ADEMÁS del [IMAGE_URL:], que se conserva
      // intacto: de él dependen el flujo multimodal y el Blindaje en bots ya
      // desplegados (ver lib/media-markers.ts).
      if (imageId) processedText = `${processedText}\n${mediaMarker(imageId)}`;
    }

    // Documento/PDF: hasta hoy se perdía en silencio en TODOS los canales (los
    // parsers lo descartaban). Ahora se archiva y se muestra en el hilo; el
    // contenido NUNCA va al LLM — lo revisa una persona (handleIncomingFile).
    let fileReceived = false;
    if (payload.fileUrl) {
      fileReceived = true;
      const fileId = await captureIncomingMedia(this.env, db, {
        conversationId,
        url: payload.fileUrl,
        mime: payload.fileMime,
        filename: payload.fileName,
        caption: payload.text ?? undefined,
        kind: "document",
      });
      if (fileId) mediaIds.push(fileId);
      processedText =
        (processedText ? `${processedText}\n` : "") +
        fileMarker(payload.fileName || "documento") +
        (fileId ? ` ${mediaMarker(fileId)}` : "");
    }

    return {
      processedText,
      hasImage,
      mediaIds,
      fileReceived,
      fileHasText: fileReceived && !!(payload.text ?? "").trim(),
    };
  }

  /**
   * Aviso «te escribió X» a la app móvil. Máximo uno por conversación cada
   * MESSAGE_PUSH_THROTTLE_MS. Va en waitUntil: ingest() le debe su respuesta al
   * canal y un control plane lento no puede colgarla. El chat de prueba nunca
   * avisa (quien escribe es el dueño). Contacto enmascarado y vista previa corta.
   */
  private async pushIncoming(conv: Conversation, payload: AgentIncomingPayload, text: string): Promise<void> {
    const now = Date.now();
    if (payload.channel === TEST_CHANNEL || now - this.state.lastMessagePushAt <= MESSAGE_PUSH_THROTTLE_MS) return;
    this.setState({ ...this.state, lastMessagePushAt: now });
    const cliente = conv.display_name || maskContact(conv.channel_user_id) || "Cliente";
    const preview = (await this.pushPreview(text, payload)).replace(/\s+/g, " ").slice(0, MESSAGE_PUSH_PREVIEW_LEN);
    this.ctx.waitUntil?.(
      dispatchMobilePush(this.env, {
        type: "message",
        ...renderPush("message", { cliente, preview }),
        conversationId: conv.id,
      }),
    );
  }

  /** Texto del push: lo que escribió el cliente, o qué archivo mandó. */
  private async pushPreview(processedText: string, payload: AgentIncomingPayload): Promise<string> {
    const { stripMediaMarkers } = await import("./lib/media-markers");
    const limpio = stripMediaMarkers(processedText).replace("(imagen sin caption)", "").trim();
    if (limpio) return limpio;
    if (payload.fileUrl) return `📄 ${payload.fileName || "Archivo"}`;
    if (payload.imageUrl) return "📷 Foto";
    if (payload.audioUrl) return "🎤 Nota de voz";
    return "(archivo)";
  }

  /**
   * El cliente mandó un archivo que el bot no sabe leer. Se le avisa a una
   * persona (ticket de handoff → la conversación sale como "Te necesita" en la
   * app, sin código extra) y al cliente se le contesta una línea fija para que
   * no quede en visto. NO se pausa el bot: si el archivo venía con una pregunta
   * escrita, el bot igual la responde.
   */
  private async handleIncomingFile(
    db: Db,
    conv: { id: string; channel: string; channel_user_id: string },
    payload: AgentIncomingPayload,
  ): Promise<void> {
    try {
      // Un cliente que suelta 5 PDFs seguidos no necesita 5 tickets ni 5 avisos
      // al dueño: con la conversación ya escalada, basta.
      const abierto = await db.first<{ n: number }>(
        "SELECT COUNT(*) AS n FROM tickets WHERE conversation_id = ? AND status != 'resolved'",
        [conv.id],
      );
      if ((abierto?.n ?? 0) === 0) {
        const { createHandoffTicket } = await import("./tools/handoffHuman");
        await createHandoffTicket(this.env, {
          conversationId: conv.id,
          reason: "archivo del cliente",
          summary: `El cliente mandó un archivo (${payload.fileName || payload.fileMime || "documento"}) que el bot no puede leer. Revísalo en el hilo y contéstale tú.`,
          category: "other",
        });
      }
    } catch (e) {
      console.error("[ingest] no se pudo escalar el archivo del cliente:", e);
    }
  }

  /**
   * El bot no va a responder este, pero el mensaje del cliente igual tiene que
   * llegar al panel para que un humano lo tome. Best-effort a propósito: si D1
   * falla, el webhook NO debe fallar — perder el registro es malo, devolverle un
   * error al canal es peor. Reportado por conconfianza.
   */
  private async recordWithoutReplying(
    db: Db,
    conversationId: string,
    text: string,
    mediaIds: string[] = [],
  ): Promise<void> {
    if (!text.trim()) return;
    try {
      const id = await new MessagesRepo(db).append(conversationId, "user", text);
      await new ConversationsRepo(db).touchLastMessage(conversationId);
      if (mediaIds.length) {
        const { attachMediaToMessage } = await import("./media/boveda");
        await attachMediaToMessage(db, mediaIds, id);
      }
    } catch (e) {
      console.error("[ingest] could not record the message while paused:", e);
    }
  }

  /**
   * Called by the agents SDK scheduler when the msg-buffer task fires.
   * Vacía el buffer y suelta el turno del LLM fuera de la alarma.
   */
  async processBuffer(): Promise<void> {
    const buffered = [...this.state.pendingMessages];
    const bufferedMediaIds = [...(this.state.pendingMediaIds ?? [])];
    this.setState({ ...this.state, pendingMessages: [], pendingMediaIds: [] });
    if (buffered.length === 0) return;

    const combined = buffered.map((m) => m.text).join("\n").trim();
    if (!combined) return;

    // La alarma se corta a los ~30 s: un turno con varias herramientas moría sin respuesta. Con waitUntil el candado se suelta de inmediato;
    // turnChain forma los turnos en fila (un solo turno a la vez por conversación: sin eso dos ráfagas se contestan cruzadas).
    // https://github.com/cloudflare/agents/issues/600
    const work = this.turnChain.then(() => this.runBufferedTurn(combined, bufferedMediaIds));
    this.turnChain = work;
    if (typeof this.ctx?.waitUntil === "function") {
      this.ctx.waitUntil(work);
      return;
    }
    await work;
  }

  /**
   * Reintento automático de un turno que falló por el proveedor de IA (lo llama
   * el cron, ver followup/reintentosIA.ts). Vuelve a responder al último mensaje
   * del cliente SIN guardarlo otra vez. Si falla de nuevo, registrarFalloIA decide
   * si hay otro reintento o si ya toca avisar a una persona.
   */
  async retryFailedTurn(conv?: { id: string; channel: string; channelUserId: string }): Promise<void> {
    // Un agente recién creado (p. ej. al fijar AGENT_LOCATION_HINT el nombre del DO cambia) no tiene
    // estado: sin esto el reintento no encontraba la conversación y no hacía nada.
    if (conv && !this.state.conversationId) {
      this.setState({ ...this.state, channel: conv.channel as any, channelUserId: conv.channelUserId, conversationId: conv.id });
    }
    const work = this.turnChain.then(() => this.runBufferedTurn("", [], true));
    this.turnChain = work;
    await work;
  }

  /** El turno completo; nunca lanza (rompería la fila de turnos). Cualquier falla imprevista acaba en silencio + aviso al dueño. */
  async runBufferedTurn(combined: string, mediaIds: string[] = [], retry = false): Promise<void> {
    try {
      await this.runBufferedTurnInner(combined, mediaIds, retry);
    } catch (e: unknown) {
      await this.notifyOwnerTurnFailed("el turno falló de forma inesperada", e);
    }
  }

  /**
   * Camino único para "el turno falló y el bot se queda mudo a propósito": lo
   * usa tanto un fallo del proveedor de IA (más abajo) como el catch-all de
   * processBuffer(). Nunca se le manda un error al cliente (decisión del
   * dueño 2026-09-25 — un negocio que le escribe "algo falló" a un lead se ve
   * poco profesional); en cambio se avisa al dueño con un ticket para que
   * responda a mano. Solo necesita this.state/this.env — funciona sin
   * importar en qué punto del turno haya fallado.
   */
  private async notifyOwnerTurnFailed(reason: string, detail: unknown): Promise<void> {
    console.error(
      `[SupportAgent.processBuffer] ${reason} — no se le manda ningún error al cliente, se avisa al dueño`,
      detail,
    );
    const convId = this.state.conversationId;
    if (!convId) return;
    try {
      const db = new Db(this.env.DB);
      const convs = new ConversationsRepo(db);
      const conv = await convs.getById(convId).catch(() => null);
      const { createHandoffTicket } = await import("./tools/handoffHuman");
      await createHandoffTicket(this.env, {
        conversationId: convId,
        reason: "bot sin responder",
        summary: `${conv?.display_name ?? "Cliente"} (${this.state.channel}) escribió y ${reason} — el bot se quedó en silencio a propósito en vez de mandar un error. Respondele a mano.`,
      });
    } catch (eTicket) {
      console.error("[SupportAgent.processBuffer] no se pudo avisar al dueño:", eTicket);
    }
  }

  /**
   * Aviso INMEDIATO al dueño: un cliente se quedó sin respuesta. El watchdog
   * solo alerta con 3+ fallos en 30 min; con 1 o 2 nadie se enteraba.
   */
  private async notifyUnanswered(convId: string, lastUserText: string): Promise<void> {
    if (this.state.channel === TEST_CHANNEL) return;
    try {
      const { notifyOwner } = await import("./tools/handoffHuman");
      const { stripMediaMarkers } = await import("./lib/media-markers");
      const lastUser = stripMediaMarkers(lastUserText).replace(/\s+/g, " ").trim();
      await notifyOwner(this.env, {
        reason: "el bot no pudo responder",
        summary:
          `Cliente ${this.state.channelUserId} (${this.state.channel}) se quedó esperando. ` +
          `Escribió: "${lastUser.slice(0, 200)}". Contéstale tú desde el panel.`,
        ticketId: `fallo-${convId}`,
      });
    } catch (e) {
      console.error("[SupportAgent] aviso de fallo al dueño falló:", e);
    }
  }

  /**
   * Programa el procesamiento del buffer y retira los que ya estaban pendientes,
   * para que varios mensajes seguidos se contesten juntos. Se listan ANTES de
   * crear el nuevo: si dos mensajes entran a la vez, ninguno borra el del otro.
   * Siempre por la API pública del SDK: sus tablas internas cambian entre versiones.
   */
  private async programarBuffer(alarmAt: number): Promise<void> {
    const previos = await this.listSchedules();
    await this.schedule(new Date(alarmAt), "processBuffer");
    for (const p of previos) {
      if (p.callback === "processBuffer") await this.cancelSchedule(p.id);
    }
  }

  /** Guarda el mensaje del cliente; si D1 tropieza, un segundo intento. */
  private async guardarDelCliente(msgs: MessagesRepo, convId: string, text: string): Promise<string | null> {
    for (let intento = 1; ; intento++) {
      try {
        return await msgs.append(convId, "user", text);
      } catch (e) {
        console.error(`[SupportAgent] no se guardó el mensaje del cliente (intento ${intento}):`, e);
        if (intento === 2) return null;
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }

  private async runBufferedTurnInner(combined: string, bufferedMediaIds: string[], retry = false): Promise<void> {
    // Despertó por alarm del DO (sin middleware): refresca el tier efectivo para
    // que el Blindaje (Pro) y el gating de la respuesta usen el valor real.
    const { applyTier } = await import("./tier");
    await applyTier(this.env);
    await applyLanguage(this.env);

    const db = new Db(this.env.DB);
    const msgs = new MessagesRepo(db);
    const convs = new ConversationsRepo(db);
    const convId = this.state.conversationId;
    if (!convId) {
      console.warn("[SupportAgent.processBuffer] no conversation_id in state");
      return;
    }

    let guardado = true;
    if (retry) {
      // Reintento: se responde al último mensaje ya guardado, y solo si sigue sin respuesta.
      const last = (await msgs.lastN(convId, 1))[0];
      if (!last || last.role !== "user") return;
      combined = last.content;
    } else {
    // Persist user message
    const userMsgId = await this.guardarDelCliente(msgs, convId, combined);
    guardado = userMsgId !== null;
    // Liga los archivos de este turno al mensaje recién creado: sin esto el hilo
    // móvil los intercalaría por timestamp (heurística que con una ráfaga de
    // fotos puede pegarlos al mensaje equivocado). Best-effort.
    if (bufferedMediaIds.length && userMsgId) {
      const { attachMediaToMessage } = await import("./media/boveda");
      await attachMediaToMessage(db, bufferedMediaIds, userMsgId);
    }
    await convs.touchLastMessage(convId).catch((e) => console.warn("[SupportAgent] touchLastMessage:", e));
    }

    // Alguien tomó el control mientras el mensaje esperaba en el buffer: queda
    // registrado para el humano y el bot no se mete.
    if (await convs.isPaused(convId).catch(() => false)) return;

    // Historial de 80 (20 se quedaba corto: un cliente que vuelve semanas después hablaba de algo que el bot ya no veía), sin renglones en blanco
    // Si D1 falla aquí, se contesta sin memoria: es mejor que dejarlo en visto.
    const leido = await msgs.lastN(convId, 80).catch((e) => {
      console.error("[SupportAgent] no se pudo leer el historial:", e);
      return null;
    });
    const history = usableHistory(leido ?? []);
    if (!retry && (!guardado || !leido)) {
      history.push({ role: "user", content: combined } as (typeof history)[number]);
    }
    const aiMessages: any[] = history.slice(0, -1).map(mapMessageToAiTurn);
    // Build the LAST user message multimodal-aware: if it carries an
    // [IMAGE_URL: ...] marker AND we're on the Pro tier, attach the image.
    const lastUserMsg = history[history.length - 1];
    if (lastUserMsg) {
      const { stripMediaMarkers } = await import("./lib/media-markers");
      // Los marcadores son contabilidad interna: el modelo ve el texto limpio.
      let cleanText = stripMediaMarkers(lastUserMsg.content);
      // El modelo NO ve timestamps (mapMessageToAiTurn solo manda role+content),
      // así que no tiene forma de saber cuánto pasó desde el último mensaje.
      // Pedido del dueño (2026-09-29): con clientes que ya tienen historial, si
      // pasó 1 día o más desde el último intercambio, saludar brevemente por
      // cordialidad antes de retomar — sin repetir el guion completo de
      // presentación, que es solo para el primer contacto. Se lo decimos
      // explícito con un marcador de contexto; ver custom_instructions
      // ("Marcador de tiempo transcurrido").
      const prevMsg = history[history.length - 2];
      if (prevMsg) {
        const gapMs = lastUserMsg.created_at - prevMsg.created_at;
        const gapDays = Math.floor(gapMs / (24 * 60 * 60 * 1000));
        if (gapDays >= 1) {
          cleanText = `[Han pasado ${gapDays} día${gapDays === 1 ? "" : "s"} desde el último mensaje en esta conversación] ${cleanText}`;
        }
      }
      const imgMatch = lastUserMsg.content.match(/\[IMAGE_URL: (.+?)\]/);
      if (imgMatch && isPro(this.env)) {
        // El token se enmascaró al guardar; vuelve solo aquí, para bajar el
        // archivo. Nunca sale de esta llamada.
        const imageUrl = unmaskTelegramToken(imgMatch[1], this.env.TELEGRAM_BOT_TOKEN);
        aiMessages.push(await imageTurn(cleanText, imageUrl, this.env));
      } else {
        aiMessages.push({ role: "user", content: cleanText });
      }
    }

    // Blindaje anti-invento: pasajes de KB consultados ESTE turno. searchKb
    // los stashea vía callback — el verificador pre-envío los usa como fuente
    // de verdad y el selector de modelo aprovecha el score real (antes
    // lastSearchKbScore era un campo muerto que nunca se actualizaba).
    let turnKbPassages: SearchKbResult[] = [];
    let turnUsedKb = false;
    let lastKbTopScore = 1;

    // Build tools registry (tier-gated in buildTools)
    const tools = buildTools({
      env: this.env,
      getConversationId: () => convId,
      onSearchKb: (results) => {
        turnUsedKb = true;
        turnKbPassages = [...turnKbPassages, ...results].slice(-10);
        lastKbTopScore = results[0]?.score ?? 0;
      },
    });
    const toolNames = Object.keys(tools);

    // Resolve effective config (D1 settings overlaid on env defaults).
    const cfg = await resolveAgentConfig(this.env, toolNames, this.state.channel || undefined);

    // Honor the dashboard's tool toggles: the prompt already only advertises
    // enabled tools (settings-loader), so the registry must match.
    const enabledTools = Object.fromEntries(
      Object.entries(tools).filter(([name]) => cfg.enabledToolNames.includes(name)),
    );

    // Bots que toman pedidos/citas/reservas: el flujo es de varios pasos y el tier
    // barato lo aplasta en un solo mensaje (reportado por bots de restaurante). Con
    // estas tools activas, el modo "auto" arranca en el modelo inteligente para que
    // respete el "un paso a la vez". Ver selectModel + MODEL_CONTROL.
    const INTAKE_TOOLS = ["tomarPedido", "crearReservacion", "scheduleAppointment", "agendarCita"];
    const isTransactional = INTAKE_TOOLS.some((t) => cfg.enabledToolNames.includes(t));

    // Select tier: honor an explicit override, otherwise auto-select. The active
    // provider (Anthropic default | OpenAI) maps the tier to a concrete model id.
    let tier: Tier =
      cfg.modelOverride === "haiku"
        ? "fast"
        : cfg.modelOverride === "sonnet"
          ? "smart"
          : selectModel({
              toolCallsInLast2Turns: this.state.toolCallsInLast2Turns,
              lastUserText: combined,
              lastUserLang: this.env.BOT_LANGUAGE,
              hasImage: false,
              imageRetryCount: this.state.imageRetryCount,
              lastSearchKbScore: this.state.lastSearchKbScore,
              transactional: isTransactional,
            });

    // Budget guard: al presupuesto baja al modelo barato (sigue respondiendo);
    // al 2× del presupuesto CORTA para proteger la llave del miembro de una
    // fuga (bot en loop). Default $25/mes (settings-loader). Fail-open: si el
    // cálculo de costo falla (D1), NO bloquea el turno — la respuesta sale.
    if (cfg.monthlyBudgetUsd !== undefined) {
      let guard: { tier: typeof tier; downgraded: boolean; stop: boolean } | null = null;
      let spent = 0;
      try {
        spent = await monthIaCostUsd(db);
        guard = applyBudgetGuard(tier, spent, cfg.monthlyBudgetUsd);
      } catch (e) {
        console.warn("[budget] cálculo de costo falló, se ignora el guard este turno:", e);
      }
      if (guard?.stop) {
        console.error(
          `[SupportAgent] HARD STOP — gasto $${spent.toFixed(2)} ≥ 2× tope $${cfg.monthlyBudgetUsd}. El bot descansa para proteger tu llave de IA.`,
        );
        try {
          const { notifyBudgetHardStop } = await import("./tools/handoffHuman");
          await notifyBudgetHardStop(this.env, db, spent, cfg.monthlyBudgetUsd);
        } catch (e) {
          console.warn("[budget] notify failed:", e);
        }
        return; // no gasta más LLM este turno
      }
      if (guard?.downgraded) {
        console.warn(
          `[SupportAgent] monthly budget reached ($${spent.toFixed(2)}/$${cfg.monthlyBudgetUsd}) — downgrading to fast tier`,
        );
      }
      if (guard) tier = guard.tier;
    }

    const { model, modelId, supportsPromptCache } = createModel(this.env, tier, cfg.llm);

    // Cache the (large, stable) system prompt with an ephemeral cache breakpoint.
    // Only the system block is cached — messages change every turn. Cache hits
    // show up in usage.cachedInputTokens (read below for cost accounting).
    // Prompt caching is Anthropic-only; on OpenAI we send the plain system block.
    const system: SystemModelMessage[] = [
      {
        role: "system",
        content: cfg.systemPrompt,
        ...(supportsPromptCache ? { providerOptions: systemCacheOptions(this.env) } : {}),
      },
    ];

    // Ancla temporal (bloque UNCACHED, como la memoria del cliente): sin esto el
    // bot no sabe qué día es hoy y el modelo inventa el año al resolver fechas
    // relativas ("el jueves 27") → consulta/agenda una fecha pasada y escala en
    // vez de agendar. El prompt grande de arriba sigue cacheado intacto.
    // La timezone que el dueño eligió en "Disponibilidad" (setting business_hours)
    // manda sobre el env: así el "hoy" del bot cuadra con la zona real del negocio.
    const tzOverride = await ownerTimeZone(this.env);
    system.push({ role: "system", content: dateAnchorBlock(this.env, undefined, tzOverride) });

    // Customer memory (flywheel): facts extracted by the insights analyzer are
    // injected as a small UNCACHED system block, so a returning customer is
    // greeted by a bot that remembers them. The big prompt above stays cached.
    // Memory is an enhancement, never the critical path: if the lookup fails,
    // the reply still goes out.
    try {
      const facts = await new CustomerFactsRepo(db).forConversation(convId, 8);
      if (facts.length > 0) {
        system.push({
          role: "system",
          content: `<cliente>\nLo que ya sabes de este cliente (de conversaciones pasadas):\n${facts
            .map((f) => `- ${f.fact}`)
            .join("\n")}\n</cliente>`,
        });
      }
    } catch (e) {
      console.warn("[SupportAgent] customer facts lookup failed:", e);
    }

    // Canal de la conversación (bloque chico, sin caché): el playbook puede
    // cambiar por canal — ej. registro conversacional en WhatsApp vs mandar el
    // link en Instagram. Sin esto el modelo no tiene forma de saber dónde está.
    // El chat de prueba NO anuncia canal a propósito: decirle "esto es una
    // prueba" cambiaría cómo contesta y la prueba dejaría de ser fiel.
    if (this.state.channel && this.state.channel !== TEST_CHANNEL) {
      const CANAL_HUMANO: Record<string, string> = {
        twilio: "WhatsApp",
        whatsapp: "WhatsApp",
        manychat: "Instagram (DMs vía ManyChat)",
        instagram: "Instagram",
        messenger: "Facebook Messenger",
        telegram: "Telegram",
        // Canales de Viventa (antes salían como «zernio»/«ycloud» y el bot no sabía que era Instagram: 24 oct 2026, no redirigía a WhatsApp).
        zernio: "Instagram",
        ycloud: "WhatsApp",
        kapso: "WhatsApp",
      };
      const esInstagramViventa = this.state.channel === "zernio" && !!this.env.YCLOUD_WA_FROM;
      system.push({
        role: "system",
        content: `<canal>Esta conversación es por ${CANAL_HUMANO[this.state.channel] ?? this.state.channel}.${
          esInstagramViventa
            ? " REGLA DE ESTE CANAL (manda sobre el guion de WhatsApp): en Instagram NO hagas el guion de preguntas ni pidas correo. Primer mensaje: saluda, di que eres el equipo comercial de Maricela Naranjo y pide en UN mensaje la autorización para registrar sus datos y seguir por WhatsApp y su nombre. En cuanto autorice y diga su nombre, llama la herramienta enlaceWhatsApp con ese nombre y envíale el enlace TAL CUAL lo devuelve, diciéndole que solo toque el enlace y pulse enviar. Si sigue escribiendo por Instagram, respóndele breve y vuelve a darle el mismo enlace."
            : ""
        }</canal>`,
      });
    }

    // Composio (integraciones genéricas, superpoder Pro): si el miembro
    // conectó apps vía Composio, anuncia sus tools disponibles — la tool
    // "composio" (tools/composio.ts) solo sabe ejecutar por slug; sin este
    // bloque el modelo no sabría qué slugs existen. Bloque chico, sin caché
    // (el catálogo de apps conectadas puede cambiar entre turnos).
    if (isPro(this.env)) {
      try {
        const { composioEnabled, listConnectedTools, getComposioContext } = await import(
          "./integrations/composio"
        );
        if (composioEnabled(this.env)) {
          const [composioTools, composioContext] = await Promise.all([
            listConnectedTools(this.env),
            getComposioContext(this.env),
          ]);
          if (composioTools.length > 0) {
            const toolLines = composioTools
              .map((t) => {
                const params = t.requiredParams.length ? ` (params: ${t.requiredParams.join(", ")})` : "";
                return `- ${t.slug}${params}: ${t.description}`;
              })
              .join("\n");
            const contextEntries = Object.entries(composioContext).filter(
              ([, cfg]) => cfg && typeof cfg === "object",
            );
            const contextBlock = contextEntries.length
              ? `\n\nCONTEXTO CONFIGURADO POR EL DUEÑO — usa estos valores por default cuando llames las tools de esa app, sin preguntarle ni adivinar:\n${contextEntries
                  .map(([toolkit, cfg]) => {
                    const fields = Object.entries(cfg as Record<string, unknown>)
                      .map(([k, v]) => `${k}=${String(v)}`)
                      .join(", ");
                    return `- ${toolkit} → ${fields}`;
                  })
                  .join("\n")}`
              : "";
            system.push({
              role: "system",
              content: `<integraciones_composio>\nApps conectadas por el dueño vía Composio. Para usarlas, llama la tool "composio" con { tool_slug, arguments }, incluyendo los params requeridos que se listan entre paréntesis:\n${toolLines}${contextBlock}\n</integraciones_composio>`,
            });
          }
        }
      } catch (e) {
        console.warn("[SupportAgent] composio tools lookup failed:", e);
      }
    }

    // A/B de estrategia de venta (modo evento): a cada conversación le toca un
    // "vendedor" fijo. Bloque chico y sin caché, igual que la memoria.
    {
      const { hasMasterclassMode, salesStrategyBlock } = await import("./tools/masterclass");
      if (hasMasterclassMode(this.env)) {
        system.push({ role: "system", content: salesStrategyBlock(convId) });
      }
    }

    let assistantText = "";
    // La respuesta de falla no se verifica en el Blindaje: no afirma ningún dato.
    let llmFailed = false;
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedTokens = 0;
    let cacheCreationTokens = 0;
    let toolCallCount = 0;
    let toolCallsMade: { toolName: string; input: unknown }[] = [];
    // Salidas de las tools del turno (excepto searchKb, que ya va en
    // turnKbPassages). El Blindaje las usa como FUENTE oficial: un dato que sale
    // de una tool (catálogo, inventario, una tool custom del miembro) NO es
    // inventado — antes se bloqueaban listados válidos por no verlas.
    let turnToolResults: { tool: string; output: string }[] = [];
    let toolResults: ClosingToolResult[] = [];
    let usedModelId = modelId;
    // ¿Se reservó una videollamada de verdad en este turno? Esa confirmación sale de la
    // salida de la herramienta (día, hora, enlace): el Blindaje no la puede frenar (ya
    // la silenció una vez por «te llegó la invitación a tu correo» y el cliente se quedó
    // sin confirmación).
    let reservaEnTurno = false;
    let usedModel: any = model;

    // Corre el loop del LLM con un modelo dado; deja los resultados en las vars.
    const attempt = async (m: any, mId: string = modelId) => {
      // Anthropic Opus 4.7+/gen 5 rechazan temperature con 400 — ahí se ignora
      // la del dashboard en vez de tumbar cada respuesta (modelAcceptsTemperature).
      const { modelAcceptsTemperature } = await import("./llm/provider");
      const conTemp = cfg.temperature !== undefined && modelAcceptsTemperature(mId);
      let streamErr: unknown = null;
      const result = streamText({
        model: m,
        system,
        // Punto de caché en el último mensaje: los pasos 2..N del turno (tools) y
        // los turnos seguidos de la conversación leen el historial a 0,1×.
        messages: supportsPromptCache ? withCacheBreakpoint(aiMessages) : aiMessages,
        tools: enabledTools,
        stopWhen: ({ steps }) => steps.length >= 6,
        ...(effortOptions(this.env, mId) ? { providerOptions: effortOptions(this.env, mId) } : {}),
        ...(conTemp ? { temperature: cfg.temperature } : {}),
        // streamText NO lanza los errores del proveedor: los deja pasar y el turno termina con
        // «No output generated» (sin causa). Se guardan para lanzar el error real (ai_fallos lo muestra).
        onError: ({ error }: { error: unknown }) => {
          streamErr = error;
        },
      });
      let text = "";
      for await (const chunk of result.textStream) {
        text += chunk;
      }
      if (streamErr && !text.trim()) throw streamErr;
      const steps = await result.steps;
      assistantText = text;
      usedModel = m;
      const usage = await result.usage;
      inputTokens = usage?.inputTokens ?? 0;
      outputTokens = usage?.outputTokens ?? 0;
      // AI SDK v7: los cache-read tokens se movieron de usage.cachedInputTokens
      // a usage.inputTokenDetails.cacheReadTokens. inputTokens sigue siendo el
      // TOTAL (incluye cached), así que costOfUsage((input - cached)…) no cambia.
      cachedTokens = usage?.inputTokenDetails?.cacheReadTokens ?? 0;
      // cache-CREATION (escribir el prompt al caché la 1ª vez) vive en la
      // metadata específica de Anthropic; usage.inputTokens ya la incluye en el
      // total, pero cuesta 1.25× — la libreta la separa para cobrarla bien.
      const provMeta = (await result.providerMetadata) as
        | { anthropic?: { cacheCreationInputTokens?: number } }
        | undefined;
      cacheCreationTokens = provMeta?.anthropic?.cacheCreationInputTokens ?? 0;
      // Con herramientas el modelo puede escribir una frase ANTES de llamarlas y
      // repetirla DESPUÉS (visto con Sonnet 5.5: "¿Me confirmas tu nombre?" dos
      // veces pegado). textStream concatena todos los pasos; si más de un paso
      // trae texto, la respuesta es la del ÚLTIMO.
      const textosPorPaso = steps
        .map((s: any) => (typeof s?.text === "string" ? s.text.trim() : ""))
        .filter(Boolean);
      if (textosPorPaso.length > 1) {
        const ultimo = textosPorPaso[textosPorPaso.length - 1];
        // Si el último paso es solo una confirmación corta de que guardó algo
        // («Listo, ya quedó guardado.») y un paso anterior traía la pregunta, se
        // manda esa pregunta: quedarse con la confirmación dejaba al cliente sin
        // su siguiente pregunta (visto en vivo con captureLead a mitad del guion).
        const soloConfirma = !ultimo.includes("?") && ultimo.length <= 80;
        const conPregunta = [...textosPorPaso.slice(0, -1)].reverse().find((t) => t.includes("?"));
        assistantText = soloConfirma && conPregunta ? conPregunta : ultimo;
      }
      // Videollamada reservada: el cliente siempre recibe confirmación + enlace.
      const confirmacion = await import("./lib/confirmacionLlamada");
      reservaEnTurno = confirmacion.huboReserva(steps as any[]);
      assistantText = confirmacion.aseguraConfirmacionLlamada(assistantText, steps as any[]);
      toolCallCount = steps.reduce((n, s) => n + (s.toolCalls?.length ?? 0), 0);
      // Persist what the agent DID (not just what it said): tool name + input,
      // feeding the dashboard's thread chips, stats and the Mi Agente counters.
      toolCallsMade = steps.flatMap((s) =>
        (s.toolCalls ?? []).map((tc: any) => ({
          toolName: tc.toolName as string,
          input: tc.input,
        })),
      );
      // Salidas de las tools (excepto searchKb, ya cubierto por turnKbPassages):
      // fuente de verdad para el Blindaje. Cada salida se acota para no inflar el
      // prompt del verificador.
      toolResults = steps
        .flatMap((s: any) => s.toolResults ?? [])
        .filter((tr: any) => tr?.toolName)
        .map((tr: any) => ({
          tool: String(tr.toolName),
          output: typeof tr.output === "string" ? tr.output : JSON.stringify(tr.output ?? tr.result ?? ""),
        }));
      turnToolResults = toolResults.filter((tr) => tr.tool !== "searchKb");
    };

    try {
      await attempt(model);
      // Sin texto y sin herramientas puede ser un corte del proveedor: un segundo intento. Si vuelve vacío es silencio a propósito (regla de Maricela).
      if (!assistantText.trim() && toolCallsMade.length === 0) await attempt(model);
    } catch (e: any) {
      // FAILOVER con backoff: en ráfagas (historias) el primario suele dar un
      // rate-limit TRANSITORIO — esperar con jitter y reintentar resuelve la
      // mayoría; si no, se prueba el proveedor alterno (también con un segundo
      // intento). El jitter des-sincroniza mensajes que llegaron en el mismo
      // segundo. El bot no puede quedarse mudo el día del evento.
      console.error("[SupportAgent.processBuffer] streamText failed:", describeApiError(e));
      let lastErr: unknown = e;
      const backoff = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const { fallbackModel } = await import("./llm/provider");

      // Red de seguridad del modelo elegido a mano (ajuste llm_model): si el id
      // no es válido o la llave no tiene acceso (400/403/404), se usa AL INSTANTE
      // el modelo normal del nivel. Sin esto, con una sola llave de Anthropic el
      // bot reintentaba el mismo modelo roto y se quedaba mudo con el cliente.
      let recovered = false;
      if (cfg.llm?.model && [400, 403, 404].includes((e as any)?.statusCode)) {
        try {
          const normal = createModel(this.env, tier, { ...cfg.llm, model: "" });
          if (normal.modelId !== modelId) {
            console.warn(`[SupportAgent] modelo elegido ${modelId} no disponible → usando ${normal.modelId}`);
            await attempt(normal.model, normal.modelId);
            usedModelId = normal.modelId;
            recovered = true;
          }
        } catch (eNormal: any) {
          console.error("[SupportAgent.processBuffer] modelo normal también falló:", describeApiError(eNormal));
        }
      }
      const primary = createModel(this.env, tier, cfg.llm);
      const fb = fallbackModel(this.env, tier, primary.provider);
      let ok = recovered;

      if (!ok) await backoff(2000 + Math.floor(Math.random() * 1500));
      try {
        if (!ok) {
          await attempt(model);
          ok = true;
        }
      } catch (e1: any) {
        console.error("[SupportAgent.processBuffer] primary retry failed:", describeApiError(e1));
        lastErr = e1;
      }

      if (!ok && fb) {
        console.warn(
          `[SupportAgent] failover ${primary.provider} → ${fb.provider}/${fb.modelId}`,
        );
        try {
          await attempt(fb.model, fb.modelId);
          usedModelId = fb.modelId;
          ok = true;
        } catch (e2: any) {
          console.error("[SupportAgent.processBuffer] fallback failed:", describeApiError(e2));
          lastErr = e2;
          await backoff(2500 + Math.floor(Math.random() * 1500));
          try {
            await attempt(fb.model, fb.modelId);
            usedModelId = fb.modelId;
            ok = true;
          } catch (e3: any) {
            console.error("[SupportAgent.processBuffer] fallback retry failed:", describeApiError(e3));
            lastErr = e3;
          }
        }
      }

      // Sin proveedor alterno configurado (Viventa solo tiene Anthropic — sin
      // OPENAI_API_KEY/GOOGLE_API_KEY/XAI_API_KEY), fallbackModel() da null y
      // el bloque de arriba nunca corre: el bot solo tenía 2 intentos totales,
      // ambos contra el MISMO proveedor y separados por ~2-3.5s. Un hipo
      // transitorio de Anthropic de más de esos segundos se llevaba las dos
      // chances (visto en vivo 2026-09-25, "Forbidden" intermitente). Un
      // tercer intento con más espera cubre hipos algo más largos sin costo
      // extra salvo unos segundos de latencia — mejor que quedarse mudo.
      if (!ok && !fb) {
        await backoff(6000 + Math.floor(Math.random() * 2000));
        try {
          await attempt(model);
          ok = true;
        } catch (e4: any) {
          console.error("[SupportAgent.processBuffer] segundo reintento del primario falló:", describeApiError(e4));
          lastErr = e4;
        }
      }

      // Último recurso para turnos con FOTO: si NINGÚN modelo pudo (p. ej. un
      // modelo BYO sin visión rechaza el mensaje multimodal), Workers AI
      // describe la imagen (sin llave extra) y se reintenta el primario con
      // puro texto — el cliente recibe respuesta en vez del "no pude procesar".
      if (!ok) {
        const ultimo: any = aiMessages[aiMessages.length - 1];
        const imgPart = Array.isArray(ultimo?.content)
          ? ultimo.content.find((p: any) => p?.type === "image")
          : null;
        if (imgPart) {
          try {
            const { describeImage } = await import("./media/vision");
            const desc = await describeImage(this.env, imgPart.image).catch(() => null);
            const textPart = ultimo.content.find((p: any) => p?.type === "text");
            // Sin descripción el turno sigue igual: casi siempre escribieron algo
            // junto a la foto, y con eso el bot puede preguntar qué se ve.
            const nota = desc
              ? `[El cliente mandó una FOTO. Descripción de la imagen: ${desc}]`
              : PHOTO_UNREADABLE_NOTE;
            aiMessages[aiMessages.length - 1] = {
              role: "user",
              content: `${textPart?.text ?? ""}\n${nota}`.trim(),
            };
            await attempt(model);
            ok = true;
            console.warn(`[vision] turno con foto rescatado ${desc ? "con descripción de Workers AI" : "en modo solo-texto"}`);
          } catch (eImg: any) {
            console.error("[vision] describe+reintento falló:", eImg);
          }
        }
      }

      if (!ok) {
        // Nunca mandarle "Algo falló de mi lado" a un cliente real — un
        // negocio que le escribe eso a un lead se ve roto y poco profesional
        // (visto en vivo 2026-09-25: un cliente recibió justo ese mensaje).
        // Mejor: quedarse en silencio (el turno del cliente queda sin
        // respuesta en messages — exactamente lo que checkStuckConversations
        // vigila) Y avisarle al dueño YA, sin esperar el próximo tick del
        // cron de 5 min, porque acá ya sabemos con certeza que falló.
        // Reintento automático (cron): se guarda el error real y solo se avisa a una
        // persona cuando ya se agotaron los reintentos.
        const { registrarFalloIA } = await import("./followup/reintentosIA");
        const r = await registrarFalloIA(this.env, db, convId, lastErr, retry).catch(() => ({ final: true }));
        if (r.final) {
          await this.notifyOwnerTurnFailed(
            `el proveedor de IA falló por completo (${primary.provider}${fb ? ` + ${fb.provider}` : ""})`,
            { primary: primary.provider, fallback: fb?.provider },
          );
        }
        return;
      }
    }

    // Usó tools pero no le escribió nada al cliente: se pide la frase de cierre.
    // Si la tool era justo para callarse (pauseBot, snoozeUser), se respeta.
    const toolNamesUsed = toolCallsMade.map((t) => t.toolName);
    if (!assistantText.trim() && toolNamesUsed.length > 0 && !isSilentTurn(toolNamesUsed)) {
      try {
        const closing = await writeClosingText({
          model: usedModel,
          system,
          messages: aiMessages,
          toolNames: toolNamesUsed,
          toolResults,
        });
        assistantText = closing.text;
        inputTokens += closing.usage?.inputTokens ?? 0;
        outputTokens += closing.usage?.outputTokens ?? 0;
        cachedTokens += closing.usage?.inputTokenDetails?.cacheReadTokens ?? 0;
      } catch (e) {
        console.error("[SupportAgent] frase de cierre falló:", e);
      }
      if (!assistantText.trim()) {
        // Sin texto de cierre: silencio (nunca un mensaje de fallo al cliente) y aviso a una persona.
        await this.notifyUnanswered(convId, combined);
      }
    }

    if (retry) {
      const { limpiarFalloIA } = await import("./followup/reintentosIA");
      await limpiarFalloIA(db, convId).catch(() => {});
    }

    // ── Blindaje anti-invento (Pro): verificación pre-envío ──────────────────
    // Antes de mandar una respuesta que afirme datos (precio/horario/promesa),
    // se contrasta contra los pasajes de KB del turno + contexto del negocio.
    // Sin respaldo → sale un "déjame confirmarlo" y se avisa al dueño (ticket,
    // misma maquinaria del handoff). FAIL-OPEN: cualquier error/timeout del
    // verificador manda la respuesta original intacta — jamás bloquea un envío.
    if (assistantText.trim() && cfg.blindajeEnabled && !reservaEnTurno) {
      try {
        const { guardReply } = await import("./blindaje/verify");
        const guard = await guardReply(this.env, {
          replyText: assistantText,
          turnUsedKb,
          kbPassages: turnKbPassages,
          toolResults: turnToolResults,
          businessContext: cfg.businessContext,
          systemPrompt: cfg.systemPrompt,
          // Los datos que el propio cliente dio (nombre/contacto/hora) respaldan
          // la recapitulación de una cita — sin esto el juez la tumbaba siempre.
          mensajesDelCliente: history
            .filter((m) => m.role === "user")
            .slice(-6)
            .map((m) => m.content),
          // Lo que el negocio YA le dijo a este cliente (campañas del dueño,
          // respuestas previas del bot o de un humano) respalda repetirlo —
          // "fogateros" de la campaña vs "fogatas" de la KB es el mismo dato.
          mensajesDelNegocio: history
            .filter((m) => m.role === "assistant" || m.role === "owner")
            .slice(-6)
            .map((m) => m.content),
          mode: cfg.blindajeMode,
          waitingReply: cfg.blindajeReply,
          conversationId: convId,
          channel: this.state.channel,
          llm: cfg.llm,
        });
        if (guard.action === "replaced-silent") {
          // Pedido del dueño (2026-09-29): no repetir el mismo "déjame
          // confirmarlo" dos veces en la misma charla — mejor silencio total
          // que sonar a bot roto. El costo YA se gastó (el streamText de este
          // turno ya corrió), así que igual se anota en la libreta de gastos;
          // lo único que se salta es persistir/mandar un mensaje al cliente.
          await recordIaUsage(db, {
            fn: "conversacion",
            model: usedModelId,
            usage: { input: inputTokens, cached: cachedTokens, cacheCreation: cacheCreationTokens, output: outputTokens },
            conversationId: convId,
          });
          return;
        }
        // Sin condición: el verificador también puede corregir solo una parte.
        assistantText = guard.finalText;
      } catch (e) {
        console.warn("[blindaje] guard falló — fail-open, va la respuesta original:", e);
      }
    }

    // Red de seguridad genérica (2026-09-29, pedido del dueño): si el modelo
    // mismo decidió no decir nada — por la regla de "no respondas a ciegas
    // sobre algo que no tenés en el historial" (custom_instructions), o por
    // cualquier otro motivo — el texto final puede llegar vacío. Nunca hay que
    // mandar ni guardar un mensaje vacío: se trata igual que "replaced-silent"
    // más arriba, el turno simplemente no genera respuesta visible.
    if (!assistantText.trim()) {
      await recordIaUsage(db, {
        fn: "conversacion",
        model: usedModelId,
        usage: { input: inputTokens, cached: cachedTokens, cacheCreation: cacheCreationTokens, output: outputTokens },
        conversationId: convId,
      });
      return;
    }

    // Persist assistant message (with usage + model_used + tool calls)
    const replyText = stripMarkdown(assistantText).trim();
    // Si no se puede guardar, la respuesta sale igual: ya está pagada y el cliente espera.
    const assistantMsgId = await msgs.append(convId, "assistant", replyText, {
      modelUsed: usedModelId,
      inputTokens,
      outputTokens,
      cachedInputTokens: cachedTokens,
      toolCalls: toolCallsMade.length > 0 ? toolCallsMade : undefined,
    }).catch((e) => console.error("[SupportAgent] no se guardó la respuesta:", e));

    // Libreta de gastos: anota la conversación con su costo fino (caché-creation
    // a 1.25×). Aditivo — el guard sigue leyendo `messages`; esto es para el
    // desglose por función que ve la app. Fail-safe adentro.
    await recordIaUsage(db, {
      fn: "conversacion",
      model: usedModelId,
      usage: {
        input: inputTokens,
        cached: cachedTokens,
        cacheCreation: cacheCreationTokens,
        output: outputTokens,
      },
      conversationId: convId,
    });

    // Update state for next turn. lastSearchKbScore = score top-1 de la última
    // búsqueda en KB del turno: si vino débil (<0.5) el selector sube a "smart"
    // el siguiente turno (upgrade/modelSelector). Sin búsqueda este turno
    // regresa a neutral (1) — el boost dura un turno, igual que
    // toolCallsInLast2Turns.
    this.setState({
      ...this.state,
      toolCallsInLast2Turns: toolCallCount,
      lastSearchKbScore: turnUsedKb ? lastKbTopScore : 1,
    });

    // Nada que decir: mandar un mensaje vacío da error en todos los canales.
    if (!replyText) return;

    // Chunk + send via the channel adapter. SIEMPRE por sendChunkedReply: ahí
    // viven los marcadores ([[botones: …]] y [[media: …]]) — un sendReply
    // directo aquí los dejaba pasar CRUDOS al cliente (bug real, visto en el
    // demo de IG con la Galería).
    const chunks = chunkReply(replyText, cfg.maxChunks);
    const channel = this.state.channel as ChannelId;
    const adapter = pickAdapter(channel);
    const { sendChunkedReply } = await import("./replies/sender");
    // Envío con 3 intentos (2 s y 5 s de espera): un fallo pasajero del proveedor ya no deja al cliente sin respuesta (2 nov 2026: un envío falló
    // y el cliente esperó 38 min). Si aun así falla, se BORRA la respuesta guardada: así el turno vuelve a verse como «sin respuesta» y el auditor
    // (y su reintento automático) lo recupera; antes quedaba guardada como si se hubiera enviado.
    let envioError: unknown = null;
    for (let intento = 0; intento < 3; intento++) {
      if (intento > 0) await new Promise((r) => setTimeout(r, intento === 1 ? 2_000 : 5_000));
      try {
        await sendChunkedReply(adapter, channel, this.state.channelUserId, chunks, this.env, cfg.interChunkDelayMs);
        envioError = null;
        break;
      } catch (e) {
        envioError = e;
        console.error(`[SupportAgent.processBuffer] envío falló (intento ${intento + 1}/3):`, e);
      }
    }
    if (envioError) {
      await db.run("DELETE FROM messages WHERE id = ?", [assistantMsgId ?? ""]).catch(() => undefined);
      throw envioError;
    }

    console.log(
      `[SupportAgent.processBuffer] sent ${chunks.length} chunks, model=${usedModelId}, cost=$${costOfUsage(
        usedModelId,
        { input: inputTokens, cached: cachedTokens, output: outputTokens },
      ).toFixed(5)}`,
    );
  }
}
