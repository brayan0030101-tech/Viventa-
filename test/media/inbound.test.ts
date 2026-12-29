import { describe, it, expect, vi, afterEach } from "vitest";
import {
  AUDIO_NOT_UNDERSTOOD,
  fetchInboundMedia,
  imageTurn,
  isMediaPlaceholder,
  isZernioUrl,
  sniffAudioExt,
  sniffImageMime,
} from "../../src/media/inbound";

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const env = { ZERNIO_API_KEY: "zk_secreta" };
const ZURL = "https://api.zernio.com/v1/whatsapp/media/9";

function stub(...responses: Response[]) {
  const mock = vi.fn(async (_u: any, _i?: any) => responses.shift() ?? new Response("x", { status: 500 }));
  vi.stubGlobal("fetch", mock);
  return mock;
}
const auth = (m: ReturnType<typeof stub>, i = 0) => (m.mock.calls[i][1] as any).headers.Authorization;

afterEach(() => vi.unstubAllGlobals());

describe("bajar archivos del cliente (ticket 85B86E, issue 71)", () => {
  it("manda la llave de Zernio solo a Zernio y solo por https", async () => {
    const m = stub(new Response(JPG), new Response(JPG), new Response(JPG), new Response(JPG));
    await fetchInboundMedia(ZURL, env);
    await fetchInboundMedia("https://lookaside.fbsbx.com/x", env);
    await fetchInboundMedia("http://api.zernio.com/v1/x", env);
    await fetchInboundMedia("https://zernio.com.malo.io/x", env);
    expect([0, 1, 2, 3].map((i) => auth(m, i))).toEqual(["Bearer zk_secreta", undefined, undefined, undefined]);
    expect((m.mock.calls[1][1] as any).headers["User-Agent"]).toMatch(/Mozilla/);
    expect(isZernioUrl("https://proxy.mio.com/a", { ZERNIO_API_BASE: "https://proxy.mio.com/api/v1" })).toBe(true);
  });

  it("si Zernio redirige a otro dominio, la llave no lo sigue", async () => {
    const m = stub(new Response(null, { status: 302, headers: { location: "https://cdn.otro.com/f.jpg" } }), new Response(JPG));
    await fetchInboundMedia(ZURL, env);
    expect(m.mock.calls[1][0]).toBe("https://cdn.otro.com/f.jpg");
    expect(auth(m, 1)).toBeUndefined();
  });

  it("una página HTML de error no es un archivo", async () => {
    stub(new Response("<html>", { headers: { "content-type": "text/html; charset=utf-8" } }));
    await expect(fetchInboundMedia("https://lookaside.fbsbx.com/x", env)).rejects.toThrow("no_es_archivo");
  });

  it("la foto le llega al modelo en bytes, con su tipo real", async () => {
    stub(new Response(JPG, { headers: { "content-type": "application/octet-stream" } }));
    expect(await imageTurn("¿cuánto?", ZURL, env)).toEqual({
      role: "user",
      content: [{ type: "image", image: JPG, mediaType: "image/jpeg" }, { type: "text", text: "¿cuánto?" }],
    });
  });

  it("si la foto no abre, el turno sigue con el texto", async () => {
    stub(new Response("no", { status: 401 }));
    const turn = await imageTurn("quiero este", ZURL, env);
    expect(turn.content).toMatch(/^quiero este\n\[El cliente mandó una FOTO que no pudiste abrir/);
  });

  it("reconoce formatos por sus bytes, no por el nombre", () => {
    expect(sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(sniffAudioExt(new Uint8Array([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70]), "audio/ogg")).toBe("m4a");
    expect(sniffAudioExt(new Uint8Array([0x4f, 0x67, 0x67, 0x53]), "video/mp4")).toBe("ogg");
  });

  it("distingue avisos nuestros de texto del cliente", () => {
    expect(isMediaPlaceholder(`${AUDIO_NOT_UNDERSTOOD}\n[MEDIA: 1]\n${AUDIO_NOT_UNDERSTOOD}`)).toBe(true);
    expect(isMediaPlaceholder(`${AUDIO_NOT_UNDERSTOOD}\nhola?`)).toBe(false);
  });
});
