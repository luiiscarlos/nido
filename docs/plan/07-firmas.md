# 07 · Firmas

Varias firmas por cuenta, una por defecto, con formato, plantillas y, al final, imágenes. Decidido con Luis el 2026-12-24. Tres bloques, hechos en una sola rama (`feat/firmas-y-redactor`, con los arreglos del redactor) y con **un solo PR** (decisión de Luis, 2026-12-24), integrado: #111.

## Decisiones
- **Ajustes:** pestaña propia «Firmas» (grupo Correo), con la misma estructura que Cuentas: a la izquierda las firmas agrupadas por cuenta, a la derecha el editor.
- **Con formato:** el mismo editor y la misma limpieza estricta (`app::format`) que el redactor: negrita, cursiva, subrayado, tamaños, listas y enlaces. Sin imágenes en el HTML de la firma: la limpieza no cambia; la imagen es aparte (bloque 3).
- **En el redactor:** un bloque bajo el texto, encima de la cita, y no dentro del campo editable (frágil con el corrector y con la cita). Se añade al enviar y no se edita mensaje a mensaje: se retoca en Ajustes. Un menú en la fila «Para», a la izquierda de «Cc», la cambia o la quita; si la cuenta no tiene ninguna, ofrece crearla. Mensaje nuevo, respuesta y reenvío abren con la firma por defecto de la cuenta; al cambiar «De», pasa a la de la otra.
- **Plantillas (bloque 2):** se elige una de la galería y debajo sale un formulario con sus datos; arriba, la vista previa, que se actualiza al escribir. El resultado es una firma normal.
- **Plantillas propias e imágenes (bloque 3):** el diseño propio usa huecos `{{nombre}}`; de ellos sale el formulario. Las imágenes van **incrustadas en el correo** (adjunto inline con `Content-ID`), guardadas cifradas en la base, solo PNG, JPEG y GIF (no SVG) y con tope de tamaño.

## Bloque 1
- `domain`: `Signature` y puerto `Signatures` (listar, guardar, borrar, poner por defecto).
- `store`: migración `0011_signatures`: `id`, `account` (borra en cascada con la cuenta), `name`, `html` limpio, `is_default`; una sola por defecto por cuenta.
- `app`: la firma se añade al cuerpo antes de la cita en `compose` (texto y HTML) y se guarda dentro de borradores y de la bandeja de salida.
- `tauri`: comandos de gestión y `Draft.signature` (el id; la ventana nunca manda HTML de firma: se lee de la base).
- `ui`: pestaña «Firmas», `Composer` con el bloque y el menú «Firma». Un borrador o un mensaje de la bandeja que se reabre ya lleva su firma en el texto: se abre sin firma aparte, para no duplicarla.

## Bloque 2 (2026-12-24)
- Solo `ui`: sin cambios en Rust ni en la base. Una plantilla es una función de unos datos (nombre, cargo, empresa, teléfono, correo, web) a HTML (`ui/src/signatureTemplates.ts`); el resultado se guarda como cualquier firma y pasa por `format::clean` en Rust, que es quien manda.
- Solo usan lo que la limpieza conserva: `div`, `b`, `i`, `font size`, `br` y enlaces `http`, `https` y `mailto`. Sin colores, tablas ni imágenes (las imágenes, en el bloque 3).
- Todo lo escrito entra escapado; la web solo se convierte en enlace si es `http(s)` (se añade `https://` si falta el esquema) y el correo si tiene forma de dirección; si no, queda como texto.
- Flujo en «Firmas → Nueva firma»: galería con «En blanco» y cuatro plantillas con datos de ejemplo; al elegir una salen la vista previa (con el ejemplo atenuado hasta que se escribe el nombre), el formulario y la galería para cambiar de plantilla; «Ajustar a mano» pasa al editor con lo ya hecho. Las firmas que ya existen se abren en el editor de siempre.
- Los textos de las plantillas («Un saludo,», «Tel.») están en `en.ts`.

## Bloque 3a: imagen de la firma
- Una imagen por firma (`signatures.image_type` e `image`, migración 0012; la base ya está cifrada). Listar las firmas solo dice si hay imagen (`Signature.image`); el contenido se pide aparte (`Signatures::signature_image`).
- `app::image::accept` decide qué se guarda, por los bytes y no por lo que diga la ventana: PNG, JPEG o GIF, hasta 256 KB y 1200 px de lado. Se queda solo lo que es la imagen y se quita lo demás (texto, EXIF, XMP, comentarios, ubicación, fecha; en JPEG también lo que sigue al final de la imagen; en GIF, comentarios y extensiones ajenas). El almacén vuelve a limitar el peso.
- Viaja **incrustada**: parte `multipart/related` con `Content-ID` y `<img src="cid:…">`, no como adjunto descargable (`OutgoingAttachment.content_id`; `outbox_files.content_id`). `mail::build` solo acepta PNG, JPEG o GIF como parte incrustada y un id de una sola palabra (va en una cabecera).
- La limpieza estricta quita las imágenes del HTML, así que `signed` deja una palabra única en cursiva en su lugar (la cursiva hace que el mensaje tenga parte HTML aunque no tenga más formato) y `embed` la cambia por la imagen una vez limpio. Si no se puede, el mensaje sale sin imagen.
- Solo al **enviar**, no en los borradores: un borrador abierto de nuevo se edita como texto y perdería la imagen. Consecuencia: un mensaje reabierto desde un borrador o desde «Deshacer envío» se envía sin imagen (y no avisa de «formato perdido» por ella: `as_form` la quita antes de mirarlo).
- Cambiar o quitar la firma cuenta como cambio del borrador (`SIGNATURE` en `Composer.tsx`), para que el borrador guardado no conserve la firma quitada.
- No cambia la limpieza de las firmas (siguen sin `<img>`).

## Bloque 3b: plantillas propias
- La persona escribe una firma con huecos `{{Nombre}}` en el editor libre y la guarda como **plantilla** (tabla `signature_templates`, migración 0013, por cuenta, HTML limpio con `format::clean`; los huecos son texto y se conservan). Máximo 30 por cuenta y 64 KiB cada una. Puerto aparte, `SignatureTemplates`.
- Una firma no se envía con huecos: en el editor libre, con huecos, «Guardar» queda desactivado y aparece «Guardar como plantilla». La imagen no se ofrece mientras hay huecos (es de la firma, no de la plantilla).
- Al crear una firma, las plantillas propias salen en la galería tras las cuatro de nido, con un botón para eliminarlas (con confirmación; las firmas ya hechas no cambian). El formulario tiene un campo por hueco distinto, en el orden en que aparecen; el texto del hueco es la etiqueta. Un hueco es `{{texto}}` de hasta 40 caracteres, sin llaves, `<` ni `>`.
- Se rellena en la ventana (`own()` en `signatureTemplates.ts`): cada hueco se cambia, en una sola pasada, por el valor escapado; uno vacío no deja nada. El resultado se guarda como firma normal y Rust la limpia otra vez.
- Límites asumidos: un hueco dentro de un enlace (`href`) no funciona, porque la limpieza quita los enlaces sin esquema; y no hay edición de una plantilla guardada (se elimina y se vuelve a guardar).

## Notas de la implementación
- Todo comando de Tauri nuevo hay que declararlo en `tauri/build.rs` y permitirlo en `tauri/capabilities/default.json`; si no, la app real lo deniega y los simuladores no lo ven. Un test de `tauri/src/main.rs` lo comprueba.
- La interfaz tiene un `ErrorBoundary` (`ui/src/components/ErrorBoundary.tsx`) alrededor del redactor y de toda la ventana: un fallo al pintar enseña el error y los componentes implicados en vez de dejar la ventana en negro.
- `FormatBar` tuvo un bucle de renderizado («Maximum update depth exceeded») que no se reprodujo fuera de la app real; su `useLayoutEffect` tiene ahora un tope de seis cambios seguidos y un `console.warn` con las medidas si no se asienta.

## Seguridad
- La firma es contenido que escribe la persona, pero se limpia igual que lo que viene de fuera al abrir y al guardar.
- La ventana pide la firma por id: lo que se envía sale de la base, no de lo que diga la ventana.
- Nada del contenido en logs ni errores.
