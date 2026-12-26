# Plan 10 · Imagen del remitente

Con «Fotos de contacto» encendido (apagado de serie), la lista y el mensaje muestran lo primero que haya:

1. La foto del contacto de Google.
2. El logo, si es una marca muy conocida (30 a 50, dentro de la app).
3. Un icono según el tipo de remitente (tienda, banco, viajes, envíos…), de una lista propia de 200 a 300 dominios.
4. La inicial, como hoy.

No se pregunta a ningún servicio externo de logos.

## Decisiones de Luis, antes de programar

1. **Permiso de Google.** `contacts.readonly` da los contactos guardados, con sus direcciones y fotos. Hay otro aparte, `contacts.other.readonly`, para las personas a las que se ha escrito sin guardarlas. *Recomendado:* solo el primero; es lo mínimo que hace falta.
2. **Cuándo se pide.** *Recomendado:* solo al encender «Fotos de contacto», con un botón por cuenta, y no a todo el mundo al iniciar sesión. Quien no lo use no ve cambiar sus permisos.
3. **Logos de marcas.** Que un archivo tenga licencia libre no da derecho a usar la marca: cada una tiene sus normas. *Recomendado:* una primera entrega con fotos, iconos por tipo e iniciales, y los logos después, revisados uno a uno.

## Permisos y verificación

- Falta confirmar en la consola de Google Cloud si `contacts.readonly` cuenta como permiso sensible: la documentación consultada no lo dice con claridad. Si lo es, se suma a la verificación pendiente (`plan/02`, bloque A). El de Gmail ya la exige.
- El permiso se añade en la consola y en la pantalla de consentimiento. Las cuentas ya conectadas inician sesión otra vez si lo quieren.
- Si se deniega, todo sigue igual: iconos e iniciales.

## Contactos

- People API, `people.connections.list`, con `personFields=emailAddresses,photos` y páginas de hasta 1000. Nada más: ni teléfonos ni notas.
- Se guarda el `syncToken` para pedir solo los cambios. Caduca a los 7 días; entonces se vuelve a pedir todo.
- Las fotos genéricas de Google no se guardan: vale más la inicial.
- La descarga de las fotos solo acepta `https` y servidores de Google, sin mandar el token de acceso, con tope de tamaño y de tiempo. Se comprueba que es una imagen con el código que ya limpia las de las firmas.
- Dirección y foto se guardan en la base cifrada, por cuenta, y se borran al quitar la cuenta o al apagar la opción.
- La ventana recibe la imagen desde Rust, nunca su dirección.

## Logos e iconos

- **Quién es de verdad:** cualquiera puede escribir un remitente falso. El logo solo sale si el servidor de correo de la cuenta confirma al remitente (`Authentication-Results` con DMARC correcto para ese dominio). Solo vale la cabecera que pone ese servidor: el mensaje puede traer otras inventadas. Hoy nido no la guarda; hace falta una migración, y los correos ya descargados se quedan sin logo hasta volver a pedirla.
- **Dominio:** el exacto o un subdominio. `banco.example` vale para `avisos.banco.example`, no para `banco.example.otro.test`.
- **Correo personal** (`gmail.com`, `icloud.com`, `outlook.com`…): nunca logo ni icono.
- **Iconos por tipo:** de Lucide, que ya está en la app. También piden remitente confirmado: un icono de banco da confianza.
- La lista de dominios es un archivo propio, escrito a mano.

## Piezas

- `domain`: puerto para los contactos con foto, y si el remitente está confirmado en `MessageHeader`.
- `gmail`: People API y lectura de `Authentication-Results`. En `imap`, solo esto último.
- `store`: migración con las fotos y el remitente confirmado.
- `ui`: una sola pieza para la imagen, usada en la lista y en el mensaje.

## Pruebas

Remitente falso con cabecera inventada, dominio parecido, subdominio, foto que no es imagen, foto demasiado grande, permiso denegado, cuenta quitada. La prueba con contactos reales la hace Luis.
