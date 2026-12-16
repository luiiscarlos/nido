# nido

Cliente de correo de escritorio hecho con Rust y Tauri.

> En construcción: funciona en desarrollo con Gmail; todavía no hay ningún instalador publicado.

## Estructura

- `crates/`: arquitectura hexagonal. `domain` (modelo y puertos), `app` (casos de uso), adaptadores `mail`, `store`, `auth`, `gmail`, y `cli` para probar sin interfaz.
- `tauri/` y `ui/`: la app de escritorio (Tauri) y su interfaz (React, TypeScript, Tailwind).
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
NIDO_GOOGLE_OAUTH=/ruta/a/google-oauth.json npm run tauri -- dev
```

Flujo de ramas: `main` ← `develop` ← `feat/<nombre>`. Detalles en `CLAUDE.md`.
