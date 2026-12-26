# Plan 01 · Funcionalidades principales del núcleo

**Terminado** (fases 1 a 9 de aquí, más 10 y 11 en `QUEUE.md`). Queda como registro de decisiones; lo pendiente está en `plan/03-diseno.md` y `QUEUE.md`.

Objetivo: un núcleo (`domain` + `app` + adaptadores) que, desde la CLI, permita conectar una cuenta de Gmail con OAuth, sincronizar, leer y enviar correo. Sin UI. Gmail es el primer proveedor, pero el núcleo no puede depender de él.

**Cada plataforma usa su tecnología nativa, en su propio crate:** Gmail con Gmail API, Outlook con Microsoft Graph. Lo común es solo lo que declaran los puertos de `domain`.

## Arquitectura: hexagonal, un crate por capa

```
crates/
  domain/   modelo (Account, Mailbox, MessageHeader, Message, MessageKey), errores y PUERTOS (traits):
            MailBackend, MailSender, MessageStore, TokenStore, Authenticator. Sin I/O.
  app/      casos de uso (conectar cuenta, sincronizar, leer, enviar). Solo depende de domain.
  mail/     formato de correo común a los proveedores: leer MIME (mail-parser) y construir mensajes (lettre).
            imap.rs y smtp.rs están vacíos: el IMAP y el SMTP viven en providers/imap (plan 08).
  store/    adaptador: SQLite (rusqlite) + migrations/.
  auth/     adaptador: oauth (PKCE + loopback, genérico) y secrets (keyring).
  providers/  un crate por proveedor de correo (decisión de Luis, 2026-12-26):
    gmail/    todo lo de Gmail: endpoints, scopes y cliente de Gmail API (reqwest).
    imap/     (plan 08) IMAP y SMTP genéricos.
    outlook/  (plan 02) todo lo de Outlook: Microsoft Graph.
  cli/      entrada 1 y ensamblado de piezas (composition root).
tauri/      entrada 2 (más adelante), mismo papel que cli.
```

Reglas de dependencia (las impone el compilador):
- `domain` no depende de ningún otro crate del proyecto.
- `app` depende solo de `domain`. Los casos de uso son genéricos sobre los puertos (sin `dyn`, sin `async-trait`).
- Los adaptadores (`mail`, `store`, `auth`, `gmail`) dependen de `domain`, nunca entre sí salvo `gmail` → `mail` para el formato MIME.
- Solo `cli` y `tauri` conocen todos los crates y los ensamblan. **Solo ellos nombran a `gmail`.**

Dónde va lo nuevo: un proveedor = crate nuevo en `providers/`, junto a `gmail/`; una operación = método de un puerto en `domain` + implementación en el adaptador; un caso de uso = módulo en `app`; una tabla = migración en `store/migrations/`.

## Stack elegido y alternativas descartadas (datos de crates.io, 2026-12-15)

| Área | Elegida | Descartadas y motivo |
|---|---|---|
| Gmail | Gmail API directa con `reqwest` y `serde` | IMAP: sirve para cualquier proveedor, pero obliga a deducir borrados, etiquetas e hilos |
| IMAP (`providers/imap`, plan 08) | `async-imap` 0.12 (con `default-features = false` y `runtime-tokio`; por defecto usa `async-std`) | `imap-codec` 1.0 + `imap-next`/`imap-client` 0.3 (stack nuevo y estricto, pero inmaduro, más código propio); `imap` 2.4 (sin actualizar desde feb 2025); `melib` (casi sin uso) |
| Construir mensajes | `lettre` 0.11 (el constructor en `mail`; su SMTP en `providers/imap`) | `mail-send` 0.7 |
| MIME | `mail-parser` 1.0 | `mailparse` 0.19 |
| BD | `rusqlite` 0.44 con SQLCipher | `sqlx` 0.9; `turso` 0.8 (0.x, son datos de correo) |
| Migraciones | `rusqlite_migration` 2.9 | `refinery` |
| Búsqueda (fase 9) | FTS5 en local y la del servidor, combinadas | `tantivy` (excesivo) |
| OAuth | `oauth2` 5.0 (genérico; Gmail y Microsoft son solo configuración) | `yup-oauth2` (orientado a Google, oculta el flujo), `openidconnect` |
| HTTP | `reqwest` 0.13 | `ureq` |
| Credenciales | `keyring` 4.2 | — |
| Errores | `thiserror` 2 | `snafu` |

TLS: `rustls` con `aws-lc-rs`, el de `reqwest` por defecto; compila en Windows sin NASM ni CMake. Sin verificar aún: `tracing`.

## Decisiones tomadas (con Luis)

- Solo Gmail al principio, con **OAuth desde el inicio**; el núcleo es genérico y la frontera son los puertos, no un protocolo.
- **Tecnología nativa por plataforma** (2026-12-15): Gmail API y Graph en lugar de IMAP para todos, cada una en su crate.
- La búsqueda va en una fase propia.
- Sin UI hasta tener el núcleo; framework de UI aplazado.
- Arquitectura hexagonal, un crate por capa (opción A).
- **Repo público con licencia MPL-2.0** (2026-12-23; antes, privado y con todos los derechos reservados). Las funciones de pago irán en un repo privado aparte; sin publicidad. Dependencias solo compatibles con código cerrado.
- Ramas: `main` ← `develop` ← `feat/*`; `fix/*` desde `develop`; `hotfix/*` desde `main`. Releases por tag `v*`, solo Windows al principio.

## Identidad y sincronización

- `MessageKey = (account, id)`. El `id` es opaco: solo lo interpreta el adaptador. En Gmail es el del mensaje, único en toda la cuenta, así que no hay que deduplicar.
- Un mensaje lleva la lista de buzones en los que está: varias etiquetas en Gmail, una carpeta en Outlook.
- `sync(cursor)` devuelve páginas con cambios, borrados y un cursor opaco: `historyId` en Gmail; en Graph, que sincroniza por carpeta, el conjunto de `deltaLink`.
- Si el cursor caduca (en Gmail, HTTP 404; el historial suele durar al menos una semana), `Error::CursorExpired` obliga a sincronizar desde cero y quitar lo que ya no exista.

## Fases (cada una es una rama `feat/` desde `develop`)

| # | Rama | Entrega | Necesita de Luis |
|---|---|---|---|
| 1 | `feat/dominio` | `domain`: modelo, errores y puertos, con dobles falsos para probar `app` | — |
| 2 | `feat/oauth` (antes: bloque A del plan 02) | `auth`: flujo OAuth genérico (PKCE, redirección a `127.0.0.1`) y refresh token en keyring; `gmail`: endpoints y scope `gmail.modify`; comando `nido login` | `client_id`, `client_secret`, cuenta de pruebas |
| 3 | `feat/gmail-api` | `gmail`, **spike del riesgo principal**: listar etiquetas y sincronizar cabeceras con Gmail API; comandos `nido mailboxes` / `nido headers` | fase 2 |
| 4 | `feat/store` | `store`: SQLite, migraciones, guardado de cuentas, buzones y cabeceras | — |
| 5 | `feat/sync` | `app`: sincronización incremental con cursor (mensajes nuevos, cambiados y borrados) y recuperación cuando el cursor caduca | — |
| 6 | `feat/leer-mensaje` | `mail/mime`: descarga bajo demanda del cuerpo, parseo MIME, adjuntos | — |
| 7 | `feat/enviar` | construir el mensaje en `mail` y enviarlo con `messages.send`; responder y reenviar | — |
| 8 | `feat/acciones` | marcar leído, mover, borrar, etiquetar | — |
| 9 | `feat/buscar` | búsqueda en dos capas: FTS5 local sobre asunto, remitente y destinatarios (instantánea, sin red) y la del servidor (cubre cuerpos y adjuntos); `app::search` las combina | — |

## Seguridad por fase

Las fases 2 (OAuth), 3 (Gmail API), 6 (MIME) y 7 (envío) manejan tokens, credenciales y contenido no fiable. Antes del PR de cada una: revisión con `haiku` y `/security-review` sobre la rama frente a `develop` (ver `CLAUDE.md`). `cargo-deny` (vulnerabilidades, licencias y origen de las dependencias) se ejecuta en la CI desde la fase 2; reglas en `deny.toml`.

Pendientes detectados en la revisión de la fase 1:
- **Fase 7:** validar que asunto, direcciones, `message_id`, `in_reply_to` y `references` (los escribe el remitente) no contengan CR/LF antes de construir el mensaje (inyección de cabeceras).
- **Fase 6/UI:** marcar HTML y cabeceras como no fiables con un tipo propio si hace falta; el saneado (`ammonia`) llega con la UI.
- Los textos de `Error` son libres: que no incluyan tokens ni contenido de correos es responsabilidad de cada adaptador, y se revisa con `/security-review`.

## Huecos de los puertos (revisión del plan, 2026-12-15)

Los puertos de la fase 1 son provisionales. Cada fase corrige lo suyo antes de escribir el adaptador:

- **Fase 4, cuentas:** `nido login` guarda el refresh token con la clave `gmail:<correo>`, pero `TokenStore` no permite listar cuentas. Hasta la fase 4, los comandos reciben la cuenta como argumento.
- **Fase 5, cuota:** Gmail permite 6.000 unidades por minuto y usuario, y cada cabecera cuesta 20: unos 300 mensajes por minuto, casi 3 horas para 50.000. `gmail` ya reintenta con espera creciente y entrega páginas de 50 reanudables por cursor; falta que la primera descarga corra en segundo plano.
- **Fase 5, cursor caducado:** al sincronizar desde cero hay que borrar de la copia local lo que no vuelva a aparecer.
- **Fase 4, hilos:** `MessageStore` es síncrono y se llama desde casos de uso asíncronos, así que bloquea el hilo de quien llama; el adaptador no puede elegir otro. Decidir entre hacerlo asíncrono o usar `spawn_blocking` en la entrada.
- **Fase 4/5, guardado:** `MessageStore` debe aplicar una página entera (cambios, borrados y cursor) en una sola transacción, para que un corte no pierda cambios.
- **Fase 6, adjuntos:** `Message` no los representa.
- **Fase 7, envío:** `OutgoingMessage` no tiene `cc`, `bcc`, `references` ni adjuntos.
- **Fase 8, acciones (hecha):** `set_flags` se sustituyó por `modify(Change)`, incremental (no pisa cambios de otro cliente), y `trash`. Mover y etiquetar son `add`/`remove` de buzones; borrar es mover a la papelera.

## Cifrado de los datos locales (decidido con Luis, 2026-12-15)

1. **Base de datos cifrada desde la fase 4**, con SQLCipher (SQLite con cifrado AES-256). No se depende de BitLocker ni de nada propio de Windows: no todos los usuarios lo tienen y nido debe poder salir en Linux.
2. **Clave aleatoria de 256 bits por instalación**, creada en el primer arranque y guardada en el almacén de credenciales del sistema. El usuario no recuerda ninguna contraseña.
3. **Los tokens nunca van en la base de datos**: solo en el almacén de credenciales.
4. **La cuenta nido (plan 02) no cifra nada.** Identifica al usuario; su contraseña no es la clave.
5. Si se pierde la clave, la base de datos es irrecuperable a propósito: se borra y se descarga otra vez.

Cubre el robo del equipo y la copia del archivo. No cubre un programa malicioso en la sesión del usuario, que puede leer lo mismo que nido.

Coste comprobado: en Windows, compilar SQLCipher (`rusqlite` con `bundled-sqlcipher-vendored-openssl`) exige un Perl completo; el de Git no basta. Solo afecta a quien compila. Confirmado con Strawberry Perl (`C:\Strawberry\perl\bin` en el PATH): compila (primera vez ~11 min, OpenSSL desde cero), cifra, rechaza abrir sin clave y FTS5 funciona.

## Pruebas

- Tests normales: sin red, con archivos `.eml` de ejemplo y SQLite en memoria. Corren en CI.
- Integración real contra la cuenta de pruebas: marcados `#[ignore]`, se ejecutan a mano (`cargo test -- --ignored`). Nunca en CI.
- La CI no dispone de credenciales de Google.

## Riesgos

- Cada plataforma nativa es un cliente completo que escribir y mantener, y las cuentas que no sean de Gmail van por el adaptador IMAP genérico (plan 08); Outlook queda fuera hasta el suyo, porque no admite contraseña básica.
- La cuota de Gmail API alarga la primera descarga (ver fase 3).
- Refresh token con caducidad de 7 días si la app de Google queda en modo «Testing»; ver plan 02.
