# Plan 02 · Hoja de ruta tras el núcleo

Orden propuesto. Cada bloque se convierte en su propio plan detallado cuando le toque. Estado (2026-12-26): A a D hechos, con la `v0.2.2` publicada y la 0.2.3 en preparación (`CHANGELOG.md`), salvo lo pendiente de `plan/03`; E en curso; el resto sin empezar. E y F se intercambiaron el 2026-12-19 (decisión de Luis): las funciones avanzadas van antes que el segundo proveedor.

## A. Google Cloud (bloquea la fase 2 del plan 01)
Proyecto, pantalla de consentimiento «Externo», Gmail API activada, cliente OAuth de tipo escritorio, scope `https://www.googleapis.com/auth/gmail.modify` (leer, enviar y modificar, sin borrado permanente). En modo «Testing» el refresh token caduca a los 7 días: para uso personal, publicar la app sin verificar. El `client_id`/`secret` van a `_local/` y a secretos de GitHub, nunca al repo.

**Condiciona la venta:** `gmail.modify` es un scope restringido, igual que el acceso por IMAP. Sin verificar, la app muestra un aviso y admite 100 usuarios nuevos en total. Verificarla exige dominio propio, página de inicio, política de privacidad y un vídeo del flujo. La evaluación de seguridad anual se pide a las apps que acceden a los datos desde o a través de un servidor de terceros; nido no tiene servidor, pero la página de Google no aclara el caso de escritorio. Hay que confirmarlo antes de invertir en planes de pago. Fuentes: [verificación](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification), [límite de usuarios](https://support.google.com/cloud/answer/7454865).

## B. Cierre del núcleo
Estabilizar los puertos de `domain` y los casos de uso de `app`, documentar, cobertura de tests razonable, `nido` CLI usable de extremo a extremo.

## C. Tauri y release
- Crear `tauri/` como capa fina de entrada, igual que `cli`: ensambla los crates sin lógica propia (comandos Tauri, sin lógica).
- Comprobar WebView2.
- Workflow `release.yml`: se dispara al subir un tag `v*`; verifica que el tag cuelga de `main`, ejecuta todos los tests y construye el instalador de Windows con el CLI de Tauri (sin `tauri-action`, para no depender de una acción de terceros) en un job sin permiso de escritura, y otro job lo publica como release en borrador. El instalador lleva el `client_id`/`secret` incrustado desde los secretos `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` (extraíble; asumido por Google en apps de escritorio). Sin firma de código: aparecerá SmartScreen.

## D. UI
**Framework decidido (2026-12-16): React + TypeScript + Vite**, con el ecosistema ya resuelto (lista virtual, editor, componentes accesibles) por encima del menor tamaño de Svelte. El diseño está especificado fuera del repo (artefacto de Luis, solo diseño); los componentes se reescriben, sin copiar código de `nido-electron` (GPL, ver `CLAUDE.md`). Lista de mensajes virtualizada, lector con HTML saneado (`ammonia`, iframe aislado, imágenes remotas bloqueadas), editor de texto, ajustes de cuenta. Las skills de `.claude/skills/` se revisan en este punto.

## E. Funciones avanzadas
Hecho: cola de envío sin conexión (`plan/04-bandeja-de-salida.md`), idioma de la app y corrector en el redactor (`plan/05-corrector.md`), cada uno con su idioma. También: cuándo se marca un correo como leído, formato de texto (`plan/06-formato.md`), más bandejas, silenciar hilos, responder a la dirección que pide el mensaje, notificación de correo nuevo con botones y seguir en segundo plano al cerrar la ventana. Autocompletar destinatarios y deshacer envío, hechos el 2026-12-24. Firmas (#111), enlaces `mailto:` (#112), segundo plano sin ventana (#113), cuentas IMAP/SMTP (#116, `plan/08-imap.md`) y onboarding (#117), hechos entre el 2026-12-25 y el 26. Los avisos del servidor en tiempo real quedan para después. Multicuenta e hilos ya están hechos.

## F. Segundo proveedor
Outlook/Microsoft 365 con Microsoft Graph, en un crate `crates/providers/outlook`: es la prueba de que el núcleo es de verdad genérico. Si obliga a tocar `domain` o `app` para añadir el proveedor (debería bastar un crate nuevo), hay un fallo de diseño que corregir. Comprobar antes: el id de un mensaje puede cambiar al moverlo de carpeta (Graph ofrece ids inmutables), el cursor debe cubrir carpetas que se crean o se borran, y el refresh token de Microsoft puede no caber en el almacén de Windows, que limita el tamaño de cada credencial.

## G. Distribución
Linux (`.deb`) y Windows de 32 bits: hechos, sin probar en un equipo real. Sin AppImage: lleva dentro WebKitGTK, que es LGPL. Falta: firma de código en Windows, actualizaciones automáticas. macOS solo si hay firma y notarización.

## H. Cuenta nido (idea a futuro, sin planificar)
Cuenta creada desde la web de nido (`www`, fuera de este repo) a la que se conecta la app. Antes de diseñarla hará falta un plan propio. Límite acordado con Luis: el servidor guarda registro, plan, pagos y ajustes, **nunca los correos ni el acceso a Gmail**. Con ellos en un servidor, Google exige una evaluación de seguridad anual (bloque A) y un solo ataque expondría a todos los usuarios.
