# Nido · sistema de diseño

Lo que está implementado en el fork (Mailspring 1.26.2). La maqueta de referencia es `design/nido-muestra.html`; las decisiones, `docs/nido/anotaciones.md`.

## Tokens

Viven en `ui-variables.less`: tema claro en `app/static/style/base/`, oscuro en `app/internal_packages/ui-dark/styles/`. Los componentes usan los nombres, nunca los valores.

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `@background-secondary` | `#f4f3ef` | `#191917` | Ventana, rail, barra de título |
| `@background-primary` | `#fbfaf7` | `#1f1f1d` | Paneles: barra lateral, lista, lector, franja superior, Ajustes |
| `@background-hover` | `#efede8` | `#282825` | Hover |
| `@background-selected` | `#e3e1da` | `#33332f` | Selección, activo, borde principal |
| `@border-color-secondary` | `#e1dfd8` | `#2e2e2a` | Separadores |
| `@text-color` | `#1d1c19` | `#eeeae0` | Texto (y acento monocromo) |
| `@text-color-subtle` | `#57534b` | `#a8a397` | Texto secundario |
| `@text-color-very-subtle` | `#6e695f` | `#958f84` | Metadatos |
| `@accent-primary` | `#1d1c19` | `#eeeae0` | No leídos, Redactar, selección de controles |
| `@color-error` | `#c2362c` | `#e5544b` | Solo errores |

- El acento es monocromo. El del sistema operativo es opcional (`core.appearance.useSystemAccent`, desactivado por defecto).
- Donde hace falta un color LESS (para `darken()`), el acento se escribe como `@text-color`; `@accent-primary` es una variable CSS.
- Enlaces en oscuro: `#82a7cc`, porque el acento marfil es igual al texto.

## Tipografía

- **Inter** (interfaz) y **Bricolage Grotesque** (titulares), variables, con licencia OFL, en `app/internal_packages/custom-fonts/fonts/`.
- `@font-family` = Inter; `@font-family-heading` = Bricolage.
- **El peso es el estado:** no leído 660, leído 400.
- Titulares: carpeta de la lista 40 (peso 300–750 según no leídos), asunto del lector 30/560, título de Actividad 30/400, rango del calendario 34/400, título de Ajustes 30/300 y de página 28/500, estados vacíos 26/300.

## Forma

- Botones, filas de la barra lateral, píldoras de etiqueta, desplegables: radio completo (`999px`).
- Avisos y teselas: 12–14 px. Campos de texto: 10 px.
- Sin el estilo cuadrado que Mailspring aplicaba en Windows (`mixins/windows.less` y `body.platform-win32`).
- Sin tarjetas para los mensajes del hilo: separador de 1 px.

## Controles

- **Botones:** `<button>` siempre (nunca `div.btn`), en píldora. El de énfasis usa el acento, sin el degradado azul de Mailspring.
- **Casillas:** nativas, 15 px, con el acento (`accent-color`). En Ajustes son **interruptores** (36×20, perilla de 14 px).
- **Campos:** borde de 1 px y radio de 10 px; el foco cambia el color del borde. `color-scheme` sigue al tema para que los controles nativos y el scroll vayan en oscuro.
- **Buscadores:** píldora de 34 px en `@background-hover`; el de la lista muestra la pista `Ctrl K`.
- **Segmentados** (calendario, Actividad): píldoras dentro de un contorno de 1 px; el activo en `@background-selected`.
- **Etiquetas:** píldoras neutras de 11,5 px en todas partes (no los colores de Gmail).
- **Placeholders y metadatos:** `@text-color-very-subtle` sólido (sin opacidad), ≥ 4,5:1.

## Iconos

Lucide (`lucide-react` 1.67.0), trazo 1,6. `RetinaImg` traduce los mapas de bits monocromos a Lucide con la tabla de `app/src/components/nido-icons.tsx`; lo que no está en la tabla sigue como estaba.

## Layout

- **Barra de título** (Windows): `titleBarOverlay` con los botones nativos; icono a la izquierda y «Nido» centrado (`app/src/window-titlebar.tsx`).
- **Barra de apps** (56 px): Correo, Calendario, Contactos, Actividad y Ajustes (`app/src/app-rail.tsx`). Sustituye al menú de la app; Salir queda en la bandeja del sistema.
- **Lista (controles):** Seleccionar y Filtrar bajo el buscador; acciones al pasar el ratón en una píldora flotante.
- **Franja de acciones (Correo):** las vistas de correo (`Threads`, `Drafts` y el lector de un panel) pintan una sola fila sobre todas sus columnas (`ColumnToolbar` con `band`, `app/src/sheet.tsx`): plegar la barra lateral (Ctrl+B, recordado en `core.workspace.hiddenLocations`), «N selected ✕» si hay hilos marcados, las acciones con texto según el ancho y Redactar en píldora de acento a la derecha. Con hilos marcados las acciones actúan sobre ellos; si no, sobre el hilo abierto. El resto de vistas pinta una fila por columna; una columna sin controles no pinta fila (Actividad, Ajustes). Sin botón de volver en Ajustes: el rail da acceso a todo.
- **Paneles:** barra lateral, lista y lector usan `@background-primary`, separados por una costura de 1 px que llega hasta la barra de título; solo el rail y la barra de título van en `@background-secondary`.
- **Anchos por defecto:** barra lateral 236, lista 380, lista de contactos 320 (`app/src/sheet.tsx`); si el usuario redimensiona, manda lo suyo.
- **Barra lateral:** sin fila de controles (Redactar está en la franja); Inbox, Unread, Starred, Snoozed, Sent y Drafts a la vista; el resto, plegado en «More». Las carpetas estándar usan el nombre de su rol en el idioma de la app. Pie: «Synced hace X» + ↻ y Añadir cuenta.
- **Lista:** cabecera con el título de la carpeta en Bricolage 40 (el peso crece con los no leídos), contador y ámbito; en búsqueda, «Search N» y las coincidencias marcadas. Filas de dos líneas («asunto — extracto»), 64 px.
- **Lector:** sus acciones están en la franja de acciones, agrupadas con separadores de 1×18; Responder va en cada mensaje. Una sola superficie, márgenes de 40, separador bajo el asunto; sin hilo, «Ningún correo abierto». El modo oscuro del correo solo actúa con la app en oscuro.
- **Icono del remitente:** opcional (Ajustes › Apariencia, desactivado por defecto); activa o desactiva el plugin `mailspring-avatars` en caliente.
- **Contactos:** como Correo. La lista llega arriba con la cabecera de la del correo (fila vacía de 52 px, «Contactos» a 24, «Origen · N contactos», buscador, Seleccionar y el embudo de Filtrar con el origen) y secciones por letra fijas al hacer scroll (sin virtualizar, hasta 1.000). Sobre la ficha, la franja: «Nuevo contacto» en la píldora de Redactar (menú de cuentas si hay varias) y las acciones como iconos centrados, apagadas cuando no aplican. La ficha es como el lector (nombre a 30/560, filas con icono y Copiar, conversaciones con esa persona); el formulario usa los campos de 40 px y los botones de 32 px de la maqueta. Clic derecho: el menú del correo, con Seleccionar arriba.
- **Actividad:** sin la barra lateral del correo.
- **Ajustes:** navegación en columna con el título «Preferences», agrupada en Mail / Interface / System; título por página y una columna de filas (etiqueta a la izquierda, control a la derecha).
- **Redactar:** From / To / Subject, sin firma por defecto.
- **Onboarding:** sigue el tema activo.
- **Movimiento:** con `prefers-reduced-motion`, los cambios de estado son instantáneos.
