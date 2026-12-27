# Plan 10 · Imagen del remitente

Con «Fotos de contacto» encendido (apagado de serie), la lista y el mensaje muestran lo primero que haya:

1. La foto del contacto de Google.
2. El logo, si es una marca muy conocida (dentro de la app).
3. Un icono de color según el tipo de correo: por el dominio, de una lista propia de unos 300, o por lo que dice.
4. La inicial, como hoy.

No se pregunta a ningún servicio externo de logos.

## Estado

Hechos los cuatro: el 1, el 3 y el 4 en #127, y los logos después.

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

## Logos

- **De dónde salen.** Las normas de muchas marcas (Apple, Google, GitHub, Cloudflare…) piden permiso para usar su logo. En cambio, con BIMI cada marca lo publica para los programas de correo, en un certificado cuyas [condiciones](https://bimigroup.org/resources/VMC_Requirements_latest.pdf) (apéndice D) dan licencia para guardarlo y enseñarlo junto a sus correos.
- **Lo que piden:** solo junto a correos de los dominios del certificado, sin cambiarlo (se puede escalar y recortar igual que los demás) y mirando al menos cada 7 días si se ha revocado.
- **Cómo se cumple.** `crates/app/logos.py` comprueba la firma del certificado y saca de él el logo, los dominios y la fecha de fin. nido baja una vez al día como mucho la lista de certificados revocados (`crates/revocation`) y, si la última es de hace 7 días o más, o el certificado ha caducado o está revocado, sale el icono.
- **Privacidad.** Es un solo archivo, igual para todos: no dice quién escribe a la persona. Solo se pide con «Fotos de contacto» encendido.
- La lista se pide al abrir la ventana: si pasa abierta más de 7 días, salen los iconos hasta volver a abrirla.
- La lista se sirve sin TLS y su firma no se comprueba: quien controle la red podría ocultar una revocación, y lo único que conseguiría es que siga saliendo un logo.
- **Fuera:** las marcas que no publican su logo así (Google, Microsoft, Slack, Instagram, WhatsApp, Correos, Renfe, BBVA, Santander), las que lo publican sin certificado (Spotify, Airbnb, Uber, Discord, CaixaBank) y las de otras autoridades (Wallapop, X, Zalando), que obligarían a pedir más listas.
- **Antes de cada versión**, ejecutar `crates/app/logos.py`: los certificados duran poco más de un año.

## Iconos por tipo

- Siete tipos, cada uno con su color: compras, dinero, viajes, ocio, redes sociales y servicios (decisión de Luis, 2026-12-26) y seguridad (2026-12-27), con una llave y no un candado: un candado diría que el correo es seguro.
- **En este orden:** seguridad, si el asunto habla de un código o de un inicio de sesión; el tipo del dominio, si está en la lista; el tema del que más palabras clave haya en el asunto y en los primeros 3000 caracteres; y servicios, si la dirección es de las automáticas (`no-reply@`, `info@`…). Una palabra en el asunto basta; en el texto hacen falta dos distintas.
- Las palabras, en español e inglés, están en `TOPICS` (`crates/app/src/senders.rs`). Todo se calcula en el equipo cada vez que se pinta la lista: cambiar las palabras cambia también los correos antiguos. Si el texto no se ha descargado, se usa el extracto.
- Los correos de dominios personales (Gmail, Outlook, Yahoo…) se quedan con la inicial: escribe una persona.
- **Límite conocido:** «confirmado» solo dice que el correo viene del dominio que pone, no que ese dominio sea de fiar. Quien registre un dominio propio puede escribir sobre dinero y salir con el icono de dinero. Por eso el icono es genérico y nunca el logo de una marca.
- Lista propia en `crates/app/src/senders.rs`: dominio exacto o un subdominio suyo. Sin dominios de correo personal.
- **Solo con el remitente confirmado**, porque un icono de banco da confianza y cualquiera puede escribir un remitente falso. En Gmail, si su cabecera `Authentication-Results` dice que DMARC es correcto para ese dominio. Se mira solo la primera, la que pone Gmail, y se descarta si lleva comillas o dos resultados.
- En IMAP no hay iconos: no se sabe qué servidor escribió la cabecera.
- Los correos descargados antes de esta versión se quedan con la inicial.

## Pruebas

Con servidores de mentira: remitente falso con cabecera inventada, dominio parecido, subdominio, foto que no es imagen, foto demasiado grande, permiso denegado, cuenta quitada. La prueba con contactos reales la hace Luis.
