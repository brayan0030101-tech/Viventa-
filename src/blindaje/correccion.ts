/**
 * Partes del Blindaje que NO usan modelo: qué frase se quita, en qué idioma se
 * avisa y si un precio existe en las fuentes. Funciones puras.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const tokens = (s: string) => (norm(s).match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2 || /\d/.test(w));

/** Oraciones con su puntuación. No parte "$1.500" ni "10.30". */
function sentences(text: string): string[] {
  return text.match(/[^\n.!?]*(?:[.!?](?!\s|$)[^\n.!?]*)*(?:[.!?]+(?=\s|$)|\n+|$)\s*/g)?.filter((s) => s !== "") ?? [];
}

/** Lo que queda debe decir algo por sí solo; si no, conviene cambiar todo. */
const MIN_USEFUL_CHARS = 40;

/**
 * Quita de la respuesta solo la oración que lleva el dato sin respaldo. Devuelve
 * null si no se puede ubicar o si lo que queda no se sostiene solo.
 */
export function removeClaim(reply: string, claim: string): string | null {
  const wanted = new Set(tokens(claim));
  if (wanted.size === 0) return null;
  const parts = sentences(reply);
  const overlap = parts.map((p) => {
    const own = new Set(tokens(p));
    return [...wanted].filter((w) => own.has(w)).length / wanted.size;
  });
  const best = Math.max(0, ...overlap);
  if (best < 0.6) return null;
  const rest = parts
    .filter((_, i) => overlap[i] < 0.6)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (rest.length < MIN_USEFUL_CHARS) return null;
  // La cifra inventada también aparece en otra oración: no se arregla con un recorte.
  const numbers = norm(claim).match(/\d+(?:[.,]\d+)*/g) ?? [];
  if (numbers.some((n) => norm(rest).includes(n))) return null;
  return rest;
}

const LANG_WORDS: Record<"es" | "en" | "pt", Set<string>> = {
  es: new Set("el los las que con una es tu por para y en del nuestro usted te mi hola gracias cuesta".split(" ")),
  en: new Set("the you is are we for your our and with of to it this can have hello thanks costs".split(" ")),
  pt: new Set("voce nao com uma os as e seu nosso para do da em obrigado ola sao tem custa pra".split(" ")),
};

/** Idioma del texto, o undefined si no es claro. */
export function detectLang(text: string): "es" | "en" | "pt" | undefined {
  const ws = norm(text).match(/[a-z]+/g) ?? [];
  const score = (l: "es" | "en" | "pt") => ws.filter((w) => LANG_WORDS[l].has(w)).length;
  const ranked = (["es", "en", "pt"] as const).map((l) => [l, score(l)] as const).sort((a, b) => b[1] - a[1]);
  return ranked[0][1] >= 2 && ranked[0][1] > ranked[1][1] ? ranked[0][0] : undefined;
}

function toNumber(raw: string): number {
  const s = raw.replace(/[.,]+$/, "");
  // El último separador con 1-2 dígitos detrás es decimal; los demás son miles.
  const dec = s.match(/[.,](\d{1,2})$/);
  const int = (dec ? s.slice(0, -dec[0].length) : s).replace(/[.,\s]/g, "");
  return Number(dec ? `${int}.${dec[1]}` : int);
}

const AMOUNT =
  /(?:[$€£]|\busd|\bmxn|\bu\$d)\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:€|£|pesos?\b|d[oó]lares\b|euros?\b|usd\b|mxn\b|reais\b)/gi;

function amounts(text: string): number[] {
  return [...text.matchAll(AMOUNT)].map((m) => toNumber(m[1] ?? m[2])).filter((n) => Number.isFinite(n) && n > 0);
}

/**
 * Primer precio de la respuesta que no está en las fuentes ni sale de una cuenta
 * sencilla con ellas (cantidad × precio, suma de dos, porcentaje, mensualidades).
 * Solo opina si las fuentes traen precios: sin ellos no hay con qué comparar.
 */
export function unbackedPrice(reply: string, sources: string): number | undefined {
  if (amounts(sources).length === 0) return undefined;
  // En las fuentes cuenta cualquier número: un catálogo dice `"price":150`.
  const known = [...new Set((sources.match(/\d[\d.,]*/g) ?? []).map(toNumber))].filter((n) => n > 0);
  const percents = [...`${sources} ${reply}`.matchAll(/(\d{1,2}(?:[.,]\d+)?)\s*%/g)].map((m) => toNumber(m[1]));
  const big = known.filter((n) => n >= 10).slice(0, 400);
  const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.005);
  return amounts(reply).find((a) => {
    if (known.some((k) => same(a, k))) return false;
    for (const k of big) {
      const times = a / k;
      const parts = k / a;
      if (times >= 1 && times <= 100 && Math.abs(times - Math.round(times)) < 0.005) return false;
      if (parts >= 1 && parts <= 60 && Math.abs(parts - Math.round(parts)) < 0.01) return false;
      if (percents.some((p) => same(a, k * (1 - p / 100)) || same(a, k * (1 + p / 100)) || same(a, (k * p) / 100))) return false;
      if (big.some((j) => same(a, k + j) || same(a, Math.abs(k - j)))) return false;
    }
    return true;
  });
}
