# Plan 08 · Proveedor IMAP/SMTP

Un proveedor genérico para cualquier cuenta con servidor IMAP y SMTP, en un crate propio e independiente de `gmail` (decisión de Luis, 2026-12-26).
Los proveedores viven en `crates/providers/` (decisión de Luis, 2026-12-26).

## Estado

Hecho e integrado (2026-12-26, #114 y #116): bloques 1 a 4 (crate `nido-imap`, escritura, envío y borradores, cuenta en la app con formulario en Ajustes). Probado solo con un servidor IMAP simulado (`backend.rs`, tests); **sin probar con un servidor real ni con SMTP real**: queda el bloque 5, a cargo de Luis con una cuenta de prueba.

Desviaciones del plan de abajo, con su motivo:

- **Los datos del servidor van a las preferencias** (`imap.<id de cuenta>`, JSON en la base cifrada), no a una tabla nueva: el puerto `Preferences` ya existe y no hace falta una migración. Se vacían al quitar la cuenta.
- **Sin preset de Outlook:** Microsoft desactivó la contraseña básica en Outlook.com y en la mayoría de los Microsoft 365; fallaría para casi todos. Presets: iCloud, Fastmail y Yahoo.
- **IMAP solo con TLS implícito (puerto 993).** SMTP, TLS (465) o STARTTLS (587) sin degradar nunca.
- **«Archivar»** (quitar la bandeja de entrada) mueve a la carpeta con rol Archive; sin ella, no se puede. **Añadir un destino** mueve el mensaje a esa carpeta (así funcionan «Mover a» y «Etiquetar como» en estas cuentas). Dos destinos a la vez, no.
- **Se sincronizan todas las carpetas** seleccionables (hasta 100) salvo las virtuales (`\All`, `\Flagged`), para que «Mover a» tenga adonde ir. Decide Luis si basta con INBOX y las de rol.
- **`Sent`:** `save_sent` es un ajuste de la cuenta (marcado por defecto en el formulario; el preset de Yahoo, que lo guarda solo, lo desmarca). No se detecta solo.
- **Sin extracto** (`snippet`) en la lista hasta abrir el correo: sacarlo de IMAP exige bajar y decodificar parte del cuerpo.
- **Búsqueda en el servidor** solo con texto ASCII; con otro texto solo busca la copia local.
- **Un mensaje movido cambia de id** (el id lleva la carpeta): hasta la siguiente sincronización la copia local conserva el id viejo y abrirlo da «no encontrado».
- **Cada sincronización repasa todas las carpetas** (`UID SEARCH ALL`, `UNSEEN`, `FLAGGED`) para detectar cambios y borrados, porque no usa `CONDSTORE`; es lo que más pesará en cuentas grandes.
- **Dependencia sin texto de licencia:** `stop-token` (de `async-imap`), «MIT OR Apache-2.0», no publica ningún archivo de licencia; `ui/licenses/stop-token.txt` lleva el texto MIT estándar con sus autores. Decide Luis si basta o si se cambia de librería.

## Decisiones (Luis, 2026-12-26)

- **Autenticación:** solo usuario y contraseña, o contraseña de aplicación. Sin OAuth: el de Outlook, Yahoo u otros sería otra tarea.
- **Servidor:** se escribe a mano (host, puerto) y hay una lista corta de presets que lo rellena. Sin autodescubrimiento: consultaría por la red un dominio que da el usuario.
- **Pruebas reales:** una cuenta de prueba de Luis, por variables de entorno. Esos tests llevan `#[ignore]` y no entran en el repo.

## Crate `nido-imap` (`crates/providers/imap`)

Depende de `domain`, no de `gmail`. Solo `cli` y `tauri` lo nombran. `async-imap` 0.12 (tokio, sin `async-std`) para IMAP, `lettre` para SMTP (el constructor de mensajes ya es de `mail`) y `rustls` para TLS. Cada dependencia pasa `cargo-deny`.

Implementa los puertos que ya existen, sin tocar `app`:

| Puerto | En IMAP |
|---|---|
| `Authenticator` | devuelve la contraseña guardada (`KeyringTokenStore`) |
| `MailBackend::list_mailboxes` | `LIST`; el rol sale de `SPECIAL-USE` (`\Sent`, `\Drafts`, `\Trash`, `\Junk`, `\Archive`, `\All`) y, sin él, de nombres habituales |
| `sync` | por carpeta; el cursor guarda `UIDVALIDITY` y el último UID de cada una. Si `UIDVALIDITY` cambia, `CursorExpired` |
| `fetch_*` | `FETCH` por UID, `BODY.PEEK` para no marcar leído |
| `modify`, `trash` | `STORE` de `\Seen` y `\Flagged`; mover = `MOVE` (o `COPY` y `\Deleted` si no lo hay); papelera = mover a la carpeta `Trash` |
| `search` | `SEARCH` en el servidor |
| `MailSender` | SMTP; después `APPEND` a `Sent` si el servidor no lo guarda solo |
| `MailDrafts` | `APPEND` a `Drafts` con `\Draft`, y reemplazar es añadir el nuevo y borrar el viejo |

Id de mensaje (opaco para el resto): `carpeta` + `UIDVALIDITY` + `UID`.

### Lo que IMAP no da

- **`threadId`:** se calcula en el adaptador con `Message-ID`, `References` e `In-Reply-To` (sin `THREAD`, que no todos los servidores tienen). Un hilo no cruza carpetas hasta que `Sent` también se sincronice.
- **Etiquetas:** un mensaje está en una sola carpeta (`MessageHeader.mailboxes` tiene uno). «Etiquetar como» no se ofrece; «Mover a» sí.
- **«Archivar»:** mover a la carpeta `Archive`. Si no hay, la acción no se ofrece.
- **Silenciar y fijar:** locales, como hoy.
- **Recuento total:** `STATUS (MESSAGES)` por carpeta, útil para el progreso del onboarding.

## Datos del servidor

No son secretos y no van al `keyring`: host, puerto, usuario y seguridad (TLS implícito o STARTTLS) van a una tabla propia con migración, ligada a la cuenta. La contraseña sí va al `keyring`.

Presets (iCloud, Fastmail, Outlook y poco más) viven en el crate, como datos, y solo rellenan el formulario; el usuario los ve y puede cambiarlos.

## Seguridad

- Solo TLS con certificado validado. Sin texto plano; STARTTLS solo si el servidor lo exige y sin degradar si falla.
- La contraseña nunca va a SQLite, logs, errores ni commits (`Secret` ya oculta el `Debug`). La ventana la manda una vez y no la vuelve a recibir.
- Todo lo que devuelve el servidor es entrada no fiable: nombres de carpeta, cabeceras y adjuntos pasan por la misma limpieza que los de Gmail (`printable`, topes de tamaño). Los UID y nombres de carpeta se validan antes de ir a un comando IMAP (inyección de comandos con CR/LF o comillas).
- Tope de tiempo y de tamaño en cada respuesta; reintentos acotados.
- Errores en inglés con código, y su traducción en `ui/src/errors.ts`.

## Ventana

`add_account` recibe el proveedor elegido; para IMAP, un formulario (correo, contraseña, servidor y puerto IMAP y SMTP) que comprueba la conexión antes de guardar nada. La lista de proveedores sale de Rust, no de la ventana. El onboarding usa la misma lista y el mismo formulario (`plan/03`, bloque «Onboarding»).

## Bloques

1. **Núcleo del crate:** conexión TLS, `list_mailboxes`, `sync` por carpeta, `fetch`, con un servidor IMAP simulado en los tests (sin red).
2. **Escritura:** `modify`, mover, papelera, búsqueda.
3. **Envío y borradores:** SMTP y `APPEND`.
4. **Cuenta en la app:** tabla de ajustes del servidor, `add_account` con proveedor, formulario con presets, errores traducidos.
5. **Pruebas reales** con la cuenta de Luis (`#[ignore]`).

## Fuera de alcance

OAuth (XOAUTH2), autodescubrimiento, `IDLE` (la sincronización sigue por sondeo cada minuto), `CONDSTORE` y `QRESYNC` (sincronización incremental más fina; por ahora se compara por UID y banderas), y varios servidores SMTP por cuenta.

## Por decidir

- Si se detecta solo cuándo el servidor ya guarda lo enviado; hoy es un ajuste de la cuenta (`save_sent`).
- Cuántas carpetas se sincronizan de serie (hoy todas, hasta 100; o solo las de rol y `INBOX`); una cuenta con cientos de carpetas lo hace lento.
