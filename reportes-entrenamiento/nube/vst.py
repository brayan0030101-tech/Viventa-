#!/usr/bin/env python3
"""Control remoto del Viventa Sales Trainer con un navegador sin pantalla (Playwright).

Uso (siempre en este orden):
  python3 vst.py serve &          # abre el navegador, inicia sesión y queda escuchando en 127.0.0.1:8765
  python3 vst.py start --producto VC --nivel Avanzado --canal chat
  python3 vst.py send "Hola, soy Maricela de Viventa..."   # imprime la respuesta del cliente
  python3 vst.py eval             # pide la evaluación e imprime el informe completo (nota /100)
  python3 vst.py text             # texto visible de la página (para revisar)
  python3 vst.py shot /tmp/x.png  # captura de pantalla
  python3 vst.py stop             # cierra el navegador

Credenciales: variables de entorno VST_EMAIL y VST_PASSWORD (las dos juntas).
Solo si falta alguna de esas dos, usa la pareja VIVEHOME_USER y VIVEHOME_PASSWORD. Nunca se imprimen ni se guardan en el repo.
La sesión del portal se guarda en ~/.vst-state.json (fuera del repo) para no iniciar sesión cada vez.
"""
import argparse
import json
import os
import sys
import time
import urllib.request

BASE = os.environ.get("VST_URL", "https://vst-app-production.up.railway.app")
PORT = int(os.environ.get("VST_PORT", "8765"))
STATE = os.path.expanduser("~/.vst-state.json")
INPUT_SEL = 'textarea[placeholder^="Escribe"], input[placeholder^="Escribe"]'
PRODUCTOS = {"VC": "Vivecasa (VC)", "SV": "Servicio Viventa (SV)"}
CANALES = {"chat": "Chat (WhatsApp)", "llamada": "Llamada"}


# ----------------------------------------------------------------------------- servidor
def serve():
    from http.server import BaseHTTPRequestHandler, HTTPServer
    from playwright.sync_api import sync_playwright

    # Se usa la pareja completa: VST_* si existen las dos; si no, VIVEHOME_*. Nunca se mezclan.
    if os.environ.get("VST_EMAIL") and os.environ.get("VST_PASSWORD"):
        email, password, origen = os.environ["VST_EMAIL"], os.environ["VST_PASSWORD"], "VST_EMAIL/VST_PASSWORD"
    elif os.environ.get("VTS_EMAIL") and os.environ.get("VTS_PASSWORD"):
        # Alias: el entorno real las llama VTS_* (letras invertidas).
        email, password, origen = os.environ["VTS_EMAIL"], os.environ["VTS_PASSWORD"], "VTS_EMAIL/VTS_PASSWORD"
    else:
        email = os.environ.get("VIVEHOME_USER")
        password = os.environ.get("VIVEHOME_PASSWORD")
        origen = "VIVEHOME_USER/VIVEHOME_PASSWORD"
    print("credenciales desde " + origen, flush=True)
    if not email or not password:
        sys.exit("Faltan VST_EMAIL / VST_PASSWORD (o VIVEHOME_USER / VIVEHOME_PASSWORD) en el entorno.")

    pw = sync_playwright().start()
    launch = {"headless": True, "args": ["--no-sandbox", "--disable-dev-shm-usage"]}
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        launch["proxy"] = {"server": proxy, "bypass": "localhost,127.0.0.1"}
    if os.environ.get("VST_CHROME"):
        launch["executable_path"] = os.environ["VST_CHROME"]
    browser = pw.chromium.launch(**launch)
    ctx_kw = {"viewport": {"width": 1280, "height": 900}, "locale": "es-CO"}
    if os.path.exists(STATE):
        ctx_kw["storage_state"] = STATE
    ctx = browser.new_context(**ctx_kw)
    page = ctx.new_page()
    page.set_default_timeout(30000)

    def body():
        try:
            return page.evaluate("document.body ? document.body.innerText : ''")
        except Exception:
            return ""

    def login_if_needed():
        page.goto(f"{BASE}/training/1", wait_until="domcontentloaded")
        page.wait_for_timeout(4000)
        if "/login" not in page.url:
            return "sesion-vigente"
        page.get_by_placeholder("tu@email.com").fill(email)
        page.locator('input[type="password"]').fill(password)
        page.get_by_role("button", name="Ingresar").click()
        for _ in range(30):
            page.wait_for_timeout(1000)
            if "/login" not in page.url:
                ctx.storage_state(path=STATE)
                os.chmod(STATE, 0o600)
                return "sesion-iniciada"
        raise RuntimeError("No pude iniciar sesión: la página sigue en /login. Texto: " + body()[-400:])

    def click_text(texto, timeout=20):
        fin = time.time() + timeout
        while time.time() < fin:
            ok = page.evaluate(
                """(t) => { const b=[...document.querySelectorAll('button')].find(x=>x.innerText.includes(t));
                           if (b) { b.click(); return true } return false }""",
                texto,
            )
            if ok:
                return True
            page.wait_for_timeout(700)
        raise RuntimeError(f"No encontré el botón '{texto}'. Final de la página: " + body()[-600:])

    def esperar_estable(desde_fn, max_s=150, quieto_s=6, minimo=1):
        """Espera a que el texto nuevo deje de cambiar. desde_fn(texto_completo) -> texto nuevo."""
        fin = time.time() + max_s
        previo, quieto = None, 0.0
        while time.time() < fin:
            page.wait_for_timeout(2000)
            nuevo = desde_fn(body()).strip()
            escribiendo = "escribiendo" in nuevo[-60:].lower()
            if len(nuevo) >= minimo and nuevo == previo and not escribiendo:
                quieto += 2
                if quieto >= quieto_s:
                    return nuevo
            else:
                quieto = 0
            previo = nuevo
        return (previo or "") + "\n[AVISO: se agotó la espera; revisa con 'text']"

    def start(producto="VC", nivel="Avanzado", canal="chat"):
        estado = login_if_needed()
        page.goto(f"{BASE}/training/1", wait_until="domcontentloaded")
        page.wait_for_timeout(8000)
        click_text(nivel)
        click_text(PRODUCTOS.get(producto, producto))
        page.wait_for_timeout(600)
        click_text(CANALES.get(canal, canal))
        for _ in range(45):
            page.wait_for_timeout(1000)
            if page.locator(INPUT_SEL).count() > 0:
                break
        else:
            raise RuntimeError("No apareció la caja de mensaje. Final de la página: " + body()[-800:])
        page.wait_for_timeout(3000)
        return f"[{estado}] Práctica abierta: {nivel} · {PRODUCTOS.get(producto, producto)} · {CANALES.get(canal, canal)}\n--- Final de la página ---\n" + body()[-1200:]

    def send(texto):
        antes = body()
        caja = page.locator(INPUT_SEL).first
        caja.click()
        caja.fill(texto)
        page.wait_for_timeout(300)
        caja.press("Enter")
        cola = texto.strip()[-40:]

        def despues(t):
            i = t.rfind(cola)
            if i >= 0:
                return t[i + len(cola):]
            return t[len(antes):] if len(t) > len(antes) else ""

        page.wait_for_timeout(8000)
        return esperar_estable(despues)

    def evaluar():
        click_text("Pedir Evaluación")
        fin = time.time() + 240
        while time.time() < fin and "/100" not in body():
            page.wait_for_timeout(3000)
        def todo(t):
            return t

        texto = esperar_estable(todo, max_s=180, quieto_s=10)
        return texto

    acciones = {
        "start": lambda d: start(d.get("producto", "VC"), d.get("nivel", "Avanzado"), d.get("canal", "chat")),
        "send": lambda d: send(d["text"]),
        "eval": lambda d: evaluar(),
        "text": lambda d: body(),
        "url": lambda d: page.url,
        "shot": lambda d: (page.screenshot(path=d.get("path", "/tmp/vst.png"), full_page=True), d.get("path", "/tmp/vst.png"))[1],
        "login": lambda d: login_if_needed(),
    }

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_POST(self):
            n = int(self.headers.get("Content-Length", 0))
            datos = json.loads(self.rfile.read(n) or b"{}")
            cmd = self.path.strip("/")
            if cmd == "stop":
                self._ok("cerrando")
                raise KeyboardInterrupt
            try:
                salida = acciones[cmd](datos)
                self._ok(salida)
            except Exception as e:  # noqa: BLE001
                self._ok(f"ERROR: {type(e).__name__}: {e}", 500)

        def _ok(self, texto, code=200):
            b = str(texto).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

    srv = HTTPServer(("127.0.0.1", PORT), H)
    print(f"vst: escuchando en 127.0.0.1:{PORT}", flush=True)
    try:
        print("vst:", login_if_needed(), flush=True)
    except Exception as e:  # noqa: BLE001
        print(f"vst: ERROR al iniciar sesión: {e}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        try:
            ctx.storage_state(path=STATE)
        except Exception:
            pass
        browser.close()
        pw.stop()


# ----------------------------------------------------------------------------- cliente
def llamar(cmd, datos=None, timeout=600):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}/{cmd}",
        data=json.dumps(datos or {}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return e.read().decode("utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("serve")
    s = sub.add_parser("start")
    s.add_argument("--producto", default="VC", help="VC (Vivecasa) o SV (Servicio Viventa)")
    s.add_argument("--nivel", default="Avanzado")
    s.add_argument("--canal", default="chat", help="chat o llamada")
    m = sub.add_parser("send")
    m.add_argument("texto")
    sub.add_parser("eval")
    sub.add_parser("text")
    sub.add_parser("url")
    sub.add_parser("login")
    sh = sub.add_parser("shot")
    sh.add_argument("path", nargs="?", default="/tmp/vst.png")
    sub.add_parser("stop")
    a = ap.parse_args()

    if a.cmd == "serve":
        serve()
        return
    datos = {}
    if a.cmd == "start":
        datos = {"producto": a.producto, "nivel": a.nivel, "canal": a.canal}
    elif a.cmd == "send":
        datos = {"text": a.texto}
    elif a.cmd == "shot":
        datos = {"path": a.path}
    try:
        print(llamar(a.cmd, datos))
    except Exception as e:  # noqa: BLE001
        if a.cmd == "stop":
            print("cerrado")
        else:
            sys.exit(f"No hay servidor vst escuchando ({e}). Arráncalo con: python3 vst.py serve &")


if __name__ == "__main__":
    main()
