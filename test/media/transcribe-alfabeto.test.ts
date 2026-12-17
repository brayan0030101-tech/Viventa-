import { describe, it, expect } from "vitest";
import { esEscrituraAjena } from "../../src/media/transcribe";

describe("esEscrituraAjena", () => {
  it("detecta coreano, árabe y cirílico", () => {
    expect(esEscrituraAjena("가슬로 인비해")).toBe(true);
    expect(esEscrituraAjena("مرحبا كيف حالك")).toBe(true);
    expect(esEscrituraAjena("Привет как дела")).toBe(true);
  });
  it("acepta español con tildes, números y emojis", () => {
    expect(esEscrituraAjena("Hola, ¿cómo estás? Quiero comprar en Bogotá 😊")).toBe(false);
    expect(esEscrituraAjena("123")).toBe(false);
  });
});
