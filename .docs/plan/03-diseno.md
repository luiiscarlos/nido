# 03 · Diseño de la app

Recrear en nido el diseño propio de Luis de `nido-electron`, solo correo y ajustes. Sustituye como referencia al artefacto del rediseño anterior.

## Referencia
- Especificación (valores, medidas, estados, interacciones): `.local/diseno-electron.md`, no versionada.
- De `nido-electron` se toma solo el diseño. Ni código, ni su CSS, ni `nido-muestra.html` (copia del DOM, GPL), ni nada heredado de Mailspring.
- Textos en español.

## Criterios
- Sin rail de apps: solo hay correo y ajustes. Ajustes se abre desde la barra lateral.
- No se pinta un control hasta que funciona.
- Una fase por rama y por PR, y Luis la ve en la app antes de empezar la siguiente.

## Fases

### 1. Marco
- Ventana sin barra de título, con minimizar, maximizar y cerrar dentro de la franja superior. Mínimo 960 × 600.
- Columnas 236 / 380 / resto, redimensionables y recordadas. Ctrl+B pliega la barra lateral.
- Ajustar tokens a la spec: radios, alturas de control, sombras, curva y duraciones, iconos Lucide a trazo 1,6.
- Toca Tauri: permisos de ventana al mínimo (mover, minimizar, maximizar, cerrar).

### 2. Lista
- Cabecera: título cuyo peso crece con los no leídos, ámbito a la derecha, contadores debajo.
- Buscador con pista Ctrl K y coincidencias resaltadas.
- Fila de 104 con columna de marcas (no leído, estrella), cuenta de origen y hora.
- Acciones al pasar el ratón: archivar, papelera, leído/no leído.
- Fijadas arriba. Se mantiene la virtualización.

### 3. Lector
- Franja: Redactar a la izquierda, acciones solo icono centradas y agrupadas.
- Asunto en Bricolage 30, remitente con detalles desplegables, botón Responder partido.
- Conversación con mensajes plegables y «Escribe una respuesta…» al pie.
- Estados vacíos, incluido el nido dibujado (recurso propio de Luis) para bandeja a cero.

### 4. Barra lateral por cuentas
- Bandejas unificadas arriba; debajo cada cuenta, plegable, con sus carpetas y etiquetas.
- Diálogo para elegir y reordenar bandejas, arrastrando o con teclado.
- Necesita vistas por cuenta en Tauri. Toca `store`: `/security-review` antes del PR.

### 5. Ajustes
- Navegación de 224 con buscador y secciones agrupadas.
- Cuentas en lista + ficha, con añadir cuenta y cerrar sesión ahí.
- Apariencia con tarjetas de tema.
- Solo opciones que nido tiene. El bloqueo de imágenes y la confirmación de enlaces siguen fijos.

### 6. Herramientas
- Selección múltiple con acciones en lote.
- Orden y filtros de la lista.
- Spam y etiquetar desde la franja.
- Menú contextual.
- Panel de lectura a la derecha, abajo u oculto.

## Fuera de este plan
- **Posponer y recordatorios:** no existen en el núcleo y la Gmail API no expone posponer. Es una función nueva, se decide aparte.
- **Sin referencia, hay que diseñarlo:** redactor completo, adjuntos, toast de deshacer, estados de error, banners dentro del mensaje, buscar dentro del hilo.
- **Modo claro:** la paleta de la spec no está aprobada. Se implementa y Luis la revisa al final.
