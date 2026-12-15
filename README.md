# nido

Cliente de correo de escritorio hecho con Rust y Tauri.

> README temporal. Estado: en construcción, solo existe el esqueleto del proyecto.

## Estructura

- `crates/`: arquitectura hexagonal. `domain` (modelo y puertos), `app` (casos de uso), adaptadores `mail`, `store`, `auth`, `gmail`, y `cli` para probar sin interfaz.
- `.docs/plan/`: planes de trabajo. `.docs/QUEUE.md`: cola de tareas.
- `CLAUDE.md`: reglas del proyecto (ramas, commits, convenciones).

## Desarrollo

Requisitos: Rust estable (`rustup`) y, en Windows, las Build Tools de Visual Studio.

```sh
cargo fmt --all
cargo lint     # clippy, igual que la CI
cargo test --workspace
```

Flujo de ramas: `main` ← `develop` ← `feat/<nombre>`. Detalles en `CLAUDE.md`.
