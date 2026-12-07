import { describe, it, expect } from "vitest";
import { saludoDelMomento, aplicarSaludo, zonaDeTelefono, ESTILO_HUMANO, ANALISIS_PREVIO } from "../../member/estilo-humano.local";
import { leerBorrador } from "../../member/crm-seguimientos.local";

describe("estilo humano de los mensajes del panel", () => {
  it("el saludo cambia según la hora de España", () => {
    expect(saludoDelMomento(Date.parse("2026-11-24T08:00:00Z"))).toBe("buenos días");
    expect(saludoDelMomento(Date.parse("2026-11-24T14:00:00Z"))).toBe("buenas tardes");
    expect(saludoDelMomento(Date.parse("2026-11-24T21:30:00Z"))).toBe("buenas noches");
  });
  it("pide analizar al cliente antes de escribir y prohíbe inventar enlaces y frases de robot", () => {
    expect(ANALISIS_PREVIO).toMatch(/ANTES de escribir, analiza al cliente/);
    expect(ESTILO_HUMANO).toMatch(/NUNCA escribas ni inventes un enlace/);
    expect(ESTILO_HUMANO).toMatch(/Un abrazo/);
    expect(ESTILO_HUMANO).toMatch(/estimado cliente/);
  });
  it("el campo «analisis» de la IA no estorba al leer el borrador", () => {
    const json = JSON.stringify({ analisis: "Vive en Madrid; quedó en hablar con su esposo.", temperatura: "caliente", accion: "whatsapp", mensaje: "Hola [nombre], buenas tardes, ¿cómo estás? Un abrazo.", dias_siguiente: 2, nota: "Le escribí.", tarea_siguiente: "Llamarla para ver cómo va" });
    const b = leerBorrador(json, { tareaId: "t1", leadId: "1", nombre: "July Parra", creado: 1, modelo: "m" });
    expect(b?.mensaje).toBe("Hola July, buenas tardes, ¿cómo estás? Un abrazo.");
  });
  it("el saludo se pone al MOSTRAR el mensaje, con la hora de España de ese momento", () => {
    const tarde = Date.parse("2026-11-30T15:00:00Z"); // 16:00 en España
    expect(aplicarSaludo("Hola Ana, [saludo], ¿cómo estás?", tarde)).toBe("Hola Ana, buenas tardes, ¿cómo estás?");
    // un borrador viejo que se guardó por la mañana con «buenos días» se corrige solo
    expect(aplicarSaludo("Hola Ana, buenos días, ¿cómo estás? Quería saber cómo vas.", tarde)).toBe("Hola Ana, buenas tardes, ¿cómo estás? Quería saber cómo vas.");
    expect(aplicarSaludo("Hola Ana, buenas tardes, ¿cómo estás?", Date.parse("2026-11-30T08:00:00Z"))).toBe("Hola Ana, buenos días, ¿cómo estás?");
    // solo toca el saludo del principio, no un «buenos días» que aparezca más adelante en el texto
    const largo = "Hola Ana, [saludo]. " + "x".repeat(80) + " te deseo buenos días.";
    expect(aplicarSaludo(largo, tarde)).toContain("te deseo buenos días.");
  });
  it("el modelo debe escribir [saludo] literal, no «buenos días»", () => {
    expect(ESTILO_HUMANO).toMatch(/LITERALMENTE «\[saludo\]»/);
  });
  it("el saludo usa la hora del país del cliente (por su teléfono)", () => {
    const ahora = Date.parse("2026-11-30T15:00:00Z"); // 16:00 España, 10:00 Colombia
    expect(zonaDeTelefono("+57 300 123 4567")).toBe("America/Bogota");
    expect(zonaDeTelefono("+34 600 000 000")).toBe("Europe/Madrid");
    expect(zonaDeTelefono("")).toBe("Europe/Madrid");
    expect(aplicarSaludo("Hola Ana, [saludo].", ahora, zonaDeTelefono("+57 300 123 4567"))).toBe("Hola Ana, buenos días.");
    expect(aplicarSaludo("Hola Ana, [saludo].", ahora, zonaDeTelefono("+34 600 000 000"))).toBe("Hola Ana, buenas tardes.");
  });
  it("los mensajes se escriben en presente, preguntan lo que piensan (no lo que decidieron) y cierran con una pregunta concreta", () => {
    expect(ESTILO_HUMANO).toMatch(/TODO EN PRESENTE/);
    expect(ESTILO_HUMANO).toMatch(/NUNCA «quería saber»/);
    expect(ESTILO_HUMANO).toMatch(/¿qué decidiste\/decidieron\?/);
    expect(ESTILO_HUMANO).toMatch(/lo que PIENSAN o SIENTEN, no por lo que DECIDIERON/);
    expect(ESTILO_HUMANO).toMatch(/pareja, hijos/);
    expect(ESTILO_HUMANO).toMatch(/¿Qué día te queda cómodo\?/);
    expect(ESTILO_HUMANO).toMatch(/«quería saber», «quería preguntarte»/); // también en la lista de frases a evitar
  });
});
