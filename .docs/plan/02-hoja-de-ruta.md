# Plan 02 · Hoja de ruta tras el núcleo

Orden propuesto. Cada bloque se convierte en su propio plan detallado cuando le toque.

## A. Google Cloud (en paralelo a la fase 1 del plan 01)
Proyecto, pantalla de consentimiento «Externo», cliente OAuth de tipo escritorio, scope `https://mail.google.com/`. En modo «Testing» el refresh token caduca a los 7 días: para uso personal, publicar la app sin verificar. El `client_id`/`secret` van a `.local/` y a secretos de GitHub, nunca al repo.

## B. Cierre del núcleo
Estabilizar los puertos de `domain` y los casos de uso de `app`, documentar, cobertura de tests razonable, `nido` CLI usable de extremo a extremo.

## C. Tauri y release
- Crear `src-tauri/` como capa fina de entrada, igual que `cli`: ensambla los crates sin lógica propia (comandos Tauri, sin lógica).
- Comprobar WebView2.
- Workflow `release.yml`: se dispara al subir un tag `v*`; verifica que el tag cuelga de `main`, ejecuta todos los tests y construye los instaladores de Windows con `tauri-action`. El instalador llevará el `client_id`/`secret` incrustado (extraíble; asumido por Google en apps de escritorio). Sin firma de código: aparecerá SmartScreen.
- Hasta que exista `src-tauri/`, no hay release.

## D. UI
Decidir framework (React + TS + Vite frente a Svelte) con una comparación como la del plan 01. Lista de mensajes virtualizada, lector con HTML saneado (`ammonia`, iframe aislado, imágenes remotas bloqueadas), editor de texto, ajustes de cuenta. Las skills de `.claude/skills/` se revisan en este punto.

## E. Segundo proveedor
Outlook/Microsoft 365 con OAuth: es la prueba de que el núcleo es de verdad genérico. Si obliga a tocar `domain` o `app` para añadir el proveedor (debería bastar un crate nuevo), hay un fallo de diseño que corregir.

## F. Funciones avanzadas
IDLE (avisos en tiempo real), cola de envío sin conexión, múltiples cuentas, hilos de conversación, notificaciones. Opcional: backend de Gmail API.

## G. Distribución
Linux (AppImage/deb), firma de código en Windows, actualizaciones automáticas. macOS solo si hay firma y notarización.
