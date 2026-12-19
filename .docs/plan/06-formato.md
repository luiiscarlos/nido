# 06 · Formato de texto en el redactor

Estado (2026-12-19): aprobado por Luis. Hechos: bloque 1 (`feat/formato-texto`) y bloque 2 (`feat/formato-botones`).

## Qué entra
- **Botones:** negrita, cursiva, subrayado, tamaño (pequeño, normal, grande, muy grande), alineación (izquierda, centro, derecha, justificado), lista con viñetas y numerada, enlace y quitar formato. Ctrl B, I y U. Ctrl B ya oculta la barra lateral: dentro del mensaje pasa a ser negrita.
- **Dónde:** una barra entre el asunto y el mensaje, siempre a la vista, con los mismos grupos de botones que la barra de acciones.
- **Fuera por ahora:** colores, tipos de letra e imágenes dentro del texto.

## Cómo se escribe
- El `textarea` pasa a ser un campo editable con formato (`contenteditable`) con los comandos del navegador (`execCommand`). Están marcados como obsoletos, pero funcionan, deshacen con Ctrl Z y el corrector ya usa uno. Sin dependencias nuevas. Si se quedan cortos, la alternativa es ProseMirror (MIT).
- **Pegar** pega solo el texto: lo copiado de una web traería estilos e imágenes ajenas.
- **Corrector:** el subrayado deja la copia de detrás y pasa a la API de resaltado del navegador (`CSS.highlights`), que no toca el texto. Comprobado en Chrome; falta verlo en la ventana real y, más adelante, en Linux.

## Cómo se envía
- `build.rs` ya envía texto y HTML juntos: falta que el redactor mande el HTML. La versión en texto va siempre.
- Un mensaje sin ningún formato sale solo como texto, igual que hoy.
- **Borradores y bandeja de salida:** guardan el HTML y lo recuperan al seguir escribiendo. Si un borrador hecho en Gmail trae algo que nido no sabe editar (tablas, colores), el aviso actual lo dice antes de perderlo.
- **Responder y reenviar:** en el bloque 3, lo citado irá en un bloque de cita y con su formato. Hoy se cita solo el texto, línea a línea con «>», y un correo que solo trae HTML no se cita.

## Seguridad
Un borrador abierto desde Gmail es HTML ajeno y entraría en la ventana principal, no en el marco aislado del lector. Por eso Rust lo limpia con una lista cerrada, más estricta que la del lector (solo las etiquetas de los botones, sin imágenes ni estilos libres), al abrirlo y otra vez antes de guardar o enviar. Con tests de código malicioso (`crates/app/src/format.rs`). Los enlaces del campo no se pueden seguir: se llevarían la ventana.

## Bloques
1. **Campo nuevo (hecho):** mismo comportamiento que ahora (corrector, corregir al escribir, deshacer, teclado), sin botones. Es el más arriesgado.
2. **Formato (hecho):** botones, limpieza en Rust, envío, borradores y bandeja de salida.
3. **Citas con formato** al responder y reenviar.
