# Publicar una versión de Nido

Una versión es una etiqueta `vX.Y.Z` en `main`. Al subirla, GitHub Actions
(`.github/workflows/release.yaml`) vuelve a pasar las pruebas y, solo si pasan,
compila para Windows y publica la release con el instalador y el zip portable.

## Antes de empezar

- La cola (`docs/nido/cola.md`) no tiene nada a medias para esta versión.
- `develop` está al día y sin cambios sin commit.

## 1. Comprobaciones en local (en `develop`)

| Comprobación | Comando | Debe dar |
|---|---|---|
| Formato y estilo | `npm run lint:check` | 0 problemas |
| Tipos | `npx tsc -p app/tsconfig.json --noEmit` | sin errores |
| Pruebas unitarias | `npm test` | todas en verde |
| Compilación | `npm run build` | `app/dist/Nido-win32-x64/Nido.exe` |
| Instalador | `node app/build/create-signed-windows-installer.js` | `app/dist/NidoSetup.exe` |

## 2. Prueba de humo de la compilación

1. Con un perfil vacío, sin tocar los datos reales:
   `app\dist\Nido-win32-x64\Nido.exe --config-dir-path=%TEMP%\nido-prueba`.
   Debe abrir la bienvenida de Nido, en el tema activo y con el icono de origami.
2. Con una copia del perfil que tenga la cuenta: la cuenta conecta, la línea
   del pie dice «Synced…» y la bandeja carga.
3. Revisar de un vistazo Correo, Calendario, Contactos, Actividad y Ajustes.

## 3. Versión, etiqueta y subida

1. Subir `version` en `app/package.json` (semver: `0.1.0`, `0.1.1`, `0.2.0`…).
2. Commit: `chore(release): vX.Y.Z`.
3. Merge de `develop` en `main` (sin fast-forward) y etiqueta en `main`:
   `git tag -a vX.Y.Z -m "Nido vX.Y.Z"`.
4. `git push origin develop main --follow-tags`.

## 4. Qué hace GitHub Actions

1. **Pruebas** (`test.yaml`, Ubuntu): lint, tipos y pruebas unitarias.
2. **Release** (Windows), solo si las pruebas pasan:
   - comprueba que la etiqueta coincide con `app/package.json`;
   - compila, crea el instalador sin firmar y el zip portable;
   - publica la release `Nido vX.Y.Z` con notas generadas. Las `v0.x` salen
     como *prerelease*.

Si algo falla, la release no se publica: se corrige en `develop`, se borra la
etiqueta (`git tag -d vX.Y.Z` y `git push origin :refs/tags/vX.Y.Z`) y se repite
desde el paso 3.

## Notas

- El instalador no está firmado: Windows SmartScreen avisará al instalar.
- Solo Windows. Linux y macOS no se compilan.
