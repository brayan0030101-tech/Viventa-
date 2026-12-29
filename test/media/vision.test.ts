import { describe, it, expect } from "vitest";

describe("describeImage — alternativa de visión vía Workers AI", () => {
  it("llava describe la imagen (bytes + prompt en español)", async () => {
    const { describeImage } = await import("../../src/media/vision");
    const calls: any[] = [];
    const env: any = { AI: { run: async (m: string, input: any) => { calls.push({ m, input }); return { description: "Una casa blanca de dos pisos con jardín." }; } } };
    const desc = await describeImage(env, new Uint8Array([7, 8, 9]));
    expect(desc).toBe("Una casa blanca de dos pisos con jardín.");
    expect(calls[0].m).toBe("@cf/llava-hf/llava-1.5-7b-hf");
    expect(Array.isArray(calls[0].input.image)).toBe(true);
    expect(calls[0].input.prompt).toMatch(/español/);
  });

  it("sin binding [ai] → null (el caller decide), sin lanzar", async () => {
    const { describeImage } = await import("../../src/media/vision");
    expect(await describeImage({} as any, new Uint8Array([7, 8, 9]))).toBe(null);
  });

  it("si Workers AI falla → null, jamás rompe el turno", async () => {
    const { describeImage } = await import("../../src/media/vision");
    const env: any = { AI: { run: async () => { throw new Error("boom"); } } };
    expect(await describeImage(env, new Uint8Array([7, 8, 9]))).toBe(null);
  });
});
