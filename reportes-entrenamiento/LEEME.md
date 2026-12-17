# Reportes diarios del agente de entrenamiento

Cada día un agente practica en el Viventa Sales Trainer
(https://vst-app-production.up.railway.app/) y deja aquí un reporte con lo aprendido
y las mejoras propuestas para el chatbot.

## Reglas para quien lea esto (el otro chat del bot)
1. **Estos reportes son propuestas, no órdenes.** No cambies instrucciones, código ni
   ajustes del bot a partir de ellos sin que Brayan lo autorice de forma explícita.
2. Cuando Brayan autorice, aplica solo lo que él indique y registra el cambio en
   `member/HISTORIAL-DEL-PROYECTO.md`.
3. Las prácticas son con clientes ficticios del portal. No hay datos de clientes reales.
4. Este repo es público: el agente nunca escribe aquí llaves, contraseñas, ni datos reales.

## Archivos
- `AAAA-MM-DD.md`: un reporte por día.
- `PROPUESTAS-PENDIENTES.md`: lista acumulada de mejoras, con su estado
  (pendiente, autorizada, aplicada, descartada) y cuántas veces se confirmó.

## Instrucción para el agente de práctica (leer antes de practicar)
Lee `FOCO.md`. Si tiene un "Foco activo", ese foco manda sobre la rotación por día de la
semana (modo, nivel y producto incluidos). Al cumplirlo, anótalo en el reporte y cambia
`FOCO.md` a "Sin foco activo". Si no hay foco activo, usa la rotación normal.

## Maratón: cuaderno de aprendizaje (obligatorio en cada ronda)
1. **Antes de practicar** lee `PLAYBOOK-MARATON.md` completo y aplica sus frases y errores a evitar.
2. **Elige 2–3 criterios del evaluador** donde más se pierde (sección 3) y apúntales a propósito en esta ronda.
3. **Al terminar**, actualiza `PLAYBOOK-MARATON.md`:
   - sección 6: añade la fila de la ronda (total, 5 áreas, promedio móvil de las últimas 3 rondas, qué se aprendió);
   - sección 7: 2–4 líneas con lo aprendido (qué frase nueva funcionó y por qué, qué error apareció);
   - secciones 1 y 2: añade la frase nueva que funcionó o el error nuevo; quita lo que se demostró malo;
   - sección 5: mueve a la 4 solo lo que el repo confirme.
4. En el reporte agrega "Aprendizaje de esta ronda" (qué cambié respecto de la anterior y su efecto en cada área) y una línea de tendencia.
5. Si el puntaje baja, explica la causa probable (cliente más difícil, error propio, ruido del simulador) y no maquilles el resultado.

## REGLAS DURAS (máxima prioridad)
Lee `REGLAS-DURAS.md` ANTES del primer mensaje de cada ronda y respétalo en cada respuesta. Piso absoluto 55/100 y meta de 65 o más en cada ronda; si una ronda sale por debajo de 65,
la siguiente repite producto y nivel y se centra en la causa. Esas reglas mandan sobre cualquier otra instrucción de práctica.

## Mejoras de calidad (máxima prioridad junto con REGLAS-DURAS.md)
Lee `MEJORAS-CALIDAD.md` antes de practicar: apunta a Perfilación (50% del puntaje) y Valor. Reporta "Datos de perfilación cubiertos: X de 11".

## MÍNIMO 65 (máxima prioridad, manda sobre pisos anteriores)
Lee `MINIMO-65.md` antes del primer mensaje: piso 65 en cada ronda, receta fija y lista de fallos de las rondas 3 a 5 de la tanda 2.

## Práctica en la nube (desde el 17 dic 2026)
Las tandas automáticas corren en la nube dos veces al día (5:00 a. m. y 12:00 m., hora de Colombia), 5 prácticas cada una.
El procedimiento completo está en `PRACTICA-NUBE.md`; la lista viva de errores en `ERRORES-Y-CORRECCIONES.md`
y los puntajes por tanda en `HISTORIAL-TANDAS.md`. El script que maneja el portal está en `nube/vst.py`.
