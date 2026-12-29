import { describe, it, expect } from "vitest";
import { detectLang, removeClaim, unbackedPrice } from "../../src/blindaje/correccion";

describe("removeClaim — quita la frase mala, no la respuesta", () => {
  const reply =
    "¡Claro que sí! Hacemos instalaciones en toda la ciudad. El corte cuesta $80. Si gustas te agendo para el martes a las 10.30.";
  it("deja el resto intacto", () => {
    expect(removeClaim(reply, "El corte cuesta $80.")).toBe(
      "¡Claro que sí! Hacemos instalaciones en toda la ciudad. Si gustas te agendo para el martes a las 10.30.",
    );
  });
  it("null si no la ubica, si queda muy poco o si la cifra se repite", () => {
    expect(removeClaim(reply, "garantía de por vida")).toBeNull();
    expect(removeClaim("Hola. El corte cuesta $80.", "El corte cuesta $80.")).toBeNull();
    expect(
      removeClaim("El corte cuesta $80. Con barba y toalla caliente incluida pagas los mismos $80 en total.", "El corte cuesta $80."),
    ).toBeNull();
  });
});

describe("unbackedPrice — precio que no existe en ninguna fuente", () => {
  const src = "Corte: $150. Corte + barba: $220. Anillo $4,500. 10% de descuento en efectivo.";
  it("detecta el inventado", () => {
    expect(unbackedPrice("El corte cuesta $83.", src)).toBe(83);
  });
  it("acepta el de la fuente aunque cambie el formato", () => {
    expect(unbackedPrice("Cuesta 4500 pesos", src)).toBeUndefined();
    expect(unbackedPrice("Cuesta $4.500,00", src)).toBeUndefined();
    expect(unbackedPrice("El corte cuesta $150", '{"name":"corte","price":150}  $1')).toBeUndefined();
  });
  it("acepta cuentas: cantidad, suma, descuento y mensualidades", () => {
    expect(unbackedPrice("3 cortes son $450", src)).toBeUndefined();
    expect(unbackedPrice("Los dos servicios son $370", src)).toBeUndefined();
    expect(unbackedPrice("En efectivo queda en $4,050", src)).toBeUndefined();
    expect(unbackedPrice("Son 3 pagos de $1,500", src)).toBeUndefined();
  });
  it("no opina sin precios de referencia ni sobre números que no son dinero", () => {
    expect(unbackedPrice("Cuesta $83", "Abrimos de 9 a 5")).toBeUndefined();
    expect(unbackedPrice("Abrimos a las 9 y somos 14", src)).toBeUndefined();
  });
});

describe("detectLang", () => {
  it.each([
    ["Sure! The haircut is $80 and we are open for you.", "en"],
    ["Claro, el corte cuesta 80 y te agendo con una estilista", "es"],
    ["Claro, você tem um desconto e não custa mais para seu filho", "pt"],
    ["OK 👍", undefined],
  ])("%s → %s", (t, l) => expect(detectLang(t)).toBe(l));
});
