# Propuestas pendientes para el chatbot

Estado: pendiente · autorizada · aplicada · descartada. Solo Brayan autoriza.

| # | Propuesta | Estado | Veces vista | Último reporte |
|---|---|---|---|---|
| 1 | Añadir al guion: estatus migratorio, Credit Score, cuota inicial y decisor | pendiente | 6 | 2026-12-13 (s3) |
| 2 | Respuesta corta a "¿qué hacen que no haga el banco?" | pendiente | 5 | 2026-12-13 (s2) |
| 3 | Decidir si el bot da el precio con valor ante cliente directo (si lo piden 2 veces, el simulador suspende la sesión) | pendiente | 6 | 2026-12-13 (s3) |
| 4 | Contrato de apertura en 1–2 líneas | pendiente | 6 | 2026-12-13 (s3) |
| 5 | Explicar el modelo de pago (SV/EVF) antes de la videollamada a leads de campaña (choca con regla 3 y comodín) | pendiente | 5 | 2026-12-13 (s3) |
| 6 | Preguntar vivienda actual (arrienda/propia, cuánto paga) | pendiente | 3 | 2026-12-13 (s3) |
| 7 | Preguntar "¿por qué ahora y no antes?" tras el motivo del cliente | pendiente | 5 | 2026-12-13 (s3) |
| 8 | No prometer envío de info del proyecto sin que sea lo adecuado | pendiente | 2 | 2026-12-13 (s3) |
| 9 | Saludo con nombre propio y mención del anuncio de origen | pendiente | 2 | 2026-12-13 (s2) |
| 3b | Variante de #3: rango = cuota inicial ÷ 30% en vez de precio suelto (confirmar el 30% con Maricela) | pendiente | 2 | 2026-12-13 (s2) |
| 5b | (Dato nuevo 13 dic: 495 USD EEUU, reembolso si el crédito es negado cumpliendo condiciones y Estudio 45 USD no reembolsable SÍ están en `member/config.local.ts`; falta el texto oficial de las condiciones) Que Maricela dé el texto oficial de qué cuesta el servicio y qué incluye (y si hay devolución) para que el bot nunca diga "no sé cuánto cuesta". El simulador citó $495 USD y una devolución: NO verificado | pendiente | 3 | 2026-12-13 (s2) |
| 10 | Frase base ante "¿es publicidad engañosa?": validar la duda, contrato de apertura y proceso concreto | pendiente | 1 | 2026-12-12 (s3) |
| 11 | Justificar las preguntas de dinero (ingresos, cuota inicial) antes de hacerlas | pendiente | 3 | 2026-12-13 (s3) |
| 12 | Confirmar estatus migratorio, ingresos y deudas en la conversación aunque el sistema ya los muestre | pendiente | 1 | 2026-12-13 (rec) |
| 13 | Frase de respaldo de Viventa (trayectoria, clientes, autorización) antes de proponer la llamada | pendiente | 3 | 2026-12-13 (s3) |
| 14 | Comparar el precio con el costo de no hacerlo o de hacerlo mal | pendiente | 3 | 2026-12-13 (s3) |
| 15 | Incluir en la confirmación de la cita los documentos que el cliente debe preparar | pendiente | 1 | 2026-12-13 (rec) |
| 16 | Definir qué enlace/dato de legitimidad da el bot ante "¿cómo sé que es real?" (hoy `sitioWebYRedes` = instagram.com/compratucasaconmari; el simulador lo penalizó y suspendió la sesión por parecer perfil personal). Que Maricela confirme sitio web y cuenta corporativa | pendiente | 1 | 2026-12-13 (s2) |
| 17 | Respuesta a "¿45 y luego 495 es lo mismo en dos cuotas? el banco lo hace gratis" (aclarar si el estudio de 45 se descuenta; hoy no consta) | pendiente | 1 | 2026-12-13 (s2) |
| 18 | No repetir la misma oferta de cita más de 2 veces seguidas; resolver antes la duda abierta | pendiente | 2 | 2026-12-13 (s3) |
| 19 | Guardar lo que el cliente ya dijo (ingresos, ahorro) y no volver a preguntarlo | pendiente | 2 | 2026-12-13 (s3) |
| 20 | Ante "mala experiencia previa": validarla y pedir el detalle antes de proponer nada | pendiente | 1 | 2026-12-13 (s2) |
| 21 | Lista corta de "anclas de portafolio" de Vivecasa (2–3 proyectos reales por ciudad con rango aproximado) aprobada por Maricela, y frase base: "En tu rango en [ciudad] hay proyectos como [X], desde ~[rango]; en la llamada te lo muestro con precio del día." Hasta que exista, el bot no nombra ninguno. Dato NO verificado: el simulador cita "Atria / Constructora Bolívar"; no está en el repo | pendiente | 1 | 2026-12-13 (s3) |
| 22 | Ante "mándame algo por WhatsApp antes de la llamada" (cliente C): reconocer, dar UN ancla (#21) y decir qué verá en la llamada, sin prometer envíos | pendiente | 1 | 2026-12-13 (s3) |
| 23 | Convertir COP↔USD con la equivalencia que el cliente dio; no inventar tasa | pendiente | 1 | 2026-12-13 (s3) |

(rec) = reporte reconstruido del resumen del agente; el original no se pudo guardar.

(s2) = reporte original de la 2ª sesión del 13 dic (Avanzado SV).

(s3) = reporte de la 3ª sesión del 13 dic (Intermedio VC). Las propuestas 1, 3, 4, 5, 6, 7, 8, 11, 13, 14, 18 y 19 sumaron +1 por reaparecer o confirmarse.
