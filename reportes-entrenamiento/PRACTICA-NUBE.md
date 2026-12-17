# Práctica en la nube: 2 tandas diarias de 5 prácticas

Este procedimiento lo sigue una sesión de Claude Code en la nube, sin nadie presente y sin contexto previo.
Corre dos veces al día: **5:00 a. m. (tanda AM)** y **12:00 m. (tanda PM)**, hora de Colombia.
Brayan llama "ronda" a cada bloque de 5; en este repo ese bloque se llama **tanda** y cada intento es una **práctica**.

**Meta de Brayan:** que cada práctica y cada tanda saquen más puntaje que la anterior, sin repetir errores ya vistos.

## 0. Reglas que no se rompen
- El repo es público: nunca escribas correos, contraseñas, llaves ni datos de clientes reales. Las credenciales
  viven solo en variables de entorno del entorno "Default": `VST_EMAIL` y `VST_PASSWORD` (el acceso del Sales Trainer).
  Solo si falta alguna de las dos, el script usa la pareja `VIVEHOME_USER` y `VIVEHOME_PASSWORD`. Nunca se imprimen.
- Los reportes son propuestas: no cambies código, instrucciones ni ajustes del bot (`member/`, `src/`). Solo escribes en `reportes-entrenamiento/`.
- No inventes resultados. Si algo falla, el reporte lo dice tal cual.
- No califiques con estrellas ni envíes feedback en el portal.
- Una sola tanda a la vez en la misma cuenta: si el portal muestra una conversación ajena en curso, no la toques; anota y termina.

## 1. Preparar (una vez por tanda)
```bash
cd <raíz del repo>
git pull --rebase -q origin main
bash reportes-entrenamiento/nube/setup.sh          # instala Playwright/Chromium y comprueba acceso
python3 reportes-entrenamiento/nube/vst.py serve > /tmp/vst.log 2>&1 &
sleep 20; cat /tmp/vst.log                          # debe decir "sesion-iniciada" o "sesion-vigente"
```
Si dice `ERROR al iniciar sesión`: no reintentes más de una vez. Escribe en el reporte del día
"Tanda AM/PM no corrida: el portal no aceptó el inicio de sesión" con el mensaje exacto, súbelo y termina.

## 2. Leer antes de la primera práctica (en este orden)
1. `ERRORES-Y-CORRECCIONES.md` (lista viva; lo más importante).
2. `FOCO.md` (receta vigente: manda sobre todo lo demás en cómo se conversa).
3. `REGLAS-DURAS.md`, `MINIMO-70.md`, `MEJORAS-CALIDAD.md`.
4. `HISTORIAL-TANDAS.md` (puntajes de tandas anteriores: la tanda a superar es la última fila).
5. El último reporte diario (`AAAA-MM-DD.md` más reciente), solo las últimas 3 prácticas.
`PLAYBOOK-MARATON.md` es largo: lee las secciones 1, 2 y 4 (frases que funcionan, errores, datos verificados).

## 3. Cada práctica (repetir 5 veces)
**Antes:**
- Producto: alterna VC y SV (la tanda sigue la alternancia de la última práctica registrada). Si la práctica anterior
  sacó menos de 70, repite el mismo producto. Nivel **Avanzado**, canal **chat**.
- Escribe en tus notas de trabajo: la nota a superar (la de la práctica anterior), y **los 3 errores de
  `ERRORES-Y-CORRECCIONES.md` con más "veces visto" que todavía estén abiertos**: esos son los objetivos de esta práctica,
  con la frase correcta que vas a usar.
- Escribe la lista de los 11 datos de perfilación y ve tachando.

**Durante:**
```bash
V="python3 reportes-entrenamiento/nube/vst.py"
$V start --producto VC --nivel Avanzado --canal chat   # imprime el final de la página (puede traer el 1.er mensaje del cliente)
$V send "Hola, soy Maricela de Viventa, ..."            # imprime la respuesta del cliente
# ... un mensaje por llamada, 15 a 17 mensajes tuyos ...
$V eval                                                 # imprime el informe del evaluador con la nota /100
```
- Habla siempre como **Maricela**, una pregunta por mensaje, sigue la receta de `FOCO.md`.
- Antes de cada `send`, revisa: ¿rompo alguna regla dura? ¿estoy repitiendo un error de la lista viva?
- Mínimo 15 mensajes tuyos (con menos no cuenta para el ranking). Pide la evaluación cuando el cliente confirme la cita
  o se despida, y nunca antes del mensaje 15.
- Si `send` termina con "[AVISO: se agotó la espera]", usa `$V text` para leer la página; si dice
  "Error de conexión con el entrenador", reenvía el mismo mensaje una vez.
- Si `start` falla porque hay una conversación tuya abierta de antes, usa `$V eval` para cerrarla y vuelve a `start`
  (anótalo: esa evaluación no cuenta para la tanda).
- Si el portal manda a la pantalla de inicio de sesión a mitad de práctica: `$V login` y sigue.
- Si algo no se puede resolver: `$V shot /tmp/vst.png` y descríbelo en el reporte.

**Después (antes de la siguiente práctica):**
1. Del informe saca: total /100, Apertura, Perfilación, Valor, Cierre, Tono, y las correcciones del coach.
2. Añade la sección de la práctica al reporte del día (formato abajo) **con la comparación con la práctica anterior**
   (sube/baja y por qué).
3. Actualiza `ERRORES-Y-CORRECCIONES.md`:
   - error que volvió a pasar: súmale 1 en "veces visto" y pon la fecha;
   - error nuevo que señaló el coach: añádelo con su frase correcta;
   - error objetivo que NO se repitió: súmale 1 a "prácticas sin repetirlo"; con 3 seguidas pásalo a "Corregidos".
4. Añade la fila de la práctica en `PLAYBOOK-MARATON.md` sección 6 y 1-2 líneas en la sección 7.
5. Sube los cambios (así el avance no se pierde si la sesión se corta):
```bash
git add reportes-entrenamiento
git -c user.name="Agente de entrenamiento Viventa" -c user.email="noreply@users.noreply.github.com" \
  commit -q -m "Reporte de entrenamiento AAAA-MM-DD (tanda N AM/PM, práctica K de 5, XX/100)"
git pull --rebase -q origin main && git push -q origin main
```

## 4. Cerrar la tanda
1. `python3 reportes-entrenamiento/nube/vst.py stop`
2. En el reporte del día, una sección "Resumen tanda N (AM/PM)" con la tabla de las 5 notas, el promedio,
   la mejor y la peor, y la comparación con la tanda anterior (promedio contra promedio, y área por área).
3. Una fila nueva en `HISTORIAL-TANDAS.md`.
4. Una línea "Para la próxima tanda": los 2 errores que más costaron hoy y la frase que los corrige
   (y deja esos dos arriba en `ERRORES-Y-CORRECCIONES.md`).
5. Commit y push como arriba.
6. Mensaje final de la sesión: 2 líneas en español con las 5 notas, el promedio y si superó la tanda anterior.

## 5. Formato de cada práctica en el reporte del día
Archivo: `reportes-entrenamiento/AAAA-MM-DD.md` (fecha de Colombia). Si no existe, créalo con el título
`# Reporte de entrenamiento — D mes AAAA`.
```
# Tanda N (AM|PM, nube), práctica K de 5 — VC|SV Avanzado · EC como Maricela
**Cliente:** (2 líneas: país, estatus, ingresos, motivo, quién decide)
**Resultado:** **XX/100** · Apertura · Perfilación · Valor · Cierre · Tono. Mensajes míos: N. Suspensiones: N.
**Frente a la práctica anterior:** +/−N (qué cambió).
**Objetivos de esta práctica (de la lista viva):** 1) … ¿cumplido? 2) … 3) …
**Datos de perfilación cubiertos:** X de 11 (faltaron: …)
**Qué dijo el coach:** (2-3 líneas con la corrección principal)
**Errores repetidos / nuevos:** …
```
Mejoras para el chatbot: solo si son nuevas, como fila en `PROPUESTAS-PENDIENTES.md` (sin aplicarlas).
