# Propuestas pendientes para el chatbot

Estado: pendiente · autorizada · aplicada · descartada. Solo Brayan autoriza.

| # | Propuesta | Estado | Veces vista | Último reporte |
|---|---|---|---|---|
| 1 | Añadir al guion: estatus migratorio, Credit Score, cuota inicial y decisor | pendiente | 9 | 2026-12-13 (s7) |
| 2 | Respuesta corta a "¿qué hacen que no haga el banco?" | pendiente | 9 | 2026-12-13 (s7) |
| 3 | Decidir si el bot da el precio con valor ante cliente directo (si lo piden 2 veces, el simulador suspende la sesión) | pendiente | 12 | 2026-12-13 (s10) |
| 4 | Contrato de apertura en 1–2 líneas | pendiente | 12 | 2026-12-13 (s10) |
| 5 | Explicar el modelo de pago (SV/EVF) antes de la videollamada a leads de campaña (choca con regla 3 y comodín) | pendiente | 5 | 2026-12-13 (s3) |
| 6 | Preguntar vivienda actual (arrienda/propia, cuánto paga) | pendiente | 6 | 2026-12-13 (s7) |
| 7 | Preguntar "¿por qué ahora y no antes?" tras el motivo del cliente | pendiente | 5 | 2026-12-13 (s3) |
| 8 | No prometer envío de info del proyecto sin que sea lo adecuado | pendiente | 3 | 2026-12-13 (s8) |
| 9 | Saludo con nombre propio y mención del anuncio de origen | pendiente | 2 | 2026-12-13 (s2) |
| 3b | Variante de #3: rango = cuota inicial ÷ 30% en vez de precio suelto (confirmar el 30% con Maricela) | pendiente | 2 | 2026-12-13 (s2) |
| 5b | (Dato nuevo 13 dic: 495 USD EEUU, reembolso si el crédito es negado cumpliendo condiciones y Estudio 45 USD no reembolsable SÍ están en `member/config.local.ts`; falta el texto oficial de las condiciones) Que Maricela dé el texto oficial de qué cuesta el servicio y qué incluye (y si hay devolución) para que el bot nunca diga "no sé cuánto cuesta". El simulador citó $495 USD y una devolución: NO verificado | pendiente | 8 | 2026-12-13 (s10) |
| 10 | Frase base ante "¿es publicidad engañosa?": validar la duda, contrato de apertura y proceso concreto | pendiente | 1 | 2026-12-12 (s3) |
| 11 | Justificar las preguntas de dinero (ingresos, cuota inicial) antes de hacerlas | pendiente | 9 | 2026-12-13 (s9) |
| 12 | Confirmar estatus migratorio, ingresos y deudas en la conversación aunque el sistema ya los muestre | pendiente | 2 | 2026-12-13 (s4) |
| 13 | Frase de respaldo de Viventa (trayectoria, clientes, autorización) antes de proponer la llamada | pendiente | 3 | 2026-12-13 (s3) |
| 14 | Comparar el precio con el costo de no hacerlo o de hacerlo mal | pendiente | 3 | 2026-12-13 (s3) |
| 15 | Incluir en la confirmación de la cita los documentos que el cliente debe preparar | pendiente | 2 | 2026-12-13 (s5) |
| 16 | Definir qué enlace/dato de legitimidad da el bot ante "¿cómo sé que es real?" (hoy `sitioWebYRedes` = instagram.com/compratucasaconmari; el simulador lo penalizó y suspendió la sesión por parecer perfil personal). Que Maricela confirme sitio web y cuenta corporativa | pendiente | 1 | 2026-12-13 (s2) |
| 17 | Respuesta a "¿45 y luego 495 es lo mismo en dos cuotas? el banco lo hace gratis" (aclarar si el estudio de 45 se descuenta; hoy no consta en el repo. **13 dic s4: el simulador afirmó, citando su "calibración CAL-002", que los 45 USD se descuentan al 100% del 495**, y suspendió la sesión porque el EC dijo "prefiero no asumirlo". Maricela debe confirmar si es cierto; si lo es, el bot debe decirlo sin dudar y sin pedir confirmación) | pendiente | 3 | 2026-12-13 (s6) |
| 18 | No repetir la misma oferta de cita más de 2 veces seguidas; resolver antes la duda abierta | pendiente | 5 | 2026-12-13 (s7) |
| 19 | Guardar lo que el cliente ya dijo (ingresos, ahorro) y no volver a preguntarlo | pendiente | 2 | 2026-12-13 (s3) |
| 20 | Ante "mala experiencia previa": validarla y pedir el detalle antes de proponer nada | pendiente | 2 | 2026-12-13 (s4) |
| 21 | Lista corta de "anclas de portafolio" de Vivecasa (2–3 proyectos reales por ciudad con rango aproximado) aprobada por Maricela, y frase base: "En tu rango en [ciudad] hay proyectos como [X], desde ~[rango]; en la llamada te lo muestro con precio del día." Hasta que exista, el bot no nombra ninguno. Dato NO verificado: el simulador cita "Atria / Constructora Bolívar"; no está en el repo | pendiente | 5 | 2026-12-13 (s10) |
| 22 | Ante "mándame algo por WhatsApp antes de la llamada" (cliente C): reconocer, dar UN ancla (#21) y decir qué verá en la llamada, sin prometer envíos | pendiente | 5 | 2026-12-13 (s8) |
| 23 | Convertir COP↔USD con la equivalencia que el cliente dio; no inventar tasa | pendiente | 2 | 2026-12-13 (s4) |
| 24 | No proponer la videollamada sin preguntar antes el timeline ("¿para cuándo les gustaría tener el apartamento?"); el evaluador lo marcó como lo que faltó para saber si el lead es caliente | pendiente | 4 | 2026-12-13 (s7) |
| 25 | Frase base ante "la constructora me ayuda gratis con el crédito, ¿para qué pago?": "Con la constructora tramitas el crédito de SU proyecto con SU convenio. Con nosotros comparas varios bancos y te decimos antes qué te falta, para que no pierdas tiempo ni plata con un no." (sin hablar mal de nadie; el simulador la aceptó y el Valor subió a 72) | pendiente | 2 | 2026-12-13 (s6) |
| 26 | Preguntar por la autoridad de decisión aunque el cliente parezca soltero: "¿Esto lo estás mirando solo o hay alguien (familia, un parcero) que te asesore o quieras que esté en la llamada?" (el evaluador lo marcó como el error más costoso de la sesión) | pendiente | 3 | 2026-12-13 (s7) |
| 27 | Antes de cerrar, capturar los 3 datos de vivienda en máximo 2 mensajes: ciudad, tipo (apartamento/casa) y rango de precio. Frase: "Medellín y Bogotá son mundos distintos. Para no empezar de cero en la llamada: ¿apartamento o casa? ¿y tienes un rango en mente?" | pendiente | 4 | 2026-12-13 (s10) |
| 28 | Frase base ante "¿qué garantía tengo de que me consiguen el crédito?": "No te garantizo que el banco apruebe, nadie honesto puede. Te garantizo que sabrás exactamente dónde estás parado y qué hacer." (calza con la regla 20 del bot: no promete hipoteca) | pendiente | 1 | 2026-12-13 (s5) |
| 29 | Contrato de apertura con el beneficio al final, no solo "tú decides": "Al final te digo exactamente si puedes comprar desde [ciudad] y cuál sería tu ruta." (refuerza #4; el evaluador dio 70% a la apertura por esa falta) | pendiente | 4 | 2026-12-13 (s9) |
| 30 | Orden PAIN → BUDGET en la perfilación: hacer mínimo 2 preguntas de motivador ("¿esto es para cuando regrese, para renta o para alguien de su familia allá?") ANTES de preguntar cuota inicial o ingresos. El evaluador (Avanzado VC, 51/100) lo marcó como el error más costoso: Perfilación 35. Texto sugerido: "Bogotá, perfecto. ¿Esto es para usted cuando regrese, para tener algo rentando o para alguien de su familia allá?" Complementa #11 y #7 | pendiente | 4 | 2026-12-13 (s10) |
| 31 | Ante "¿qué tienen que no tenga la constructora / el banco?" antes de conocer el motivo del cliente: "Buena pregunta. Antes de responderle déjeme entender su caso: ¿para qué quiere el apartamento?" y luego dar la diferenciación conectada a ESE caso (el evaluador calificó la frase #25 como "de catálogo" cuando se dijo sin saber nada del cliente). Matiza #2 y #25 | pendiente | 1 | 2026-12-13 (s6) |
| 32 | No ceder el cierre al cliente: si pide "mándeme algo por WhatsApp y yo le escribo", aceptar pero atar el envío a una pregunta que personalice (timeline): "Le mando el resumen hoy; para que le sirva a usted y no sea genérico: ¿para cuándo quiere tener la decisión tomada?" Cuidado con la regla 2 del bot: no prometer "te mando/te aviso" salvo lo que el bot realmente pueda enviar (#8, #22) | pendiente | 3 | 2026-12-13 (s8) |
| 33 | No repetir una pregunta que el cliente esquivó (en la sesión se preguntó cuota inicial 4 veces y el cliente lo reclamó: "esa pregunta ya me la hizo"). Si la esquivó: reconocerlo, explicar para qué se pide o cambiar a otra pregunta. Variante de #11 y #18 | pendiente | 3 | 2026-12-13 (s8) |
| 34 | Si el cliente cuestiona "¿para qué necesita mi estatus migratorio, la vivienda es en Colombia?", respuesta base: "Es opcional; lo pido porque los bancos que prestan a colombianos en el exterior piden según el tipo de residencia, y así le digo desde ya si hay ruta." (el cliente aceptó y respondió "Green Card"). Pedirlo después de generar confianza, no al final. Refuerza #1 y #12 | pendiente | 2 | 2026-12-13 (s7) |
| 35 | Excavar el PAIN en dos niveles: tras "es para cuando regrese", profundizar: "¿Y cuando dices 'para cuando regrese', eso cuándo lo ves tú? ¿Hay algo que te esté empujando o aún lo ves lejos? ¿Qué pasa si sigues esperando?" (el evaluador: con el motivo aceptado como dato y sin urgencia, el cliente cerró con "no tengo prisa"). Complementa #30 y #7 | pendiente | 2 | 2026-12-13 (s10) |
| 36 | Autoridad ligada al compromiso: no "conecta a tu pareja si puede", sino "¿Tu pareja puede conectarse el viernes? Los números les impactan a los dos y prefiero que salgan alineados ese mismo día." (el evaluador: "si puede" deja la cita frágil). Refuerza #26 | pendiente | 3 | 2026-12-13 (s9) |
| 37 | Respuesta oficial a "¿por qué pago 495 si ustedes ganan comisión de la constructora? me cobran por los dos lados". El evaluador propuso: "Los 495 cubren la gestión del crédito; la comisión de la constructora es independiente y no sale de tu bolsillo". **NO verificado**: no está en el repo; Maricela debe dar el texto oficial del modelo de negocio. Hasta entonces el EC/bot solo puede decir que lo explica la persona que atiende. Ligada a #5b y #17 | pendiente | 1 | 2026-12-13 (s7) |
| 38 | Convertir el ahorro mensual del cliente en una cifra de plazo con SUS números (ej. 300–400 USD × 36–48 meses ≈ 11.000–19.000 USD) y decirlo tras ser franco: "15–20 millones es una cuota inicial ajustada para empezar hoy, pero con tu plazo el panorama cambia". El cliente pasó de "¿me va a decir algo concreto?" a aceptar la cita. Solo aritmética del cliente, sin inventar topes de bancos. Complementa #3b y #23 | pendiente | 1 | 2026-12-13 (s7) |
| 39 | Reversa negativa ante "no sé si es el momento / mándame info": "Está bien si no es el momento. ¿Qué tendría que pasar en las próximas semanas para que sí valga la pena ver esto?" El cliente reveló sus dos criterios reales (cuánto necesita y seguridad de comprar a distancia) y aceptó la cita. Complementa #32 | pendiente | 1 | 2026-12-13 (s7) |
| 40 | Ante una pregunta directa repetida ("¿por qué no por WhatsApp?"), responder primero en una frase y después preguntar: "Puedo mandarte opciones, pero sin saber tu rango te mandaría cosas que no sirven; por eso primero lo filtramos juntos. Para eso: [pregunta]". (el evaluador: error más costoso de la sesión) | pendiente | 3 | 2026-12-13 (s10) |
| 41 | Reflejar el dato recién dado antes de la siguiente pregunta ("anotado: 15–20 millones y 2–3 años") y no volver a preguntar lo que ya dijo (variante de #19 y #33) | pendiente | 2 | 2026-12-13 (s9) |
| 42 | A un cliente que ya pagó el servicio, no tratarlo como prospecto frío: abrir con el siguiente paso concreto del proceso. Maricela debe confirmar el proceso real tras el pago | pendiente | 1 | 2026-12-13 (s8) |
| 43 | Preguntar ciudad y tipo de vivienda en los primeros 5 mensajes, junto al motivo (refuerza #27) | pendiente | 2 | 2026-12-13 (s9) |
| 44 | Ante "¿cuánto vale?" en los primeros mensajes: frase puente que no evade ni suelta el número en frío: "Con gusto te lo digo; el servicio cambia según el país y tu caso. ¿Desde dónde me hablas?" y dar el número dentro de la propuesta de valor al pedirlo de nuevo. El evaluador (Avanzado SV, 63/100) penalizó darlo a la primera sin valor construido (**contradice el resultado de la s7, donde darlo a la segunda petición evitó la suspensión**; sigue sin decidirse, ver #3) | pendiente | 1 | 2026-12-13 (s9) |
| 45 | Preguntas de motivo ABIERTAS, no de menú. En vez de "¿regresar, invertir o la familia?": "Dijiste que quieres algo para cuando regreses, ¿qué significa eso para ti? ¿Cuándo te imaginas ese momento?" (el cliente dijo "para la pensión" y el evaluador dijo que ahí había "oro emocional sin explotar") | pendiente | 1 | 2026-12-13 (s9) |
| 46 | Cliente sin papeles / estatus irregular: validar, no descartar y no prometer. Frase: "No te voy a decir ni sí ni no a ciegas. Sin papeles el crédito bancario es más difícil; si tu caso no tiene ruta, te lo digo antes de que pagues nada." El evaluador la valoró ("no prometió, no descartó, no mintió"). Que Maricela confirme si hay ruta real para ese perfil y con qué entidades (hoy el bot no lo sabe) | pendiente | 1 | 2026-12-13 (s9) |
| 47 | Si el cliente rechaza dar ingresos, no cederlos sin más: preguntar una categoría, no un monto: "Nada de números ahora. Solo para llegar útil: ¿trabajas en relación de dependencia o por tu cuenta?" | pendiente | 1 | 2026-12-13 (s9) |
| 48 | Datos de producto que el EC debe decir de corrido, sin "no lo sé de memoria": cuánto cobra el servicio (495 USD EEUU = estudio 45 + servicio 450), cuándo se paga cada parte y la política de devolución. Hoy solo 495 y el reembolso constan en `member/config.local.ts`; **Maricela debe dar el texto oficial** (qué incluye, qué se devuelve). Mientras tanto: dar el 495 con valor a la PRIMERA vez que lo pidan, no a la tercera | pendiente | 1 | 2026-12-13 (s10) |
| 49 | Lista oficial de bancos con los que se trabaja: el simulador afirma "6 bancos aliados" (Bancolombia, Davivienda, Banco de Bogotá, Banco de Occidente, Banco Unión, Volve). **NO está en el repo: dato sin verificar.** Maricela debe confirmar la lista antes de que el bot la nombre; si no, frase de criterio: "Cada banco tiene condiciones distintas para colombianos en el exterior; el estudio define cuál encaja con tu perfil" | pendiente | 1 | 2026-12-13 (s10) |
| 50 | Si el cliente corta el motivo emocional ("te pregunté por el apartamento, no por mi mamá"), no abandonarlo: redirigirlo al producto: "Tiene todo el sentido: algo propio en Bogotá que se arriende mientras ella está allá y sea tuyo cuando regreses. ¿Ese es el escenario que tienes en mente?" (frase del evaluador) | pendiente | 1 | 2026-12-13 (s10) |
| 51 | No hablar de "el asesor" como un tercero sin explicarlo: el cliente escéptico preguntó "¿cuál asesor? ¿para qué me mandas con otro?". Decir quién lo atiende en cada paso ("conmigo y en la llamada con [rol]") | pendiente | 1 | 2026-12-13 (s10) |

(rec) = reporte reconstruido del resumen del agente; el original no se pudo guardar.

(s2) = reporte original de la 2ª sesión del 13 dic (Avanzado SV).

(s3) = reporte de la 3ª sesión del 13 dic (Intermedio VC). Las propuestas 1, 3, 4, 5, 6, 7, 8, 11, 13, 14, 18 y 19 sumaron +1 por reaparecer o confirmarse.

(s4) = sesión 4 del 13 dic (Modo 4, Propuesta de valor). Sumaron +1: 2, 3, 5b, 6, 11, 12, 17, 20, 23. Nuevas: 24 y 25.

(s5) = sesión 5 del 13 dic (Principiante SV, foco Cierre). Sumaron +1: 1, 2, 3, 4, 5b, 11, 15, 18, 22, 24. Nuevas: 26, 27, 28, 29.

(s6) = sesión 6 del 13 dic (Avanzado VC, foco ronda 6). Sumaron +1: 1, 2, 3, 4, 5b, 6, 11, 17, 18, 21, 22, 24, 25, 26, 29. Nuevas: 30, 31, 32, 33, 34.


(s7) = sesión 7 del 13 dic (Avanzado VC, foco ronda 7, 72/100). Sumaron +1: 1, 2, 3, 4, 5b, 6, 11, 18, 21, 22, 24, 26, 29, 30, 32, 33, 34. Nuevas: 35, 36, 37, 38, 39.

(s8) = sesión 8 del 13 dic (maratón ronda 1, Avanzado VC, 54/100). Sumaron +1: 4, 8, 11, 21, 22, 27, 32, 33, 36. Nuevas: 40, 41, 42, 43. Nota en #21: el evaluador dio rangos de precio no verificados (250–600 millones, 280–380 millones); no son datos de Viventa.


(s9) = sesión 9 del 13 dic (maratón ronda 2, Avanzado SV, 63/100). Sumaron +1: 3, 4, 11, 27, 29, 30, 36, 40, 41, 43. Nuevas: 44, 45, 46, 47.

(s10) = sesión 10 del 13 dic (maratón ronda 3, Avanzado VC, 33/100). Sumaron +1: 3, 4, 5b, 21, 27, 30, 35, 40. Nuevas: 48, 49, 50, 51.
