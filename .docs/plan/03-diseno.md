# 03 · Diseño y funciones de la app

Recrear en nido el diseño propio de Luis de `nido-electron`, solo correo y ajustes, con las funciones importantes de un cliente de correo. El diseño viene de allí; la lógica es toda de nido.

## Referencia
- Especificación (valores, medidas, estados, interacciones): `.local/diseno-electron.md` y `.local/diseno-electron-2.md`, no versionadas.
- Si se contradicen, manda en este orden: decisión de Luis con fecha (`anotaciones.md` de `nido-electron`, la más reciente), captura, especificación.
- De `nido-electron` se toma solo el diseño. Ni código, ni su CSS, ni `nido-muestra.html` (copia del DOM, GPL), ni nada heredado de Mailspring.
- Textos en español.

## Criterios
- Sin rail de apps de momento (decisión de Luis, 2026-12-17): solo hay correo y ajustes. Ajustes se abre desde la barra lateral.
- No se pinta un control hasta que funciona.
- Un bloque por rama y por PR, y Luis lo ve en la app antes de empezar el siguiente.
- Un bloque está hecho cuando está todo lo que lista. Lo que se deje fuera se anota aquí y en la cola.

## Diseño

| Fase | Estado | Falta |
|---|---|---|
| 1. Marco | hecha (#35) | — |
| 2. Lista | hecha (#36) | recuento «N mensajes» |
| 3. Lector | hecha en parte (#37) | menú «⋯» del mensaje, etiquetas junto al asunto, cuerpo en oscuro, dibujo del nido (lo da Luis) |
| 4. Barra lateral por cuentas | hecha en parte (#38) | diálogo para elegir **y reordenar** bandejas (hoy solo se ocultan, en Ajustes), «Sincronizado hace X» al pie |
| 5. Ajustes | hecha en parte (#42) | detalles del bloque A |
| 6. Herramientas | en parte (#42): selección múltiple y spam | bloques D a F |
| 7. Formato de los correos HTML | sin empezar | bloque G |

### A. Fidelidad
Diferencias entre la app y la referencia:
- Franja: sacar Fijar (va al «⋯» del mensaje) y dejar un solo botón leído/no leído que cambia según el estado. Grupos: archivar, spam, papelera | destacar, leído | mover, etiquetar.
- Icono de spam: `OctagonAlert` en franja, barra lateral y menús, y `ShieldCheck` para «No es spam». Hoy son `ShieldAlert` y `TriangleAlert`.
- Lector: menú «⋯» (responder, reenviar, fijar, papelera) y etiquetas del hilo en píldoras junto al asunto.
- Cuerpo del mensaje transparente, con el texto del color del tema. Hoy va siempre sobre blanco, también en oscuro. Vale para todos los correos mientras no se haga el bloque G, porque el saneado quita los colores del remitente.
- Pie de la barra lateral: «Sincronizado hace X».
- Pesos: nombre de la ficha de cuenta 30/400 y título del redactor 30/300 (hoy 560 los dos).
- Ficha de cuenta: avatar de 64 con la inicial (22/400), correo debajo del nombre y acciones solo icono en la franja. Avatar de 32 en la lista.
- «Añadir cuenta» en primario suave, como Redactar: fondo de acento al 6 %, 14 % en hover. El único botón sólido del correo es Enviar.
- Redactor: «De» usa el desplegable del sistema; debe usar el menú propio de 240.

### B. Elegir y reordenar bandejas
Diálogo con arrastre y teclado. El orden se guarda en las preferencias del núcleo, como ya se guarda la visibilidad.

### C. Recuento de mensajes
«N mensajes» en la cabecera de la lista, junto al arreglo del contador de no leídos por buzón (los dos tocan `store`).

### D. Etiquetar
Menú «Etiquetar como» con búsqueda, marcada o parcial. El núcleo ya sabe añadir y quitar buzones.

### E. Orden, filtros y menú contextual
- Orden por fecha, tamaño y asunto, con dirección; filtros «No leídos» y «Adjuntos». Necesita consultas nuevas en `store`: no vale ordenar solo las páginas cargadas.
- Menú contextual de la lista con las acciones que ya existan.

### F. Panel de lectura
Derecha, abajo u oculto, con la fila de 44 de una línea.

### G. Formato de los correos HTML
`sanitize_html` usa la lista por defecto de `ammonia`, que quita `style`, `bgcolor`, `width` y demás: un boletín se ve como texto suelto. Permitir solo propiedades seguras (`filter_style_properties`: colores, fuentes, medidas y bordes; nada con `url()`, ni `position`), con `/security-review`.
Después, en oscuro: el HTML sin colores propios sigue transparente y el que los tenga va sobre página clara (#fbfaf7) sin tocarlos. Cómo se detecta es lógica nuestra: la de `nido-electron` es heredada. El cambio manual claro/oscuro (en el «⋯», solo con la app en oscuro, global) queda para después.

## Funciones

Lo que le falta a nido para usarse a diario como `nido-electron`. La lógica es propia.

### Imprescindibles
1. **Recuperar de la papelera y del spam.** Hoy ninguna acción funciona ahí: `act` pide la conversación a `store.thread`, que excluye esos buzones, y responde que no está en el equipo. Además `Move` solo quita la bandeja de entrada, así que la marca de papelera o spam se quedaría. Incluye «No es spam» y una vista de spam unificada.
2. **Sincronizar sola**, al abrir y cada pocos minutos. Hoy solo con el botón. Cubre reanudar una descarga cortada.
3. **Precarga de cuerpos en la app.** `app::prefetch` existe pero solo lo llama el CLI: sin ella cada correo se descarga al abrirlo y la búsqueda local no ve los cuerpos sin abrir.
4. **Responder a todos.** No existe en `app::compose`, y la ventana no recibe el Cc del mensaje.
5. **No perder lo escrito.** Cerrar la ventana con un mensaje a medias lo pierde sin avisar. Se guardan borradores en Gmail (decisión de Luis, 2026-12-17): método nuevo en el puerto, guardar mientras se escribe, y abrir y seguir un borrador desde «Borradores».
6. **Nombre del remitente.** Los correos salen solo con la dirección.

### Después
- Aviso de correo nuevo (depende de 2), autocompletar destinatarios, firmas (varias por cuenta, una por defecto: decisión de Luis), formato en el redactor, deshacer envío, abrir enlaces `mailto:` en el redactor.

### Fuera de este plan
- **Posponer y recordatorios:** no existen en el núcleo y la Gmail API no expone posponer. Es una función nueva, se decide aparte.
- **Vaciar papelera o spam:** el permiso `gmail.modify` no deja borrar de forma permanente.
- Calendario, contactos, actividad, plantillas, reglas, suscripción, MCP y plugins.

## Sin referencia, hay que diseñarlo
Redactor completo (en `nido-electron` es el de Mailspring con retoques: solo son propios los botones en píldora, el desplegable «De» y la barra de formato), adjuntos, toast de deshacer, estados de error, banners dentro del mensaje, buscar dentro del hilo.

**Modo claro:** la paleta de la spec no está aprobada. Está implementada y Luis la revisa al final.
