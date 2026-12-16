# Cola de tareas

- [~] Fase 11 · `feat/cuerpos`: guardar cuerpos cifrados (descarga bajo demanda y precarga acotada), búsqueda local también en cuerpos y guardar adjuntos a disco
- [ ] Esqueleto de Tauri y CI de Windows (bloque C del plan 02); framework decidido: React

- [~] Fase 8 · `feat/acciones`

## Hechas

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
