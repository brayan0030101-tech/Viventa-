// member/crm-personal.local.ts — el CRM se siente «de cada persona»: foto, saludo según la hora, frase del día y su página «Mi perfil».
// Pedido de Brayan (6 dic 2026): personalizar el CRM de Maricela. Todo es por usuario (cada persona que entra ve su foto, su nombre y sus frases).
import { saludoDelMomento } from "./estilo-humano.local";

/** Frases de ánimo y superación (propias, sin atribuir a nadie). Una por día; «Otra frase» recorre la lista. */
export const FRASES: string[] = [
  "Cada llamada que haces acerca a una familia a su hogar. Hoy también.",
  "No vendes casas: ayudas a cumplir sueños. Eso lo cambia todo.",
  "Un «no» de hoy puede ser un «sí» de dentro de tres meses. Lo que importa es seguir.",
  "La constancia gana más negocios que la suerte.",
  "Hoy es un buen día para hacer esa llamada que llevas posponiendo.",
  "Tu forma de tratar a la gente es lo que de verdad vende. Los demás solo ofrecen precios.",
  "Paso a paso también se llega a la meta. No hace falta correr.",
  "Cada cliente que escuchas con calma ya confía un poco más en ti.",
  "Lo que hoy parece un esfuerzo, mañana será tu forma de trabajar.",
  "Tú ya sabes hacerlo. Hoy solo toca hacerlo otra vez, un poco mejor.",
  "Un seguimiento a tiempo vale más que diez ofertas a destiempo.",
  "Celebra lo pequeño: un cliente que contesta ya es una puerta abierta.",
  "Quien ayuda de verdad no necesita insistir: se nota.",
  "El mejor momento para seguir adelante es justo cuando cuesta un poco.",
  "Detrás de cada formulario hay una persona con una ilusión. Cuídala.",
  "No compares tu inicio con el final de nadie.",
  "Hoy no tienes que hacerlo todo. Tienes que hacer bien lo importante.",
  "La disciplina es una forma de cariño hacia tus propias metas.",
  "Cada día suma. Aunque no lo veas, algo se está construyendo.",
  "Las personas olvidan lo que dijiste, pero recuerdan cómo las hiciste sentir.",
  "Tu energía de la mañana marca el tono de todas tus llamadas.",
  "Respira, sonríe y marca el siguiente número. Lo estás haciendo bien.",
  "Un buen asesor no empuja: acompaña. Y eso se nota.",
  "El éxito se parece mucho a hacer lo mismo con cariño, todos los días.",
  "Hoy puede ser el día en que un cliente decida. Prepárate para ese momento.",
  "La confianza se construye mensaje a mensaje, llamada a llamada.",
  "No hay prisa, pero tampoco pausa: constancia tranquila.",
  "Lo que empiezas hoy con ganas, mañana ya tiene resultados.",
  "Las grandes metas se cumplen con pequeñas tareas hechas a tiempo.",
  "Haz que cada persona que hable contigo se sienta importante. Lo es.",
  "Tu trabajo cambia vidas. A veces no lo ves, pero ocurre.",
  "Cuando dudes, vuelve a lo básico: escuchar, ayudar y dar seguimiento.",
  "Cada tarea que cierras es espacio libre para algo mejor.",
  "Eres la razón por la que muchas familias se atreven a empezar.",
  "El cansancio pasa; lo que construyes se queda.",
  "Cree en tu proceso, incluso en los días lentos.",
  "Lo bien hecho se nota, aunque tarde unos días en dar fruto.",
  "Hoy elige avanzar, aunque sea poquito. Poquito también es avanzar.",
  "Detrás de cada «quizás» hay alguien que aún necesita una razón para confiar.",
  "Trabaja con calma y con constancia: es lo que mejor funciona a largo plazo.",
  "Tus clientes no buscan perfección: buscan a alguien que los acompañe.",
  "Termina el día sabiendo que ayudaste a alguien. Con eso basta para empezar.",
  "Una buena conversación hoy puede ser una llave entregada mañana.",
  "Tu voz tranquila le da seguridad a quien está a punto de dar un gran paso.",
  "Lo importante no es hacerlo rápido, es hacerlo con corazón.",
  "Mereces los resultados que estás sembrando. Sigue regando.",
  "Sé amable contigo en los días difíciles: también estás avanzando.",
  "Cada «gracias» de un cliente es el mejor informe de resultados.",
  "Tu dedicación de hoy es la tranquilidad de alguien el día que reciba sus llaves.",
  "Empieza donde estás, con lo que tienes. El resto llega.",
  "Hoy le toca a un cliente sentirse bien atendido. Que sea gracias a ti.",
  "Hay días de siembra y días de cosecha. Hoy puede ser cualquiera de los dos.",
  "No necesitas más tiempo; necesitas empezar por lo siguiente en la lista.",
  "La paciencia también es una estrategia de ventas.",
  "Con cada seguimiento recuerdas a alguien que sus sueños importan.",
  "Lo que haces con cariño regresa multiplicado.",
  "Un día a la vez, un cliente a la vez, una casa a la vez.",
  "Eres de las personas que no se rinden: por eso estás aquí.",
  "Que hoy sea un buen día para ti y para quienes atiendes.",
];

/** Limpia las frases propias: una por línea, sin vacías, máximo 40 de 200 caracteres. */
export function limpiarFrases(texto: string): string[] {
  return texto
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 40);
}

/** La frase del día: la misma toda la jornada (por la fecha). Con frases propias, una de cada tres jornadas sale una suya. */
export function fraseDelDia(fecha: string, propias: string[] = []): string {
  const n = fecha.replace(/\D/g, "").split("").reduce((a, d) => (a * 31 + Number(d)) % 100003, 7);
  if (propias.length && n % 3 === 0) return propias[Math.floor(n / 3) % propias.length]!;
  return FRASES[n % FRASES.length]!;
}

export const primerNombre = (nombre: string): string => nombre.trim().split(/\s+/)[0] ?? "";

const esc = (v: string | null | undefined): string =>
  (v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const iniciales = (nombre: string): string =>
  nombre.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "👤";

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «viernes 6 de diciembre» en la fecha de España. */
export function fechaLarga(now: number): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now)).split("-").map(Number) as [number, number, number];
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
  return `${DIAS[d.getUTCDay()]} ${p[2]} de ${MESES[p[1] - 1]}`;
}

export const fechaIso = (now: number): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));

export interface PerfilVista {
  nombre: string;
  tieneFoto: boolean;
  propias: string[];
  /** Sin bienvenida (la persona la desactivó en «Mi perfil»). */
  sinBienvenida?: boolean;
  /** Cambia cuando se cambia la foto, para que el navegador no use la vieja. */
  version?: number;
}

const mayus = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

function avatar(p: PerfilVista, px: number): string {
  const base = `width:${px}px;height:${px}px;border-radius:50%;flex:none;`;
  const letras = `<div style="${base}display:flex;align-items:center;justify-content:center;background:var(--accent-soft);color:var(--accent);font-weight:700;font-size:${Math.round(px / 2.6)}px;border:2px solid var(--accent)">${esc(iniciales(p.nombre))}</div>`;
  if (!p.tieneFoto) return letras;
  return `<img src="/crm/foto?v=${p.version ?? 0}" alt="${esc(primerNombre(p.nombre))}" style="${base}object-fit:cover;border:2px solid var(--accent);display:block" onerror="this.outerHTML=${esc(JSON.stringify(letras))}">`;
}

/** Foto y saludo fijos arriba del menú lateral. */
export function bloqueSaludoMenu(p: PerfilVista, now = Date.now()): string {
  return `<a href="/crm/perfil" title="Mi perfil" style="display:flex;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid var(--line);color:inherit">
    ${avatar(p, 46)}
    <div style="min-width:0"><div style="font-size:11px;color:var(--dim)">${esc(mayus(saludoDelMomento(now)))}</div>
    <div style="font-size:14px;font-weight:700;color:var(--cream);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(primerNombre(p.nombre))} 👋</div></div></a>`;
}

/** Tarjeta de bienvenida: sale una vez al día al entrar (se recuerda en el navegador) y se cierra con un clic. */
export function tarjetaBienvenida(p: PerfilVista, now = Date.now()): string {
  if (p.sinBienvenida) return "";
  const fecha = fechaIso(now);
  const frase = fraseDelDia(fecha, p.propias);
  const todas = JSON.stringify([...p.propias, ...FRASES]).replace(/</g, "\\u003c");
  return `<div id="bienvenida" style="display:none;position:relative;margin-bottom:18px;padding:20px 22px;background:linear-gradient(135deg,var(--accent-soft),var(--panel));border:1px solid var(--linelit);border-left:5px solid var(--accent)">
    <button type="button" onclick="cerrarBienvenida()" title="Cerrar" style="position:absolute;top:8px;right:12px;background:none;border:0;color:var(--dim);font-size:20px;cursor:pointer;line-height:1">×</button>
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      ${avatar(p, 72)}
      <div style="flex:1;min-width:230px">
        <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--dim)">${esc(fechaLarga(now))}</div>
        <div style="font-size:22px;font-weight:700;color:var(--cream);margin:2px 0 8px">${esc(mayus(saludoDelMomento(now)))}, ${esc(primerNombre(p.nombre))} 🌟</div>
        <div id="frase-dia" style="font-size:14.5px;line-height:1.55;color:var(--cream);font-style:italic">«${esc(frase)}»</div>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="ghostbtn" onclick="otraFrase()" style="border:1px solid var(--line);background:none;color:var(--muted);padding:5px 12px;font-size:12px;cursor:pointer">🔄 Otra frase</button>
          <button type="button" class="bigbtn" onclick="cerrarBienvenida()" style="background:var(--accent);color:#fff;border:0;padding:6px 16px;font-size:12.5px;font-weight:600;cursor:pointer">Empezar el día</button>
        </div>
      </div>
    </div>
  </div>
  <script>(function(){var F=${todas},i=Math.floor(Math.random()*F.length),k='crm_bienvenida_${fecha}';
    window.cerrarBienvenida=function(){var e=document.getElementById('bienvenida');if(e)e.style.display='none';try{localStorage.setItem(k,'1')}catch(x){}};
    window.otraFrase=function(){i=(i+1)%F.length;document.getElementById('frase-dia').textContent='«'+F[i]+'»'};
    try{if(!localStorage.getItem(k)){document.getElementById('bienvenida').style.display='block'}}catch(x){document.getElementById('bienvenida').style.display='block'}})();</script>`;
}

export const MAX_FOTO = 200_000;
/** Valida la foto subida (ya reducida en el navegador): solo imágenes JPEG, PNG o WebP en base64, de tamaño pequeño. */
export function fotoValida(dataUrl: string): { ok: true; mime: string; base64: string } | { ok: false; error: string } {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return { ok: false, error: "La foto debe ser JPEG, PNG o WebP." };
  if (dataUrl.length > MAX_FOTO) return { ok: false, error: "La foto es demasiado pesada. Prueba con otra." };
  return { ok: true, mime: m[1]!, base64: m[2]! };
}

/** Página «Mi perfil»: foto, frases propias y bienvenida. */
export function paginaPerfil(p: PerfilVista, aviso = ""): string {
  const propias = p.propias.join("\n");
  return `<div style="max-width:720px">
    ${aviso ? `<div style="border-left:4px solid var(--ok);padding:10px 14px;margin-bottom:16px;font-size:13px">${esc(aviso)}</div>` : ""}
    <div class="crm-card" style="padding:20px;margin-bottom:16px">
      <div style="font-weight:700;color:var(--cream);margin-bottom:12px">Mi foto</div>
      <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">${avatar(p, 96)}
        <div><input type="file" id="foto-in" accept="image/*" style="font-size:12.5px;color:var(--muted)">
          <div class="text-dim" style="font-size:11.5px;margin:6px 0">Se ajusta sola: elige cualquier foto de tu teléfono o computador.</div>
          <button type="button" id="foto-guardar" class="bigbtn" style="background:var(--accent);color:#fff;border:0;padding:7px 16px;font-size:12.5px;font-weight:600" disabled>Guardar foto</button>
          ${p.tieneFoto ? `<form method="POST" action="/crm/perfil/foto/borrar" style="display:inline;margin-left:8px"><button class="ghostbtn" style="border:1px solid var(--line);background:none;color:var(--muted);padding:6px 12px;font-size:12px;cursor:pointer">Quitar foto</button></form>` : ""}
          <div id="foto-msg" style="font-size:12px;margin-top:6px"></div></div></div>
    </div>
    <div class="crm-card" style="padding:20px;margin-bottom:16px">
      <div style="font-weight:700;color:var(--cream);margin-bottom:4px">Mis frases</div>
      <div class="text-dim" style="font-size:12px;margin-bottom:8px">Escribe las tuyas, una por línea: se mezclan con las del CRM y también pueden salir como frase del día.</div>
      <form method="POST" action="/crm/perfil/frases">
        <textarea name="frases" rows="6" class="crm-in" style="width:100%;font-size:13px" placeholder="Una frase por línea">${esc(propias)}</textarea>
        <label style="display:flex;gap:8px;align-items:center;font-size:12.5px;margin:10px 0"><input type="checkbox" name="sin_bienvenida" value="1"${p.sinBienvenida ? " checked" : ""}> No mostrar la tarjeta de bienvenida al entrar</label>
        <button class="bigbtn" style="background:var(--accent);color:#fff;border:0;padding:7px 16px;font-size:12.5px;font-weight:600;cursor:pointer">Guardar</button>
      </form>
    </div>
  </div>
  <script>(function(){var inp=document.getElementById('foto-in'),btn=document.getElementById('foto-guardar'),msg=document.getElementById('foto-msg'),data='';
    inp.addEventListener('change',function(){var f=inp.files&&inp.files[0];if(!f)return;var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){var s=Math.min(im.width,im.height),c=document.createElement('canvas');c.width=c.height=320;c.getContext('2d').drawImage(im,(im.width-s)/2,(im.height-s)/2,s,s,0,0,320,320);data=c.toDataURL('image/jpeg',0.85);btn.disabled=false;msg.textContent='Foto lista. Pulsa «Guardar foto».'};im.onerror=function(){msg.textContent='No pude leer esa foto. Prueba con otra.'};im.src=r.result};r.readAsDataURL(f)});
    btn.addEventListener('click',function(){btn.disabled=true;fetch('/crm/perfil/foto',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({foto:data})}).then(function(r){return r.json()}).then(function(j){if(j.ok){location.href='/crm/perfil?ok=foto'}else{msg.textContent=j.error||'No se pudo guardar.';btn.disabled=false}}).catch(function(){msg.textContent='No se pudo guardar. Inténtalo de nuevo.';btn.disabled=false})});})();</script>`;
}
