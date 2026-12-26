# nido

Cliente de correo de escritorio en Rust + Tauri. Repo público: `github.com/luiiscarlos/nido`. Estado y planes: `docs/plan/`.

## Cola de tareas

- `docs/QUEUE.md` es la cola de trabajo. Léela al empezar cada sesión y trabaja siempre en la primera tarea pendiente.
- Toda tarea nueva que pida el usuario se añade al final de la cola, salvo que diga que va antes.
- Al empezar una tarea, márcala `[~]`. Al terminarla, `[x]` y muévela a «Hechas».
- La cola y los planes se actualizan en la misma rama de la tarea, antes de abrir el PR.
- No saltes a otra tarea sin que el usuario lo pida. Si una tarea se bloquea (por ejemplo, falta material del usuario), anótalo en la tarea y pregunta antes de pasar a la siguiente.

## Conducta

- **`_local/HANDOFF.md` (no versionado) es el diario personal del proyecto.** Al empezar una tarea, léelo y apúntala en «En curso». Al terminar: actualiza «Estado actual», «Decisiones pendientes» y «Pendiente», vacía «En curso» y añade una entrada al «Diario» con fecha (qué se hizo, qué se probó y qué no, último commit). Si una sesión se corta, «En curso» debe bastar para continuar.
- **Todo el trabajo es una cola.** Los ajustes que proponga Luis se añaden al final; no se interrumpe lo que está en marcha.
- **Los fallos no se piden perdones.** Un fallo indica un hueco en las instrucciones (`CLAUDE.md`, skills, `docs/`). Describe qué parte lo causó y propón el arreglo.
- **YAGNI.** No amplíes el alcance sin permiso; sugiere mejoras, no las hagas. Es un proyecto personal: ingeniería proporcionada.
- **Existente primero.** Antes de escribir código, mira qué hay en `crates/` y amplíalo. No crees piezas paralelas; si hace falta algo nuevo, justifícalo y pregunta.
- **Menos es más.** Soluciones concisas. Al terminar, revisa críticamente tu trabajo.
- **Seguridad y protección de datos, siempre.** Antes de escribir y al revisar cualquier cambio, piensa como un atacante: qué datos del usuario toca (correos, tokens, contraseñas, adjuntos), dónde se guardan, qué se registra en logs, qué entra sin validar (respuestas del servidor, HTML y adjuntos de correos, redirecciones OAuth) y qué sale a la red. Mínimo privilegio, nada de secretos ni datos personales en logs, errores ni commits, y validación en cada frontera. Si dudas, elige la opción más segura y avisa.
- **Revisión con ojos frescos.** Al terminar un cambio de código, lanza un subagente `haiku` con contexto mínimo que busque problemas **y brechas de seguridad** (secretos o datos personales expuestos, entradas sin validar, tokens o credenciales mal guardados o registrados, dependencias dudosas, permisos excesivos). Máximo un subagente a la vez. Antes de abrir cualquier PR, ejecuta además `/security-review` sobre la rama frente a `develop`, corrige lo que encuentre y anota el resultado en el PR.
- **Asesor honesto, no complaciente.** Sin halagos ni suavizar: cuestiona suposiciones, señala puntos ciegos y tiempo malgastado. Directo y respetuoso.
- **`_local/NOTES.md` (no versionado) guarda lo que una sesión futura debe saber y no se puede hacer ya.** Puede incluir riesgos de seguridad: por eso nunca se versiona. Léelo al empezar cada sesión. Antes de anotar algo, pregúntate si puede hacerse ahora: si puede, hazlo y no lo anotes; si dudas, pregunta a Luis. Cada nota: una o dos líneas y la condición en que se cumple. Al cumplirse, bórrala. Nada de historial, decisiones ni lo que ya esté en `QUEUE.md`, `HANDOFF.md` o el código. Menos es más; si Luis pide revisarlo, deja solo lo imprescindible.
- **Código en inglés.** Identificadores, comentarios, nombres de tests, descripciones de `Cargo.toml` y mensajes de log van en inglés. Siguen en español la documentación interna (`docs/`, `CLAUDE.md`), los commits y los textos que ve el usuario final: en `ui/` se escriben en español y su versión inglesa va en `ui/src/en.ts`. Los mensajes de `Error` van en inglés y la ventana los traduce en `ui/src/errors.ts`. Los documentos públicos de la raíz (`README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`) van en inglés (decisión de Luis, 2026-12-23). El código anterior no se traduce salvo que Luis lo pida.
- **Las reglas viven aquí.** Toda regla, convención o decisión de estructura nueva se propone a Luis y, con su visto bueno, se añade a este archivo. No inventes reglas por tu cuenta.

## Ramas y flujo con GitHub

- **`main` no se toca.** Solo recibe `develop` (release) o `hotfix/*`, siempre por pull request. Nunca `push` directo ni `merge` local a `main` (única excepción: el commit inicial del repo).
- **`develop`** integra las features. También solo por pull request.
- **`feat/<nombre>`**: una rama por funcionalidad, creada desde `develop` y devuelta a `develop`.
- **`fix/<nombre>`**: correcciones, desde `develop` y de vuelta a `develop`.
- **`chore/<nombre>`**: configuración, documentación o limpieza que no es función ni corrección, desde `develop` y de vuelta a `develop`.
- **`hotfix/<nombre>`**: corrección urgente sobre `main`, desde `main`; se integra en `main` y también en `develop`.
- Nombres en minúscula y con guiones. Nunca `push --force` a `main` ni `develop`.
- **Releases:** un tag `v*` sobre un commit de `main` dispara la construcción de instaladores. Windows (x64 y x86) y Linux (`.deb`, x64). Sin AppImage: lleva dentro WebKitGTK, que es LGPL.
- **Historial de versiones:** cada cambio que note el usuario se apunta en `CHANGELOG.md`, en la versión sin publicar, y la versión se sube antes de compilar un instalador nuevo.
- La CI (`.github/workflows/ci.yml`) debe pasar antes de integrar un PR.
- **Los PR se integran con merge commit** («Create a merge commit», `gh pr merge --merge`), nunca con squash ni rebase: el grafo debe mostrar cada rama y su unión.
- Subir ramas, abrir PR, mergear, crear tags o tocar ajustes de GitHub requiere confirmación explícita de Luis.

## Arquitectura (hexagonal)

Workspace de Cargo, un crate por capa. Detalle y reglas completas en `docs/plan/01-nucleo.md`.

- `crates/domain`: modelo, errores y puertos (traits). Sin I/O ni dependencias del proyecto.
- `crates/app`: casos de uso. Depende solo de `domain` y es genérico sobre los puertos.
- `crates/mail`, `store`, `auth`, `spell`: adaptadores. Dependen de `domain`, no entre sí.
- `crates/providers/<proveedor>` (`gmail`, `imap`…): un crate por proveedor de correo. Dependen de `domain`, no entre sí (salvo hacia `mail` si hace falta).
- `crates/cli` y `tauri/`: entradas y ensamblado. Sin lógica de negocio.
- **Nunca** importes un adaptador desde `domain` o `app`.
- **Genérico antes que específico.** Lo propio de un proveedor vive solo en su crate (`providers/gmail/`), y solo `cli` y `tauri` lo nombran. Si algo no puede ser genérico, va en un crate especializado y separado.
- Dónde va lo nuevo: proveedor = crate nuevo en `crates/providers/`; operación = método del puerto en `domain` + implementación en el adaptador; tabla = migración en `store/migrations/`.

## Seguridad y licencia (repo público)

- Nunca al repo: `client_id`/`client_secret` de Google, tokens, contraseñas, correos reales, datos de cuentas. Van a `_local/`, variables de entorno o secretos de GitHub.
- Los tokens se guardan en el almacén del sistema (`keyring`), no en SQLite ni en archivos.
- Los tests de CI no usan red ni credenciales. Los que tocan Gmail real llevan `#[ignore]` y se ejecutan a mano.
- No publiques en `docs/plan/`, en los commits ni en los PR nada personal: todo es visible.
- **Licencia:** el código propio es MPL-2.0 (`LICENSE`); el nombre «nido» y el logo no entran en ella. Las dependencias conservan su licencia. Solo se aceptan dependencias que permitan combinar nido con código cerrado (MIT, Apache-2.0, BSD, MPL…); **nada GPL/AGPL**. La lista exacta de licencias permitidas, y sus excepciones por crate, está en `deny.toml` (la CI la hace cumplir con `cargo-deny`); si una dependencia nueva falla por licencia, se revisa y, si es permisiva, se añade allí. Sin PRs externos sin un acuerdo de cesión de derechos (`CONTRIBUTING.md`).
- **Nada de código GPL, tampoco el propio de Luis que lo sea.** `nido-electron` (fork de Mailspring) es GPL-3.0: no se copia ni se adapta código suyo ni de Mailspring a este repo. De allí solo se reutilizan el diseño (especificaciones, tokens, maqueta) y los recursos propios o con licencia permisiva (fuentes OFL, iconos Lucide). Los componentes se reescriben contra la API de nido. La CI comprueba también las licencias de npm (como `cargo-deny` hace con Rust).
- **Funciones de pago:** van en un repo privado aparte, que usa este como dependencia. Este repo nunca depende del privado ni lo nombra en su código, su CI ni sus documentos, y nido compila y funciona sin él.
- Los instaladores de release llevarán incrustados el `client_id`/`client_secret` de la app de escritorio (extraíbles; Google lo asume). Por eso la cuenta de Google Cloud solo debe servir a este cliente.

## Archivos y carpetas

- `docs/` se versiona: `QUEUE.md` y `plan/` (todos los planes van en `plan/`).
- `_local/` no se versiona y es donde va todo lo personal o temporal: `HANDOFF.md`, `NOTES.md`, `PREMIUM.md` (las funcionalidades que Luis reserve a una suscripción), `SECURITY-NOTES.md` (revisiones de seguridad y riesgos abiertos), y los diseños y recursos temporales. Antes de cada commit, comprueba que nada de `_local/` va dentro.
- `.claude/skills/<skill>/` contiene las skills. Las skills de UI se revisan cuando empiece la UI.

## Convención de mensajes de commit

Formato: `<acción>(<lugar>): <descripción>`

**Acciones:** `feat` `fix` `refactor` `style` `docs` `test` `chore` `perf` `ci`

**Lugares:** `domain`, `app`, `mail`, `store`, `auth`, `gmail`, `cli`, `tauri`, `ui`, `ci`, `docs`, `repo`.

- El lugar es el crate que cambia, o `ui` para la interfaz (`ui/`). `repo` para cambios que afectan a todo el repo.
- Varios lugares se separan con comas, solo como excepción; si ocurre a menudo, divide el commit.
- Descripción en minúscula, infinitivo, breve, sin punto final.
- No añadas líneas de atribución en commits ni PRs.

**Ejemplos:**

```
feat(auth): añadir el flujo OAuth con PKCE y redirección local
fix(ui): centrar las acciones de la franja al seleccionar
docs(repo): documentar el flujo de ramas
ci(ci): ejecutar los tests también en ubuntu
```

## Registro de skills

Cada ejecución de una skill añade una entrada a `.claude/skills/<skill>/log.md` (créalo si no existe): fecha, qué se hizo, señales de mejora y acciones repetitivas marcadas `[sugerencia]`.
