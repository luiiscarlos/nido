# Plan de implementación · Nido

Objetivo: llevar **todo el diseño** de la maqueta (`design/nido-muestra.html`) al fork de Mailspring 1.26.2: sistema visual, layout de la ventana y las 11 pantallas. Se cambian **layout y estilos**; ninguna funcionalidad de Mailspring se pierde. Lo que en la maqueta es **funcionalidad nueva** no se implementa todavía: queda en *Pendiente de discutir* de cada fase. (2026-12-07: terminado el diseño, se levanta la regla; ahora también se arreglan, modifican y crean funcionalidades.)

Fuentes de contexto:
- Maqueta: `design/nido-muestra.html` (pantallas: Bandeja, Hilo abierto, Avisos agrupados, Redactar, Búsqueda, Bandeja vacía, Añadir cuenta, Ajustes, Actividad, Contactos, Estados; más el sistema de diseño y la tabla «Dónde va cada cosa de la toolbar»).
- Decisiones de diseño: [anotaciones.md](anotaciones.md). Producto y principios: [PRODUCT.md](../../PRODUCT.md).
- Reglas del repo (ramas, commits): [NIDO.md](../../NIDO.md).
- Primera pasada con el plugin y lo aprendido: [examen-fase1.md](examen-fase1.md).

## Reglas

1. **Editar donde vive.** Cada zona se cambia en su propio archivo: `app/static/style/` (núcleo) o `app/internal_packages/<paquete>/styles/`. Nada de capas que sobrescriban (evita el problema de especificidad del plugin).
2. **Tokens en los temas.** Colores y tipografía en `ui-variables.less`: claro en `app/static/style/base/`, oscuro en `app/internal_packages/ui-dark/styles/`. «Como Windows» lo da el tema `ui-automatic`. Los demás temas no se tocan.
3. **Mover sí, quitar no.** Con el fork se puede reubicar lo que ya existe (TS/React) para lograr el layout de la maqueta. Si algo se oculta, su función sigue accesible (atajo, menú, clic derecho u otro sitio). Sin alternativa, no se oculta.
4. **Funcionalidad nueva → pendiente.** Si un elemento de la maqueta no existe en Mailspring, se anota y no se implementa.
5. **Cada fase se prueba con `npm start`** en claro y en oscuro, con un commit por fase en `develop` (`style(<zona>)` si solo es LESS, `feat(<zona>)` si cambia el layout).

Leyenda: ⬜ por hacer · 🟨 en curso · ✅ probado · ⛔ bloqueado

---

## Fase 0 · Base del fork — 🟨

- [x] Importar Mailspring 1.26.2; ramas `main` y `develop`; reglas en `NIDO.md`.
- [ ] `npm install` y arrancar con `npm start` en Windows.
- [ ] Quitar el plugin antiguo de `%APPDATA%\Mailspring\packages\nido` para que no se mezcle con el fork.
- [ ] **Desactivar el autoactualizador** (`AutoUpdateManager` en `app/src/browser/application.ts`): Nido sustituye a Mailspring y, si no, se instalaría la versión oficial encima.
- [ ] Revisar plugins instalados: `mailspring-avatars` (avatares) se mantiene; los temas `Apple` y `mailspring-minimalist` no deben estar activos.

## Fase 1 · Sistema de diseño — ⬜

Valores de la maqueta (bloque `:root` y sección «Paleta / Escala tipográfica / Componentes»).

- [ ] Paleta gris cálido claro y oscuro (`--g0…--g3`, `--seam`, `--ink`, `--mut`, `--dim`, `--body`, `--line`) → `ui-variables`.
- [ ] Colores de cuenta (`--est`, `--per`) y estados (`--warn`, `--bad`).
- [ ] Acento monocromo «grafito»: `#1d1c19` en claro, `#eeeae0` en oscuro. Solo para no leídos, Redactar, selección y foco.
- [ ] Fuentes Bricolage Grotesque (títulos) e Inter (interfaz) en `app/static/fonts/` (OFL).
- [ ] Escala: título de carpeta Bricolage 40 · asunto en lector Bricolage 30/560 · páginas Bricolage 28/300–500 · interfaz Inter 13 · 400/660 · metadatos Inter 12 con cifras tabulares.
- [ ] «El peso es el estado»: no leído 660, leído 400.
- [ ] Componentes base: botones píldora (`pill`, `pill pri`), botones de icono planos, interruptores, segmentados, iconos de trazo 1,6 px.

Decidido (2026-11-19): se empieza con los grises de la maqueta y se ajustan viéndolos en la app real.

**Pendiente de discutir:** selector de acento (la maqueta ofrece cobalto, pino, ciruela, grafito, naranja).

## Fase 2 · Ventana y barra de título — ⬜

En Windows la ventana usa marco nativo (`frame: process.platform !== 'darwin'` en `app/src/browser/window-launcher.ts`). `app/src/sheet-toolbar.tsx` ya tiene controles propios (`.toolbar-window-controls`).

- [ ] Ventana sin marco en Windows y barra mínima: icono a la izquierda, «Mailspring» centrado, minimizar / maximizar / cerrar a la derecha. Nada más.
- [ ] Arrastre, doble clic para maximizar, redimensionado por los bordes y Aero Snap.
- [ ] Misma barra en Redactar y demás ventanas secundarias.

## Fase 3 · Fuera la toolbar — ⬜

La toolbar desaparece como barra; cada acción va al sitio que marca la tabla de la maqueta y conserva su atajo.

| Antes en la toolbar | Ahora |
|---|---|
| Redactar | Botón de acento arriba de la barra lateral (`Ctrl N`) |
| Buscar | Campo encima de la lista (`Ctrl K`) |
| Archivar · Eliminar · Posponer | Hover de la fila y cabecera del lector |
| Spam · Destacar · No leído · Mover · Etiquetar | Barra de iconos del lector y clic derecho en la lista |
| Imprimir · Abrir en ventana · Expandir hilo | Iconos a la derecha de la cabecera del correo |
| Actividad · Contactos · Calendario · Ajustes | Barra de apps a la izquierda |
| Menú de la app | Se elimina; cada opción va a su sitio (tabla completa en la maqueta, «Dónde va cada cosa del menú y de la toolbar») |

- [ ] Reubicar cada acción existente según la tabla.
- [ ] Quitar el menú de la app en Windows (`app/menus/win32.js` y el botón de menú de `sheet-toolbar.tsx`). Salir queda solo en el menú del icono de la bandeja del sistema (ya existe).
- [ ] Atajos de búsqueda: `Ctrl K` (correo) y `Ctrl F` (dentro del hilo); `F5` sincroniza.

## Fase 4 · Barra lateral — ⬜

- [ ] **Barra de apps** (56 px) a la izquierda de la barra lateral: Correo (con no leídos), Calendario, Contactos, Actividad y, abajo, Ajustes. Visible en todas las vistas.
- [ ] Arriba de la barra lateral: botón Redactar.
- [ ] Árbol: Bandeja de entrada (despliega una entrada por cuenta con su dirección literal y punto de color) · No leídos (sin desplegar) · Destacados · Pospuestos · Enviados · Borradores · Más (Importantes, Todos, Spam, Papelera).
- [ ] Debajo, etiquetas/carpetas agrupadas por cuenta bajo la dirección.
- [ ] Filas redondeadas, contadores tabulares, no leídos en negrita, sin scroll horizontal, textos truncados.
- [ ] Pie fijo: estado de sincronización («Sincronizado hace 1 min» + botón sincronizar) y Añadir cuenta.

Archivos: `app/internal_packages/account-sidebar/`, `app/static/style/components/outline-view.less`.

## Fase 5 · Lista de correos — ⬜

- [ ] Cabecera: título de la carpeta en Bricolage 40 (engorda con los no leídos), contador y ámbito; buscador en píldora con `Ctrl K`.
- [ ] Filas en 2 líneas siempre: remitente · hora / asunto — extracto. Fijar el modo estrecho (`thread-list-narrow-style-width` en `thread-list.tsx`).
- [ ] Punto de cuenta en vistas unificadas; clip si hay adjuntos; contador de hilo.
- [ ] No leído 660 con punto de acento; leído 400; hover y selección en grises.
- [ ] Acciones de hover existentes (archivar, eliminar, posponer) en grupo flotante redondeado.
- [ ] «Seleccionar» bajo el buscador: casilla de seleccionar todo, casillas al pasar el ratón, acciones en bloque (archivar, eliminar, marcar como leído) y menú (leídos, no leídos, destacados, sin destacar, marcar todo como leído). Reutiliza comandos existentes.
- [ ] «Filtrar» a la derecha: no leídos, con adjuntos, solo personas; el mismo en bandeja y búsqueda. **Funcionalidad nueva, aprobada el 2026-11-19.**
- [ ] Avatares a 32 px. Separador visible entre lista y lector, sin cambiar el fondo.
- [ ] Aviso «Deshacer» (toast) con el estilo de Nido.

Archivos: `app/internal_packages/thread-list/`.

**Pendiente de discutir:** ordenar la lista (botón «Ordenar» con menú y alternador ascendente/descendente junto a «Filter», cola 2026-11-27); «Marcar como leído» en el hover; avisos automáticos agrupados (pantalla «Avisos agrupados»); icono del remitente por dominio.

## Fase 6 · Lector (hilo abierto) — ⬜

- [ ] Línea 1: barra de acciones, Responder a la izquierda; archivar, spam, eliminar | destacar, no leído | mover, etiquetar | posponer a la derecha.
- [ ] Asunto en Bricolage 30.
- [ ] Remitente con dirección y «Para:» a la izquierda, fecha completa a la derecha.
- [ ] Etiquetas en pills neutras a la izquierda; imprimir, expandir hilo y abrir en ventana a la derecha.
- [ ] Mensajes previos plegados en una línea en tono apagado; el último entero. Separación por línea, sin tarjetas.
- [ ] Por mensaje: Responder y menú (responder a todos, reenviar, imprimir, descargar adjuntos, ver original, bloquear remitente).
- [ ] Área «Responder a…» al pie. Banner de traducción con la paleta neutra.
- [ ] Sin «hilo de N» en la cabecera.

Archivos: `app/internal_packages/message-list/`, `app/internal_packages/translation/`.

**Pendiente de discutir:** botón de modo claro/oscuro solo del correo (solo visible con la app en oscuro; existe el ajuste `reading.emailRenderMode`).

## Fase 7 · Estados — ⬜

- [ ] Bandeja vacía: un único estado que ocupa lista + lector, «Entrada» enorme en peso fino, «Todo al día», resumen de pospuestos, acciones discretas, contadores a cero.
- [ ] Mismo tratamiento para todo vacío: icono en círculo, título en Bricolage fino, texto útil y acción si tiene sentido (sin resultados, carpeta vacía, ningún correo abierto).
- [ ] Carga con esqueletos y progreso; sin conexión; cuenta que deja de sincronizar (aviso + marca en el árbol); envío fallido.
- [ ] Nunca dos estados vacíos a la vez.

Clases: `.empty-state`, `.perspective-empty-state`, `.syncing-list-state`, `.notice`.

## Fase 8 · Ajustes — ⬜

- [ ] Ocupa toda la ventana: sin barra de carpetas, solo navegación de ajustes, «Volver al correo» y el pie (Contactos, Actividad, Añadir cuenta, Ajustes).
- [ ] Secciones agrupadas como en la maqueta. Correo: General, Cuentas, Firmas, Plantillas, Reglas, Carpetas. Interfaz: Apariencia (incluye temas), Notificaciones, Atajos. Sistema: Suscripción, MCP, Avanzado (incluye el bloque Desarrollador del antiguo menú), Acerca de (versión, ayuda, licencia).
- [ ] La lista lateral y los segmentados con el mismo estado activo, radio y tipografía.
- [ ] Controles (interruptores, selects, campos) con el estilo de Nido.
- [ ] Apariencia: Como Windows / Claro / Oscuro (temas existentes) y panel de lectura Derecha / Abajo / Oculto (ajuste existente).

Archivos: `app/internal_packages/preferences/`.

**Pendiente de discutir:** sección «Acciones de correo» (elegir dónde aparece cada acción); densidad Cómoda/Compacta; «Solo de personas» en notificaciones; editor de firma texto/imagen/texto (Mailspring ya tiene varias firmas y firma por defecto por cuenta; solo cambia el editor); foto de perfil de Google en el avatar de la cuenta (Mailspring descarta `picture` al dar de alta la cuenta y `Account` no tiene campo; las cuentas ya añadidas tendrían que volver a autenticarse).

## Fase 9 · Añadir cuenta — ⬜

- [ ] Flujo de tres pasos de la maqueta (Proveedor · Acceso · Sincronización) aplicado al onboarding existente, con la tipografía y los grises de Nido.
- [ ] Accesible desde el pie de la barra lateral.

Archivos: `app/internal_packages/onboarding/`.

## Fase 10 · Calendario, Actividad y Contactos — ⬜

Las tres se abren desde la barra de apps, dentro de la ventana principal.

- [ ] Calendario: el «Calendar Preview» existente (`app/internal_packages/main-calendar/`) como página: calendarios por cuenta, mini mes, vistas Día / Semana / Mes, ficha de evento e invitaciones pendientes.
- [ ] Actividad: reestilizar la vista existente (aperturas y clics) como página de Nido.
- [ ] Contactos: lista alfabética con buscador y ficha con datos; acciones Escribir / Editar / Copiar correo; formulario Nuevo/Editar con validación (sobre lo que ya hace Mailspring).

**Pendiente de discutir:** conversaciones en la ficha del contacto; renombrar y crear calendarios (el motor `mailsync.exe` no tiene tareas de calendario: o nombre local guardado en Nido, que no crea ni sincroniza, o añadir las tareas al motor en C++). Historial de importaciones .ics (local: archivo, fecha, calendario y eventos creados) con «Importaciones…» en el menú de opciones para borrar una importación entera con DestroyEventTask; no se entera de ediciones a mano ni se sincroniza.

## Fase 11 · Redactar — ⬜

- [ ] Ventana aparte con la barra mínima.
- [ ] Campos De (select de cuenta), Para (chips), Asunto; cuerpo con la tipografía de Nido.
- [ ] Barra inferior: Enviar (acento), adjuntar, seguimiento de apertura, envío programado y resto de opciones existentes.

Archivos: `app/internal_packages/composer/`.

## Fase 12 · Revisión final — ⬜

- [ ] Recorrer las 11 pantallas en claro y oscuro contra la maqueta.
- [ ] `DESIGN.md` con el sistema resultante.
- [ ] Reunión para decidir los *Pendiente de discutir*.
- [ ] Merge `develop` → `main` con etiqueta `v0.1.0`.

---

## Riesgos

- Versión congelada: sin parches de seguridad de Mailspring posteriores a 1.26.2.
- Ventana sin marco en Windows: arrastre, redimensionado, Aero Snap y menú del sistema.
- Quitar la toolbar toca componentes que usan otros paquetes (botones inyectados en `sheet-toolbar`); revisar cada uno al reubicarlo.
- `mailsync` (motor de sincronización) es binario aparte; no se toca.

## Cómo probar

1. `npm install` en la raíz del repo.
2. `npm start` (modo desarrollo, datos en `Mailspring-dev`).
3. Recargar con `Ctrl+R` o *Developer › Reload* tras cambios de estilo. Probar en claro y en oscuro.
