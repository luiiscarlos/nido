# Anotaciones de diseño · Nido

Decisiones y peticiones confirmadas. Se aplican en la maqueta (`design/nido-muestra.html`) y en el plugin.

## Principio general

- **Nido cambia el layout y los estilos, no las funcionalidades de Mailspring.** Si algo ya existe en la app (p. ej. Redactar en ventana aparte), se mantiene igual y solo se restyla.
- Es un **plugin, no un tema**: tendrá **modo claro y modo oscuro**, siguiendo a Windows por defecto y con opción manual.
- Pensado primero para uso propio y publicable después: nada de datos personales fijos.

## Barra de título de Windows

- **No hay barra de título** (decidido 2026-12-01, sustituye a la barra con icono y nombre): ni icono ni nombre.
- Los botones nativos minimizar / maximizar / cerrar (con Snap Layouts) quedan **siempre arriba a la derecha**, sobre la primera fila de la columna derecha de cada vista, que les deja su hueco; miden lo mismo que esa fila (52 px) y su borde inferior pasa también por debajo de ellos.
- La ventana se arrastra desde las filas de cabecera (zonas vacías de la franja de acciones) y desde el hueco del rail.
- Las ventanas secundarias siguen la misma regla; Redactar en ventana lleva arriba su título («New Message»), que es la zona de arrastre.

## Toolbar y acciones

- La **toolbar desaparece**.
- En la vista principal solo quedan: **Añadir cuenta** y **Ajustes** (pie de la barra lateral), **Redactar** y **Búsqueda**.
- El resto de acciones va a Ajustes, a una página propia, al clic derecho o al hover de la fila (ver tabla en la maqueta).

## Barra lateral y cuentas

- Se mantiene el modelo unificado de Mailspring:
  - **Bandeja de entrada** junta todas las cuentas y se **despliega en árbol** con una entrada por cuenta.
  - Al desplegar, cada cuenta se ve con su **dirección literal** (`example@example.com`), no con un alias.
  - **No leídos** es un **botón simple** (sin desplegar): muestra los no leídos de todas las cuentas.
- Etiquetas/carpetas de cada cuenta agrupadas debajo, bajo la dirección de la cuenta.

## Lista de correos

- Justo **debajo del buscador**: **Seleccionar** a la izquierda (casilla de seleccionar todo; cada fila muestra su casilla al pasar el ratón; con selección aparecen archivar, eliminar y marcar como leído en bloque) y **Filtrar** a la derecha (no leídos, con adjuntos, solo personas). El filtro está siempre visible y es el mismo en bandeja y búsqueda.
- **Icono del remitente** a la izquierda de cada correo: logo del dominio (apple.com → Apple, netflix.com → Netflix…) o iniciales si es una persona.
- Se puede **activar/desactivar** en Ajustes › Apariencia («Mostrar icono del remitente»).

## Lector (correo abierto)

- La barra de acciones va **en la parte superior** del lector (primera línea), debajo el asunto y, **bajo el asunto**, el **remitente con su dirección** y justo debajo **«Para: …»** (como ya hace Mailspring), en la misma franja que las etiquetas y los iconos de la derecha.
- Las acciones que Mailspring tenía en la toolbar **siguen existiendo encima del correo abierto**: archivar, spam, eliminar, destacar, marcar como no leído, mover a carpeta, etiquetar y posponer, más el botón Responder.
- A la derecha de la cabecera, como en la app original: **imprimir**, **expandir/contraer el hilo** y **abrir en ventana nueva**. Debajo del asunto, las etiquetas del hilo (p. ej. «Bandeja de entrada»).
- Los mensajes de un hilo deben **distinguirse bien**, pero **sin tarjetas** (se probaron y no gustaron): línea separadora más marcada entre mensajes, plegados en tono apagado.
- **Línea separadora visible** entre el listado de correos y el contenido del correo (en claro y en oscuro), **sin cambiar el color de fondo de la app** (un intento lo cambió y no gustó).
- Cabecera bajo el asunto: **línea 1** remitente + «Para:» a la izquierda y **fecha completa** a la derecha; **línea 2** las etiquetas (pills, que gustan y no cambian de estilo) a la izquierda y los botones a la derecha: modo claro/oscuro **solo del contenido del correo**, imprimir, expandir hilo, abrir en ventana nueva.
- El botón de modo del correo **solo aparece si la app está en modo oscuro**; en modo claro no se muestra.
- En cada mensaje: botón **Responder** y un **menú** (responder a todos, reenviar, imprimir, descargar adjuntos, ver original, bloquear remitente).

- Barra superior del lector: **Responder a la izquierda**, el resto de botones **justificados a la derecha**.
- Textos largos (extractos de mensajes plegados, carpetas…) **siempre truncados con «…»**; nunca scroll horizontal innecesario (ni en el lector ni en la barra lateral).
- Correo **sin leer**: al pasar el ratón, **«Marcar como leído»** aparece como primera acción del grupo de hover (junto a archivar, eliminar y posponer). Se probó siempre visible y quedaba tapado por el grupo; descartado.

## Menú inferior

- **Encima de Redactar**, una barra pequeña con **Contactos y Actividad solo como iconos** (con tooltip).
- El **menú inferior** (Añadir cuenta · Ajustes) debe estar **en todas las vistas**, también en Ajustes (allí incluye también los iconos de Contactos y Actividad).
- **Actividad y Contactos no van dentro de Ajustes**: se acceden desde la vista principal (menú inferior).
- Atajo de búsqueda: **Ctrl K** (no Ctrl F).

## Contactos

- **Accesible desde la vista principal** (menú inferior).
- La vista de contactos debe estar bien diseñada: lista alfabética con buscador, ficha con datos y conversaciones con esa persona, acciones Escribir / Editar / Copiar correo.
- Botón **«Nuevo»** para crear contacto y **formulario** (nombre, correo, teléfono, empresa, notas) con validación; el mismo formulario sirve para editar.

## Redactar

- **Ventana aparte**, como ya hace Mailspring. Solo se cambia su aspecto.

## Ajustes

- La página de Ajustes **ocupa toda la ventana**: sin el panel lateral de correos (ni carpetas ni Redactar), solo la navegación de ajustes y un «Volver al correo».
- La **lista lateral de ajustes y las pestañas** (segmentados) deben tener el **mismo estilo**: mismo estado activo, radio y tipografía.
- En la cabecera del correo no hace falta «hilo de N».

## Firmas

- **Varias firmas por cuenta** (p. ej. cuenta 1: una por defecto y otra profesional).
- Una firma marcada **por defecto** por cuenta; las demás se eligen al redactar.
- Cada firma tiene **texto arriba, una imagen en medio y texto abajo**.

## Estados

- **Bandeja vacía**: el primer diseño no convenció. Ahora es un único estado que ocupa lista + lector (sin «Nada seleccionado» duplicado), con «Entrada» enorme en peso fino, resumen de pospuestos, acciones discretas y contadores de la barra lateral a cero.
- **Todos los estados vacíos con el mismo tratamiento**: icono en círculo, título en Bricolage fino, texto útil y, si tiene sentido, una acción (Redactar, Quitar filtros, Limpiar búsqueda, Nueva firma). Nunca dos estados vacíos a la vez (si la lista está vacía, el lector queda en blanco).
- Diseñar siempre **estados vacíos, de carga y de error** donde haga falta (lista, búsqueda, carpetas, sincronización, cuenta desconectada, envío fallido, subida de imagen…).

## Estilo visual

- **Tipografía aprobada**: Bricolage Grotesque (títulos, peso variable) + Inter (interfaz). El **peso indica el estado** (no leído más grueso; el título de carpeta engorda con los no leídos).
- **Acento**: el naranja se descarta. Elegido **blanco en modo oscuro / negro en modo claro**.
- **Paleta general**: aún no convence del todo; pendiente de revisar los grises (cálidos / neutros / fríos).
  - 2026-12-02 (oscuro): **negro y grises neutros**, sin tinte; punto medio entre «Carbón» y «Casi negro» del artefacto «Nido · Tema oscuro». Fondos #0d0d0d (barra lateral y raíl) / #141414 (lista y lector), hover #1e1e1e, elegido #292929, líneas #222222; texto #ececec / #a3a3a3 / #8a8a8a; acento #ececec. El claro sigue sin revisar.

## Cambio de enfoque: fork (2026-11-19)

- El plugin se queda corto (solo reestiliza, no puede tocar la barra de título ni el layout). Se decide **hacer un fork de Mailspring**.
- **Solo para uso propio** (no se publica): no hace falta renombrar ni firmar.
- 2026-12-12: el repo pasa a **público** en GitHub (v0.4.0). Autor de los commits: luiiscarlos con el correo noreply; nada de datos personales en lo que se sube. El instalador sigue sin firmar.
- **Versión congelada**: se parte de la etiqueta **1.26.2** (la instalada) y no se fusionan versiones nuevas.
- Se mantiene la regla: cambiar layout y estilos, no funcionalidades; lo nuevo sigue en «Pendiente de discutir».
- 2026-12-07: hechos los cambios de estilo, se levanta la regla. Se pueden arreglar, modificar y crear funcionalidades; lo nuevo se pregunta antes.

## Base técnica (enfoque plugin, sustituido por el fork)

- Partir del starter oficial: https://github.com/Foundry376/Mailspring-Plugin-Starter.git
- Código en `src/` (TS/JSX) compilado a `lib/` con `npm run build`; `lib/` se sube al repo para poder instalar el plugin.
- Estilos en `styles/*.less` (Mailspring los carga solo, con `ui-variables` y `ui-mixins`).
- `windowTypes`: `default` (ventana principal) y `composer` (Redactar); valorar `thread-popout` para «Abrir en ventana nueva».

## Sin menú de la app (2026-11-19)

- El fork **sustituye** al Mailspring instalado.
- El **menú de la app desaparece**. Cada opción pasa a un sitio concreto (tabla «Dónde va cada cosa del menú» en la maqueta).
- **Barra de apps a la izquierda** (como Outlook), a la izquierda de la barra lateral: Correo, Calendario, Contactos, Actividad y, abajo, Ajustes. Sustituye a los iconos encima de Redactar y al botón Ajustes del pie. Está en todas las vistas, también en Ajustes.
- **Calendario** (el «Calendar Preview» de Mailspring) se abre desde esa barra.
- **Salir**: solo desde el icono de la bandeja del sistema.
- **Herramientas de desarrollador**: Ajustes › Avanzado, en un bloque «Desarrollador».
- **Sincronizar ahora**: línea de estado en el pie de la barra lateral («Sincronizado hace 1 min» + ↻), encima de Añadir cuenta.

## Pendiente de decidir

- Avisos agrupados (una fila por remitente automático): funcionalidad nueva; confirmar si se mantiene.

## Decidido (2026-11-19)

- Grises: se implementan los de la maqueta y se ajustan en la app real.
- «Seleccionar» y «Filtrar» bajo el buscador entran en la fase 5 (Filtrar es funcionalidad nueva aprobada).

## Decidido (2026-11-26)

- Barra lateral: arriba, bandejas de todas las cuentas sin desplegar; el usuario elige cuáles ve y su orden en «Choose & Reorder Mailboxes…» (menú de cuentas, cuadro bloqueante, arrastrar o flechas). Visibles por defecto: All Inboxes, Unread, Starred, Snoozed, All Sent, All Drafts y la entrada de cada cuenta. Debajo, cada cuenta se despliega con Inbox, Drafts, Sent, Spam, Trash, All Mail y sus etiquetas/carpetas. Guardado local en `nido.sidebar.mailboxes`.
- «Flagged» = Important: en Mailspring Starred y Flagged son el mismo flag de IMAP.
- To or CC, Attachments y Today son vistas nuevas (fuera de Papelera y Spam), en el núcleo (`NidoQueryPerspective` en `mailbox-perspective.ts`) para que se restauren al reiniciar. To or CC busca la dirección principal y los alias de cada cuenta en el índice local, cuya columna de destinatarios incluye Cc (comprobado con correos reales). To or CC y Attachments vuelven a consultar SQL ante cada cambio, porque el filtro de búsqueda no se puede evaluar en JS. Today cambia de día a medianoche.

## Decidido (2026-11-29)

- Franja de acciones (sustituye a «la toolbar desaparece» y a la barra superior del lector): en Correo, una fila sobre barra lateral, lista y lector. A la izquierda, plegar la barra lateral (Ctrl+B; Ctrl+Shift+B es CCO en Redactar) y, con hilos marcados, «N selected ✕»; Redactar y después las acciones, justificadas a la izquierda y con texto según el ancho (2026-12-01: Redactar pasa de la derecha a la izquierda; la maqueta sigue con él a la derecha). Sin texto de destino cuando no hay selección («Esta conversación» se sobreentiende). Elegida entre seis propuestas (concepto 1).
- Con hilos marcados, las acciones actúan sobre ellos aunque haya un hilo abierto.
- 2026-12-01 (sustituye a «justificadas a la izquierda y con texto»): las acciones son **solo iconos** (el nombre va en el tooltip, sin chevron en Mover y Etiquetar) y van **centradas** en el hueco entre Redactar, a la izquierda, y los botones nativos de Windows, a la derecha. En la franja quedan archivar, spam, eliminar · destacar, no leído · mover, etiquetar · posponer. **Anclar, compartir e imprimir** salen de la franja y viven en el menú «Más» de cada mensaje. Redactar lleva texto y pasa a solo icono cuando no cabe.
