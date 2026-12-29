import type { ModelMessage } from "ai";
import type { Env } from "../env";

/**
 * Única puerta para bajar un archivo que mandó el cliente. Transcripción,
 * visión y Bóveda pasan por aquí, así las tres ven lo mismo:
 *
 * - User-Agent de navegador: la CDN de Meta (lookaside, cdninstagram) contesta
 *   una página HTML a los clientes que no lo traen.
 * - Bearer de Zernio SOLO si la URL es de Zernio y va por https. A cualquier
 *   otro host, la llave no sale. Tampoco si Zernio redirige a otro dominio.
 * - Una página HTML o JSON de error no cuenta como archivo.
 */

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  Accept: "image/avif,image/webp,image/apng,image/*,video/*,audio/*,*/*;q=0.8",
};

const MAX_REDIRECTS = 5;

export class MediaFetchError extends Error {}

export type MediaEnv = Pick<Env, "ZERNIO_API_KEY" | "ZERNIO_API_BASE">;

export function isZernioUrl(raw: string, env: MediaEnv): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    if (url.hostname === "zernio.com" || url.hostname.endsWith(".zernio.com")) return true;
    return !!env.ZERNIO_API_BASE && url.host === new URL(env.ZERNIO_API_BASE).host;
  } catch {
    return false;
  }
}

export interface InboundMedia {
  bytes: Uint8Array;
  mime: string;
}

/** Baja el archivo o lanza MediaFetchError con un motivo sin URL ni llave. */
export async function fetchInboundMedia(url: string, env: MediaEnv, maxBytes = 25 * 1024 * 1024): Promise<InboundMedia> {
  let current = url;
  let res: Response | undefined;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers: Record<string, string> = { ...BROWSER_HEADERS };
    if (env.ZERNIO_API_KEY && isZernioUrl(current, env)) {
      headers.Authorization = `Bearer ${env.ZERNIO_API_KEY.trim()}`;
    }
    res = await fetch(current, { headers, redirect: "manual" });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) break;
    current = new URL(next, current).toString();
  }
  if (!res?.ok) throw new MediaFetchError(`http_${res?.status ?? 0}`);
  const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (mime === "text/html" || mime === "application/json") throw new MediaFetchError(`no_es_archivo (${mime})`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new MediaFetchError("muy_grande");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.byteLength) throw new MediaFetchError("vacio");
  if (bytes.byteLength > maxBytes) throw new MediaFetchError("muy_grande");
  return { bytes, mime: mime || "application/octet-stream" };
}

/** Tipo real de una imagen por sus primeros bytes: el content-type a veces miente o falta. */
export function sniffImageMime(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 3) === "GIF") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Extensión real de un audio por sus primeros bytes; Whisper se guía por ella. */
export function sniffAudioExt(b: Uint8Array, mime: string): string {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (ascii(0, 4) === "OggS") return "ogg";
  if (ascii(4, 8) === "ftyp") return "m4a";
  if (ascii(0, 4) === "RIFF") return "wav";
  if (ascii(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) return "mp3";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (/mp4|m4a|aac/.test(mime)) return "m4a";
  if (/mpeg|mp3/.test(mime)) return "mp3";
  return "ogg";
}

// ── Avisos que guardamos cuando el archivo no se pudo leer ──────────────────
export const AUDIO_NOT_UNDERSTOOD = "(no pude entender el audio)";
export const AUDIO_EMPTY = "(audio sin transcripción)";
export const IMAGE_NOT_SEEN = "(no pude ver la imagen)";
export const IMAGE_NO_CAPTION = "(imagen sin caption)";

/** Se agrega al texto del turno cuando la foto no se pudo abrir. */
export const PHOTO_UNREADABLE_NOTE =
  "[El cliente mandó una FOTO que no pudiste abrir. Sigue la conversación con naturalidad: " +
  "pídele que te cuente qué se ve en ella y ofrécele ayuda concreta. No menciones fallas técnicas.]";

const OURS = new Set([AUDIO_NOT_UNDERSTOOD, AUDIO_EMPTY, IMAGE_NOT_SEEN, IMAGE_NO_CAPTION]);

/** ¿El mensaje guardado es solo un aviso nuestro, sin una palabra del cliente? */
export function isMediaPlaceholder(text: string): boolean {
  const lines = text
    .replace(/\[(?:IMAGE_URL|MEDIA|FILE): [^\]]*\]/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.every((l) => OURS.has(l));
}

/**
 * Mensaje del turno con la foto adentro, en bytes. Se manda en bytes y no como
 * enlace porque el proveedor de IA no puede abrir los de Zernio ni los de Meta.
 */
export async function imageTurn(text: string, imageUrl: string, env: MediaEnv): Promise<ModelMessage> {
  try {
    const { bytes, mime } = await fetchInboundMedia(imageUrl, env);
    const mediaType = sniffImageMime(bytes) ?? (mime.startsWith("image/") ? mime : null);
    if (!mediaType) throw new MediaFetchError(`no_es_imagen (${mime})`);
    return {
      role: "user",
      content: [{ type: "image", image: bytes, mediaType }, ...(text ? [{ type: "text" as const, text }] : [])],
    };
  } catch (e) {
    console.warn(`[media] no pude abrir la foto: ${e instanceof MediaFetchError ? e.message : "error de red"}`);
    return { role: "user", content: `${text}\n${PHOTO_UNREADABLE_NOTE}`.trim() };
  }
}
