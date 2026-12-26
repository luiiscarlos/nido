# Plan 10 · Imagen del remitente

Con «Fotos de contacto» encendido (apagado de serie), la lista y el mensaje muestran lo primero que haya:

1. La foto del contacto de Google.
2. El logo, si es una marca muy conocida (30 a 50, dentro de la app).
3. Un icono de color según el tipo de remitente, de una lista propia de unos 300 dominios.
4. La inicial, como hoy.

No se pregunta a ningún servicio externo de logos.

## Estado

Hechos el 1, el 3 y el 4 (#127). Los logos quedan para una segunda entrega (`QUEUE.md`): que un archivo tenga licencia libre no da derecho a usar la marca, y cada una tiene sus normas.

## Permiso

- `contacts.readonly`, solo para los contactos guardados. Se pide al conectar la cuenta (decisión de Luis, 2026-12-26) y se puede rechazar: lo demás funciona igual (`OAuthConfig.optional_scopes`).
- Las cuentas ya conectadas lo dan al volver a añadirlas en Ajustes → Cuentas; no se borra nada. Si falta, la ventana lo avisa.
- La People API ya está activada en Google Cloud (Luis, 2026-12-26). **Pendiente de Luis, antes de publicar:** probarlo con una cuenta real y ver si el permiso cuenta como sensible. Si lo es, se suma a la verificación (`plan/02`, bloque A).

## Contactos

- `people.connections.list` con `personFields=emailAddresses,photos`: ni teléfonos ni notas. Hasta 10.000 contactos.
- Se piden al abrir la ventana, al encender la opción y al añadir una cuenta. Solo se descargan las fotos nuevas o cambiadas; las que dibuja Google con una letra, no.
- La foto se baja solo por `https` de `*.googleusercontent.com`, sin el token de acceso y con tope de 256 KB, y pasa por el código que ya comprueba y limpia las imágenes de las firmas.
- **Solo con el remitente confirmado**, como los iconos: un correo falso no debe llevar la cara de un contacto.
- Se guardan en la base cifrada (`contact_photos`) y se borran al quitar la cuenta o apagar la opción. La ventana recibe la imagen, no su dirección.

## Iconos por tipo

- Seis tipos, cada uno con su color (decisión de Luis, 2026-12-26): compras, dinero, viajes, ocio, redes sociales y servicios.
- Lista propia en `crates/app/src/senders.rs`: dominio exacto o un subdominio suyo. Sin dominios de correo personal.
- **Solo con el remitente confirmado**, porque un icono de banco da confianza y cualquiera puede escribir un remitente falso. En Gmail, si su cabecera `Authentication-Results` dice que DMARC es correcto para ese dominio. Se mira solo la primera, la que pone Gmail, y se descarta si lleva comillas o dos resultados.
- En IMAP no hay iconos: no se sabe qué servidor escribió la cabecera.
- Los correos descargados antes de esta versión se quedan con la inicial.

## Pruebas

Con servidores de mentira: remitente falso con cabecera inventada, dominio parecido, subdominio, foto que no es imagen, foto demasiado grande, permiso denegado, cuenta quitada. La prueba con contactos reales la hace Luis.
