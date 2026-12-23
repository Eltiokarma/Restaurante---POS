# Roadmap y registro de decisiones

## Estado actual — Fase 1 (completa, pendiente de prueba en sala)

- [x] Flujo de cliente: inicio → menú por categorías → resumen → ventana de cancelación →
      ticket → número de orden.
- [x] Cola de cocina con estados y resaltado de urgencia (>10 min).
- [x] Admin: menú del día, catálogo, órdenes, log de cancelaciones, configuración.
- [x] Impresión en dos modos: terminal (PC con impresora) y estación (`/ticketera`, para
      terminales tablet, compatible con cualquier impresora con driver del sistema).
- [x] Tests de backend (pytest) + CI en GitHub Actions.
- [x] Modo producción de un solo comando (`scripts/iniciar.*`, todo en el puerto 8000).
- [x] Backup de la BD (`backend/backup.py`).
- [ ] **Prueba en sala** (bloqueada: requiere el hardware en el local).

### Qué medir en la prueba en sala

1. Pedidos completados en terminal vs. pedidos que terminaron pidiéndole a una persona.
2. Cancelaciones en la ventana de 30s (muchas = algo confunde en el flujo).
3. Tiempo promedio por pedido en terminal vs. cajero. Las órdenes guardan hora exacta y las
   cancelaciones también, así que 1 y 2 ya salen del admin; el tiempo por pedido de punta a
   punta es candidato a instrumentarse en Fase 2.

## Fase 2 — según resultados de la prueba en sala (por priorizar)

- [x] Métricas para el dueño: pestaña "Resumen" en admin con total vendido, tiempo promedio
      por pedido (instrumentado inicio→confirmación, campo `duracion_seg`), tasa de
      cancelación, ventas por plato, órdenes por hora y export CSV para Excel.
- [x] Resumen semanal/histórico: selector Hoy / Últimos 7 días / Últimos 30 días en el
      Resumen, con ventas por día y export CSV del período (`GET /api/stats/range`).
- [ ] Ajustes de UX táctil que surjan de observar clientes reales.
- [x] **Empezar limpio**: Admin → Configuración borra el movimiento de las pruebas
      (órdenes, cancelaciones, caja, kardex, logs de voz) conservando menú, plantillas,
      mesas, insumos, recetas y config. Pide escribir "BORRAR" y opcionalmente deja el
      stock en 0 para el conteo físico inicial. Sin esto, el primer día real arranca con
      los números de las pruebas encima.
- [x] **Aviso de impresión detenida**: si la ticketera/puente se cuelga, los tickets se
      acumulaban EN SILENCIO y cocina no se enteraba. Caja y cocina muestran ahora un
      cintillo "⚠ N tickets sin imprimir hace X min" (a partir de 2 min; solo en modos
      estacion/puente).
- [x] Impresión ESC/POS directa (corte automático, tildes CP850): quedó corta en la
      práctica la impresión por driver al pasar a tablets + Railway. Modo de impresión
      nuevo "puente": el backend genera los bytes del ticket y
      `scripts/puente_impresion.py` (PC del local, solo Python estándar) los manda a la
      impresora de red por IP:9100 usando la cola existente. Config de impresora en
      Admin → Configuración con ticket de prueba. Gaveta (cajón en el puerto DK,
      pin 2 o 5): se abre con "OK y pagó" y con "💵 Abrir cajón" en Caja; el pulso
      viaja como trabajo "prueba" para no exigir actualizar la app ni el puente.
- [ ] Endurecer multi-terminal si se agrega una segunda tablet (hoy ya es seguro a nivel de
      datos; revisar UX de números de orden y capacidad de la ticketera).
- [x] Backup automático: el servidor refresca la copia del día cada 30 minutos mientras
      corre (`app/services/backup.py`); `python backup.py` queda para copias manuales.
- [x] Export CSV de ventas (por día o por rango, desde el Resumen del admin).

- [x] Temporizador en los pedidos de cocina: cada tarjeta muestra el tiempo de espera
      corriendo en vivo (mm:ss), en rojo cuando supera los 10 minutos en pendiente.
- [x] Vista de caja (`/caja`): el cajero registra pedidos sin ventana de cancelación
      (confirma en persona) y gestiona los del día — avanzar estado, reimprimir y anular.
      Estado nuevo `anulada`: la orden queda en BD pero no cuenta en ventas, sale de la
      cola de impresión y no aparece en cocina.
- [x] Apertura y cierre de caja: fondo inicial, conteo al cierre, diferencia contra el
      sistema (re-cerrar corrige), un registro por día e historial para el admin.
- [x] Tipo de servicio por pedido (sala / llevar / mixto): selector en terminal y caja,
      resaltado en ticket y cocina, columna en el CSV de ventas.
- [x] Cocina por tandas: tira "Por salir" con totales por plato y selección múltiple para
      avanzar 2-3 pedidos de una vez.
- [x] Empaque POR PLATO (mesa / táper / bolsa / lonchera): chips por línea en el resumen
      del cliente y en la caja; visible en la tarjeta de cocina, en el desglose de la tira
      "Por salir" (5× lomo: 3 mesa · 2 táper), en el ticket ([TAPER]) y en el CSV. El tipo
      de servicio de la orden ahora se deriva de los empaques.
- [x] Candado `PIN_LOCAL` para despliegues en internet (Railway): con la variable definida,
      toda la API exige el PIN (se pide una vez por dispositivo); sin ella, la LAN funciona
      igual que siempre.

## Fase 4 — operación avanzada

- [x] **Métodos de pago**: la caja registra cómo se pagó cada orden (💵 efectivo / 💳
      tarjeta / 📱 Yape; corregible con re-toque). El cierre de caja cuadra SOLO el
      efectivo esperado (fondo + ventas en efectivo) y reporta tarjeta/Yape aparte; una
      orden sin método registrado se asume efectivo (comportamiento histórico). Columna
      `pago` en el CSV.
- [x] **Insumos y recetas**: catálogo de insumos con stock y costo promedio ponderado, y
      receta por plato (insumo + cantidad por porción) con costo por porción y margen
      calculados.
- [x] **Kardex**: compras (recalculan costo promedio), mermas, ajustes por conteo físico y
      **consumo automático por venta** según la receta (anular una orden devuelve el
      stock). Stock negativo visible en rojo = vendiste más de lo que el kardex tenía.
- [x] **Mesas**: configuración en admin (crear/renombrar/desactivar), asignación de tickets
      a mesas desde caja (al crear o después), **combinar** mesas (un ticket con varias),
      **liberar** (libera el ticket completo, combinadas juntas), panel de ocupación en
      caja, insignia en cocina y línea "MESA" en el ticket. Ocupación calculada desde las
      órdenes del día (anular desocupa).
- [x] **Candado de apertura**: con `exigir_caja_abierta` (default encendido, toggle en
      Configuración) no se registran ventas hasta abrir la caja con su fondo — la terminal
      muestra "aún estamos abriendo la caja" y se habilita sola; el backend rechaza con 409
      como red de seguridad.
- [x] **Movimiento de todos los días**: selector de fecha en Admin → Órdenes
      (`GET /api/orders/of-day`) e historial de cierres de caja (últimos 30) en el Resumen.
- [x] **Mesas compartidas**: varios tickets pueden ocupar la misma mesa (local lleno).
      "🪑✔ Se fue" libera solo la mesa de ESE ticket; la mesa queda libre cuando el último
      grupo se va. Liberar la mesa completa desde el panel sigue disponible (con aviso).
- [x] **Notas por plato**: pedidos especiales ("sin frijoles", "con un huevo frito") por
      item — se escriben en terminal o caja, salen resaltadas en la tarjeta de cocina y en
      el ticket impreso, y quedan en el CSV.
- [x] **Rediseño visual "Fonda"** (de Claude Design, auditado e integrado): identidad de
      fonda peruana moderna en `styles.css` — papel y tinta, serif del sistema para
      rótulos, paleta achiote/ají/culantro/mayólica, cenefa, estados con forma además de
      color, "Por salir" como pieza principal de cocina. Cero dependencias, cero recursos
      externos, impresión térmica intacta. Nota completa en `docs/NOTA-DE-DISENO.md`.
- [x] **Despliegue en Railway**: proyecto creado con la cuenta del dueño, variables
      (`ADMIN_PASSWORD`, `PIN_LOCAL`), volumen en `/data` y dominio público. Las tablets
      del local entran por esa URL con el PIN. Ojo aprendido: Railway debe apuntar a la
      rama `main`, si no sirve una versión vieja.

## Fase 5 — el menú como unidad de venta (espec en `docs/ESPEC-FONDA-BACKEND.md`)

Especificación completa entregada junto al rediseño. Orden acordado:

- [x] §2 `sale_al_momento` por plato (checkbox en el menú del admin) + entrega "Todo
      junto" / "Separado por tiempos": selector en el resumen del cliente (con "junto"
      bloqueado y aviso cuando hay un plato al momento), corregible en caja, badge en
      cocina, línea ENTREGA en el ticket, columna en el CSV y validación 422 en backend.
- [x] §1 Menú encadenado: plantillas de menú con tiempos y alternativas (editor en
      Admin → Menú del día), precio en el MENÚ (los platos elegidos entran con precio
      0/recargo: sin doble cobro), tiempos de una sola opción se informan como
      incluidos, porciones extra por tiempo a precio configurable ("una entrada más"
      a S/ 3 aunque dentro del menú vaya a S/ 1), armado táctil en terminal y caja
      (clases `.combo-*`), bloque agrupado en cocina/ticket/caja, "Por salir" suma
      los platos elegidos, menús en Resumen y CSV (columna `menu`), compatibilidad
      total con la venta a la carta y el histórico.
- [x] §3 Estado por ítem + despacho por bulks desde "Por salir": los chips de la tira
      son tachables (elige cuántas porciones y si pasan a preparación o listas), la
      cascada va de la orden más antigua a la más nueva partiendo ítems si hace falta
      (el total nunca cambia), bulk mixto atómico en el backend, ítems tachados en la
      tarjeta, y "tanda" configurable: agrupa el pedido más antiguo con los que
      llegaron en los siguientes X minutos (Admin → Configuración, default 10, 0 =
      apagado) y sugiere esa cantidad al tachar.
- [x] **Pedido por personas** (boceto del dueño, 2026-10-02): cada tarjeta de menú es una
      persona, en caja Y en la terminal. Barra con − / + grandes, cuántas personas y el
      monto; se arranca con UNA. Desde cualquier tarjeta "⇆ Para todas": la misma
      opción a todas, 50/50 (partes iguales), repartir exacto con deslizador (2
      opciones) o contadores, "nadie lleva sopa"; el empaque de un tiempo se reparte
      igual (2 comer acá / 1 táper) entre quienes ya tienen ese plato. **Entrega POR
      PERSONA** (`orden_menus.entrega`, NULL = la de la orden): un plato al momento
      obliga "por tiempos" solo a esa persona; la línea ENTREGA dice "2 JUNTO / 1 POR
      TIEMPOS" si difieren, y las tandas hacen el gating por persona. **Sin elegir NO
      bloquea**: el menú se vende igual, el tiempo queda en `orden_menus.pendientes_json`
      y sale "SEGUNDO SIN ELEGIR" en comanda, ticket y cocina (la terminal guía hacia el
      hueco pero ofrece "Seguir sin elegir").
- [x] **Tickets verticales por persona** (dibujo 3 del dueño): en caja y terminal el
      pedido se ve como rectángulos verticales, 3 o más por fila. Cada plato es un
      botón (abre sus opciones: esta persona, "☐ Todas", "✕ Nadie", 50/50, repartir) y a
      su lado la letra del empaque M/T/B/L (abre el empaque: esta persona o reparto con
      contadores); en caja, además, el circulito "va a esperar". Agregados, porciones y
      nota quedan en "＋ Más" (la tarjeta completa de antes). La guía "IR AHÍ" de la
      terminal abre directo el plato que falta.
- [x] **Ticket con nombre y ajustes de la terminal** (2026-10-02): nombre opcional por
      persona (`orden_menus.nombre_persona`) que sale en la comanda ("Lomo (JUAN)"),
      cocina y ticket; letra de empaque con color propio (M azul, T achiote, B culantro,
      L ají); terminal sin riel de pasos ni lista de platos ni fila "Todos", cabecera
      compacta y tickets más grandes, 3 por fila; "Platos por defecto" también en la
      terminal (por ahora, por equipo). Después de registrar: la caja **elige lo que
      quedó sin elegir** (`POST /api/orders/{id}/menus/{om}/elegir`: recargo, táper,
      kardex y "al momento" como al crear) y cocina **suelta lo reservado** ("ESPERA · ▶
      ya lo piden", `POST /api/orders/items/{id}/soltar`). La comanda marca "(TIEMPOS)"
      en los platos de quien va por tiempos cuando las personas difieren. Un cierre de
      caja de hace días ya no sale por el puente (solo hoy/ayer).
- [x] **Paleta por plato y 2 comandas** (2026-10-02): cada opción de un tiempo tiene su
      color según su lugar (6 tonos; igual en el ticket y en la hoja de opciones; la
      franja izquierda sigue marcando entrada/segundo; lo "incluido" sin color). Botón
      chico "✅ ×2 comandas" al confirmar (terminal y caja): `ordenes.copias` = 2 imprime
      la comanda dos veces en los tres modos (HTML con salto de hoja; el puente manda los
      bytes dos veces). La reimpresión siempre sale una vez.
- [x] **Solo caja**: "Platos por defecto" por menú (guardados en esa PC) con los que
      arranca cada persona nueva, y el **circulito "va a esperar"** por plato
      (`orden_items.espera`): sale "(ESPERA)" en la comanda, no entra a las tandas ni a
      "Por salir", y el bulk lo tacha solo si no alcanza con el resto.
- [x] **Menú del día desde la caja** sin token de admin (botón "📋 Menú del día"): cargar
      un menú guardado, prender/apagar un menú y poner/sacar platos de sus alternativas
      de hoy (`GET /api/menu/caja`, `PATCH /api/menu/platos/{id}/hoy`, `PATCH
      /api/menu/plantillas/{id}/hoy`, `POST /api/menu/caja/guardados/{id}/cargar`).
      Crear platos, precios y armar plantillas sigue en Admin.
- [ ] Pantalla de cocina POR ESTACIÓN (plancha / entradas): filtrar la tira y las
      tarjetas por categoría o estación. Decidido dejarlo para más adelante.
- [x] §4 Menores: cintillo "ANULADA — NO PREPARAR" 60 s en cocina (timestamp
      `anulada_en`, segundos calculados en el servidor), descuadre del cierre como
      cifra grande (signo y magnitud separados en la API: `descuadre {tipo, monto}`),
      fotos de plato (subida en Admin → Menú del día, servidas por el backend desde
      `<carpeta de la BD>/fotos` — en Railway el volumen `/data`; el GET de fotos va
      sin PIN porque un `<img>` no manda headers), y arranque de emoji → SVG con
      `components/Iconos.tsx` (cabeceras y badges: sartén, billete, silla, reloj,
      engranaje, prohibido); el resto de emojis migra gradualmente.
- [x] **Alertas de stock mínimo**: cada insumo puede tener un "avisar bajo" (0 = sin
      aviso); Admin → Insumos resalta la fila y muestra "se está acabando: pollo, arroz".
- [x] **Kardex intuitivo con bases pregrabadas** (pedido tras la prueba en sala): Admin →
      Insumos en tres pestañas — Despensa (acciones por fila: Compré / Conté / Se perdió,
      sin formularios aparte), Recetas (elige el plato y "Usar receta base" si es un
      clásico) e Historial en lenguaje claro. `app/data/fonda_base.py` trae 62 insumos
      típicos de fonda (unidad, costo referencial, mínimo sugerido) y 47 recetas base por
      porción; se cargan sin duplicar y todo queda editable.
- [x] **Reporte de consumo del kardex** (Admin → Insumos → Consumo): rango Esta semana /
      Semana pasada / Últimos 30 días / fechas a mano; tarjetas de compraste, se usó, se
      perdió y por agotarse; barras de consumo por día; tabla por insumo con lo usado, lo
      comprado, la merma, el stock de hoy y para cuántos días alcanza; y export CSV
      (`GET /api/insumos/consumo` y `/consumo.csv`). Lo usado se valoriza al costo promedio
      vigente y la devolución de una orden anulada descuenta del consumo sin bajar de cero.
- [x] **La caja se puede reabrir y corregir** (caso real: se abrió una caja de prueba y el
      día quedó amarrado): botón "Reabrir caja" (deshace el cierre, las ventas no se tocan,
      el conteo se repite al cierre de verdad) y "Corregir fondo inicial" (abierta o
      cerrada; si ya cerró, el descuadre se recalcula con el fondo nuevo).
- [x] **Varias cajas por día y doble check al cerrar** (pedido del dueño): cerrada una
      caja se puede abrir la siguiente ("🆕 Abrir caja nueva"), y cada una cuadra SOLO
      con las ventas de su tramo — el registro guarda `desde_orden_id` (la última orden
      del día al abrirla; NULL = todo el día, como los cierres históricos), así el corte
      es por orden y no por hora. El cierre ahora pide confirmación en dos pasos
      mostrando el resultado antes ("¿Cerrar con S/ X? Faltarían S/ Y"). El historial
      del admin numera las cajas del día ("· caja 2"). La tabla `cierres_caja` perdió el
      UNIQUE de fecha (migración que la reconstruye una sola vez, datos intactos).
- [x] **Comanda de cocina legible de lejos** (feedback del primer servicio real): las
      bebidas no salen en la comanda ni en "Por salir" — se sirven en mesa, el refresco
      interrumpía la lectura (cada ítem viaja con su categoría; un plato borrado del
      catálogo se muestra por si acaso) — y la letra de los platos va al doble (3.1rem)
      con tarjetas más anchas para que quepan los nombres largos. El ticket y la caja
      siguen mostrando todo.
- [x] **"Falta pagar" y "falta vuelto" por ticket** (a veces mataban el cuadre): cada
      ticket en caja tiene el toggle "Falta pagar" (salió sin pagar: el cierre NO espera
      esa plata; cobrar con cualquier método levanta la marca solo) y "Vuelto…" (se
      registra "¿pagó con cuánto?", el sistema calcula el vuelto y muestra el botón verde
      "Di el vuelto S/ X"). Chips FALTA PAGAR / FALTA VUELTO en la fila, cifras "Falta
      pagar −" y "Vueltos por dar +" en el tablero, y el esperado del cierre las incluye:
      esperado = fondo + efectivo − egresos − por cobrar + vueltos (snapshot en
      `cierres_caja`, sale en el resumen impreso y en el de pantalla). Columnas nuevas
      `ordenes.pago_pendiente` y `ordenes.vuelto_pendiente` con migración.
- [x] **Menú "⋯" (hallazgos 01/02/07 de la auditoría)**: en cada fila de caja las
      acciones secundarias (Mesa, Se fue, cambiar entrega, Anular) viven tras un "⋯" de
      56px — Anular sale del roce de "Ticket" y la entrega se ve como badge de solo
      lectura; "▶ preparando" es LA acción primaria (culantro, flex 1). En el admin,
      Cancelaciones, Voz y Configuración van tras el "⋯" de las tabs. Los popovers
      cierran con Escape, toque fuera y al elegir.
- [x] **Auditoría visual aplicada** (handoff de Claude Design, 12 hallazgos sobre /caja y
      /admin, 5 transversales): token `--tinta-suave` ahora cumple AA (#6f6559; el viejo
      quedó como `--tinta-decorativa`), cifras de dinero en sans con `lining-nums
      tabular-nums` en TODAS las pantallas (terminal, caja, cocina, admin), piso táctil
      `--toque-min: 48px` / `--toque: 56px`, panel de caja como tablero (esperado en
      efectivo a 40px manda; egresos/tarjeta/Yape en grid; "sin registrar" como chip),
      banda izquierda de la fila de pedido coloreada por estado como en cocina, avisos en
      franja de alto reservado fuera del header + cintillo persistente de "sin conexión",
      egresos como filas auditables con ✕ de 48px, tiles del resumen con jerarquía (el
      total manda a 52px), tabs del admin en una línea con scroll, barras del resumen
      fluidas con línea de base y "pico 13h · N órdenes" (achiote solo sobre el promedio),
      tablas editables con inputs de 52px y precio a la derecha, 8 iconos SVG nuevos
      reemplazan emoji (candados, egreso, tarjeta, móvil, impresora, lápiz, aspa) y los
      mensajes de estado van sin emoji. Pendiente por decisión de producto: agrupar
      acciones secundarias tras un "⋯" (hallazgos 01/02/07) y migrar todos los botones a
      la clase base `.boton`. Reglas nuevas documentadas en `docs/NOTA-DE-DISENO.md`.
- [x] **Auditoría visual entrega 2: rediseño del kardex** (handoff de Claude Design,
      hallazgos 13-22 sobre Admin → Insumos; solo frontend, el backend no se tocó): en
      celular (<700px) la despensa se vuelve tarjetas con Compré/Conté a 56px y la merma
      como icono aparte (la tabla queda para tablet, con gradiente que anuncia el scroll);
      cada movimiento abre SU hoja con color y verbo propios (compra verde, conteo azul,
      merma roja; bottom sheet en móvil) con campo grande de unidad fija y línea de
      efecto ("Sumas 25 kg. Quedas con 29 kg.") antes de confirmar; la compra muestra el
      costo unitario en vivo contra el anterior y un costo >50 % desviado pide segunda
      confirmación "Sí, pagué eso"; la unidad del insumo nuevo son chips cerrados
      (kg·g·l·ml·unidad·atado) con etiquetas visibles; el mínimo se edita también dentro
      de la hoja de Conté y el de la tabla da acuse "✓ guardado". Recetas: lista buscable
      de platos con progreso "N de M" + barra + filtros Sin receta/Con receta/Todos
      (los sin-receta activos hoy van primero), editor con costo y margen EN VIVO en la
      cabecera del plato (verde sano / ámbar justo / rojo pérdida), "+ Buscar insumo"
      que excluye los ya usados y crea el que no existe (con su unidad) agregándolo al
      toque, avisos de "salió bien pero falta algo" en banner ámbar propio (tercer canal,
      adiós window.confirm) y guardia de cambios sin guardar con 3 opciones (Guardar y
      salir / Salir sin guardar / Seguir editando). El aviso "Se está acabando" se
      recorta a 8 nombres + "y N más" para no comerse la pantalla del celular.
- [x] **Auditoría visual entrega 3: Menú del día y Órdenes** (handoff de Claude Design,
      hallazgos 23-33; solo frontend): en celular (<900px) cada plato es una tarjeta con el
      toggle "Sale hoy / No sale hoy" de 56px como elemento principal (verde con borde
      culantro cuando sale; apagada con opacidad cuando no) y lo secundario — foto,
      categoría, precio, sinónimos, "al momento" con su explicación visible — en una hoja
      "⋯"; la tabla completa sobrevive en escritorio con aria-labels en los checkboxes.
      Las tres formas de partir el menú se agrupan en "Empezar desde…" y cada opción
      declara su consecuencia antes de tocarla; cargar el menú de ayer con cambios sin
      guardar pide confirmación. Un solo modelo de guardado: barra fija al pie con
      "N cambios sin guardar" (la foto conserva su guardado inmediato pero lo declara),
      punto ámbar en filas/tarjetas tocadas, beforeunload con pendientes y acuse con
      número ("la terminal se actualiza en menos de 30 segundos"). Menús guardados: el
      día ocupado muestra "Lunes · 9 platos" y guardarle encima pide confirmación en hoja
      propia con lo que se pierde. Sinónimos: chips de 40px con ✕ de 40×40 y el onBlur ya
      no guarda texto a medias. Órdenes: tarjeta por orden en móvil (nº, hora, estado,
      total 21px y una línea por partida con los tiempos del menú separados por "·"),
      tiles de Vendido/Órdenes a 38px, buscador por número + chips de estado con conteo,
      auto-refresco que no salta (solo reemplaza si cambió) con "actualizado hace N s" y
      refresco manual, vacío redactado según la fecha, y reimprimir con texto + aria-label
      + confirmación que dice adónde va (estación o esta pantalla) y que NO imprime si la
      configuración del local no llega (antes salía un ticket sin nombre ni RUC).
- [x] **Guía de progreso en la pantalla del cliente** (handoff 4 de Claude Design; se
      implementó su recomendación 4c + 4b): cada menú del pedido "se llena" — cabecera con
      "N de M elegidos" + barra, filete ámbar→verde al completarse, y los tiempos sin
      elegir son casilleros punteados que respiran ("Toca para elegir segundo →", con
      `prefers-reduced-motion` respetado). La barra fija de abajo nombra en palabras la
      única cosa pendiente ("Falta elegir segundo del Menú 2 · y 1 más") con "IR AHÍ ↓"
      que hace scroll, abre la tarjeta con las opciones listas y la hace latir; en verde
      "Todo elegido" al llegar a cero. CONFIRMAR con pendientes LLEVA al hueco en vez de
      dejar que el backend responda 422 — la validación del frontend es espejo exacto de
      la del backend (obligatorio + >1 alternativa + no quitado + sin elección; mesa,
      empaque y entrega NO cuentan como pendientes por decisión del handoff). Cambio de
      flujo que esto habilita: en la TERMINAL "+ UN MENÚ" ya no pre-elige los tiempos con
      varias alternativas (el cliente arma SU menú guiado; antes se llevaba el default en
      silencio); en CAJA se mantiene el pre-elegido de un toque por velocidad, con los
      casilleros como aviso y un guard en REGISTRAR con el mismo lenguaje del 422.
- [x] **Riel de pasos (opción 4a) en la terminal** (decisión del dueño, por encima de la
      nota de "alternativa" del handoff: el resumen necesitaba orientación): cinta fija
      bajo la cabecera con Cantidad · Ármalo · Junto o Separado · Confirma — punto verde
      con la marca dibujada al completar, anillo achiote que late en el paso actual,
      círculo punteado en lo pendiente y el tramo recorrido en verde; CSS del propio
      handoff (`riel-4a.css`, con el tramo entre puntos dimensionado que venía sin ancho)
      y markup de su README. "Junto o Separado" se marca hecho al tocarlo (o cuando un
      plato al momento fuerza la entrega). Convive con la guía 4b/4c.
- [x] **Semana real cargada al sistema** (kardex_spec del dueño, 2026-09-07): 31 platos
      Lunes-Sábado creados en el catálogo (fondos S/ 13.00 y entradas/sopas S/ 6.00 de
      referencia, A AJUSTAR por el dueño) y 6 menús guardados por día con su plantilla
      armada (Entrada o sopa = la sopa + la entrada del día; Segundo = los fondos; el
      Refresco queda como estaba) — cargar un día desde Admin → Menú deja todo listo.
      Kardex: 49 insumos nuevos del catálogo maestro del spec (32 ya existían), unidades
      mapeadas al set del sistema. El motor analítico del spec (clases ABC, cobertura en
      días, variación teórico vs real) queda como candidato de una fase siguiente.
- [x] **Cierre del handoff 5 (guía del cliente, paquete completo)**: Claude Design revisó
      la implementación de 4c + 4b en `main` y la validó ("no hay nada que parchar");
      se aplicaron sus 3 detalles — transición ámbar→verde en `.barra-guia`, la flecha de
      "IR AHÍ" rebota SOLO si la tarjeta pendiente está fuera de vista
      (IntersectionObserver), y respira únicamente el casillero del PRIMER menú
      incompleto (el que persigue la barra) — más el **hallazgo 34**: el empaque `mesa`
      se renombra a "🍽 Comer acá" solo en la etiqueta visible (la clave, el backend, el
      ticket y el histórico no cambian) porque chocaba con la selección de mesa de al
      lado, y el título "¿En qué mesa van a estar?" dice "(opcional)" de entrada. La
      opción 4a (riel de pasos) quedó documentada como alternativa NO implementada
      (`riel-4a.css` del handoff), para si algún día el resumen se parte en pantallas.
- [x] **Tandas de cocina: el pre-orquestador** (sesión 3; decisiones del dueño aplicadas —
      la tanda cierra con lo que se llene primero, capacidad opcional, el gating solo
      avisa): `services/tandas.py` parte las órdenes activas en tandas de ÓRDENES
      COMPLETAS (ventana `cocina_bulk_min` O tope `cocina_tanda_max_tickets`, default 4;
      al terminar una tanda salen mesas completas). En "separado" el segundo queda
      "⏳ espera su entrada" hasta que la entrada esté lista (aviso, nunca bloqueo); los
      platos se agrupan por estación 🍳 al momento (primero: lo frito manda la duración) /
      🥘 de olla, y `platos.capacidad_tanda` (editable en el "⋯" del plato) parte "9" en
      "6 + 3 · 2 sartenes". `/cocina` gana el tablero de tarjetas arriba de la grilla con
      "▶ EMPEZAR" y "✔ SALIÓ LA TANDA" (64px); la tira "Por salir" queda para el ajuste
      fino. Cada tanda despachada escribe `tanda_logs` (composición, hora de inicio, hora
      en que salió): el dato de entrenamiento del futuro orquestador IA, que solo
      reemplazará el cálculo — pantalla, endpoints y logs quedan. Toggle `cocina_tandas`
      en Admin → Configuración (default encendido).
      **v2 tras probarlo el dueño**: la tira "Por salir" se quitó — el tachado de
      porciones vive EN la tanda (cada plato de la tarjeta es un botón que abre el mismo
      panel de tachar, con la cantidad de la tanda sugerida); atender un ticket desde su
      tarjeta de abajo (avanzar/tachar/anular) refresca la tanda de arriba al toque; el
      botón "▶ Empezar" se quitó (la cocina no lo usaba) y el `tanda_log` sin "empezar"
      arranca en la hora del pedido más antiguo para medir el servicio real. **Métricas de
      tiempo de servido**: `ordenes.listo_en` registra la PRIMERA vez que cada ticket quedó
      listo completo (`servido_min` en la API), la cabecera de cocina muestra "⏱ servido
      ~N min · M hoy" (promedio de los últimos 15) y cada tanda muestra su estimado
      "Sale ≈ en N min (al ritmo de hoy)" = promedio − lo ya esperado (rojo "ya debería
      estar saliendo" cuando llega a 0).
- [x] **Gaseosas desde caja con ticket propio** (decisión del dueño 2026-09-06: lista fija
      con marca y precio, kardex sí, solo un comprobante chico sin reimprimir la comanda):
      lista de bebidas embotelladas en Admin → Menú del día → "🥤 Bebidas de caja" (crear
      con marca+tamaño+precio, editar precio, apagar, borrar; el insumo del kardex en
      "unidad" se crea/reusa solo por nombre). En caja, cada pedido tiene el botón
      "🥤 Gaseosa": modal con la lista y steppers, se cobra en el mismo ticket (item
      `es_cargo` nacido "entregado": cocina no lo ve, el total sí lo suma el backend) y
      descuenta botellas del kardex ligadas a la orden (anular devuelve). Imprime SOLO un
      ticket chico "GASEOSAS" (tabla `tickets_bebida` + trabajo tipo "bebida" en
      `/api/print/cola` con `render_bebida` ESC/POS y confirmación propia; la ticketera lo
      atiende en modo puente/RawBT y estación; en modo terminal lo imprime la caja).
- [x] **Trasladar pedidos de una mesa a otra** (decisión del dueño): botón "⇄ Trasladar
      mesa" en caja — `POST /api/orders/trasladar-mesa` mueve TODOS los pedidos de hoy de
      la mesa origen a la destino (mesas combinadas: solo se reemplaza la de origen, sin
      duplicar), con checkbox opcional para reimprimir las comandas con la mesa nueva
      (modos puente/estación; en terminal se reimprime ticket por ticket como siempre).
- [x] **Caja con "+ UN MENÚ" y cierre con resumen en pantalla**: la caja usa la misma
      tarjeta de oferta que la terminal (lista de platos por tiempo sin precios, un toque
      agrega el menú completo, contador al costado; adiós al modal "ARMAR MENÚ", ahora
      código muerto eliminado). El doble check del cierre muestra EN PANTALLA el mismo
      resumen que se imprime (TicketCierre en un modal) para chequearlo antes de
      confirmar; los errores del cierre se ven dentro del modal. La fórmula del esperado
      vive en un solo helper (`esperadoEnCaja`) usado por panel, modal y ticket.
- [x] **Egresos del turno y resumen impreso del cierre**: en Caja se registra la plata
      que sale del cajón (gas, verduras…) con concepto y monto — cada egreso pertenece a
      SU caja (tabla `egresos_caja` amarrada al registro) y baja el efectivo esperado del
      cierre (snapshot en `cierres_caja.egresos`; se borran solo con la caja abierta). Al
      cerrar, se imprime un resumen del turno (fondo, ventas por método, egresos,
      esperado, contado y el descuadre en grande): en modo puente lo saca la ticketera
      (trabajo tipo "cierre", confirma con `POST /api/print/cierre/impresa`) y en los
      demás modos lo imprime la propia pantalla de caja. El historial del admin ganó la
      columna 💸 Egresos.
- [x] **Menús guardados por día** ("el menú de los jueves"): en Admin → Menú del día se
      guarda el menú de hoy con un nombre (chips Lunes…Domingo o texto libre; el mismo
      nombre actualiza) y otro día se carga con un toque — restaura platos activos Y las
      plantillas con sus alternativas (snapshot JSON en `menus_guardados`). Cargar pide
      confirmación porque reemplaza el menú de HOY.
- [x] **Contador de menús y "Volver" en la espera** (feedback del servicio): junto al
      botón "+ UN MENÚ" hay un box del mismo alto con el total de menús del pedido (se
      cuenta sin scrollear), y la pantalla de espera ganó "↩ VOLVER A CORREGIR" — antes
      solo se podía cancelar todo o saltarse la espera.
- [x] **Comanda por grupos y mesa desde el pedido** (feedback del servicio): la comanda
      impresa agrupa ENTRADAS arriba y SEGUNDOS abajo (junta iguales: "3 x Sopa"), con la
      observación al costado del plato (o debajo si no entra); la nota de un menú se pega
      a su segundo. "ENTREGA: POR TIEMPOS / TODO JUNTO" va en letra grande y negrita. La
      mesa ahora se elige al tomar el pedido en la terminal (chips opcionales, se puede
      marcar varias); si nadie la elige, el ticket dice "SIN MESA", y al asignarla después
      desde Caja el ticket se reimprime solo con su mesa.
- [x] **Táper con precio y empaques configurables** (reglas del dueño para el servicio
      real: "táper cuesta un sol más; bolsa y lonchera no"): `precio_taper` en Admin →
      Configuración cobra cada porción en táper como línea "Táper × N" (item `es_cargo`,
      nace "entregado": entra al total, al ticket y al CSV pero cocina no la ve ni frena
      la orden), con el cargo visible ANTES de confirmar y el "+S/ 1.00" en el propio
      chip del táper; `empaques_ofrecidos` apaga bolsa/lonchera en terminal y caja (mesa
      siempre va). La "carne más a S/ 6" es el agregado, editable en Admin.
- [x] **Pantalla única del pedido** (pedido del dueño tras probar): tocar la pantalla de
      inicio lleva DIRECTO a "Tu pedido" — la oferta del menú con su botón "UN MENÚ"
      arriba y las tarjetas editables abajo; sin pantalla intermedia y sin "Prefiero
      elegir cada plato" (todo se cambia en la tarjeta: elección, sin sopa, empaque por
      plato, extras, agregados, nota). "Cancelar todo" y la voz viven en la misma
      cabecera. Con el interruptor de solo-menús apagado, o si hoy no hay menú activo,
      el flujo de carta de dos pantallas sigue igual.
- [x] **Menú para varios, cada uno a su manera** (caso real del dueño: "una señora quiere
      algo para 4 — uno segundo solo, otro con sopa acá y segundo para llevar, otro sin
      frijoles, otro todo en bolsa y lonchera"): el armado "para N" entra como N tarjetas
      independientes (los extras y agregados del armado van en la primera, no se
      multiplican) y salta directo a la lista para configurar cada una; en cada tarjeta se
      elige el **empaque POR PLATO** ("Mesa ▾" en cada tiempo → mesa/táper/bolsa/lonchera,
      con "Todo el menú:" como general) y también las **porciones extra** del tiempo (la
      regla de la entrada: incluida vale lo del menú, una más a su `precio_extra`); quitar
      un tiempo bota sus extras. Backend: `empaques {tiempo_orden→empaque}` en el payload
      con validación, empaque por ítem en cocina/ticket/CSV y `tipo_servicio` mixto
      derivado solo. El minicaso de los amigos sale exacto: solos S/ 14 + S/ 10; juntos,
      dos menús completos a S/ 11 pasándose la entrada.
- [x] **La terminal muestra SOLO los menús** (pedido del dueño tras probar el pedido
      "desde el menú"): las secciones de platos sueltos (entradas, segundos…) ya no salen
      en la terminal — repetían lo del menú y confundían. Interruptor en Admin →
      Configuración por si algún día se quiere volver a mostrar la carta (y si no hay
      ningún menú activo, la carta aparece sola como respaldo); la caja siempre ve todo.
- [x] **Pedido "desde el menú"** (pedido del dueño tras probar en sala): el flujo arranca
      con el botón "UN MENÚ — S/ 11" que agrega el combo completo con la opción por defecto
      de cada tiempo (la primera sin recargo); en el resumen cada menú es una tarjeta
      desplegable ("Menú 1, Menú 2…") donde se cambia la elección, se quita un tiempo
      ("Sin sopa", con descuento configurable por tiempo — decisión del dueño: S/ 1 la
      entrada) y se suman agregados (+presa S/ 4, +refresco S/ 1.50, +arroz S/ 1.50,
      +ensalada S/ 2, +guarnición S/ 2 — editables en Admin → Menú del día), con lo quitado
      y agregado, su costo y el total por tarjeta. Cocina y ticket destacan "SIN SOPA" y
      "+1 PRESA"; el CSV y el Resumen descuentan lo quitado. Los agregados NO descuentan
      kardex (no tienen receta): pendiente decidir si se les cuelga una.
- [x] **Auditoría de tamaños de tablet**: las cinco vistas probadas con capturas en 600×960,
      960×600, 800×1280, 1280×800, 1200×1920, 1920×1200, 1024×768 y 1366×768. Correcciones:
      chips y steppers del cliente a ≥64px (los botones principales siguen en ≥80px), el
      chip largo de "Por salir" ya no desborda en 7", los modales usan `dvh` con scroll
      interno y el pie del armado queda pegado abajo siempre visible, y las tablas del
      admin scrollean dentro de sí mismas bajo 900px. La regla táctil quedó escrita en
      `CLAUDE.md` y es la que heredará la app cuando se haga (decisión del dueño: "al final
      se hará de todo esto una o varias apps").
- [x] **Extras y mesas plegados** (pedido del dueño con el local ya cargado: 36 mesas y
      listas largas de porciones comían la pantalla): "¿Una porción más?" y "Agregar al
      menú:" viven detrás de un pliegue "➕ ¿Algo más?" dentro de la tarjeta del menú, y
      la parrilla de mesas ("¿En qué mesa van a estar?" en la terminal, "Mesa" del nuevo
      pedido en caja) detrás del suyo. Cerrados por defecto; lo ya elegido se lee en la
      cabecera del pliegue sin abrirlo ("2 elegidos", "3 B + 3 C") con una pastilla verde.
- [x] **Refresco fuera y precios reales** (decisión del dueño para el 2º prototipo: el
      refresco es gratis y no se toma como dato): los platos aceptan **S/ 0.00**
      (`PlatoIn.precio ge=0`; negativos siguen rechazados; menús, agregados y gaseosas
      siguen exigiendo precio). En producción se corrió el saneo: el tiempo "Refresco"
      salió de todas las plantillas, de las 6 listas guardadas (Lunes-Sábado) y del menú
      de hoy; los platos de categoría bebida quedaron desactivados (histórico intacto) y
      sus insumos del kardex apagados; y los 31 platos de la semana pasaron del precio de
      referencia al real (fondos S/ 13 → S/ 10, entradas/sopas S/ 6 → S/ 1; lo ajustado a
      mano no se tocó).
- [x] **App propia de Android para imprimir** (reemplazo de RawBT — adelantada por decisión
      del dueño en el 2º prototipo: RawBT pedía un toque por ticket): `android-impresora/`,
      app Kotlin SIN dependencias externas (HttpURLConnection + Socket + org.json) que
      corre un servicio en primer plano: pide `GET /api/print/cola` cada 3 s con
      `X-Pin-Local`, manda los bytes ESC/POS por TCP a la IP:puerto que la propia cola
      trae (config del Admin) y confirma cada tipo en su endpoint (orden / bebida /
      cierre / prueba). Sigue imprimiendo con la tablet bloqueada (wake+wifi lock y
      exención de batería), rearranca al prender la tablet, y no duplica tickets si la
      confirmación al POS falla (recuerda lo ya impreso). GitHub Actions compila el APK
      en cada push a `main` y lo publica en el release `app-impresora`
      (`.github/workflows/app-impresora.yml`); guía de instalación en
      `docs/impresora-tablet.md`. De paso se corrigió el puente de PC: no conocía los
      tipos `bebida` y `cierre` (los habría reimpreso en bucle).
- [x] **Finanzas** (pedido del dueño, 2º prototipo): pestaña nueva del Admin que junta lo
      que el sistema ya sabe (ventas, egresos del cajón, compras y consumo del kardex) con
      lo que solo el dueño sabe (`costos_fijos` y `trabajadores`, CRUD propio en
      `/api/finanzas`). `GET /api/finanzas/resumen?dias=7|30` responde las tres preguntas:
      flujo de caja diario (entró = ventas; salió = egresos + compras), utilidad estimada
      (ventas − consumo teórico − mermas − fijos prorrateados a 30 días/mes) y **punto de
      equilibrio** ("para no perder vende S/ X al día", comparado con el promedio real).
      La cobertura de recetas avisa qué tan confiable es el costo de insumos. Borrar un
      fijo o un trabajador solo lo desactiva (histórico simple).
- [x] **Finanzas v2** (pedidos del dueño): los egresos del cajón llevan **tipo de gasto**
      (15 categorías fijas: verduras, carnes, hierbas, abarrotes, lácteos, limpieza,
      descartables, menaje, mantenimiento, gas, servicios, transporte, adelantos, trámites,
      otros — desplegable en el formulario de caja, columna `egresos_caja.categoria` con
      migración; lo viejo cae en "otros"). Finanzas muestra **salidas por tipo de gasto**
      y **de dónde entró la plata** (por método de pago, con lo aún sin cobrar aparte), y
      el **flujo de caja se agrupa por día / semana / mes / año**
      (`GET /api/finanzas/flujo?agrupar=…`; semana empieza lunes, 26 semanas, 12 meses,
      años desde el primer dato). Las altas de costos fijos y de rol en planilla son
      **desplegables con "Otro…"** que abre un campo libre.
- [x] **Borrar un día suelto** (pedido del dueño: entre días reales quedaron días de
      prueba): `POST /api/mantenimiento/borrar-dia` con fecha + palabra BORRAR se lleva
      TODO lo de ese día (órdenes con ítems y menús, tickets de gaseosas, tandas,
      cancelaciones, la caja y sus egresos) y **deshace el kardex**: cada movimiento de ese
      día —o ligado a sus órdenes— se resta del stock y se borra, así lo consumido vuelve
      sin dejar movimientos fantasma. Panel propio en Admin → Configuración, al lado de
      "Empezar limpio" (que sigue siendo el borrado total de antes de abrir).
- [x] **Tablero** (pedido del dueño: "una tabla linda tipo Power BI, ingresos, egresos,
      colores, gráficas de barras"): primera pestaña del Admin, con rango de 7/30/90 días.
      `GET /api/finanzas/tablero?dias=` devuelve todo de un viaje — 5 tarjetas grandes
      (vendido, insumos usados, margen, salió del cajón, mermas), venta por día, promedio
      por día de la semana, los 12 platos que más salen y el consumo de insumos con
      **clasificación ABC (Pareto)** calculada en `services/consumo.py` (A = los pocos que
      se llevan el 80% del gasto, B hasta 95%, C la cola; la clase se decide con el
      acumulado ANTES de sumar el insumo, así el más caro siempre es A). La tabla es tipo
      Excel: se ordena tocando el título, se busca por nombre, trae barra dentro de la
      celda, totales al pie y **descarga CSV** (con BOM y números en formato peruano para
      que Excel lo abra bien).

- [x] **Tablero v2** (los tres pedidos del dueño sobre la primera versión): (1) **elegir
      el día**: además de 7/30/90 días hay "Elegir fechas" con rango libre, y tocar una
      barra de la gráfica deja el tablero entero en ESE día (`GET /api/finanzas/tablero`
      acepta `desde`/`hasta`, no solo `dias`); (2) **todos los platos**, no solo los 12
      primeros — la lista se abre con "Ver los N platos", avisa cuál es el que menos sale y
      se descarga en CSV, porque lo que no se vende también es información; (3) **la tabla
      ocupa la mitad**: una línea por fila (la unidad y el % van al costado del número, la
      barra vive pegada al borde inferior de la celda), caja con scroll propio y totales
      fijos al pie, más chips para ver solo A, solo B o solo C.

- [x] **Por cobrar y otros movimientos de plata** (el dueño: "sin cobrar suele ser un pago
      futuro que necesita ser levantado desde el sistema; -43 puede ser una mesa que se fue
      sin pagar o también un pagaré futuro; el exceso de 98 se considera un ingreso extra
      con la categoría de descuadre, hay negativo y positivo"): tabla nueva
      `movimientos_caja` para la plata que entra o sale SIN ser una venta, con `cierre_id`
      (a qué caja pertenece) y `afecta_caja` (si además mueve el efectivo esperado de ese
      cierre). Cuatro casos:
      **(1) cobranza** — `POST /api/orders/{id}/cobrar` levanta una deuda de CUALQUIER día;
      si la venta es de una fecha anterior y se paga en efectivo, el billete entra al cajón
      de hoy (movimiento con `afecta_caja`) pero la venta sigue contada en SU día y la
      cobranza NO suma de nuevo en Finanzas;
      **(2) incobrable** — `POST /api/orders/{id}/incobrable` anota un gasto del mismo monto
      (la venta ya estaba contada, el neto queda en cero) sin tocar el cajón;
      **(3) descuadre** — al cerrar la caja, el sobrante o faltante queda anotado solo
      (entra/sale según el signo) y re-cerrar lo reemplaza en vez de acumularlo;
      **(4) a mano** — `GET/POST/DELETE /api/finanzas/movimientos` para los de días pasados
      que estaban en el cuaderno. Todo entra en el flujo, en el resumen por categoría y en
      el tablero. En pantalla: panel "Por cobrar" en caja (solo deudas de otros días) y en
      Finanzas, más "Otros movimientos de plata" con su formulario.

- [x] **Rediseño del admin** (handoff de diseño del dueño: "está muy fea, 0 creatividad, hay
      texto que se sale, faltan cosas"): las 9 pestañas horizontales pasan a un **rail lateral
      fijo de 112 px con un color por sección** (tablero achiote hondo, resumen achiote, menú
      culantro, órdenes mayólica, insumos ají, finanzas culantro hondo, canceladas anulada, voz
      mayólica, ajustes tinta media); ese color vuelve en la versalita del título, en el borde
      de las tarjetas y en el icono del rail. **Topbar** con el nombre del local, la fecha y dos
      chips vivos: caja abierta (con su fondo) y cuántas órdenes hay en cocina (triángulo +
      color, legible sin depender del matiz). Nueve **iconos SVG** de sección en
      `Iconos.tsx`. Cada vista estrena su cabecera (`CabeceraVista`) con los controles propios a
      la derecha. **Antidesborde**: `soles()` con espacio duro y separador de miles, grillas con
      piso real (`minmax`), filas que envuelven en vez de recortar y un verificador en
      navegador que recorre las 9 vistas a 1400/1100/900 px y falla si algo se sale.
      **Tablero**: tarjetas con borde de color, píldora del día elegido, semana con etiquetas
      fuera del eje y tabla ABC en un solo scroller con cabecera y total pegados. **Resumen**:
      tarjeta hero con barra apilada de métodos de pago, 4 pods, "salió de la olla" con barras
      contables (un bloquecito = un plato) y el **arco del servicio** en vez de las barras de
      horas. **Menú**: la pizarra de tarjetas deja de ser "la versión de celular" y pasa a ser
      la vista (la tabla editable se retira; cada plato se afina en su ficha). **Órdenes**:
      filas-tarjeta con borde del color del estado y trama diagonal en las anuladas.
      **Insumos**: cada ficha lleva su medidor de nivel (verde / ají / rayado en negativo).
      **Canceladas**: anillo con la tasa. **Voz**: dona de aceptado/corregido/descartado.
      **Ajustes**: formulario en dos columnas, casillas como filas-botón de 56 px y el salón
      como grilla de fichas de 96 px. El **ranking de platos se colorea por categoría**
      (entrada mayólica, fondo achiote, bebida ají, postre culantro) con su leyenda: para eso
      `GET /api/finanzas/tablero` devuelve ahora la `categoria` de cada plato, con LEFT JOIN al
      catálogo. El color es pista redundante: cada barra ya lleva su nombre y su cantidad.

- [x] **Caché del frontend** (el dueño: "en el celular veo los botones y en la PC no"): el
      servidor no mandaba ninguna cabecera de caché, así que el navegador podía quedarse con
      un `index.html` viejo —y con él, una pantalla vieja— por tiempo indefinido. Ahora el
      index se revalida siempre (`no-cache, must-revalidate`) y los assets, que llevan el
      hash del contenido en el nombre, se cachean para siempre
      (`max-age=31536000, immutable`): al desplegar, la pantalla se actualiza sola en cuanto
      el navegador recarga, sin Ctrl+F5, y sin perder velocidad.

- [x] **El bloqueador de publicidad borraba el menú del admin**: el dueño no veía la barra
      lateral en su PC y sí en el celular. Las clases del rediseño empezaban con `ad-` (de
      admin) y EasyList —la lista de filtros que usan TODOS los bloqueadores— trae la regla
      genérica `##.ad-rail` (más otras 1158 que empiezan con `.ad-`), así que el navegador
      borraba la navegación entera. El prefijo pasó a `fd-` (de fonda) en las 158
      apariciones, y `tests/test_clases_css.py` falla si alguna clase vuelve a parecerse a
      un anuncio. Verificado inyectando los filtros reales de EasyList en el navegador: la
      barra sobrevive.

- [ ] **Impresora "cloud"** (Star CloudPRNT / Epson Server Direct Print) como opción para
      cuando se renueve el hardware: la impresora pregunta sola a nuestro servidor y no
      hace falta ni app ni PC ni tablet-jefe. No comprar solo por esto.

## Fase 2 de voz — laboratorio (`voz-lab/`, independiente del POS)

- [x] Banco de pruebas Whisper + Claude: grabadora de audios, pipeline de evaluación con
      `resultados.csv`, y modo `--solo-interpretacion` para iterar el prompt sin volver a
      pagar transcripción. El intérprete (`voz-lab/services/interpreter.py`) usa el MISMO
      contrato que consumirá el POS: `{"items": [{"plato_id", "cantidad"}],
      "no_encontrados": [], "notas": ""}`.
- [ ] Capturar mínimo 30 audios reales (protocolo en `voz-lab/README.md`) y afinar el
      prompt hasta que la interpretación sea confiable.

## Fase 3 — pedido por voz (integración al POS)

- [x] Integración completa, **apagada por defecto** (kill switch `voz_habilitada` en
      Configuración; además requiere las API keys en `.env`): botón "🎤 PEDIR POR VOZ" en
      la terminal, grabación con medidor de nivel y corte por silencio (2.5s) o 20s,
      pantalla de verificación táctil (la voz NUNCA confirma sola), suma al carrito y
      sigue el flujo estándar. Campo `origen` (tactil/voz/mixto) en órdenes y CSV,
      sinónimos por plato editables en admin (chips), tabla `voz_logs`, y panel Admin →
      Voz con % aceptado/corregido/descartado, latencia y costo del día en S/.
- [x] **La voz entiende menús por persona** (la terminal ya solo vende menús con tickets
      por persona): el intérprete recibe los menús de hoy con sus tiempos, alternativas
      y sinónimos, y devuelve `personas` (menú, plato por tiempo SOLO de lo que se dijo,
      "sin sopa" si el tiempo se puede quitar, empaque, todo junto/por tiempos, nombre y
      nota) además de los platos sueltos de la carta. `_depurar()` valida cada plato
      contra su tiempo; lo no dicho queda "por elegir" en el ticket. En la pantalla de
      verificación cada persona sale con lo que falta; al continuar, cada una entra como
      su ticket y los tickets vacíos que la terminal abrió sola se quitan.
- [x] **Decisión de costo: toda la voz va por OpenAI** (una cuenta, una clave
      `OPENAI_API_KEY`). Transcripción `gpt-4o-mini-transcribe` (US$ 0.003/min) con los
      platos y sinónimos del día como pista de vocabulario; intérprete `gpt-6-luna`
      (US$ 0.10 / 0.50 por millón de tokens) por la Responses API con salida JSON
      estricta y razonamiento `none` (medido con 9 frases reales y el vocabulario del local: 9/9 en 2–4 s; `medium` tardaba 8–10 s en pedidos largos). Prompt real ≈2,000 tokens de entrada y ≈250 de
      salida: ≈US$ 0.001 por pedido (100 pedidos/día ≈ US$ 2.30/mes). Se comparó contra
      Claude Opus 5.5 (≈US$ 0.022), Haiku 4.5 (≈0.004), Gemini Flash-Lite, DeepSeek Flash,
      Qwen Flash y Llama 4 Scout; los chinos salían ~US$ 1–4/mes más baratos pero con dos
      proveedores. Modelo, transcripción y esfuerzo se cambian por variables de entorno
      (`MODELO_INTERPRETE`, `MODELO_TRANSCRIPCION`, `ESFUERZO_INTERPRETE`).
- [x] **Voz y terminal tras la primera ronda de pruebas del dueño**: gaseosas de la lista
      fija en la terminal (sección con − / +, viajan en el pedido como `bebidas` y salen en
      la comanda en OTROS, sin ticket chico aparte; solas se venden desde caja), y la voz
      entiende gaseosas ("dos Inca Kola de litro"), la mesa ("para la 2B", se compara sin
      espacios ni mayúsculas), los agregados del menú ("con un huevo frito") y "el segundo
      después" (espera). "Va a esperar" se activa también en la terminal. Solo segundo:
      la voz ahora puede quitar CUALQUIER tiempo, como la terminal y la caja
      (`obligatorio` significa "si no se nombra queda SIN ELEGIR", no "no se puede
      quitar"; marcar la entrada como no obligatoria hacía que una entrada olvidada se
      cobrara entera sin salir).
- [x] **Modificar un pedido ya confirmado** (pedido del dueño, que atiende desde la
      terminal): botón "✏️ Modificar un pedido" en el inicio de la terminal → pedidos de
      hoy → por persona se puede devolver un tiempo quitado ("ahora sí la sopa"), elegir
      lo pendiente, cambiar el empaque de cada plato (el táper se cobra o se descuenta
      solo), quitar agregados/extras o a la persona, y sumar otra persona o gaseosas.
      Backend en `routes/modificar.py`: el total se recalcula desde cero (menús −
      descuentos + ítems), el kardex consume/devuelve, lo quitado va al log de
      cancelaciones y cocina recibe un ticket chico "CAMBIO" con SOLO lo que cambió y el
      nuevo total (en modo terminal lo imprime la propia pantalla). Solo pedidos de hoy,
      no anulados ni anotados a mano. Decisión: por ahora en la terminal; más adelante se
      evaluará dejarlo solo en caja.
- [x] **Intérprete rápido sin IA** (`services/voz_rapida.py`), para que el cliente se
      autopida mientras el dueño atiende otras mesas: los pedidos simples ("dos almuerzos
      con chairito y pollo a la olla en bolsa", "un segundo solo de locro para llevar",
      "mesa tres be", "dos Inca de litro") se resuelven con palabras clave y los sinónimos
      de cada plato, al instante y gratis. Regla: nunca adivina; una palabra que no
      entiende o algo que pide criterio ("uno con… y el otro…", "después", "sin cebolla",
      correcciones, mesa ambigua, varios menús) → la IA como siempre. Mismo formato y
      misma validación que la IA; el log guarda `via: reglas|ia`.
- [x] **Sin dudas, directo a cocina** (decisión del dueño): lo que importa es avisar a
      cocina al toque con la info más certera posible; corregir después es barato
      ("✏️ Modificar un pedido", o lapicero). Si el pedido salió por reglas, o la IA marca
      `seguro` (no adivinó nada y todo existe hoy), la terminal salta "¿Eso pediste?" y
      va directo a la ventana de cancelación (que sigue: se ve, se cancela o se vuelve a
      corregir). Solo con un pedido recién empezado; si ya había algo armado a mano, se
      verifica como siempre. Reemplaza la regla anterior "la voz nunca confirma sola".
      La IA solo va directo con UN grupo de personas: repartiendo entre varias se dice
      "segura" aun equivocándose (medido en producción), así que eso siempre se verifica.
- [x] **Mesa sin letra**: "para la 14" (o "mesa 14") con 14 A y 14 B → la primera libre
      según la ocupación del día (a veces dos grupos se sientan en la misma mesa); todas
      ocupadas → sin mesa, la asigna caja. "Para la 7" sin decir "mesa" también cuenta.
- [x] **Diminutivos y "falta elegir"**: cada plato, sinónimo, gaseosa y palabra clave
      del intérprete rápido vale también en diminutivo ("almuercito", "segundito solito",
      "causita", "tapercito", "inquita"), generado por regla. "Falta elegir", "por
      elegir", "ahorita te digo" dejan SIN ELEGIR lo no nombrado de esa persona (con la
      sopa dicha, el segundo); con todo ya elegido es una espera → IA.
- [x] **Falta elegir en recuadro**: en la comanda (ESC/POS y HTML) lo que falta elegir
      sale en un rectángulo grueso con "SEGUNDO / FALTA ELEGIR" (sin "no preparar":
      confundía), para que en hora punta no se lea como un plato más. El refresco del
      menú tampoco sale en la comanda HTML (la térmica ya lo omitía).
- [x] **Comanda rediseñada** (pedido del dueño con las comandas en la mano): sin nombre del
      local ni "Gracias!"; ORDEN a la izquierda y MESA a la derecha en la misma línea; la
      fecha y hora al pie; "SEPARADO" en vez de "por tiempos"; recuadro de lo que falta
      elegir a la mitad ("3 SEGUNDOS / FALTA ELEGIR", borde doble fino). Letras de los
      platos separadas 2 puntos (ESC SP 2: 12 → 14 puntos, +16.7 % de ancho de línea; la
      letra de la impresora no escala fino, solo x2). Ningún renglón pasa del ancho:
      producción tenía 64 columnas en una impresora de 48 y las líneas se partían.
- [x] **Cuántos quedan** de cada entrada y segundo: la caja pone las porciones del día
      (Menú del día → "¿Cuántos hay hoy?", −/+/+5/no contar); la terminal muestra
      "Quedan" chico en el inicio y en el pedido, ámbar con pocos y rojo ⚠ en 0 o menos.
      Solo AVISA: nunca bloquea la venta (el conteo puede fallar). Vale solo el día que
      se puso (`Plato.stock_fecha`); vendido = ítems de órdenes de hoy no anuladas.
- [x] **Presa y huevo**: en la hoja del plato, los segundos con "pollo" en el nombre
      eligen presa (pecho, pierna, ala, encuentro) y cualquier segundo puede cambiar la
      carne por 2 huevos fritos (mismo precio: 2 huevos = una porción), a la inglesa o
      bien fritos. Sin elegir no se imprime nada. Va en `OrdenItem.detalle` y sale en la
      comanda ("-> PIERNA", "-> 2 HUEVOS A LA INGLESA EN VEZ DE CARNE") y en cocina.
- [x] **Cambios del plato** ("＋ Más" y hoja del plato): según el nombre se ofrecen Sin
      puré, Sin lentejas, Sin ensalada, Sin frejoles, Sin papas, Poco/Sin arroz; los
      segundos de salsa Jugoso/Sin jugo; saltados y secos Sin cebolla; todo segundo Sin
      ají. Van con la presa/huevo en `OrdenItem.detalle` ("SIN AJÍ, SIN JUGO"). La voz
      entiende presa y huevo (los manda a la IA; "locro de pecho" sigue siendo el locro).
      Agregados pueden costar 0 (refresco gratis).
- [x] **"Va a esperar" sin toques accidentales**: el circulito junto a la letra del
      empaque se marcaba al elegir mesa/bolsa; ahora se pone en la hoja del plato
      ("⏳ Que espere") y el ticket lo muestra como "⏳ después".
- [x] **"Así nomás: Pagó / No pagó"** en la barra de "Falta elegir" de la terminal: sigue
      sin elegir y ya dice si pagó (la ventana de cancelación sigue; al vencer confirma
      con eso).
- [x] **"OK y pagó" / "OK y no pagó"** en la ventana de cancelación de la terminal: la
      comanda dice PAGADO / NO PAGO; "no pagó" queda en "falta pagar" de caja; "pagó"
      imprime detrás una precuenta en letra chica (Font B) como comprobante del cliente.
- [x] **Entrega por defecto: POR TIEMPOS** (decisión del dueño). "Todo junto" es lo
      especial y lo de siempre para llevar: sin elegirlo a mano, una persona sale junto
      solo si todo lo suyo va en táper/bolsa/lonchera (el refresco no decide).
- [ ] **Antes de encenderla**: correr el banco de pruebas (Fase 2) con audios reales del
      local y pegar el prompt refinado + sinónimos en los marcadores `TODO` de
      `backend/app/services/voice.py`. Umbral acordado: >85% integra; 70–85% con
      corrección obligatoria (ya es el diseño); <70% se queda apagada.

## Confirmar sin completar y alza de precios (pedido del dueño, 23/12)

- [x] **El pago se elige una sola vez**: la burbuja "Falta elegir" con "Así nomás:
      Efectivo / Yape / Mixto / No pagó" repetía la pregunta de la ventana de cancelación.
      Queda solo "IR AHÍ ↓" (dice qué falta) y el botón de confirmar cambia a "CONFIRMAR SIN
      COMPLETAR", que pasa a la ventana; la comanda sale con "FALTA ELEGIR". El "×2
      comandas" lleva 🖨 y hace lo mismo.
- [x] **El botón de confirmar anuncia el pago**: debajo de "CONFIRMAR PEDIDO" y "CONFIRMAR SIN
      COMPLETAR" se lee "Sigue: el pago →".
- [x] **La clave ya no se pide a cada rato**: `bloqueo_pantalla` (Admin → Ajustes), apagado
      por defecto, decide si terminal y caja se bloquean al apagarse la pantalla o sin uso.
      Apagado: con el equipo encendido el PIN se pone una vez por turno (sesión de 14 h) y con el
      equipo apagado no se pide nada. El cajón, las autorizaciones y el admin siguen con clave.
- [x] **Guía de uso** para quien usa el sistema por primera vez, en `docs/guia-uso/`: página con
      capturas y `guia-de-uso.pdf` de 16 hojas para imprimir (Terminal, Caja y «Qué hago si…»).
- [x] **Alza de S/ 1 en los segundos**: `services/alza_precios.py` corre una vez al arrancar
      (marca en `config`). Solo sube montos exactos: menú S/ 11 → 12 (hoy y guardados),
      segundo suelto o extra S/ 10 → 11; causa y papa a la huancaína sin recargo quedan en
      + S/ 1. No toca órdenes ni precios que el dueño ya cambió a mano.

## Revisión general de fallas (pedido del dueño, 23/12)

Cada falla tiene su prueba en `backend/tests/test_revision_diciembre.py`. Decisiones:

- **Reintentar no duplica.** La pantalla manda una `clave_envio` por pedido; si la respuesta
  se perdió y se reintenta, el servidor devuelve la orden que ya guardó (con lo último que se
  dijo del pago). La orden se guarda en UN solo paso, con mesa, pago y gaseosas.
- **El papel dice el pago de ahora** (`Orden.esta_pagada`), no lo que se marcó al pedir.
- **Cierre**: lo cobrado de otros días entra al esperado en todos lados (panel, papel, corregir
  fondo); lo que se fue sin pagar no se espera en el cajón; el vuelto por dar se ajusta si el
  pedido cambia de precio.
- **Si se acaba el tiempo sin elegir pago, queda "falta pagar"** (decidido por el dueño): la
  comanda dice NO PAGO, no entra al efectivo esperado y en Caja se le pone cómo pagó.
- **Copias de seguridad junto a la base** (en la nube, dentro del volumen): 14 días ahí, 60 en
  la PC del local, y no copia si queda poco disco.

## Equipo con perfiles (pedido del dueño, 29/10)

- [x] Personas con nombre, rol (admin / cajero / mozo) y PIN cifrado, creadas en
      **Admin → Equipo**; interruptor `equipo_activo` (apagado por defecto: todo como antes).
- [x] Terminal y caja piden «¿Quién eres?» + PIN; se bloquean al apagarse la pantalla o
      sin uso (terminal 60 s, caja 3 min) y ahí puede entrar otra persona. 5 PIN malos
      bloquean 5 minutos. La caja solo deja entrar a cajeros y admins.
- [x] Permisos en `app/permisos.py`: el mozo toma pedidos y marca «pagó» (queda «falta
      pagar» con lo que dijo hasta que la caja lo levanta; su comanda no abre el cajón);
      quitar platos le pide el PIN de un admin. El cajero anula sin PIN solo el primer
      minuto; borrar egresos, reabrir la caja, corregir el fondo, deudas incobrables y
      descartar la cola piden autorización.
- [x] Registro de lo delicado (`acciones_equipo`): quién anuló, quitó, levantó o reabrió, y
      quién autorizó; «Atendió: X» en la precuenta y 👤 en la caja.
- [ ] Encenderlo en el local: crear la cuenta admin del dueño y las del equipo.
- [ ] Más adelante: login del panel de admin con PIN (hoy sigue con la contraseña),
      ventas por persona en el Resumen.

## Fuera de alcance por ahora

Pagos integrados (Yape/tarjeta), control de stock y mermas, app nativa, multi-local.

---

## Registro de decisiones

| # | Decisión | Motivo |
|---|---|---|
| 1 | SQLite, sin Postgres | Un solo local, una BD-archivo simplifica operación y backup. Revisar solo si hay multi-local. |
| 2 | Polling, sin WebSockets | Menos piezas móviles; los intervalos (30/10/3s) son suficientes para un restaurante de menú. |
| 3 | Impresión vía navegador + estación `/ticketera` | Compatible con cualquier impresora con driver del sistema; evita el lock-in de hardware tipo Loyverse. ESC/POS directo queda como opción de Fase 2, no requisito. |
| 4 | La orden se persiste recién tras la ventana de cancelación | Cocina nunca ve pedidos que se cancelan; el log de cancelaciones queda separado para análisis. |
| 5 | Correlativo diario calculado en BD con lock, zona `America/Lima` | Números cortos para cantar en caja; independiente del reloj de los dispositivos. |
| 6 | Auth admin: token HMAC stateless de 12h | Suficiente para un local con una laptop; sin tabla de sesiones ni dependencias extra. |
| 7 | Frontend compilado servido por FastAPI en producción | Un solo proceso y un solo puerto (8000) en la laptop del local; Vite queda solo para desarrollo. |
| 8 | Nube (Railway) habilitada con candado `PIN_LOCAL`; la laptop queda como plan B ante cortes de internet | El dueño decidió operar en nube. El PIN protege todas las pantallas en la URL pública; la misma base de código corre local con `iniciar.bat` si el internet del local falla (bases de datos separadas). |
| 9 | Menú encadenado: los platos elegidos son `OrdenItem`s ligados a `orden_menus` con `precio_snapshot` = 0/recargo/extra; la `entrega` sigue viviendo en la ORDEN (no por menú) | El precio del menú vive en `orden_menus` y el total nunca suma el precio de carta de los platos (sin doble cobro), pero cocina y kardex los ven como items normales. La espec sugería `entrega` por menú; se mantuvo por orden porque así se implementó el §2 y la cocina despacha la orden completa. |
| 10 | Porciones extra con el menú: `precio_extra` configurable POR TIEMPO en la plantilla (+ recargo de la alternativa) | "Una entrada más" no se cobra ni al precio de carta (S/ 6) ni al implícito del combo (S/ 1), sino al precio que el dueño fija (S/ 3). Vacío/0 = ese tiempo no ofrece extras. |
| 11 | `ordenes.estado` queda como CACHÉ recalculada = el estado MÍNIMO de sus ítems (no un campo derivado en consultas) | Media docena de sitios lo leen (cocina, caja, admin, stats, ticketera): mantenerlo materializado no rompe a nadie. Se recalcula en cada despacho de bulk; avanzar la orden completa arrastra todos sus ítems al mismo estado. Anulada sigue siendo estado solo de la orden. |
| 12 | Despacho parcial parte el ítem en dos filas (mismas snapshots, estados distintos) | Es la única forma de tachar "3 de 5" sin perder de qué orden salió cada porción; el total de la orden y el kardex no se alteran (la anulación devuelve por movimientos, no por filas). |
| 13 | Impresión con impresora de red: el backend renderiza ESC/POS y un PUENTE en el local lo manda a IP:9100 (modo "puente") | Una página web no puede hablarle directo a una impresora, y el backend en Railway no alcanza la red del local. El puente (stdlib de Python, cero instalaciones) reusa la cola `impreso=False` que ya existía para /ticketera; si la impresora falla, el ticket queda en cola y se reintenta. |
| 14b | Avanzar la ORDEN solo empuja ítems hacia adelante, nunca los retrocede | Encontrado en la revisión de la sesión: con estado por ítem, "empezar a preparar" en la tarjeta devolvía a la cola porciones ya tachadas por bulk y se cocinaban dos veces. El bulk y el avance por orden conviven solo si ambos respetan el rango del estado. |
| 14c | Los trabajos de impresión (ticket de prueba incluido) salen de la cola al CONFIRMARSE, nunca al servirse | El ticket de prueba se consumía al entregarse a quien imprime: si la impresora no respondía — el caso exacto que el botón diagnostica — el trabajo se perdía y el admin veía "encolado ✔" sin que saliera nada. |
| 14 | El local NO debe depender de una PC: /ticketera en una tablet Android con la app RawBT también atiende la cola ESC/POS (rawbt:base64 vía iframe + enlace con gesto como respaldo) | Decisión del dueño: solo tablets. RawBT hace de driver de la impresora de red en la propia tablet; la misma cola sirve para tablet (RawBT) o PC (puente) — se usa una de las dos. El lanzamiento va por iframe oculto porque navegar la página a un esquema bloqueado la deja "colgada". |
| 15 | Menú editable: quitar un tiempo descuenta lo configurado en `menu_tiempos.descuento_si_se_quita` (snapshot en `orden_menus.omitidos_json`); los agregados (+presa…) viven en `menu_agregados` y entran como `OrdenItem`s con `es_agregado=True` y `plato_id NULL` | Decisión del dueño (2026-09-04): "sin sopa" sí baja un poco el precio, y pedir una sopa aparte cuesta el precio de porción extra (S/ 3). El total sigue siendo del backend: base − descuentos + recargos + extras + agregados, nunca negativo por unidad. Al no ser platos, los agregados no descuentan kardex todavía. |
| 16 | Los colores de las gráficas del Tablero son **azul mayólica `#0f6ea8` (entra) y achiote `#b03a22` (sale)**, no el verde/rojo del resto del sistema | El par verde/rojo que veníamos usando (`#2f6b3a`/`#b03a22`) se valida en ΔE 5.9 bajo protanopia: para una persona con daltonismo (≈8% de los hombres) son el mismo color, y en las barras el color es la ÚNICA pista. El par azul/achiote da ΔE 20.2 y pasa las cuatro pruebas. La escala ABC usa un solo tono en tres pasos (`#7d2515`/`#b03a22`/`#d98b75`), que es lo correcto para algo ordenado A>B>C. Queda pendiente migrar las barras de Finanzas al mismo par. |
| 17 | El pedido se arma POR PERSONA (cada `OrdenMenu` = una persona) con entrega por persona, y un tiempo sin elegir NO bloquea la venta (queda en `pendientes_json`) | Boceto del dueño (2026-10-02): cada persona come distinto y desde la primera tarjeta se programa a todas; el ticket puede salir sin haber elegido el segundo y debe decirlo. Antes era 422 "Falta elegir…". La comanda impresa sigue agrupada por ENTRADAS/SEGUNDOS (decisión previa del dueño); la persona se ve en ticket HTML, caja y cocina. |
| 18 | El equipo entra con nombre + PIN personal y el rol se lee de la base en cada pedido; lo delicado se autoriza con el PIN de un admin en el momento (428 → `X-Autoriza`), no con cambio de sesión | Pedido del dueño (2026-10-29): una sola tablet que comparte la caja y, a futuro, mozos con su propio equipo. Desactivar a alguien o cambiarle el rol vale al toque (no vive en el token). El interruptor `equipo_activo` permitió publicar todo en producción sin cambiar nada hasta que el dueño arme el equipo. Reemplaza la regla «cliente, cocina y ticketera no llevan auth»: cocina y ticketera siguen sin sesión. |
