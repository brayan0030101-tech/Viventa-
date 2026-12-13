# Cuaderno de aprendizaje de la maratón (se mejora en CADA ronda)

Lo lee el agente antes de practicar y lo actualiza al terminar. Es la memoria acumulada: lo que
ya funcionó (con la frase exacta), lo que falló, y los datos verificados. Meta: que cada ronda
parta de un nivel más alto que la anterior. Solo se usan datos confirmados; lo dudoso va en "Sin verificar".

## 1. Frases que funcionaron (reutilizar y pulir, no repetir idénticas)
- **Apertura (Apertura 80–85, "Sandler puro"):** "Hola [nombre], soy [X] de Viventa. En unos 10 minutos te hago unas preguntas y al final te digo si puedes comprar desde [ciudad] y cuál sería tu ruta; y si no te sirve, me dices que no y listo."
- **Motivo/dolor:** "¿Esto es para cuando regreses, para tenerlo en renta o para alguien de tu familia?" · "¿Qué te ha frenado hasta ahora?" · profundizar: "¿Qué pierdes si esperas otro año?"
- **Antes de preguntar dinero, justificarlo:** "Para calcular algo realista y no hacerte perder tiempo, ¿cuánto tienes hoy para la cuota inicial?" (una sola vez; si ya lo dijo, no repetirlo).
- **Precio a la primera, dentro de valor:** "El acompañamiento cuesta 495 USD (EE. UU.) y se devuelve si el banco niega el crédito cumpliendo las condiciones; con él comparamos varios bancos y te decimos antes qué te falta para que un 'no' no te queme el historial. ¿Te muestro cómo quedaría con tus números?"
- **Diferencial en 3 cosas:** varios bancos a la vez · te decimos antes qué te falta · acompañamiento hasta el desembolso (+ 20 años de trayectoria).
- **"La constructora me ayuda gratis":** "Con la constructora tramitas el crédito de SU proyecto con SU convenio. Con nosotros comparas varios bancos y te decimos antes qué te falta."
- **"¿Para qué el intermediario?":** primero "Antes de responderte, déjame entender tu caso…", luego conectar con lo que el cliente contó.
- **Cierre (Cierre 90–100):** timeline antes; dos horarios con día y hora; confirmar día, hora, con quién (Maricela), correo y documento a tener a mano. Ante "mándame algo": dar el resumen en el mismo chat y pedir fecha: "¿para cuándo necesitas tener la decisión tomada?" · reversa negativa: "¿Qué tendría que pasar para que sí valga la pena ver esto?"
- **Autoridad con pareja/familia:** pedir de forma concreta: "¿Tu pareja puede conectarse también? Los números les impactan a los dos."
- **Ante desconfianza ("¿es real?"):** validar la duda, contrato de apertura, y proceso concreto.

- **Reversa negativa ante cliente molesto por el precio:** "Tienes razón, debí explicarlo mejor: no pagas por ver apartamentos, sino por el acompañamiento del crédito. ¿Qué tendría que pasar para que esto sí valga la pena para ti?" (el cliente pasó a decir qué necesitaba).
- **Cliente que exige entregables hoy:** "Hoy a las 7 pm te dejo por este chat 2 opciones con zona, precio y arriendo estimado" (día, hora, formato). Pendiente: AUTHORITY antes: "cuando dices que quieres evaluar las opciones, ¿lo decides tú solo o hay alguien más?"

## 2. Errores que ya costaron puntos (no repetir)
1. Preguntar dinero (cuota inicial) antes de excavar el motivo, o preguntarla más de una vez.
2. Esquivar el precio la primera vez que lo piden (el simulador lo castiga o suspende).
3. Prometer "te lo dejo por escrito / te mando algo" sin texto real.
4. Repetir la misma oferta de cita más de 2 veces; ignorar la duda abierta.
5. No preguntar estatus migratorio, vivienda actual (¿arrienda o es propia?), timeline o decisor.
6. Dejar al cliente sin urgencia: aceptar "para cuando regrese" sin preguntar qué pierde si espera.
7. Inventar detalles personales, proyectos o cifras. Meter dos preguntas en un mensaje.
8. Responder "eso lo vemos en la llamada" a todo: genera desconfianza.
9. Cerrar sin preguntar quién decide (AUTHORITY); excavar PAIN con una sola pregunta de menú; nombrar a un tercero (Maricela) sin presentarlo; dar el precio tarde y a la defensiva.

## 3. Criterios del evaluador donde más se pierde (apuntar a ellos)
Up-Front Contract bidireccional (suele quedar 2/5) · PAIN (4/8) · Regla de Oro (confianza antes de "¿vivir o invertir?") ·
Authority (tarde o sin contexto) · vivienda actual (0–1/4) · DISC · ecosistema (1–3/5) · justificación de precio ·
diferenciación · mapeo solución–dolor · escucha (no repetir lo ya dicho) · asertividad · confianza.

## 4. Datos verificados en el repo (`member/config.local.ts`)
Servicio Viventa: 495 USD EE. UU. / 505 € Europa; Estudio de Viabilidad 45 USD no reembolsable; reembolso del servicio si el
crédito es negado cumpliendo condiciones; más de 20 años; oficinas en Miami, Madrid (cita previa), New York y New Jersey;
proyectos desde 228 hasta más de 1.100 millones COP en Bogotá, Cali, Barranquilla, Pereira, Cartagena, Manizales, Zipaquirá, Rionegro, La Estrella y Santa Marta.

## 5. Sin verificar (NO afirmar como dato de Viventa)
Que los 45 USD se descuenten del servicio · condiciones exactas del reembolso · que la comisión de las constructoras sea aparte ·
nombres de proyectos (p. ej. "Atria/Bolívar") y precios por zona · regla "cuota inicial ÷ 30 %" · "30.000 colombianos acompañados".

## 6. Progreso de la maratón (el agente añade una fila por ronda)
| Ronda | Producto | Total | Apertura | Perfilación | Valor | Cierre | Tono | Promedio móvil (3 últimas) | Qué se aprendió |
|---|---|---|---|---|---|---|---|---|---|
| 1 | VC | 54 | — | — | — | — | — | — | (completar con el reporte) |
| 2 | SV | 63 | — | — | — | — | — | — | (completar con el reporte) |
| 3 | VC | 33 | 70 | 40 | 20 | 30 | 20 | 50 | Suspendida 2 veces por esquivar precio y bancos; el 495 dado con valor (msj 9) cambió el tono del cliente |
| 4 | VC | 57 | 75 | 48 | 48 | 70 | 80 | 51 | Sin suspensión: respondí lo verificado a la primera y cerré con día, hora y formato; faltó AUTHORITY y PAIN |

## 7. Aprendizaje por ronda (el agente añade 2–4 líneas por ronda)
- Ronda 1–2: completar al leer sus reportes.
- Ronda 3 (VC, 33/100, ronda 4 repite VC): (1) Ante "¿cuánto vale/cobran?" responder a la PRIMERA con el dato verificado de la sección 4 (495 USD EE. UU., estudio 45 no reembolsable, reembolso del servicio si el crédito se niega cumpliendo condiciones) dentro de una frase de valor; el "no tengo certeza" desató la suspensión. (2) "No lo sé de memoria" sin dar antes lo que SÍ consta suena a incompetencia: ante bancos, decir "varios bancos a la vez y el estudio define cuál encaja contigo" (diferencial verificado) y no prometer nombres "por escrito". (3) Si el cliente corta el motivo emocional, no abandonarlo: redirigirlo al producto ("algo propio en Bogotá que se arriende mientras ella está allá y sea tuyo cuando regreses. ¿Ese es el escenario?"). (4) No decir "el asesor" como tercero: "yo te acompaño". (5) Datos útiles de la sección 4 que no usé y debí usar: proyectos desde 228 hasta más de 1.100 millones COP en Bogotá. (6) El simulador da una lista de "6 bancos" que NO está en el repo (sección 5).
- Ronda 4 (VC, 57/100, +24): (1) Datos verificados a la primera (rango 228–1.100+ millones, ciudades, 495 con devolución) evitaron la suspensión; el 495 dado TARDE y a la defensiva molestó al cliente: el evaluador pide dar el precio "antes de que duela". (2) Cierre 70: ante rechazo de "mañana", moverlo a "hoy" y confirmar hora, formato y contenido ("2 opciones con zona, precio y arriendo, solo por este chat"). (3) Error nuevo: AUTHORITY nunca preguntado = "error grave automático" en la próxima sesión; PAIN solo con una pregunta de menú. (4) Error nuevo: decir "Maricela te las explica" sin presentarla; fórmula: "yo sigo contigo; Maricela solo se suma para mostrarte los proyectos". (5) El simulador dio "5 bancos" (en la ronda 3 dio 6): lista no verificada.
