# 07 · Firmas

Varias firmas por cuenta, una por defecto, con formato, plantillas y, al final, imágenes. Decidido con Luis el 2026-12-24. Tres bloques, un PR cada uno.

## Decisiones
- **Ajustes:** pestaña propia «Firmas» (grupo Correo), con la misma estructura que Cuentas: a la izquierda las firmas agrupadas por cuenta, a la derecha el editor.
- **Con formato:** el mismo editor y la misma limpieza estricta (`app::format`) que el redactor: negrita, cursiva, subrayado, tamaños, listas y enlaces. Sin imágenes en los bloques 1 y 2.
- **En el redactor:** un bloque bajo el texto, encima de la cita, y no dentro del campo editable (frágil con el corrector y con la cita). Se añade al enviar y no se edita mensaje a mensaje: se retoca en Ajustes. Un menú «Firma ▾» junto a «Adjuntar» la cambia o la quita. Mensaje nuevo, respuesta y reenvío abren con la firma por defecto de la cuenta; al cambiar «De», pasa a la de la otra.
- **Plantillas (bloque 2):** se elige una de la galería y debajo sale un formulario con sus datos; arriba, la vista previa, que se actualiza al escribir. El resultado es una firma normal.
- **Plantillas propias e imágenes (bloque 3):** el diseño propio usa huecos `{{nombre}}`; de ellos sale el formulario. Las imágenes van **incrustadas en el correo** (adjunto inline con `Content-ID`), guardadas cifradas en la base, solo PNG, JPEG y GIF (no SVG) y con tope de tamaño.

## Bloque 1
- `domain`: `Signature` y puerto `Signatures` (listar, guardar, borrar, poner por defecto).
- `store`: migración `0011_signatures`: `id`, `account` (borra en cascada con la cuenta), `name`, `html` limpio, `is_default`; una sola por defecto por cuenta.
- `app`: la firma se añade al cuerpo antes de la cita en `compose` (texto y HTML) y se guarda dentro de borradores y de la bandeja de salida.
- `tauri`: comandos de gestión y `Draft.signature` (el id; la ventana nunca manda HTML de firma: se lee de la base).
- `ui`: pestaña «Firmas», `Composer` con el bloque y el menú «Firma». Un borrador o un mensaje de la bandeja que se reabre ya lleva su firma en el texto: se abre sin firma aparte, para no duplicarla.

## Seguridad
- La firma es contenido que escribe la persona, pero se limpia igual que lo que viene de fuera al abrir y al guardar.
- La ventana pide la firma por id: lo que se envía sale de la base, no de lo que diga la ventana.
- Nada del contenido en logs ni errores.
