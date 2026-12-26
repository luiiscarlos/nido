# 04 · Bandeja de salida (envío sin conexión)

Pulsar «Enviar» sin red guarda el mensaje en este equipo y sale solo al volver la conexión. Estado (2026-12-19): hechos los dos bloques y probados en la app real con Gmail y la red cortada; integrados (#70 y #72).

## Lo que no puede pasar
1. **Enviar dos veces.** Si la respuesta de Gmail se pierde, no se sabe si el correo salió.
2. **Perder un mensaje**, aunque se cierre la app o falle a medias.
3. **Dar por enviado algo que no salió.**

## Cómo se evita el envío doble
Todo envío pasa por un borrador de Gmail, con lo que ya existe (`save_draft` y `send_draft`):

1. El mensaje se guarda en la base local.
2. Se crea su borrador en Gmail y se apunta el id. Si esto falla a medias, como mucho sobra un borrador; no sale ningún correo.
3. Se apunta «intentado» y se envía ese borrador. Gmail lo borra al enviarlo.
4. Si la respuesta se pierde, se reintenta el mismo borrador:
   - sigue ahí: no había salido, y se envía;
   - ya no está: pudo salir, o lo borraron desde otro sitio. Nunca se da por enviado: se aparta y decide la persona, mirando en Enviados. Si constaba «intentado», el aviso dice que puede que saliera.

**Comprobado con Gmail real (2026-12-19):** enviar o guardar otra vez un borrador ya enviado responde 404, tanto al momento como 15 segundos después, y solo hay un correo.

## Qué hace cada fallo

| Fallo | Resultado |
|---|---|
| Sin red, o Gmail con error 5xx | Espera y se reintenta |
| Sesión caducada | Espera; avisa de que hay que iniciar sesión |
| Gmail rechaza el mensaje | No se reintenta; avisa y se puede editar |

Se reintenta al volver la red, al abrir la app y cada 5 minutos. Un mensaje cada vez por cuenta.

## En la ventana
- «Enviar» funciona como ahora si hay red. Si no la hay, el redactor se cierra y avisa de que saldrá al volver la conexión.
- «Bandeja de salida» aparece en la barra lateral solo si hay algo dentro, con el número.
- Cada mensaje muestra para quién es, cuándo se puso (`0014_outbox_date.sql`) y por qué espera, con las mismas filas que la lista de correo y, al pasar el ratón, «Enviar ahora», «Editar» y «Descartar». Con un envío «intentado» sin resolver, editar y descartar se bloquean hasta saber si salió. Nunca dos entregas a la vez por cuenta: lo garantiza la ventana, con la misma reserva que la sincronización.
- Al cerrar la app o quitar una cuenta con mensajes esperando, se avisa.

### Cómo quedó
- Todo envío pasa por la bandeja, también con red: si nido se cierra a medias, el mensaje sigue ahí y sale al abrirlo.
- «Editar» no saca el mensaje: queda apartado hasta que la versión nueva se envía, se guarda en Gmail o se descarta. Con red, a los 3 segundos pasa a ser un borrador normal.
- Un borrador que espera en la bandeja no se puede abrir desde «Borradores».
- Las entregas van de una en una para todas las cuentas.
- Si Gmail rechaza lo que se acaba de escribir, el redactor sigue abierto, sin el detalle del error.

## Deshacer el envío
Tras «Enviar», el mensaje se guarda en la bandeja de salida **retenido** (`Held::Undo`, propio: no se confunde con «Editar») durante 5, 10, 30 o 60 segundos, o no se retiene (Ajustes → Redacción → Envío; de serie, 5 s). La ventana lo enseña en un aviso flotante (`components/Toast.tsx`, general: texto, acción opcional y una línea que marca el tiempo que queda) con «Mensaje enviado» y «Deshacer»:
- Pasado el plazo, `release_queued` y `deliver_outbox`: sale como cualquier otro.
- «Deshacer» reabre el redactor con `edit_queued`, como «Editar» en la bandeja.
- Un segundo envío durante el plazo suelta el primero al momento.
- Durante el plazo, el mensaje sale en la bandeja como «Se envía en unos segundos», sin botones, y no cuenta en la barra lateral.
- Si se cierra nido antes de que acabe, el aviso de cerrar con correo sin enviar salta, y al abrir nido de nuevo la ventana libera los `Held::Undo` que queden: se pulsó «Enviar», así que salen.
- Con la retención apagada, «Enviar» funciona como antes, con el error en el redactor si Gmail rechaza el mensaje; con ella, el rechazo se ve después, en la bandeja de salida.

## Fuera
- Enviar con la app cerrada.
- Reenviar sin red: hace falta descargar el original con sus adjuntos. Escribir y responder a correos ya descargados sí funciona.
- Guardar borradores sin red.

## Datos
Migración `0008`: tabla `outbox` en la base cifrada, con el mensaje entero (incluidos `Bcc` y adjuntos). Se borra al enviarse, y con la cuenta. Nada de su contenido en errores ni logs. Migración `0012`: cada archivo puede llevar un `content_id` (la imagen de la firma, que va incrustada y no como adjunto: `plan/07`); al reabrir un mensaje de la bandeja esa imagen no se devuelve como archivo.

## Bloques
Un PR cada uno.
1. **Núcleo:** tabla, puerto `Outbox` en `domain` y caso de uso en `app`. Tests: sin red, respuesta perdida, 5xx, borrador borrado fuera, cierre entre pasos.
2. **Ventana:** redactor, bandeja de salida y avisos. Simulador y prueba en la app real con la red cortada.
