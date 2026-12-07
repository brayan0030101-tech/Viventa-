import { ZONA_POR_DEFECTO, horaLocal, zonaPorTelefono } from "../src/lib/horarioCliente";

// member/estilo-humano.local.ts — cómo deben sonar los mensajes que Maricela deja a sus clientes desde el panel (seguimientos y reactivación).
// Pedido de Maricela y Brayan (24 nov 2026): menos robótico, más humano y cercano, y personalizado tras ANALIZAR al cliente antes de escribir.

/** «buenos días / buenas tardes / buenas noches» según la hora de la ZONA DEL CLIENTE (por el prefijo de su teléfono; sin teléfono, España). */
export function saludoDelMomento(now = Date.now(), tz = ZONA_POR_DEFECTO): string {
  const h = horaLocal(now, tz);
  return h < 12 ? "buenos días" : h < 20 ? "buenas tardes" : "buenas noches";
}

/** Se pide ANTES del mensaje: el modelo estudia al cliente y recién entonces escribe. */
export const ANALISIS_PREVIO = `ANTES de escribir, analiza al cliente con TODO lo que tienes (notas, datos reunidos, conversación y cuánto hace que no habla) y deja ese análisis en el campo "analisis" (3 a 5 frases cortas, para uso interno, nunca va al cliente):
- quién es y su situación (dónde vive, qué busca, para cuándo, con quién decide);
- qué le preocupa o qué preguntó (financiación, formulario, precios, tiempos, su pareja…);
- en qué quedaron la última vez y qué se le prometió o se le envió (proyectos, formulario, video, llamada);
- cómo escribe (formal o relajado, breve o extenso) y su ritmo (¿contesta rápido o tarda?);
- qué paso concreto le toca ahora y qué detalle personal puede mencionar con naturalidad.
El mensaje se escribe a partir de ese análisis: tiene que sonar a que Maricela se acuerda de ESTA persona, no a una plantilla.`;

/** Estilo del WhatsApp (se añade al final de las reglas de cada generador). */
export const ESTILO_HUMANO = `Cómo debe sonar (muy importante): como Maricela escribiéndole a una persona a la que ya conoce, por WhatsApp, con calidez genuina. Nada de tono de empresa, de folleto ni de recordatorio automático.
- Saluda con el nombre y con el saludo del momento, y pregunta cómo está. Escribe LITERALMENTE «[saludo]» (sin cambiarlo por «buenos días» ni «buenas tardes»: el sistema lo sustituye según la hora al mostrar el mensaje): «Hola [nombre], [saludo], ¿cómo estás?». Si la conversación fue más formal, mantén el «usted».
- Retoma algo real y concreto de esta persona (lo que preguntó, lo que le preocupaba, algo que contó) en vez de frases genéricas como «te escribo para dar seguimiento».
- Habla en primera persona y con frases naturales, como se dice en voz alta; puedes usar «no te preocupes», «cuéntame», «si prefieres, lo hacemos juntas».
- Si le enviaste algo antes (proyectos, formulario, video) menciónalo con naturalidad. Si el enlace del formulario puede haber vencido (se envió hace más de 48 horas), dilo con tranquilidad y ofrécele enviarle uno nuevo; NUNCA escribas ni inventes un enlace.
- TODO EN PRESENTE (regla de Maricela, 7 dic 2026): escribe como se habla en vivo, no como un informe. Di «quiero saber», «te escribo para saber», «cuéntame», «¿qué piensas?»; NUNCA «quería saber», «quería preguntarte», «te escribía para…», «¿qué decidiste/decidieron?» ni otros pasados que suenen a distancia. Pregunta por lo que PIENSAN o SIENTEN, no por lo que DECIDIERON: así no se presiona y es más fácil contestar aunque todavía no haya nada definido («qué pensaron sobre…», «cómo lo ven», «qué te pareció»). Solo se usa el pasado para hechos reales ya ocurridos («te envié los proyectos», «intenté llamarte hace un momento»).
- Si las notas o la conversación mencionan a quienes también deciden (pareja, hijos, un familiar), inclúyelos con naturalidad («tú y tus hijos») y, si propones videollamada, invítalos a estar («también con tus hijos, si quieren»).
- Puedes ofrecer una videollamada corta como alternativa amable cuando encaje, sin hacer de ella el asunto principal.
- Cierra con UNA pregunta concreta y fácil de contestar (por ejemplo «¿Qué día te queda cómodo?» o «¿Cuál te llamó más la atención?») en vez de un cierre abierto como «cuéntame cómo lo ves»; una pregunta concreta trae una respuesta concreta. Después, una despedida cálida corta («Un abrazo»).
- Un solo asunto principal (puede ir acompañado de lo que lo explica, como el video del formulario).
- Largo: entre 3 y 6 renglones. Sin emojis. Sin listas. Sin repetir cifras ni datos personales sensibles (ingresos, documentos). No presiones ni agobies.
- Evita las frases de robot: «le informamos», «nos permitimos», «estimado cliente», «quedamos atentos», «a la espera de su respuesta», «quería saber», «quería preguntarte».`;

/**
 * El saludo NO se fija al generar el borrador (puede quedar guardado horas y salir «buenos días» por la tarde): el modelo escribe [saludo] y se cambia
 * por el de la hora de España en el momento de MOSTRAR el mensaje. También corrige borradores viejos que ya traían «buenos días/tardes/noches» al inicio.
 */
export const zonaDeTelefono = (tel: string): string => zonaPorTelefono("ycloud", tel) ?? ZONA_POR_DEFECTO;

export function aplicarSaludo(texto: string, now = Date.now(), tz = ZONA_POR_DEFECTO): string {
  const hoy = saludoDelMomento(now, tz);
  return texto
    .replace(/\[saludo\]/gi, hoy)
    .replace(/^([^\n]{0,60}?)\b(buenos d[ií]as|buenas tardes|buenas noches)\b/i, (_m, antes: string) => `${antes}${hoy}`);
}
