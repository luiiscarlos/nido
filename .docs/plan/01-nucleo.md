# Plan 01 · Funcionalidades principales del núcleo

Objetivo: un núcleo (`domain` + `app` + adaptadores) que, desde la CLI, permita conectar una cuenta de Gmail con OAuth, sincronizar, leer y enviar correo. Sin UI. Gmail es el primer proveedor, pero el núcleo no puede depender de él.

## Arquitectura: hexagonal, un crate por capa

```
crates/
  domain/   modelo (Account, Mailbox, MessageHeader, Message, MessageKey), errores y PUERTOS (traits):
            MailBackend, MailSender, MessageStore, TokenStore, Authenticator. Sin I/O.
  app/      casos de uso (conectar cuenta, sincronizar, leer, enviar). Solo depende de domain.
  mail/     adaptador: imap (async-imap), smtp (lettre), mime (mail-parser).
  store/    adaptador: SQLite (rusqlite) + migrations/.
  auth/     adaptador: oauth (PKCE + loopback, genérico) y secrets (keyring).
  gmail/    particularidades de Gmail: endpoints, scopes, extensiones X-GM-*.
  cli/      entrada 1 y ensamblado de piezas (composition root).
src-tauri/  entrada 2 (más adelante), mismo papel que cli.
```

Reglas de dependencia (las impone el compilador):
- `domain` no depende de ningún otro crate del proyecto.
- `app` depende solo de `domain`. Los casos de uso son genéricos sobre los puertos (sin `dyn`, sin `async-trait`).
- Los adaptadores (`mail`, `store`, `auth`, `gmail`) dependen de `domain`, nunca entre sí salvo `gmail` → `mail` si necesita extender IMAP.
- Solo `cli` y `src-tauri` conocen todos los crates y los ensamblan. **Solo ellos nombran a `gmail`.**

Dónde va lo nuevo: un proveedor = crate nuevo junto a `gmail/`; una operación = método de un puerto en `domain` + implementación en el adaptador; un caso de uso = módulo en `app`; una tabla = migración en `store/migrations/`.

`async-imap` queda encerrado en `mail/src/imap.rs`, para poder cambiarlo por `imap-next` si madura.

## Stack elegido y alternativas descartadas (datos de crates.io, 2026-12-15)

| Área | Elegida | Descartadas y motivo |
|---|---|---|
| IMAP | `async-imap` 0.12 | `imap-codec` 1.0 + `imap-next`/`imap-client` 0.3 (stack nuevo y estricto, pero inmaduro, más código propio); `imap` 2.4 (sin actualizar desde feb 2025); `melib` (casi sin uso) |
| SMTP | `lettre` 0.11 (soporta XOAUTH2 y trae el constructor de mensajes) | `mail-send` 0.7 |
| MIME | `mail-parser` 1.0 | `mailparse` 0.19 |
| BD | `rusqlite` 0.44 (FTS5 incluido) | `sqlx` 0.9; `turso` 0.8 (0.x, son datos de correo) |
| Migraciones | `rusqlite_migration` 2.9 | `refinery` |
| Búsqueda | FTS5 | `tantivy` (excesivo) |
| OAuth | `oauth2` 5.0 (genérico; Gmail y Microsoft son solo configuración) | `yup-oauth2` (orientado a Google, oculta el flujo), `openidconnect` |
| HTTP | `reqwest` 0.13 | `ureq` |
| Credenciales | `keyring` 4.2 | — |
| Errores | `thiserror` 2 | `snafu` |

Sin verificar aún: versiones de `tokio`, `rustls`, `tracing`, `clap`, `serde`. `rustls` en Windows: preferir proveedor `ring` (evita NASM/CMake), a confirmar al compilar.

## Decisiones tomadas (con Luis)

- Solo Gmail al principio, con **OAuth desde el inicio**; el núcleo es genérico (la frontera es el puerto de operaciones, no IMAP) por si algún día entra Gmail API o Graph.
- Sin UI hasta tener el núcleo; framework de UI aplazado.
- Arquitectura hexagonal, un crate por capa (opción A).
- **Repo privado, todos los derechos reservados** (quiere poder vender y tener planes de pago; sin publicidad). Dependencias solo compatibles con producto propietario.
- Ramas: `main` ← `develop` ← `feat/*`; `fix/*` desde `develop`; `hotfix/*` desde `main`. Releases por tag `v*`, solo Windows al principio.

## Identidad de mensajes

`MessageKey = (account, mailbox, uidvalidity, uid)`. Campo opcional `provider_msg_id` para deduplicar entre carpetas (en Gmail, `X-GM-MSGID`). Si cambia `UIDVALIDITY`, se resincroniza esa carpeta.

## Fases (cada una es una rama `feat/` desde `develop`)

| # | Rama | Entrega | Necesita de Luis |
|---|---|---|---|
| 1 | `feat/dominio` | `domain`: modelo, errores y puertos, con dobles falsos para probar `app` | — |
| 2 | `feat/oauth` | `auth`: flujo OAuth genérico (PKCE, redirección a `127.0.0.1`) y refresh token en keyring; `gmail`: preset; comando `nido login` | `client_id`, `client_secret`, cuenta de pruebas |
| 3 | `feat/imap-conexion` | `mail/imap`, **spike del riesgo principal**: login XOAUTH2, listar buzones y cabeceras de Gmail; comando `nido mailboxes` / `nido headers` | fase 2 |
| 4 | `feat/store` | `store`: SQLite, migraciones, guardado de cuentas, buzones y cabeceras | — |
| 5 | `feat/sync` | `app`: sincronización incremental por UID, detección de cambio de `UIDVALIDITY`, dedupe por `provider_msg_id` | — |
| 6 | `feat/leer-mensaje` | `mail/mime`: descarga bajo demanda del cuerpo, parseo MIME, adjuntos, FTS5 | — |
| 7 | `feat/enviar` | `mail/smtp`: SMTP con XOAUTH2, responder y reenviar | — |
| 8 | `feat/acciones` | marcar leído, mover, borrar, etiquetar | — |

## Seguridad por fase

Las fases 2 (OAuth), 3 (IMAP), 6 (MIME) y 7 (SMTP) manejan tokens, credenciales y contenido no fiable. Antes del PR de cada una: revisión con `haiku` y `/security-review` sobre la rama frente a `develop` (ver `CLAUDE.md`). Pendiente de añadir a la CI: `cargo-audit` o `cargo-deny` (vulnerabilidades y licencias de dependencias).

Pendientes detectados en la revisión de la fase 1:
- **Fase 3/5:** `fetch_headers` no recibe el `uid_validity` esperado; revisar el puerto para que el llamador no mezcle UID de validez distinta.
- **Fase 7:** validar que asunto, direcciones e `in_reply_to` no contengan CR/LF antes de construir el mensaje SMTP (inyección de cabeceras).
- **Fase 6/UI:** marcar HTML y cabeceras como no fiables con un tipo propio si hace falta; el saneado (`ammonia`) llega con la UI.
- Los textos de `Error` son libres: que no incluyan tokens ni contenido de correos es responsabilidad de cada adaptador, y se revisa con `/security-review`.

## Pruebas

- Tests normales: sin red, con archivos `.eml` de ejemplo y SQLite en memoria. Corren en CI.
- Integración real contra la cuenta de pruebas: marcados `#[ignore]`, se ejecutan a mano (`cargo test -- --ignored`). Nunca en CI.
- La CI no dispone de credenciales de Google.

## Riesgos

- `async-imap` puede no exponer bien `X-GM-*`: se descubre en la fase 3, antes de fijar el esquema de la fase 4.
- Refresh token con caducidad de 7 días si la app de Google queda en modo «Testing»; ver plan 02.
- `rustls` en Windows puede pedir NASM/CMake según el proveedor criptográfico; se prefiere `ring`.
