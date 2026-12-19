#!/usr/bin/env bash
# Prepara la máquina de la nube para hablar con el Viventa Sales Trainer.
# Uso: bash reportes-entrenamiento/nube/setup.sh
set -u
echo "== 1. Playwright (Python)"
python3 -c "import playwright" 2>/dev/null || python3 -m pip install --quiet --break-system-packages playwright 2>/dev/null || python3 -m pip install --quiet playwright

echo "== 2. Navegador Chromium"
if [ -n "${VST_CHROME:-}" ] && [ -x "$VST_CHROME" ]; then
  echo "usando VST_CHROME"
elif python3 - <<'PY' 2>/dev/null
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=["--no-sandbox"]); b.close()
print("chromium de playwright: OK")
PY
then :
else
  echo "instalando chromium de playwright..."
  env -u PLAYWRIGHT_DOWNLOAD_HOST -u PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD python3 -m playwright install --with-deps chromium \
    || env -u PLAYWRIGHT_DOWNLOAD_HOST -u PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD python3 -m playwright install chromium
  if ! python3 -c "from playwright.sync_api import sync_playwright as s; p=s().start(); p.chromium.launch(headless=True,args=['--no-sandbox']).close(); p.stop()" 2>/dev/null; then
    for c in /usr/bin/google-chrome /usr/bin/chromium /usr/bin/chromium-browser; do
      if [ -x "$c" ] && "$c" --version >/dev/null 2>&1; then echo "usa: export VST_CHROME=$c"; fi
    done
    echo "AVISO: no pude abrir Chromium. Revisa el error de arriba."
  fi
fi

echo "== 3. Credenciales (solo se comprueba que existan; no se muestran)"
if [ -n "${VST_EMAIL:-}" ] && [ -n "${VST_PASSWORD:-}" ]; then
  echo "credenciales: presentes (VST_EMAIL/VST_PASSWORD)"
elif [ -n "${VTS_EMAIL:-}" ] && [ -n "${VTS_PASSWORD:-}" ]; then
  echo "credenciales: presentes (VTS_EMAIL/VTS_PASSWORD, alias de VST_*)"
elif [ -n "${VIVEHOME_USER:-}" ] && [ -n "${VIVEHOME_PASSWORD:-}" ]; then
  echo "credenciales: presentes (VIVEHOME_USER/VIVEHOME_PASSWORD, respaldo; el portal ya las rechazó una vez)"
else
  echo "FALTAN credenciales: el entorno debe tener VST_EMAIL y VST_PASSWORD."
fi

echo "== 4. Acceso al portal"
code=$(curl -s -o /dev/null -w "%{http_code}" https://vst-app-production.up.railway.app/api/health)
echo "api/health -> $code (200 = el portal responde)"
