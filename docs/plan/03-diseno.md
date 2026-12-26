# 03 · Diseño y funciones de la app

Recrear en nido el diseño propio de Luis de `nido-electron`, solo correo y ajustes, con las funciones importantes de un cliente de correo. El diseño viene de allí; la lógica es toda de nido.

## Referencia
- Especificación (valores, medidas, estados, interacciones): `_local/diseno-electron.md` y `_local/diseno-electron-2.md`, no versionadas.
- Si se contradicen, manda en este orden: decisión de Luis con fecha (`anotaciones.md` de `nido-electron`, la más reciente), captura, especificación.
- De `nido-electron` se toma solo el diseño. Ni código, ni su CSS, ni `nido-muestra.html` (copia del DOM, GPL), ni nada heredado de Mailspring.
- Textos en español e inglés (`ui/src/en.ts`).

## Criterios
- Sin rail de apps de momento (decisión de Luis, 2026-12-17): solo hay correo y ajustes. Ajustes se abre desde el pie de la barra lateral (2026-12-26).
- No se pinta un control hasta que funciona.
- Un bloque por rama y por PR, y Luis lo ve en la app antes de empezar el siguiente.
- Un bloque está hecho cuando está todo lo que lista. Lo que se deje fuera se anota aquí y en la cola.

## Diseño

| Fase | Estado | Falta |
|---|---|---|
| 1. Marco | hecha (#35) | — |
| 2. Lista | hecha (#36) | — |
| 3. Lector | hecha en parte (#37) | dibujo del nido (lo da Luis) |
| 4. Barra lateral por cuentas | hecha (#38, #56) | — |
| 5. Ajustes | hecha (#42) | — |
| 6. Herramientas | hecha (#42, #59 a #61, panel de lectura) | — |
| 7. Formato de los correos HTML | hecha | cambio manual claro/oscuro (después) |

### A. Fidelidad
Hecho. Lo que no se deduce de la referencia:
- Spam: `OctagonAlert` en franja, barra lateral y menús, y el mismo tachado en diagonal para «No es spam» (decisión de Luis, 2026-12-17).
- «⋯» del mensaje: fijar y papelera actúan sobre la conversación entera, como en la franja.
- Etiquetas del hilo: las de todos sus mensajes que tienen fila en la barra lateral, también «Enviados».
- El estado de la sincronización ocupa el sitio de «N mensajes, N sin leer»: «Conectando…» hasta que Google da acceso, «Buscando correo…» hasta que acaba y el resultado cuatro segundos más; cada texto dura al menos 0,7 segundos. El cambio se desliza hacia arriba en 200 ms.
- El botón de parar la sincronización sale en la fila «Sincronizar» de la barra lateral, solo mientras sincroniza.
- Nombre de la cuenta: lo de antes de la @, hasta que se le pueda poner uno.

### B. Elegir y reordenar bandejas
Hecho: en la propia barra lateral, con «Editar»: casillas, arrastre y flechas; «Restablecer» y «Listo» (Esc descarta). Las cuentas también se reordenan (`accounts.order`). De serie se ven Todas las entradas, No leídos, Enviados, Borradores y Papelera. El orden se guarda en las preferencias del núcleo (`views.order`). Solo las bandejas de todas las cuentas; la de entrada se mueve, pero no se oculta.

Bandejas nuevas (2026-12-20), todas sin papelera ni spam, y sin borradores:
- **Para mí o en copia:** la dirección de la cuenta está en «Para» o «Cc». No cuenta los alias (`nombre+algo@`) ni las listas.
- **Adjuntos:** los correos cuyo contenido ya está en el equipo, igual que el filtro; la lista lo avisa.
- **Hoy:** desde la medianoche, en la hora del ordenador. Incluye lo enviado hoy.
- **La entrada de cada cuenta:** solo con más de una. Es la misma vista que en el grupo de su cuenta, así que solo se marca una de las dos. Con varias cuentas, los nombres pasan a «Todas las entradas», «Todos los enviados»…
- Con un orden ya guardado, las bandejas nuevas salen al final; «Restablecer» las pone en su sitio.

Silenciar hilos (2026-12-20):
- La API de Gmail no tiene «silenciar», así que lo hace nido: guarda en este equipo qué hilos están silenciados (`muted_threads`) y, tras cada sincronización, archiva en Gmail lo que haya llegado a ellos. En el móvil desaparece también, pero solo cuando nido sincroniza.
- No se comparte con el «Silenciar» de Gmail: ni se ve allí ni se lee de allí. Al volver a añadir la cuenta, se pierde.
- Gmail deja pasar algunas respuestas, como las que solo van a ti; nido, ninguna.
- Si se silencia con la primera descarga a medias, lo anterior del hilo que aún no haya bajado se queda en la bandeja.
- Lo silenciado sin leer sigue contando en «No leídos». «Dejar de silenciar» no devuelve nada a la bandeja; lo que devuelvas tú se queda allí.

Seleccionar (2026-12-24): se empieza desde el menú contextual de un correo o con el botón «Seleccionar» de arriba del listado (con fondo, a la izquierda del filtro, fuera de su grupo). El título de la lista pasa a «N seleccionados». «Seleccionar todo» marca la vista entera, también lo no cargado; una acción sobre muchas enseña el avance y se puede parar, y lo que falte sigue marcado; Esc y «Cancelar» también la paran, y no empieza otra hasta que termina (2026-12-26). Va conversación a conversación: con miles tarda. Mientras se selecciona, ese botón pasa a «Cancelar», el filtro se pliega con una transición de ancho (`ListTools` con `gone`) y «Seleccionar todo» está en el menú Opciones; la fila de debajo del buscador ya no existe. Las acciones de arriba del panel de lectura van en una rejilla de tres columnas (`main.tsx`) para quedar en el centro del panel y no en el de lo que sobra entre «Redactar» y los botones de la ventana.

Ajustes → Acerca de (2026-12-20): página nueva en «Interfaz», con las licencias de terceros.

### C. Recuento de mensajes
Hecho: «N mensajes, N sin leer» en la cabecera de la lista. Los mensajes son los del buzón; «sin leer» cuenta conversaciones, como la barra lateral, y solo si el mensaje sin leer está en ese buzón. La fila sigue resumiendo la conversación entera.

### D. Etiquetar
Hecho: «Etiquetar como», en «Más opciones» de la franja, con búsqueda por inicio de palabra. Una conversación lleva la etiqueta si la lleva alguno de sus mensajes; al ponerla va a todos menos a los borradores, que en Gmail no la admiten. Con conversaciones de varias cuentas queda desactivado, como «Mover a». Fuera: «Crear “nombre”» (el núcleo no sabe crear etiquetas) y el menú contextual (bloque E).

### E. Orden, filtros y menú contextual
Hecho. Lo que no se deduce de la referencia:
- Filtro, orden y sentido van en un solo menú, a la izquierda de «···», que no se cierra al elegir (decisión de Luis, 2026-12-19).
- Orden por fecha, tamaño (el del mensaje más grande) y asunto (sin «Re:», mayúsculas ni acentos), cada uno con sus dos direcciones. Se recuerda por vista en las preferencias del núcleo (`list.sorts`).
- Filtros «No leídos» y «Adjuntos»: consultas en `store`, no fichas en el buscador. Se quitan al cambiar de vista.
- «Adjuntos» solo conoce los correos cuyo cuerpo está guardado (los recientes y los abiertos): Gmail no dice en las cabeceras si los hay. La lista lo avisa.
- Al buscar no se ofrecen: los resultados van por fecha.
- Menú contextual: «Etiquetar como…» abre el mismo menú que la franja.
- Fuera: ordenar por etiqueta y por marca, e «Ir a».

- «Reenviar como adjunto» (un solo correo): `fetch_original` baja el original entero, sin `Bcc`, y `build_message` lo envía como `message/rfc822` sin codificar. Si no puede viajar así (líneas de más de 998 bytes, NUL), va como archivo `.eml` corriente.

### F. Panel de lectura
Hecho: derecha, abajo u oculto, en Ajustes → Apariencia. Lo que no se deduce de la referencia:
- Las tres disposiciones usan los mismos elementos, solo recolocados: cambiar de una a otra no pierde un mensaje a medio escribir.
- Abajo: la lista mide al menos 250 y el lector 200; el alto se guarda como fracción de la ventana.
- Oculto: «Volver a la lista» junto al asunto; también vuelven `Ctrl K`, elegir una bandeja y archivar. Mientras se redacta, la lista no se ve: hay que cerrar el redactor.
- Fuera: «Escala» de la interfaz.

### G. Formato de los correos HTML
Hecho. `sanitize_html` deja pasar una lista de propiedades (`STYLE_PROPERTIES`: colores, fuentes, medidas y bordes) con valores sin más funciones que las de color: nada de `url()`, `position` ni `transform`. Las hojas `<style>` se siguen quitando, así que los boletines que dependen de ellas pierden parte del formato.
El correo sin colores propios es transparente y usa los del tema; el que los tiene va sobre página blanca sin tocarlos (`has_own_colors`). Cambio manual (2026-12-26): con la app en oscuro, el «⋯» de cada mensaje ofrece «Ver con fondo claro» o «Ver con fondo oscuro»; vale para ese mensaje mientras esté abierto. Oscurecer uno con colores propios invierte sus colores con un filtro (`turned` en `Reader.tsx`) y devuelve los de las imágenes: los tonos se aproximan, no son los exactos.

### H. Revisión del diseño en un lienzo (2026-12-26)
Luis comenta la app entera, dibujada 1:1 en un artefacto, y los cambios pasan al código cuando él lo dice (`feat/diseno-lienzo`). Hecho, además de lo ya corregido arriba:
- **Responder, responder a todos y reenviar** van debajo del mensaje, con el redactor completo; el asunto solo sale al reenviar. Están arriba, delante de «Archivar». Archivar o borrar con una respuesta a medias la guarda como borrador.
- **Lista:** cada fila acaba en una flecha y ya no dice cuántos mensajes tiene la conversación. La bandeja de salida usa las mismas filas, con la hora en que se puso cada mensaje.
- **Menú «⋯» de la lista:** «Todas las cuentas» (Ctrl+1) o la entrada de una sola (Ctrl+2, Ctrl+3…, en el orden de la barra lateral), si hay más de una; «Fotos de contacto», apagado de serie y solo con iniciales; y «Gestionar cuentas». Los atajos no actúan con un menú o un diálogo abierto, ni con AltGr.
- **Detalles del remitente:** al pulsar el nombre salen debajo, como más líneas del mismo texto, la dirección, los destinatarios y la fecha entera. Sin desplegar solo se ve el nombre (Luis, 2026-12-26).
- **Direcciones de correo:** al pulsar una, en la cabecera o en el mensaje, un menú ofrece copiarla, buscar sus correos o escribirle. Si el enlace dice otra cosa, el menú muestra la dirección real. En los correos HTML los enlaces se crean como nodos (`linkAddresses` en `Reader.tsx`), nunca como HTML, y la búsqueda de direcciones (`byAddress` en `mailto.ts`) tiene longitudes acotadas.
- **Enlaces:** un menú sobre el enlace con la dirección completa y «Abrir», en lugar del diálogo.
- **Sin correo abierto:** el pájaro y «Selecciona un correo para leerlo», o lo que se esté viendo (selección, búsqueda, bandeja de salida, papelera vacía).
- **Redactor:** firma (siempre visible), Cc, Cco y «Responder a» junto a «Para», fuera del tabulador; en el pie, «Adjuntar» y el corrector, solo con icono.
- **Desplazamiento suave** (`ui/src/smoothScroll.ts`): la rueda del ratón se desliza; el panel táctil, el teclado y la barra siguen como los da el sistema. La lista solo se vuelve a dibujar cada cuatro filas, no en cada fotograma. Encendido de serie, se apaga en Ajustes → Apariencia y no actúa con «reducir movimiento».
- **Animaciones** (`ui/src/theme.css`): `page-in` al abrir un mensaje o el redactor y `menu-in` en los menús. Con «reducir movimiento» no hay ninguna.

Dibujado y sin hacer: saltar a una fecha, en la cola. La imagen del remitente (contactos de Google, logos conocidos e iconos por tipo) también está en la cola; los servicios externos de logos quedan fuera, porque revelan quién escribe.

## Funciones

Lo que le falta a nido para usarse a diario como `nido-electron`. La lógica es propia.

### Imprescindibles
1. **Recuperar de la papelera y del spam.** Hecho: «Devolver a la bandeja de entrada», «No es spam» y vista de spam. Leer y actuar desde esas vistas solo toca los mensajes que están en ellas.
2. **Sincronizar sola.** Hecho: al abrir (reanuda una descarga cortada) un minuto después de empezar cada una y al volver a la ventana (si han pasado 15 segundos). Si falla se dice en la cabecera de la lista, sin alerta; sincronizar a mano o parar, al pie de la barra lateral.
3. **Precarga de cuerpos en la app.** Hecho: tras sincronizar cada cuenta se guardan los cuerpos de los últimos 30 días (hasta 1 MiB por mensaje y 300 por vez).
4. **Responder a todos.** Hecho: en «Para», a quien va «Responder» (el remitente o, en un mensaje propio, quienes lo recibieron); el resto en «Cc», sin la propia cuenta ni repetidos. Solo se ofrece si hay alguien más. No tiene en cuenta los alias. Si el mensaje pide otra dirección (`Reply-To`), la respuesta va allí en lugar de al remitente, sin texto que lo explique (Luis, 2026-12-20); si esa dirección es solo la propia cuenta, va al remitente.
5. **No perder lo escrito.** Cerrar la ventana con un mensaje a medias lo pierde sin avisar. Se guardan borradores en Gmail (decisión de Luis, 2026-12-17): método nuevo en el puerto, guardar mientras se escribe, y abrir y seguir un borrador desde «Borradores». Hecho en `feat/borradores`: tres segundos después de la última tecla; un borrador con formato hecho en otro sitio pasa a solo texto al guardarlo, y se avisa.
6. **Nombre del remitente.** Hecho: uno por cuenta, en su ficha de Ajustes; se guarda con la cuenta y se borra al cerrar sesión. Vacío, el correo sale solo con la dirección. No se lee de Gmail, y el CLI no lo usa.

### Después
- **Notificación de correo nuevo.** Hecha, solo en Windows: una por cuenta tras cada sincronización, si nido no está delante. No avisa de la primera descarga, lo propio, lo leído, lo silenciado ni lo de más de un día. Sus botones (marcar como leído y cerrar; «mover a la papelera» se quitó el 2026-12-24) actúan solo sobre los correos que anuncia, no sobre su conversación.
- **Abrir archivos `.eml` (2026-12-26).** Hecho (`tauri/src/files.rs`). El sistema lanza nido con la ruta; Rust lee el archivo (hasta 64 MB) y la ventana recibe solo el mensaje, saneado como cualquier otro: nunca maneja rutas. Se lee en el panel del lector, con un aviso de que no está en el correo y sin responder, reenviar ni archivar. El instalador de Windows lo ofrece en «Abrir con» sin cambiar el programa predeterminado; en Linux, el `.deb` declara `message/rfc822`.
- **Crear y colorear etiquetas (2026-12-26).** Hecho, solo en Gmail (`MailLabels`). «Etiquetar como…» ofrece «Crear «X»» si no hay ninguna con ese nombre, y se la pone a lo elegido. El color, con el clic derecho sobre la etiqueta en la barra lateral: 24 de los que admite la API (`LABEL_COLORS`). No se puede quitar el color, renombrar ni borrar una etiqueta desde nido.
- **Bandera (2026-12-26).** Hecha, distinta de «Destacar» (decidido por Luis). Se guarda solo en este equipo (`flagged_threads`), como fijar y silenciar: Gmail no tiene bandera, y en IMAP `\Flagged` ya es la estrella; por eso lo marcado en Mail de Apple sale aquí con estrella. En los menús del mensaje y de la lista, con icono en la fila y la bandeja «Con bandera», apagada de serie.
- **Color de las etiquetas (2026-12-26).** Hecho: `Mailbox.color` (`#rrggbb`, solo Gmail), que llega con la lista de etiquetas en cada sincronización. `LabelIcon` rellena el icono con él.
- **Saltar a una fecha (2026-12-26).** Hecho, en el «⋯» de la lista cuando va por fecha (`ui/src/JumpToDate.tsx`). La lista empieza en ese día (`Listing.start`) y sigue hacia lo anterior, o hacia lo posterior si va de antiguo a reciente; no se carga lo que queda antes. Una franja dice desde qué día y vuelve al principio. Las fijadas no se muestran mientras tanto. Cambiar de vista o de orden lo quita. Teclado: flechas, Re Pág y Av Pág (con Mayús, un año).
- **Imprimir y descargar un mensaje (2026-12-26).** Hecho, en el «⋯» de cada mensaje. Imprimir (`ui/src/print.ts`) monta el mensaje, con asunto, remitente, destinatarios y fecha; sin adjuntos y sin las imágenes que estén bloqueadas. **En Windows**, `PrintDialog.tsx` enseña la hoja y las opciones: `tauri/src/print.rs` carga el mensaje en una ventana oculta, sin scripts, sin comandos y sin poder salir de su página; WebView2 hace el PDF de la vista previa y Windows lo dibuja. «Guardar como PDF» lo deja en Descargas. **En Linux**, o si algo falla al abrir, se usa el diálogo del sistema desde un marco oculto sin scripts; es también lo que abre «Más opciones…». «Descargar como .eml» guarda en Descargas el mensaje tal como llegó, sin los destinatarios ocultos: es `save_attachment` sin número de adjunto, con el nombre del asunto. Necesita conexión.
- **Enlaces `mailto:` (2026-12-25).** Un `mailto:` de un correo ofrece copiar la dirección, buscarla o escribirle (bloque H); si no trae ninguna, abre el redactor directamente. Al escribir, solo se leen `to`, `cc`, `subject` y `body` (`ui/src/mailto.ts`; `bcc`, `attach` y el resto se descartan, y los destinatarios, el asunto y el texto se limpian de caracteres de control y de dirección). Nada se envía sin pulsar Enviar. El instalador de Windows (`tauri/installer-hooks.nsh`, por usuario) registra Nido como programa posible de `mailto:` (Windows no deja que una app se ponga sola como predeterminada: Ajustes → Redacción → «Programa de correo predeterminado» abre `ms-settings:defaultapps`). Si el sistema abre Nido con un `mailto:`, `tauri/src/mailto.rs` lo guarda y la ventana lo recoge con `take_mailto` (también con Nido ya abierto, por el evento `mailto-arrived`). Con el redactor abierto se aplica lo mismo que al pulsar un correo de la lista: lo escrito se guarda como borrador y un aviso ofrece volver a él. Sin hacer: Linux (falta `MimeType=x-scheme-handler/mailto` en el `.desktop` del `.deb`).
- **Segundo plano.** Hecho: «Al cerrar la ventana» en Ajustes → Apariencia: seguir en segundo plano (de serie), minimizar o cerrar por completo. Salir desde el icono guarda antes el borrador y avisa si hay correo por enviar; sin icono, la ventana se minimiza en vez de ocultarse. Con «seguir en segundo plano» la ventana (el webview) se destruye, tras guardar el borrador del redactor, y `tauri/src/background.rs` sigue cada minuto sincronizando, entregando la bandeja de salida y avisando; el icono la recrea. RAM medida: unos 160 MB con la ventana, 7 MB sin ella (#113).
- **Onboarding (2026-12-26, #117).** Hecho: `ui/src/Onboarding.tsx` sustituye a la ventana vacía la primera vez, sin cuentas; quitar después la última cuenta no lo repite. Pasos: bienvenida, elegir (Gmail o IMAP; «Otros proveedores», desactivado), formulario IMAP (el de Ajustes) o espera del navegador, y descarga. Hasta 5 cuentas aquí; Ajustes no tiene tope. Por decisión de Luis, la descarga enseña solo un contador, sin total (comando `downloaded`: mensajes guardados por cuenta), y «Abrir Nido» solo sale al terminar. No hay estado por cuenta: todas aparecen descargando mientras dure la sincronización. Animaciones solo con CSS, sin librería (GSAP descartado por su licencia). El foco va al título de cada paso, Escape vuelve al anterior y la app de debajo queda `inert`. Sin probar en la ventana real.
- **Formato en el redactor.** Hecho (`plan/06-formato.md`).
- Hecho: firmas (`plan/07`; #111, con los arreglos del redactor), autocompletar destinatarios (#109, `Contacts` en `domain`, `RecipientField` en `Composer.tsx`) y deshacer envío (#110, `plan/04`). Redactor: «Responder a» (`OutgoingMessage.reply_to`, cabecera Reply-To; las filas antiguas de la bandeja de salida se leen sin él) y barra de formato con Fuente, Tamaño, Tachado, Cita y Emojis (el limpiador de `app/format.rs` admite `strike`/`s` y `font face` solo de la lista `FONTS`). Animaciones del redactor (`components/Reveal.tsx` para abrir y cerrar filas; entrada de insignias y del panel de emojis, de 120–200 ms; con «reducir movimiento» no hay ninguna). Aviso flotante general (`components/Toast.tsx`) para lo que deba avisar y ofrecer una acción (hoy, «Deshacer» del envío). La barra de formato (2026-12-24) tiene botones planos y cuadrados, y se encoge por niveles medidos con `ResizeObserver` (`FormatBar.tsx`): primero el nombre de la fuente, luego el del tamaño, luego Cita, Enlace y Quitar formato pasan a «Más opciones», y al final los cuatro estilos a un menú; solo da cada paso mientras la barra desborda. Las filas Cc, Cco y «Responder a» se cierran con una X, con Escape o solas a los 10 s sin foco ni contenido (el foco vuelve a «Para» solo si estaba en la fila).

### Fuera de este plan
- **Posponer y recordatorios:** no existen en el núcleo y la Gmail API no expone posponer. Es una función nueva, se decide aparte.
- **Vaciar papelera o spam:** el permiso `gmail.modify` no deja borrar de forma permanente; haría falta el completo (`https://mail.google.com/`). Luis lo deja para más adelante (2026-12-26); está en la cola.
- Calendario, contactos, actividad, plantillas, reglas, suscripción, MCP y plugins.

## Sin referencia, hay que diseñarlo
Redactor completo (en `nido-electron` es el de Mailspring con retoques: solo son propios los botones en píldora, el desplegable «De» y la barra de formato), adjuntos, toast de deshacer, estados de error, banners dentro del mensaje, buscar dentro del hilo.

## Colores
Elegidos por Luis (2026-12-19) en el artefacto del diseño; sustituyen a los de la especificación. Valores en `ui/src/theme.css`.

| Zona | Token | Oscuro | Claro |
|---|---|---|---|
| Barra lateral | `sidebar` | `#1e1e1e` (medio) | `#e9e9e9` (el más oscuro) |
| Cabecera de la lista y franja de acciones | `header` | `#202020` (el más claro) | `#f4f4f4` (medio) |
| Lista y correo abierto | `background` | `#1a1a1a` (el más oscuro) | `#ffffff` (el más claro) |

- Grises neutros, sin azul ni crema.
- El buscador no tiene fondo propio: solo un borde fino.
- La línea entre correos empieza donde empieza el texto. Al pasar el ratón, la fila cambia muy poco (`muted` al 45 %).
- Los botones que salen al pasar el ratón por un correo no llevan fondo propio: el texto se desvanece hasta el color de la fila (`--row`).
- Textos: contraste de 4,5:1 o más sobre cualquiera de estos fondos.
