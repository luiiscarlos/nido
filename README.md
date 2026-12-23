# nido

Cliente de correo de escritorio para Windows y Linux, hecho con Rust y Tauri. Rápido, sin publicidad y con tu correo guardado solo en tu equipo, cifrado.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/nido-oscuro.png">
  <img alt="La ventana principal de nido: bandejas a la izquierda, la lista de correos en el centro y un correo abierto a la derecha" src=".github/assets/nido-claro.png">
</picture>

> **En desarrollo.** De momento solo funciona con cuentas de Gmail. La app de Google de nido todavía no está verificada: Google enseña un aviso al iniciar sesión y, por ahora, solo admite las cuentas autorizadas a mano.

## Qué hace

**Correo**
- Varias cuentas a la vez, con bandejas comunes: todas las entradas, no leídos, destacados, para mí o en copia, adjuntos, hoy, enviados, borradores, archivo, papelera y spam. Se ordenan y se ocultan a tu gusto.
- Conversaciones agrupadas, fijadas arriba y silenciadas, para que un hilo pesado no vuelva a la bandeja con cada respuesta.
- Buscar en todo el correo, también sin conexión en lo ya descargado.
- Archivar, destacar, etiquetar, mover, marcar como spam o leído y tirar a la papelera, también con varios correos a la vez. Tú eliges cuándo se marca un correo como leído.

**Escribir**
- Responder, responder a todos y reenviar (también como adjunto), con adjuntos y formato de texto. La respuesta va a la dirección que pide el mensaje.
- Borradores guardados en Gmail mientras escribes.
- Bandeja de salida: lo que escribes sin conexión se envía solo al volver.
- Corrector ortográfico propio en español e inglés, con más idiomas para descargar. El texto no sale de tu equipo.

**Día a día**
- Sincroniza sola cada minuto y al volver a la ventana.
- Notificaciones de correo nuevo, con botones para marcarlo como leído o tirarlo a la papelera.
- Al cerrar la ventana sigue en segundo plano, con un icono junto al reloj. También puede minimizarse o cerrarse del todo.
- Tema claro y oscuro, panel de lectura a la derecha, abajo u oculto, la app en español o en inglés y las horas en formato de 24 o de 12.

El detalle de cada versión está en el [historial de versiones](CHANGELOG.md).

## Privacidad

- Tu correo se guarda en una base de datos **cifrada** en tu equipo. La clave la crea nido la primera vez que arranca y la guarda el almacén de credenciales del sistema: no tienes que recordar ninguna contraseña.
- Los accesos a tus cuentas también van a ese almacén, nunca a un archivo.
- nido habla directamente con Gmail. No hay servidores de nido por medio, ni analítica, ni publicidad.
- Las imágenes remotas de los correos están bloqueadas hasta que las pidas, y abrir un enlace siempre pide confirmación. El contenido HTML de cada correo se muestra aislado del resto de la app.

## Descargar

Los instaladores están en [Releases](../../releases). Cada versión indica para qué sistemas está disponible:

| Sistema | Archivo |
|---|---|
| Windows 10 u 11, 64 bits (casi todos los PC) | `Nido_<versión>_x64-setup.exe` |
| Windows de 32 bits | `Nido_<versión>_x86-setup.exe` |
| Debian 12, Ubuntu 22.04 o posteriores, 64 bits | `Nido_<versión>_amd64.deb` |

- **Windows:** el instalador no está firmado, así que SmartScreen avisará. Pulsa *Más información → Ejecutar de todas formas*.
- **Linux:** instálalo con `sudo apt install ./Nido_<versión>_amd64.deb`. Hace falta un almacén de credenciales (GNOME Keyring o KWallet, que ya traen la mayoría de escritorios). En GNOME, el icono junto al reloj necesita la extensión *AppIndicator*.

`SHA256SUMS.txt` permite comprobar que la descarga no está dañada.

## Compilar desde el código

### Requisitos

- [Rust](https://rustup.rs) estable y [Node.js](https://nodejs.org) 24.
- **Windows:** las Build Tools de Visual Studio (con «Desarrollo para el escritorio con C++») y [Strawberry Perl](https://strawberryperl.com), que hace falta para compilar el cifrado de la base de datos. El Perl que trae Git no sirve.
- **Linux (Debian o Ubuntu):**
  ```sh
  sudo apt install build-essential libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
  ```

### Credenciales de Google

nido necesita un cliente OAuth de Google propio; el repositorio no incluye ninguno.

1. En [Google Cloud](https://console.cloud.google.com), crea un proyecto y activa la **Gmail API**.
2. Configura la pantalla de consentimiento (tipo *Externo*), añade tu cuenta como usuario de prueba y el permiso `https://www.googleapis.com/auth/gmail.modify`.
3. Crea un **ID de cliente OAuth** de tipo *Aplicación de escritorio*.
4. Pon el ID y el secreto en las variables `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`. Se incrustan al compilar y no se guardan en ningún archivo del repositorio.

En modo de prueba, Google cierra la sesión cada 7 días.

### Ejecutar

```sh
cd ui
npm ci
GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… npm run tauri -- dev --config tauri/tauri.dev.conf.json
```

Abre la app con recarga en caliente. `tauri.dev.conf.json` le da sus propios datos (`app.nido.dev`), aparte de los de nido instalado.

Para crear un instalador, en la raíz del repositorio y con las mismas variables:

```sh
node ui/node_modules/@tauri-apps/cli/tauri.js build
```

Queda en `target/release/bundle/`.

### Comprobar

```sh
cargo fmt --all
cargo lint               # clippy, igual que la CI
cargo test --workspace
```

Los tests no usan la red ni credenciales.

También hay un programa de línea de comandos para usar el núcleo sin ventana, por ejemplo `cargo run -p nido-cli -- login` o `cargo run -p nido-cli -- sync`. Sirve para probar, no para el día a día.

## Cómo está hecho

- `crates/`: el núcleo, con arquitectura hexagonal. `domain` (modelo y puertos), `app` (casos de uso) y los adaptadores `mail` (MIME), `store` (base de datos cifrada con SQLCipher), `auth` (OAuth y almacén de credenciales), `gmail` (Gmail API) y `spell` (corrector). `cli` es el programa de línea de comandos.
- `tauri/` y `ui/`: la app de escritorio. Tauri por fuera; React, TypeScript y Tailwind por dentro.
- `.docs/plan/`: los planes de trabajo, y `.docs/QUEUE.md`, la cola de tareas.
- `CLAUDE.md`: las reglas del proyecto (ramas, commits y convenciones).

Añadir otro proveedor de correo debería bastar con un crate nuevo, sin tocar el núcleo.

## Contribuir

Los avisos de fallos y las ideas son bienvenidos en las issues. **No se aceptan pull requests sin un acuerdo de cesión de derechos firmado antes.** Los detalles están en [CONTRIBUTING.md](CONTRIBUTING.md).

## Seguridad

Si encuentras un fallo de seguridad, no abras una issue: avisa en privado como explica [SECURITY.md](SECURITY.md).

## Licencia

El código de nido se publica bajo la [Mozilla Public License 2.0](LICENSE): puedes usarlo, estudiarlo y modificarlo, y si distribuyes cambios en sus archivos, tienes que publicarlos con la misma licencia. Las dependencias de terceros conservan las suyas; sus avisos se pueden leer en la app, en *Ajustes → Acerca de*.

El nombre «nido» y su logo no entran en la licencia: no se pueden usar para identificar otro producto ni una versión modificada.
