# nido

Cliente de correo de escritorio hecho con Rust y Tauri.

> En construcción: funciona en desarrollo con Gmail; todavía no hay ningún instalador publicado.

## Estructura

- `crates/`: arquitectura hexagonal. `domain` (modelo y puertos), `app` (casos de uso), adaptadores `mail`, `store`, `auth`, `gmail`, `spell` (corrector), y `cli` para probar sin interfaz.
- `tauri/` y `ui/`: la app de escritorio (Tauri) y su interfaz (React, TypeScript, Tailwind).
- `CHANGELOG.md`: historial de versiones.
- `.docs/plan/`: planes de trabajo. `.docs/QUEUE.md`: cola de tareas.
- `CLAUDE.md`: reglas del proyecto (ramas, commits, convenciones).

## Desarrollo

Requisitos: Rust estable (`rustup`), Node 24 y, en Windows, las Build Tools de Visual Studio.

```sh
cargo fmt --all
cargo lint     # clippy, igual que la CI
cargo test --workspace
```

Para abrir la app, con las credenciales de Google de un cliente OAuth de escritorio:

```sh
cd ui
npm ci
GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… npm run tauri -- dev --config tauri/tauri.dev.conf.json
```

`npm run build` y `npm run dev` reúnen los avisos de licencias de terceros (`ui/licenses.mjs`), que se leen en Ajustes → Acerca de. Si una dependencia nueva no trae el texto de su licencia, fallan y dicen cuál: se añade a `missing` en ese archivo.

`tauri.dev.conf.json` da a desarrollo sus propios datos (`app.nido.dev`), aparte de los de la app instalada.

Flujo de ramas: `main` ← `develop` ← `feat/<nombre>`. Detalles en `CLAUDE.md`.
