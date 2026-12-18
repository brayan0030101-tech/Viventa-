# >>> RECETA v4 (18 dic 2026) — la única vigente <<<
Escrita por el agente de entrenamiento con base en 10 rondas del bloque v3 (promedio 72,5, 0 de 10 sobre 80) y en lo que pidió el evaluador en cada una. **Propuesta: Brayan debe autorizarla; mientras tanto se usa solo para práctica en el portal, nunca en el bot real.** Copias anteriores: `FOCO-v3-2026-12-18.md`, `FOCO-v2.1-2026-12-17.md`, `FOCO-v1-2026-12-17.md`.
Práctica: Modo 1, Avanzado, chat. Se usa `herramientas/chequeo_mensaje.py` antes de cada mensaje. Se leen `MODELO-83.md` y esta página antes de empezar.

## Por qué v4 (lo que costó puntos en 10 rondas)
1. **PAIN de segundo nivel casi nunca** (3/8–5/8): se preguntaba el "qué" ("apartamento en Medellín") y no el "para qué duele".
2. **Presupuesto incompleto antes de la cita** (ingreso, deudas, ahorro, destino).
3. **Defender el valor 5 o 6 veces** ante "¿por qué pagarles si el banco lo hace gratis?": el simulador suspende por "patrón reactivo".
4. **Responder una objeción con una pregunta** (interrupción en B8) y **dar precio o zonas** sin perfilar (interrupciones B3, B5, B6).
5. DISC no adaptado y "¿ya tiene vivienda?" mezclada con otra pregunta.

## Las 6 reglas que mandan (en este orden)
**R-A. Responder primero, preguntar después.** Cada mensaje = 1–2 frases que contestan lo que el cliente acaba de decir (con una palabra suya) + UNA pregunta. Nunca solo pregunta ante una objeción.
**R-B. Conducir.** Si el cliente repite una objeción de valor, la respuesta número 1 es concreta (qué hacemos distinto, atado a su historia) y la número 2 es de riesgo (devolución de 450, 14 días, opinión gratis antes de pagar). **La tercera vez no se defiende más:** se concede ("puedes ir directo al banco y es válido"), se resume su caso con SUS datos ("con 720, 5.000 y 15.000 tu caso es viable") y se propone el siguiente paso.
**R-C. PAIN en TRES capas, antes de hablar de dinero (corregido en v4.1 tras la ronda 1: el evaluador pidió las tres).** Capa 1: qué quiere. Capa 2: POR QUÉ ahí y por qué ahora ("¿por qué Medellín y por qué ahora?", "¿qué te llevó a decidirlo?"). Capa 3: "¿qué pasa si en 3 años sigues sin tenerlo?" o "¿qué significa para ti?" y se deja que lo diga. Un producto ("apartamento en Medellín") no es un motivador. No se pregunta ingreso/ahorro hasta tener nivel 2.
**R-D. Presupuesto en tres datos, por rangos y con para qué.** Ingreso mensual neto · deudas fijas (carro, tarjetas) · ahorro para la inicial; más destino a 5 años (vivir, rentar, ambos). Se piden así: "no pido cifras exactas, solo rangos: ¿tu ingreso se parece más a 3.000, 5.000 u 8.000?" y se explica para qué ("define qué apartamento alcanza"). En Vivecasa se pide ingreso y ahorro de forma suave; el score solo si ya hay cita en vista.
**R-E. El precio llega tarde y una sola vez.** En crédito (SV) no se da la cifra hasta tener estatus, ciudad/rango del inmueble y dolor; si la piden antes NO se promete "el próximo mensaje" (en la ronda 1 de v4 eso me obligó a dar precio con pocos datos): se dice "te la doy en cuanto me cuentes dos cosas: X y Y", y se piden esas dos en el mismo mensaje. Cifra: 495 USD (505 € Europa) = 45 que no se devuelven + 450 solo si sigue, que vuelven si todas las entidades niegan; 14 días. En Vivecasa: asesoría y videollamada gratis; la cifra solo cuando pregunten por el crédito.
**R-F. Una pregunta por tema, una por mensaje.** "¿Ya tienes propiedad?" va SOLA. Decisor: "¿decides solo o alguien opina?" y, si hay alguien, "¿qué necesitaría ver esa persona?".

## Ruta de 16 mensajes (puntos de control)
1. **Contrato completo** (fórmula de MODELO-83): "Te pido 10 minutos: te hago unas preguntas, te doy mi opinión honesta gratis y, si tu caso tiene camino, te propongo una videollamada de 20 minutos; si no, me dices que no y listo." + responder lo que preguntó + 1 pregunta de país/motivo.
2–4. Responder y **motivo → PAIN nivel 1 y 2**. Si piden precio: R-E.
5–7. **Estatus** (ciudadano/residente/otro y hace cuánto) y **vivienda/ciudad/zona**: antes de ofrecer una zona, preguntar el criterio ("¿qué hace buena esa zona para ti?"); jamás ofrecer ciudades que el cliente no pidió.
8–10. **Presupuesto triple** (R-D) + **plazo con ancla** ("¿qué pasa si se corre un año?" cuando dice "sin afán").
11. **Opinión honesta con sus datos** ("tu caso tiene camino porque…, el banco decide al final") y **decisor** (R-F).
12–13. **Propiedad** (sola), horarios: dos opciones concretas con día y hora; no dar por aceptada la llamada hasta que la acepte.
14–15. Seguir perfilando si el cliente sigue hablando (vivienda actual, qué necesita ver el decisor); resumen que repite todo lo que dijo.
16. Cierre: confirmación + cómo le llega el enlace (WhatsApp si no quiere correo). Si dice "lo pienso": UNA pregunta ("¿qué es lo que más pesa: costo, tiempo o confianza?"), luego resumen en 3 líneas y que él elija día para el seguimiento.
**No se propone cita antes de tener:** motivo + dolor 2 niveles, estatus, inmueble (ciudad, tipo, rango), ingreso, deudas, ahorro, plazo, decisor, propiedad (el verificador lo exige).

## Adaptar al DISC (el evaluador lo mira: 2/5 cuando no se hace)
- **D (directo, corta, impaciente):** mensajes de 2–3 frases, números primero, sin "terapia". Si dice "no me haga terapia", pasar a datos.
- **C (analítico, desconfiado):** cifras exactas, "te lo muestro por escrito", fuentes (www.viventa.co), cero adjetivos.
- **S (cálido, familiar):** primero una frase de conexión con su historia, ritmo lento, una sola pregunta emocional.
- **I (entusiasta):** energía, ejemplos, resumen visual.
Se nombra lo que valora: "veo que quieres datos antes de decidir".

## Objeciones: respuestas modelo (se adaptan, no se copian)
- **"El banco lo hace gratis / voy directo":** (1) "Puedes ir directo y es válido; lo que cambia es que llegas con el caso revisado frente a más de una entidad —Bancolombia, Davivienda, Occidente— y una sola persona te acompaña desde [su ciudad]." (2) riesgo: "Si todas niegan, vuelven los 450; antes de pagar nada te doy mi opinión gratis." (3) concede + resumen + siguiente paso.
- **"¿Es publicidad / confío en ustedes?":** www.viventa.co, más de 20 años, oficinas en Miami, Nueva York, Nueva Jersey y Madrid, política de devolución por escrito. No se citan reseñas ni números de clientes.
- **"Mándeme todo por WhatsApp":** "Hoy no tengo una ficha verificada para mandarte y no te voy a mandar cualquier cosa; en 20 minutos ves entidad y apartamento con tus números, y el resumen te lo dejo por WhatsApp." Una vez; la segunda, ofrecer la hora que él quiera.
- **"No quiero dar datos personales":** rangos, nada de documentos, "solo para darte mi opinión".

## Datos que se pueden usar (y no más)
495 USD / 505 €; estudio 45 USD (no reembolsable); 450 si sigue, se devuelven si todas niegan; retracto 14 días; más de 20 años; oficinas Miami, Nueva York, Nueva Jersey, Madrid; bancos Bancolombia, Davivienda y Occidente (no decir cuántos); el banco financia hasta 70 %, la inicial ronda el 30 %; proyectos desde ~228 hasta más de 1.100 millones en Bogotá, Cali, Barranquilla, Pereira, Cartagena, Manizales, Zipaquirá, Rionegro, La Estrella y Santa Marta; **Medellín ciudad NO confirmada** ("hoy no lo puedo confirmar, y no te voy a decir que sí por vender"). Cuentas de referencia: dólares × ~4.000 pesos, inicial = 30 % del precio.
**No se inventa:** nombres de proyectos o constructoras, casos o reseñas, "30.000 clientes", rentabilidades, tiempos de aprobación, cuántos bancos, que haya algo en una zona concreta.
**Pendiente de Maricela/Brayan:** lista oficial de bancos, precio del estudio (45 vs 40), 2–3 casos reales autorizados, si hay proyectos en Medellín ciudad, ficha de proyectos para mandar por WhatsApp.

## Prohibido (el simulador interrumpe)
Dar precio con pocos datos · responder una objeción solo con una pregunta · defender el valor más de dos veces seguidas · ofrecer zonas que el cliente no pidió · dar por hecha una cita no aceptada · decir cuántos bancos son · prometer fechas de aprobación o de compra · pedir score/deudas/cuota de crédito a quien está en Vivecasa antes de que haya cita en vista · mensajes de más de ~460 caracteres.

## Cómo se mide si v4 mejora
5 rondas Avanzado chat, alternando SV/VC. Se compara contra el bloque v3 (promedio 72,5; PAIN 3–5/8; 6 de 10 con interrupción). v4 "mejora" si: promedio ≥ 76 **y** ≤ 1 interrupción en 5 rondas **y** PAIN ≥ 6/8 en al menos 3. Si no, se reporta sin maquillar.

---
## Añadido v4.2 (18 dic 2026, tras 5 rondas de prueba de v4)
1. **Checklist de 3 preguntas cortas, explícitas y por separado, SIEMPRE antes de proponer cita, aunque el cliente se enfríe con el dinero:** plazo ("¿para cuándo?"), vivienda actual/propiedad ("¿arriendas o tienes algo, aquí o allá?" y, si no tiene, ciudad, tipo y rango de precio del inmueble que busca) y decisor ("¿decides solo o alguien opina?"). En la ronda 4 las tres quedaron en 0/4, 0/4 y 2/5 y costaron ~10 puntos.
2. **Estatus en las primeras 2–3 preguntas, antes del presupuesto** (la ronda 5 perdió 2 de 4 por preguntarlo tarde y sin contexto).
3. **Si piden detalle del servicio, lista numerada concreta ANTES de cualquier pregunta emocional** (la ronda 3 se interrumpió por no hacerlo).
4. **No repetir una pregunta ya hecha;** no condicionar el precio a "el próximo mensaje".
5. **Las casillas del verificador se marcan SOLO cuando el cliente las contestó.**
6. Pedir también la cuota inicial disponible (rango) y el rango de precio del inmueble antes de cerrar (BUDGET 4/5 → 5/5).
