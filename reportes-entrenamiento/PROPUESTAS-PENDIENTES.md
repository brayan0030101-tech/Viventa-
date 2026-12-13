# Propuestas pendientes para el chatbot

Estado: pendiente · autorizada · aplicada · descartada. Solo Brayan autoriza.

| # | Propuesta | Estado | Veces vista | Último reporte |
|---|---|---|---|---|
| 1 | Añadir al guion: estatus migratorio, Credit Score, cuota inicial y decisor | pendiente | 8 | 2026-12-13 (s6) |
| 2 | Respuesta corta a "¿qué hacen que no haga el banco?" | pendiente | 8 | 2026-12-13 (s6) |
| 3 | Decidir si el bot da el precio con valor ante cliente directo (si lo piden 2 veces, el simulador suspende la sesión) | pendiente | 9 | 2026-12-13 (s6) |
| 4 | Contrato de apertura en 1–2 líneas | pendiente | 8 | 2026-12-13 (s6) |
| 5 | Explicar el modelo de pago (SV/EVF) antes de la videollamada a leads de campaña (choca con regla 3 y comodín) | pendiente | 5 | 2026-12-13 (s3) |
| 6 | Preguntar vivienda actual (arrienda/propia, cuánto paga) | pendiente | 5 | 2026-12-13 (s6) |
| 7 | Preguntar "¿por qué ahora y no antes?" tras el motivo del cliente | pendiente | 5 | 2026-12-13 (s3) |
| 8 | No prometer envío de info del proyecto sin que sea lo adecuado | pendiente | 2 | 2026-12-13 (s3) |
| 9 | Saludo con nombre propio y mención del anuncio de origen | pendiente | 2 | 2026-12-13 (s2) |
| 3b | Variante de #3: rango = cuota inicial ÷ 30% en vez de precio suelto (confirmar el 30% con Maricela) | pendiente | 2 | 2026-12-13 (s2) |
| 5b | (Dato nuevo 13 dic: 495 USD EEUU, reembolso si el crédito es negado cumpliendo condiciones y Estudio 45 USD no reembolsable SÍ están en `member/config.local.ts`; falta el texto oficial de las condiciones) Que Maricela dé el texto oficial de qué cuesta el servicio y qué incluye (y si hay devolución) para que el bot nunca diga "no sé cuánto cuesta". El simulador citó $495 USD y una devolución: NO verificado | pendiente | 6 | 2026-12-13 (s6) |
| 10 | Frase base ante "¿es publicidad engañosa?": validar la duda, contrato de apertura y proceso concreto | pendiente | 1 | 2026-12-12 (s3) |
| 11 | Justificar las preguntas de dinero (ingresos, cuota inicial) antes de hacerlas | pendiente | 6 | 2026-12-13 (s6) |
| 12 | Confirmar estatus migratorio, ingresos y deudas en la conversación aunque el sistema ya los muestre | pendiente | 2 | 2026-12-13 (s4) |
| 13 | Frase de respaldo de Viventa (trayectoria, clientes, autorización) antes de proponer la llamada | pendiente | 3 | 2026-12-13 (s3) |
| 14 | Comparar el precio con el costo de no hacerlo o de hacerlo mal | pendiente | 3 | 2026-12-13 (s3) |
| 15 | Incluir en la confirmación de la cita los documentos que el cliente debe preparar | pendiente | 2 | 2026-12-13 (s5) |
| 16 | Definir qué enlace/dato de legitimidad da el bot ante "¿cómo sé que es real?" (hoy `sitioWebYRedes` = instagram.com/compratucasaconmari; el simulador lo penalizó y suspendió la sesión por parecer perfil personal). Que Maricela confirme sitio web y cuenta corporativa | pendiente | 1 | 2026-12-13 (s2) |
| 17 | Respuesta a "¿45 y luego 495 es lo mismo en dos cuotas? el banco lo hace gratis" (aclarar si el estudio de 45 se descuenta; hoy no consta en el repo. **13 dic s4: el simulador afirmó, citando su "calibración CAL-002", que los 45 USD se descuentan al 100% del 495**, y suspendió la sesión porque el EC dijo "prefiero no asumirlo". Maricela debe confirmar si es cierto; si lo es, el bot debe decirlo sin dudar y sin pedir confirmación) | pendiente | 3 | 2026-12-13 (s6) |
| 18 | No repetir la misma oferta de cita más de 2 veces seguidas; resolver antes la duda abierta | pendiente | 4 | 2026-12-13 (s6) |
| 19 | Guardar lo que el cliente ya dijo (ingresos, ahorro) y no volver a preguntarlo | pendiente | 2 | 2026-12-13 (s3) |
| 20 | Ante "mala experiencia previa": validarla y pedir el detalle antes de proponer nada | pendiente | 2 | 2026-12-13 (s4) |
| 21 | Lista corta de "anclas de portafolio" de Vivecasa (2–3 proyectos reales por ciudad con rango aproximado) aprobada por Maricela, y frase base: "En tu rango en [ciudad] hay proyectos como [X], desde ~[rango]; en la llamada te lo muestro con precio del día." Hasta que exista, el bot no nombra ninguno. Dato NO verificado: el simulador cita "Atria / Constructora Bolívar"; no está en el repo | pendiente | 2 | 2026-12-13 (s6) |
| 22 | Ante "mándame algo por WhatsApp antes de la llamada" (cliente C): reconocer, dar UN ancla (#21) y decir qué verá en la llamada, sin prometer envíos | pendiente | 3 | 2026-12-13 (s6) |
| 23 | Convertir COP↔USD con la equivalencia que el cliente dio; no inventar tasa | pendiente | 2 | 2026-12-13 (s4) |
| 24 | No proponer la videollamada sin preguntar antes el timeline ("¿para cuándo les gustaría tener el apartamento?"); el evaluador lo marcó como lo que faltó para saber si el lead es caliente | pendiente | 3 | 2026-12-13 (s6) |
| 25 | Frase base ante "la constructora me ayuda gratis con el crédito, ¿para qué pago?": "Con la constructora tramitas el crédito de SU proyecto con SU convenio. Con nosotros comparas varios bancos y te decimos antes qué te falta, para que no pierdas tiempo ni plata con un no." (sin hablar mal de nadie; el simulador la aceptó y el Valor subió a 72) | pendiente | 2 | 2026-12-13 (s6) |
| 26 | Preguntar por la autoridad de decisión aunque el cliente parezca soltero: "¿Esto lo estás mirando solo o hay alguien (familia, un parcero) que te asesore o quieras que esté en la llamada?" (el evaluador lo marcó como el error más costoso de la sesión) | pendiente | 2 | 2026-12-13 (s6) |
| 27 | Antes de cerrar, capturar los 3 datos de vivienda en máximo 2 mensajes: ciudad, tipo (apartamento/casa) y rango de precio. Frase: "Medellín y Bogotá son mundos distintos. Para no empezar de cero en la llamada: ¿apartamento o casa? ¿y tienes un rango en mente?" | pendiente | 1 | 2026-12-13 (s5) |
| 28 | Frase base ante "¿qué garantía tengo de que me consiguen el crédito?": "No te garantizo que el banco apruebe, nadie honesto puede. Te garantizo que sabrás exactamente dónde estás parado y qué hacer." (calza con la regla 20 del bot: no promete hipoteca) | pendiente | 1 | 2026-12-13 (s5) |
| 29 | Contrato de apertura con el beneficio al final, no solo "tú decides": "Al final te digo exactamente si puedes comprar desde [ciudad] y cuál sería tu ruta." (refuerza #4; el evaluador dio 70% a la apertura por esa falta) | pendiente | 2 | 2026-12-13 (s6) |
| 30 | Orden PAIN → BUDGET en la perfilación: hacer mínimo 2 preguntas de motivador ("¿esto es para cuando regrese, para renta o para alguien de su familia allá?") ANTES de preguntar cuota inicial o ingresos. El evaluador (Avanzado VC, 51/100) lo marcó como el error más costoso: Perfilación 35. Texto sugerido: "Bogotá, perfecto. ¿Esto es para usted cuando regrese, para tener algo rentando o para alguien de su familia allá?" Complementa #11 y #7 | pendiente | 1 | 2026-12-13 (s6) |
| 31 | Ante "¿qué tienen que no tenga la constructora / el banco?" antes de conocer el motivo del cliente: "Buena pregunta. Antes de responderle déjeme entender su caso: ¿para qué quiere el apartamento?" y luego dar la diferenciación conectada a ESE caso (el evaluador calificó la frase #25 como "de catálogo" cuando se dijo sin saber nada del cliente). Matiza #2 y #25 | pendiente | 1 | 2026-12-13 (s6) |
| 32 | No ceder el cierre al cliente: si pide "mándeme algo por WhatsApp y yo le escribo", aceptar pero atar el envío a una pregunta que personalice (timeline): "Le mando el resumen hoy; para que le sirva a usted y no sea genérico: ¿para cuándo quiere tener la decisión tomada?" Cuidado con la regla 2 del bot: no prometer "te mando/te aviso" salvo lo que el bot realmente pueda enviar (#8, #22) | pendiente | 1 | 2026-12-13 (s6) |
| 33 | No repetir una pregunta que el cliente esquivó (en la sesión se preguntó cuota inicial 4 veces y el cliente lo reclamó: "esa pregunta ya me la hizo"). Si la esquivó: reconocerlo, explicar para qué se pide o cambiar a otra pregunta. Variante de #11 y #18 | pendiente | 1 | 2026-12-13 (s6) |
| 34 | Si el cliente cuestiona "¿para qué necesita mi estatus migratorio, la vivienda es en Colombia?", respuesta base: "Es opcional; lo pido porque los bancos que prestan a colombianos en el exterior piden según el tipo de residencia, y así le digo desde ya si hay ruta." (el cliente aceptó y respondió "Green Card"). Pedirlo después de generar confianza, no al final. Refuerza #1 y #12 | pendiente | 1 | 2026-12-13 (s6) |

(rec) = reporte reconstruido del resumen del agente; el original no se pudo guardar.

(s2) = reporte original de la 2ª sesión del 13 dic (Avanzado SV).

(s3) = reporte de la 3ª sesión del 13 dic (Intermedio VC). Las propuestas 1, 3, 4, 5, 6, 7, 8, 11, 13, 14, 18 y 19 sumaron +1 por reaparecer o confirmarse.

(s4) = sesión 4 del 13 dic (Modo 4, Propuesta de valor). Sumaron +1: 2, 3, 5b, 6, 11, 12, 17, 20, 23. Nuevas: 24 y 25.

(s5) = sesión 5 del 13 dic (Principiante SV, foco Cierre). Sumaron +1: 1, 2, 3, 4, 5b, 11, 15, 18, 22, 24. Nuevas: 26, 27, 28, 29.

(s6) = sesión 6 del 13 dic (Avanzado VC, foco ronda 6). Sumaron +1: 1, 2, 3, 4, 5b, 6, 11, 17, 18, 21, 22, 24, 25, 26, 29. Nuevas: 30, 31, 32, 33, 34.
