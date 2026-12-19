# Cola de tareas

Detalle de cada bloque en `plan/03-diseno.md`.

- [ ] Probar con Gmail real (lo hace Luis): parar una descarga a mitad, abrir sin conexión un correo precargado y añadir una cuenta mientras otra se descarga
- [~] Primer release (`v0.1.0`, solo para Luis): fijar las acciones de la CI a SHA, tope de lectura de las respuestas de Gmail, datos de desarrollo aparte (`app.nido.dev`) y probar `release.yml` con un tag real
- [ ] Antes de la primera release para otras personas: avisos de licencias de terceros (incluidas las fuentes, OFL-1.1)
- [ ] Bandeja de salida: enviar sin conexión, en dos bloques (`plan/04-bandeja-de-salida.md`)

## Hechas

- [x] i18n: la ventana recibe los errores como código y los traduce en `ui/src/errors.ts`; los textos de `Error` pasan a inglés · `feat/errores-traducibles`
- [x] Marca: el pájaro de origami de nido-electron en el favicon, la pantalla sin cuentas, la app y el instalador · `feat/marca` (#66)
- [x] «Archivar» solo se ofrece si la conversación está en la bandeja, y «Devolver a la bandeja de entrada» si está archivada, en cualquier vista · `fix/archivar-archivadas` (#65)
- [x] En papelera y spam, la fila de una conversación se resume solo con los mensajes que están allí · `fix/fila-papelera` (#64)
- [x] Ventana estática: sin rebote al desplazar de más, texto seleccionable solo dentro de un correo y en los campos, y nunca el menú del navegador · `fix/ventana-estatica` (#63)
- [x] Diseño F: panel de lectura a la derecha, abajo u oculto, con la fila de una línea · `feat/panel-lectura` (#62)
- [x] Diseño E: «Reenviar como adjunto» en la lista y el lector · `feat/reenviar-adjunto` (#61)
- [x] Diseño E: orden y filtros de la lista, y «Etiquetar como» en el menú contextual · `feat/orden-filtros` (#60)
- [x] Diseño D: «Etiquetar como» en la franja, con búsqueda y estado marcada o parcial · `feat/etiquetar` (#59)
- [x] Guardar correo ya no se frena al crecer la base: el índice de búsqueda se busca por número de fila · `fix/guardado-lento`
- [x] Diseño C: recuento «N mensajes» en la cabecera de la lista y contadores de no leídos solo con lo que hay en cada buzón · `feat/recuento-mensajes`
- [x] Diseño B: diálogo para elegir y reordenar bandejas · `feat/reordenar-bandejas`
- [x] Nombre del remitente en los correos que se envían · `feat/nombre-remitente`
- [x] «Responder» en un mensaje propio va a quienes lo recibieron, y «Sincronizado ahora» ya no se corta · `fix/responder-propio`
- [x] Responder a todos, en el lector y en el menú de la lista · `feat/responder-a-todos`
- [x] Diseño A: fidelidad (franja, «⋯» del mensaje, etiquetas, pie de la barra lateral, pesos, ficha de cuenta, menú «De») · `feat/ui-fidelidad`
- [x] La sincronización automática de las demás cuentas sigue cada 5 minutos mientras una se descarga · `fix/sincronizar-durante-descarga`
- [x] Borradores en Gmail: se guardan al parar de escribir y al cerrar la ventana, y se siguen desde «Borradores» · `feat/borradores` (#50)
- [x] Menú contextual de la lista (sin «Responder a todos» ni «Reenviar como adjunto», que no existen aún) · `feat/menu-contextual` (#49)
- [x] Ajustes de la lista y la franja: acciones centradas al seleccionar, estrella en la fila, desarchivar desde «Archivados», «No es spam» con el icono tachado, paneles proporcionales a la ventana, punto de no leído alineado y «Nido» en Windows · `fix/ajustes-lista`
- [x] Precarga de cuerpos en la app, tras sincronizar cada cuenta · `feat/precarga-cuerpos`
- [x] Cuentas sincronizadas a la vez, y añadir una cuenta sin esperar a la sincronización de otra · `feat/precarga-cuerpos`
- [x] Parar una descarga en curso, para poder añadir otra cuenta o cerrar sesión · `feat/parar-descarga` (#46)
- [x] Sincronizar sola al abrir y cada 5 minutos · `feat/sincronizar-sola` (#45)
- [x] Recuperar de la papelera y del spam, «No es spam» y vista de spam unificada · `fix/recuperar-papelera-spam` (#43)
- [x] Diseño 6/6, primera parte: selección múltiple y spam · `feat/ui-herramientas` (#42)
- [x] Vista «Archivados» con Gmail · `fix/vista-archivados` (dentro de #42)
- [x] Diseño 5/6: ajustes · `feat/ui-ajustes-diseno` (dentro de #42)
- [x] Credenciales de Google solo por `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` (app, CLI e instalador); fuera la variable con la ruta a un JSON y su lectura · `chore/credenciales-google-por-entorno` (#40)
- [x] Diseño de nido-electron 4/6: barra lateral por cuentas (sin el diálogo de reordenar, ver Diseño B) · `feat/ui-barra-cuentas` (#38)
- [x] Diseño de nido-electron 3/6: lector (sin «⋯» ni etiquetas, ver Diseño A) · `feat/ui-lector-diseno` (#37)
- [x] Diseño G: formato de los correos HTML y cuerpo según el tema · `feat/formato-html` (#44)
- [x] Diseño de nido-electron 2/6: lista · `feat/ui-lista-diseno` (#36)
- [x] Diseño de nido-electron 1/6: marco (ventana sin barra de título, columnas, tokens) · `feat/ui-marco`
- [x] Lista de mensajes virtualizada (plan 02, bloque D) · `feat/ui-lista-virtual`
- [x] Diseño 3/3 · `feat/ui-ajustes`: página de Ajustes (cuentas, tema, extracto, bandejas visibles y privacidad)
- [x] Diseño 2/3 · `feat/ui-correo`: pantalla de correo con Tailwind y el diseño nuevo; shadcn (Radix) para menú, diálogo y tooltips
- [x] Diseño 1/3 · `feat/ui-tailwind`: Tailwind v4 (sin preflight hasta rehacer las pantallas), tokens de los dos temas y fuentes dentro de la app
- [x] UI 3 · `feat/ui-sesion`: iniciar sesión con Gmail y sincronizar desde la app (comandos `accounts`, `add_account` y `sync`; credenciales de Google incrustadas al compilar con `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`)
- [x] `release.yml`: instaladores de Windows con el CLI de Tauri (sin `tauri-action`) al subir un tag `v*` de `main` (plan 02, bloque C); necesita `client_id`/`client_secret` como secretos de GitHub
- [x] UI 2 · `feat/ui-lector`: lector (texto; HTML saneado con `ammonia` en iframe aislado) y abrir conversación (cuerpos ya guardados; el HTML sin enlaces ni imágenes; bajar del servidor llega con el login de la UI 3)
- [x] UI 1 · `feat/ui-lectura`: puente núcleo→UI (comandos de Tauri `views` y `threads`, texto limpio de caracteres de control y bidi) y estructura de tres paneles con los tokens oscuros de la maqueta (barra lateral, lista de conversaciones con fijadas, panel de lectura vacío)
- [x] Esqueleto de Tauri: `tauri/` (ventana que llama a un comando del núcleo, permisos y CSP mínimos, instancia única) y `ui/` (React, TypeScript, Vite); CI con Node, `npm audit` y licencias de npm, y librerías de WebKit en Ubuntu (rama `feat/tauri-esqueleto`)
- [x] Fase 11 · `feat/cuerpos`: guardar cuerpos cifrados (descarga bajo demanda y precarga acotada), búsqueda local también en cuerpos y guardar adjuntos a disco (PR #16)
- [x] Fase 10a · `feat/ux-nucleo` (el resaltado de coincidencias lo hace la UI, sin rangos del núcleo): acciones que actualizan la copia local, `threadId` (conversaciones), `headers` paginado, contadores de no leídos por buzón, extracto (`snippet`), participantes y nº de mensajes del hilo
- [x] Fase 10b · `feat/multicuenta`: **multicuenta unificada** (cabeceras, contadores y sincronización de todas las cuentas; bandejas unificadas por rol: «All Inboxes», no leídos, destacados…; orden y visibilidad de las bandejas como preferencias locales) e **hilos fijados** (estado local por cuenta)
- [x] Fase 9 · `feat/buscar`: búsqueda local (FTS5) y en el servidor, combinadas (PR #12)
- [x] Remate de la fase 7 · `feat/enviar-completo`: reenviar con adjuntos, `--cc`/`--bcc` en el CLI y error propio sin sesión
- [x] `NOTAS.md` → `NOTES.md`, configuración en inglés y `guia-luis.md` → `.local/GUIDE.md` actualizada (rama `feat/config-ingles`)
- [x] Fase 7 · `feat/enviar`
- [x] Fase 6 · `feat/leer-mensaje` (PR #6)
- [x] Fase 5 · `feat/sync` (PR #5)
- [x] Fase 4 · `feat/store` (PR #4)
- [x] Fase 3 · `feat/gmail-api` (PR #3)
- [x] Fase 2 · `feat/oauth` (PR #2)
- [x] Fase 1 · `feat/dominio` (PR #1)
- [x] Revisar los planes: correcciones, huecos de los puertos y decisiones pendientes en `plan/01` y `plan/02`
- [x] Scaffold del repo: workspace hexagonal, CI, `CLAUDE.md`, planes, licencia; `main` y `develop` subidas a GitHub (commit `e283453`)
- [x] Decidir alcance del MVP, stack y arquitectura (ver `plan/01-nucleo.md`)
