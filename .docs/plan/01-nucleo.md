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

## Pruebas

- Tests normales: sin red, con archivos `.eml` de ejemplo y SQLite en memoria. Corren en CI.
- Integración real contra la cuenta de pruebas: marcados `#[ignore]`, se ejecutan a mano (`cargo test -- --ignored`). Nunca en CI.
- La CI no dispone de credenciales de Google.

## Riesgos

- `async-imap` puede no exponer bien `X-GM-*`: se descubre en la fase 3, antes de fijar el esquema de la fase 4.
- Refresh token con caducidad de 7 días si la app de Google queda en modo «Testing»; ver plan 02.
- `rustls` en Windows puede pedir NASM/CMake según el proveedor criptográfico; se prefiere `ring`.
