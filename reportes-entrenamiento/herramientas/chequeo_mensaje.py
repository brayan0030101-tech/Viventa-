#!/usr/bin/env python3
"""Verificador previo al envío de cada mensaje de la EC en el entrenador de Viventa.

Uso (un llamado por mensaje, ANTES de escribirlo en el portal):
  python chequeo_mensaje.py ESTADO.json --msg "texto a enviar" --cliente "último mensaje del cliente" [--set pais=1 --set motivo=1 ...]

Salida: FALLA (no enviar, reescribir), AVISO (revisar) u OK. Actualiza ESTADO.json (contadores).
Estado (claves): producto SV|VC, pais, motivo, precio_dado, casillas (motivo,dolor,estatus,propiedad,decisor,plazo,cuota,score,... separadas por coma),
objecion_confianza (1 mientras el cliente siga desconfiando), no_lo_tengo (contador), ultimo (inicio del mensaje anterior).
"""
import json, re, sys, os
sys.stdout.reconfigure(encoding="utf-8")
a = sys.argv[1:]
if not a: sys.exit(__doc__)
path = a[0]; msg = cli = ""; sets = []
i = 1
while i < len(a):
    if a[i] == "--msg": msg = a[i+1]; i += 2
    elif a[i] == "--cliente": cli = a[i+1]; i += 2
    elif a[i] == "--set": sets.append(a[i+1]); i += 2
    else: i += 1
st = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {"producto": "SV", "no_lo_tengo": 0, "casillas": ""}
for s in sets:
    k, v = s.split("=", 1)
    st[k] = v
fallas, avisos = [], []
m = msg.lower()
casillas = [c for c in st.get("casillas", "").split(",") if c]

if m.count("¿") != 1: fallas.append(f"R1 una sola pregunta: tiene {m.count('¿')}.")
if m.strip().startswith("¿"): fallas.append("R2 empieza con pregunta: primero se contesta lo que el cliente preguntó.")
for p in ["lectura gratis", "te doy una lectura"]:
    if p in m and st.get("precio_dado") == "1": fallas.append(f"R3 '{p}' después de dar el precio provoca interrupción.")
for p in ["tres bancos", "cuántos bancos", "seis bancos", "6 bancos", "30.000", "30 mil colombianos", "30.000 colombianos"]:
    if p in m: fallas.append(f"R4 no se afirma '{p}' (no consta).")
if re.search(r"no lo tengo|no te lo puedo afirmar|no lo s[eé]\b|no tengo ese dato|no te lo voy a inventar|no te lo invento|no tengo el dato|no te lo afirmo|no te lo puedo asegurar", m):
    if int(st.get("no_lo_tengo", 0)) >= 1: fallas.append("R5 'no lo tengo' ya se usó una vez en esta ronda: dar un hecho verificable o un plazo, no repetirlo.")
    else: st["no_lo_tengo"] = int(st.get("no_lo_tengo", 0)) + 1
if re.search(r"\b495\b|\b450\b", m) and not (st.get("pais") == "1" and (st.get("motivo") == "1" or st.get("cliente_eligio_cifra") == "1")):
    fallas.append("R6 cifra sin conocer país y motivo: primero el puente con la pregunta que falte.")
if st.get("producto") == "VC" and re.search(r"score|deuda|cuota al mes|cr[eé]dito score", m):
    fallas.append("R7 en Vivecasa se es asesor inmobiliario: no se pregunta score, deudas ni cuota de crédito.")
if st.get("objecion_confianza") == "1" and re.search(r"zona|cuartos|nuevo o usado|visto|arrancamos de cero|jueves|s[aá]bado", m):
    fallas.append("R8 hay una objeción de confianza abierta: se cierra con una prueba verificable antes de seguir o agendar.")
if re.search(r"jueves|s[aá]bado", m) and not re.search(r"prefieres|te queda mejor|cu[aá]l", m) is None or re.search(r"jueves.{0,40}s[aá]bado|s[aá]bado.{0,40}jueves", m):
    req = ["motivo", "dolor", "dolor2", "estatus", "propiedad", "decisor", "plazo", "presupuesto", "decisor_asiste", "ingreso", "deudas", "destino5"]  # R19: presupuesto = cifra concreta; decisor_asiste = confirmado que quien decide estará en la llamada
    if st.get("producto") == "SV": req += ["cuota", "score", "inmueble"]
    falta = [c for c in req if c not in casillas]
    if falta: fallas.append("R9 no se propone la cita todavía: faltan " + ", ".join(falta) + ". (inmueble = ciudad, tipo y rango de precio; estatus = ciudadano/residente/otro, no basta el país; propiedad = si ya tiene algo en Colombia)")
if st.get("producto") == "VC" and re.search(r"rionegro|la estrella", m) and st.get("zona_flexible") != "1":
    fallas.append("R20 en VC no se ofrecen Rionegro/La Estrella sin antes preguntar el criterio de zona ('¿es el lugar en sí o lo que hay alrededor?') y confirmar con --set zona_flexible=1: ofrecer zonas lejanas a quien pidió una zona concreta interrumpe la ronda (B5).")
if st.get("producto") == "SV" and re.search(r"\b495\b|\b505\b", m) and (int(st.get("n","0")) < 5 or not {"estatus","inmueble","dolor"} <= set(casillas)):
    fallas.append("R21 en SV no se da el precio completo hasta tener estatus, ciudad/rango del inmueble y dolor confirmado (y mensaje 6 o más). Ante 'lo hacen gratis' o 'por qué pagarles': responder con una pregunta de perfilación, sin cifra (B6: interrupción).")
if re.search(r"cu[aá]nto (te entra|tienes ahorrado|ganas|ahorraste)|tu ingreso|ingreso mensual", m) and "dolor2" not in casillas:
    fallas.append("R22 v4: no se pregunta ingreso/ahorro hasta tener el dolor de segundo nivel (marcar casilla dolor2 cuando el cliente haya dicho qué pasa o qué significa para él si no lo logra).")
pri = (st.get("ultimo") or "")
if pri and m[:25] == pri: fallas.append("R10 empieza igual que el mensaje anterior.")
if len(msg) > 460: avisos.append(f"R11 largo ({len(msg)} caracteres): recortar a lo esencial.")
stop = set("que para pero como esto esta este eso porque donde cuando sobre entre desde hasta tengo tiene tienes quiero solo puedo puede ellos ella aqui allá usted ustedes todo nada mucho algo algun alguna ya muy mas más cuánto cuanto".split())
pal = lambda t: {w for w in re.findall(r"[a-záéíóúñ]{5,}", t.lower()) if w not in stop}
if cli and not (pal(cli) & pal(msg)): avisos.append("R12 no usa ninguna palabra del cliente: personalizar con algo que él dijo.")
if st.get("producto") == "VC" and "motivador" not in casillas and re.search(r"millones|arrancan|proyectos? en|desde \d+|precio", m):
    fallas.append("R15 en VC no se nombran proyectos ni precios de inmuebles hasta profundizar el motivador (para quién y por qué): el simulador interrumpe la ronda.")
if int(st.get("n", "0")) == 0 and not (re.search(r"\d+ minutos|\d+ min", m) and re.search(r"me dices|dime que no", m) and re.search(r"videollamada", m) and re.search(r"gratis", m)):
    fallas.append("R16 contrato completo en el mensaje 1 (como en MODELO-83): N minutos + preguntas + opinión honesta gratis + si tiene camino te propongo una videollamada de 20 + si no, me dices que no y listo.")
if re.search(r"no hay af[aá]n|en alg[uú]n momento|no s[eé] cu[aá]ndo", (cli or "").lower()) and not re.search(r"qu[eé] (har[ií]a|pasa|ser[ií]a)|qu[eé] te (har[ií]a|hace|mueve)|qu[eé] tendr[ií]a que pasar", m):
    avisos.append("R17 el cliente dijo 'no hay afán': pregunta qué ancla o haría urgente el plazo antes de aceptarlo.")
n = int(st.get("n", "0")) + 1
if re.search(r"qu[eé] pasa si|lo m[aá]s duro|qu[eé] te preocupa|qu[eé] te cuesta|si no se logra|qu[eé] significa|c[oó]mo te afecta|si sigue as[ií]", m):
    st["pain_n"] = str(n)
if n - int(st.get("pain_n", "0")) >= 4 and n >= 4: avisos.append("R13 llevas 4 mensajes sin pregunta de dolor (qué pasa si no se logra / lo más duro): PAIN vale 8 puntos.")
if st.get("precio_dado") == "1" and "dolor" not in casillas and not re.search(r"qu[eé] pasa si|lo m[aá]s duro|qu[eé] te preocupa", m): avisos.append("R14 ya se dio el precio y falta el dolor: abre el dolor en este mensaje.")
st["n"] = str(n)
st["ultimo"] = m[:25]
json.dump(st, open(path, "w", encoding="utf-8"), ensure_ascii=False)
print("FALLA" if fallas else ("AVISO" if avisos else "OK"))
for x in fallas + avisos: print(" -", x)
