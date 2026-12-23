# CONTINUAR — Sesión 6: validar en campo lo nuevo y decidir lo pendiente

> Plan de la sesión en curso. Empezar por el bloque 1 sin pedir contexto.
> El sistema está VIVO en el local (Railway despliega `main`, ~2-3 min).
> Flujo por cambio: implementar → `python -m pytest tests/ -q` (backend/.venv)
> → `npm run build` → navegador real → commit en español → PR a main →
> merge → realinear la rama de sesión con `origin/main`.

## Sesión 9 — Confirmar sin completar y alza de S/ 1 (23/12)

- Terminal: fuera la burbuja amarilla y «Así nomás»; queda «IR AHÍ ↓» con lo que
  falta. El botón dice «CONFIRMAR SIN COMPLETAR» (ámbar) si falta algo y pasa a la
  ventana, donde se elige el pago UNA sola vez.
- Precios: menú S/ 11 → 12 (13 con causa o huancaína), segundo solo S/ 10 → 11, en
  el menú de hoy y en los guardados (`services/alza_precios.py`, corre una vez).
  Pendiente: mirar en el local que los seis días y los precios quedaron así.

## Sesión 8 — Equipo con perfiles (29/10)

Hecho y publicado APAGADO (ver ROADMAP «Equipo con perfiles» y decisión 18).
Para encenderlo, el dueño: Admin → Equipo → crear SU cuenta admin con PIN,
después cajero(s) y mozo(s) → «Encender». Enlaces: terminal `/`, caja
`/caja` (solo cajero y admin), cocina `/cocina` (sin cambios).
Pendiente después de que lo usen: ver si el panel de admin pasa a PIN. El bloqueo
por pantalla apagada o sin uso quedó apagado el 23/12 (`bloqueo_pantalla`).

## Sesión 7 — pedidos del dueño (23/10)

Empezar aquí. Cinco cambios del POS en producción; uno por PR, probando en
navegador real (terminal 600×960 y caja) y en la comanda impresa.

1. **Platos extra para cuando se acaban los del día** (bistec, chuleta frita,
   trucha frita, pollo a la plancha, o repetir chancho al horno, lomo
   saltado…). No deben estar siempre en la lista del cliente porque
   confunden: en **Caja → 📋 Menú del día** una sección desplegable «Platos
   extra» con botones para activarlos/desactivarlos ese día (hoy existe
   `PATCH /api/menu/platos/{id}/hoy`). Falta: marcar en el catálogo qué platos
   son «extra» (columna nueva vía `_migrar()`), mostrarlos agrupados y, al
   activarlos, que entren como alternativa de «Segundo» en la plantilla del
   día. Vale para todos los días. **Respuesta del dueño (23/10)**: son las
   frituras que ya nombró —bistec frito, chuleta frita, trucha frita, pollo a
   la plancha— y, si hace falta, repetir chancho al horno o lomo saltado.
   Precio: el mismo del menú, sin recargo (confirmado por el dueño).
   **Ya funciona sin código (23/10, por API)**: en los 6 menús guardados el
   «Segundo» trae bistec frito (38), chuleta frita (11), trucha frita con
   papas (49), chancho al horno (17) y lomo saltado (34) como alternativas
   apagadas, sin recargo; la caja los prende en «📋 Menú del día» y el cliente
   solo ve los prendidos. Falta lo de la interfaz: agruparlos en una sección
   desplegable «Platos extra» para que no se mezclen con los del día, y crear
   «Pollo a la plancha» (no existe en el catálogo).
2. **Colores por grupo de plato** en toda la interfaz (terminal, caja,
   cocina): pollo amarillo, carne/res rojo, chancho, pescado, etc.; en
   entradas un color para sopas y otro para las demás. Campo `grupo_color`
   por plato (o deducido del nombre con override en Admin → Menú). Cuidar
   contraste y que el color no sea lo único que distingue (accesibilidad).
3. **Comanda «SIN ENTRADA»**: hoy sale un título grande que confunde cuando
   la mesa es mixta (3 personas: 2 con sopa, 1 sin entrada). Debe marcarse
   por persona/plato («sin entrada» junto a ese segundo) y conservar la
   secuencia. Ver `backend/app/services/orders.py` y `escpos.py`.
4. ~~**Reimprimir desde la pantalla de Tickets**~~ — HECHO (29/10): columna
   `ordenes.reimpresion` (la pone `/reprint` y el traslado de mesa con
   reimpresión); la cola no manda el pulso del cajón y la comanda y la
   precuenta dicen «** REIMPRESIÓN **». Admin → Órdenes ya reencola también
   en modo puente (antes solo en estación).

**También el 29/10 (pedidos del dueño):**

- **Fuera el «Que espere»** (reservado): `conEspera: false` en caja y
  terminal y `menuAPayload` manda `espera: []` (tampoco por voz). Revisión
  con datos del 20 al 28/10: ningún plato salió «(ESPERA)»; lo que sale entre
  paréntesis es «(EXTRA)» (12 pedidos) y «(JUNTO)» (1). El dueño decidió
  dejar esos dos como están.
- **Terminal con candado** (`components/BloqueoTerminal.tsx`, solo en `/`):
  al apagarse la pantalla o tras 60 s sin tocar pide el PIN del cajón
  (`POST /api/config/desbloquear`); el pedido a medio armar no se pierde.
  Sin `pin_gaveta` configurado no se bloquea. La terminal la usa solo el
  personal: si algún día la usan clientes, esto se tiene que apagar.
5. **Papel de anulación más pequeño** (voucher «ANULADO» en `escpos.py`
   ~385): menos renglones/alto, sin perder ticket, motivo y «DEVOLVER S/».

Hecho el 23/10 por API (no hace falta repetir): viernes con Papa a la
Huancaína (+S/ 1) en vez de salpicón, en el menú de hoy y en «Viernes».

## Dónde quedó todo (sesión 5, cerrada 2026-10-07)

Entregado y en producción (PR #102 a #119):

- **Voz**: intérprete rápido por reglas (`voz_rapida.py`) antes de la IA;
  diminutivos en todo; "falta elegir / ahorita te digo" deja el tiempo
  pendiente; mesa sin letra se autoasigna (14 → 14A, 14B…); "para la 7"
  es mesa; reparte segundos y empaques; desglose vs adicional ("cuatro
  menús, uno para llevar" = 4); entiende presa y huevo. Lo seguro va
  directo a la ventana de cancelación; lo dudoso pasa por "¿Eso pediste?".
- **Comanda**: sin nombre del local ni "Gracias", ORDEN izq / MESA der,
  "SEPARADO" por defecto ("TODO JUNTO" solo si todo es para llevar),
  recuadro chico "FALTA ELEGIR" con plural, refresco oculto, letras
  separadas (ESC SP 2), PAGADO / NO PAGO. Producción a 48 columnas.
- **Pago al pedir**: botones "OK y pagó" / "OK y no pagó" (y "Así nomás:
  Pagó / No pagó" cuando falta elegir). Con "pagó" sale la **precuenta**
  (Font B, dos columnas: entrada | segundo | monto por menú; ~8 renglones).
- **Plato**: presa de pollo (platos con "pollo" en el nombre), "2 huevos
  fritos en vez de la carne" (a la inglesa / bien frito), opciones Sin
  puré / lentejas / ensalada / frejoles / papas / ají / cebolla, Poco o
  Sin arroz, Jugoso / Sin jugo. El "⏳ Que espere" se movió dentro de la
  hoja del plato (antes se tocaba por error).
- **Stock del día**: Caja → "📋 Menú del día" → "¿Cuántos hay hoy?"; la
  terminal muestra "Quedan N" (solo aviso, nunca bloquea). Lo de la última
  vez queda de sugerencia ("ayer: 25" → "Usar 25" / "Usar en todos").
- **Cajón de dinero** (CBX en el puerto DK, pin 2, probado OK por el dueño):
  se abre con "OK y pagó" y con "💵 Abrir cajón" en la cabecera de Caja.
  Config en Admin → Configuración (pin 2 / pin 5 / no). El pulso suelto
  viaja como trabajo "prueba" (numero "CAJON") para no exigir actualizar
  la app Android ni el puente.

## Sesión 6 (propuesta)

1. **Validar en campo lo nuevo** (preguntar al dueño, mirar datos):
   - la precuenta en papel (¿se lee bien la letra chica a dos columnas?);
   - el stock sugerido al abrir el día siguiente a poner cantidades;
   - que el cajón abra con cada "OK y pagó" y no con "no pagó".
2. **Cuadre de caja** — HECHO (sesión 6): la terminal ya no tiene un solo
   "OK y pagó": son "💵 Pagó efectivo" / "📱 Pagó Yape" / "💵📱 Pagó mixto"
   (y en "Así nomás": Efectivo / Yape / Mixto / No pagó). El método sale en
   la precuenta ("YAPE - TOTAL PAGADO S/ …") y queda en la orden; con Yape
   el cajón no se abre. El mixto NO pide montos en la terminal: en Caja,
   botón "💵📱 Mixto · falta el Yape" → "¿Cuánto fue por Yape?" (columna
   `ordenes.pago_yape`); sin desglosar cuenta como efectivo y la caja avisa.
   Pendiente: revisar anulados que ya estaban pagados (05/10 #54 S/ 20;
   06/10 #1 S/ 11 y #38 S/ 33).
2b. **"Plato reservado" en la comanda** — RESUELTO con datos (sesión 6):
   no era "espera" (ninguna orden del 03 al 06/10 tiene `espera`). Era la
   orden #55 del 06/10 (táctil): estofado mesa + estofado llevar, ambos sin
   entrada. La persona de mesa quedó "por tiempos" (el default) y la de
   llevar "junto"; al mezclarse, la comanda imprimía "Estofado (SEPARADO)",
   que se lee como plato separado/reservado. Ahora una persona con un solo
   plato de cocina siempre va "junto" (backend al crear la orden y botón
   de entrega bloqueado en la terminal). De paso quedaron blindados la voz
   (no marca "sale después" si no se dijo) y el "Que espere" (al fondo de
   la hoja, visible como "⏳ SALE DESPUÉS").
2c. **Sesión 6 (08/10)**: (a) ticket #14: "Camote Rebosado (SEPARADO)" se
   leía como reservado → la comanda ya no marca "(SEPARADO)" por plato; en
   entregas mezcladas solo marca la excepción ("(JUNTO)" en mesa, "(POR
   TIEMPOS)" en llevar). (b) Nombres largos: campo **nombre corto** por
   plato (Admin → Menú, debajo del nombre y en la hoja ⋯), snapshot en
   `orden_items.nombre_corto`; sale en la terminal, comanda, precuenta y
   tickets de cambios. Las marcas ([TAPER], la persona) ya no se recortan.
   **Pendiente con el dueño**: llenar los nombres cortos de los platos
   largos (Estofado…, Bistec Frito…, Arroz a la Jardinera…).
2d. **Sesión 6 (10/10)**: número de ticket a la vista mientras se arma el
   pedido ("Ticket #015", vista previa de `GET /api/orders/siguiente-numero`);
   **anular desde la terminal** (pantalla final y "Modificar un pedido"):
   motivo "Se arrepintió" / "Es duplicado" (`ordenes.motivo_anulacion`),
   mini voucher "ANULADO" con "DEVOLVER S/ …" si ya pagó; **PIN del cajón**
   en Caja (`pin_gaveta` en Configuración, nunca en el código; la config
   pública solo dice `gaveta_con_pin`). El PIN lo dio el dueño en el chat.
3. **Diferidos de sesiones anteriores** (no arrancar sin el dueño):
   validar tandas con `tanda_logs` y el orquestador IA; migrar botones
   viejos a la clase base `.boton`.

## Datos operativos

- Producción: `https://restaurante-pos-production-dc39.up.railway.app`
  (headers `X-Pin-Local` y `X-Admin-Token` de `POST /api/admin/login`).
  El PIN y la contraseña los da el dueño en el chat: NUNCA escribirlos en
  archivos, commits ni PRs. Se compartieron en chat: sugerir rotar
  `ADMIN_PASSWORD` en Railway.
- Impresión: modo `puente`, app Android de la tablet (`android-impresora/`),
  `impresora_columnas` = 48, `gaveta` = pin2.
- Rama de trabajo: `claude/hopeful-keller-jbjz46` (alineada a
  `origin/main`); PR por bloque y merge al toque.
- Playwright: Chromium en `/opt/pw-browsers/chromium`; desde Node importar
  `/opt/node22/lib/node_modules/playwright/index.mjs`. Server de prueba
  con `DATABASE_PATH` en el scratchpad + `seed.py`, puerto 8011. Para
  matarlo: `ps -eo pid,args | grep "[u]vicorn ... --port 8011" | awk
  '{print $1}' | xargs -r kill` (`pkill -f` mata la propia shell).

## Estudio de rentabilidad: pendientes (cierre del 22/10)

Estado: ensayo `estudio/reporte/` al día en `main` (PR #163 a #167): evidencia
publicada frente a los hallazgos, autoservicio criollo (`motor/autoservicio.py`),
inversor con la gente que pide su cocina y anexo B «Quién hace qué». El PDF se
arma con `python reporte/ensayo.py` desde `estudio/`.

1. **Credenciales del servicio**: guardar `ESTUDIO_URL` y `ESTUDIO_TOKEN` como
   secretos del entorno (no en el chat). Sin ellos el ensayo sale sin Candela.
   En esta sesión se reconstruyeron las entradas de Candela desde el
   `datos.json` anterior y se verificó que daban los mismos números (0
   diferencias); eso no se sube al repositorio.
2. **Seguridad**: rotar la contraseña de Postgres, `ADMIN_PASSWORD` y el PIN,
   que se compartieron en el chat.
3. **Preguntas al dueño de Candela**: horas reales a la semana (el estudio
   supone 40); si las dos personas de cocina son mujeres (el ensayo dice
   «cocineras»); nombre exacto o distrito de «Missing Plus» (no se encontró).
4. **Elegir lo siguiente**: Capítulo 2 (ciudades: gas por departamento, factor
   de altura, sueldos, alquileres, competencia como tope de precio) u otros
   formatos (chicharronería, pollería, cevichería, carrito sanguchero).
5. **Medir en campo** para reemplazar supuestos: 2–3 mañanas cronometradas en la
   cocina de Candela; una semana probando trabajar por bloques; sondeo de
   pizarras (precio y comensales); para el autoservicio, flujo de gente en la
   ubicación, segundos por cobro con Yape y menús por hora de una línea de
   baño maría.
6. **Mejoras del modelo**: la planilla automática del modelo (inversor, día y
   noche, ejecutivo, exitoso) se queda corta frente a la simulación de cocina;
   evaluar usar la gente simulada en todos los análisis. Contrastar insumos
   (40–57 % de la venta) con la Encuesta Económica Anual del INEI. Arrastre de
   pérdidas en el MYPE y valor residual en el flujo (README del estudio).
