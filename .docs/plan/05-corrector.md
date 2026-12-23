# 05 · Corrector en el redactor

Subraya las faltas al escribir y la persona elige la sugerencia. Estado (2026-12-19): hecho: bloque 1 (`feat/corrector`), 2 (`feat/corregir-al-escribir`) y 3 (`feat/idiomas-corrector`).

## Qué corrector
Va dentro de nido y es igual en Windows y en Linux (decisión de Luis, 2026-12-19: no depender del sistema).

- **Motor:** `spellbook`, en Rust puro, del editor Helix. MPL-2.0, ya permitida en `deny.toml`. Lee diccionarios Hunspell, los de LibreOffice. No usa código C ni `unsafe` nuestro.
- **El texto no sale del equipo.**
- **Probado (2026-12-19):** carga en menos de 20 ms y revisa miles de palabras en pocos milisegundos. Las sugerencias tardan de 2 a 50 ms por palabra, así que se piden solo al abrir el menú.

Descartados: el corrector de Windows (solo Windows) y el de la vista web (no deja elegir el idioma y sus sugerencias van en el menú del navegador, bloqueado en #63).

## Diccionarios
Solo con licencia permisiva. Con varias a elegir, se toma la MPL.

| | Idiomas |
|---|---|
| Dentro de nido (unos 0,4 MB en total) | Español (MPL), inglés de EE. UU. (MIT y BSD) |
| Para descargar | Inglés británico, francés, portugués (Brasil y Portugal), neerlandés, polaco, rumano, griego, ruso |
| Fuera, por GPL o LGPL | Alemán, italiano, catalán, gallego, euskera, sueco, noruego, checo, ucraniano |
| Fuera, porque el motor no los lee | Danés, turco |

La licencia es la que declara cada paquete: antes de incluir uno se comprueba en sus propios archivos. La del español y la del inglés ya están vistas; sus avisos van con la app.

Las descargas salen de GitHub (`wooorm/dictionaries`, fijado a un commit), de una lista fija dentro de nido, con versión y SHA-256 de cada archivo. Nido rechaza lo que no coincida.

Cuándo se descarga y se carga cada uno (decisión de Luis, 2026-12-19):
- Nada se descarga por adelantado: un idioma se descarga al elegirlo en Ajustes.
- En memoria solo está el que se usa. Los demás descargados se quedan en el disco.
- Al volver a uno ya descargado, se carga sin descargarlo otra vez.

## En la ventana
- **Redactor:** faltas con subrayado ondulado en el mensaje, no en las direcciones ni el asunto. Clic derecho o Mayús F10 sobre la palabra: hasta 5 sugerencias, «Omitir» (en este mensaje) y «Añadir al diccionario» (el de nido, en la base cifrada).
- Se revisa al parar de escribir. No se marcan la palabra a medio escribir, los enlaces, las direcciones, el texto citado, las siglas ni lo que lleva cifras.
- **Ajustes > Redacción** (página nueva): «Revisar la ortografía» (encendido), «Idioma» (el del sistema por defecto, aparte del de la app) y «Corregir al escribir» (apagado).

## Corregir al escribir
Solo lo muy seguro, al escribir un espacio o Intro tras la palabra:
- Una única palabra del diccionario cambia solo en las tildes («reunion», «tambien»). «envio» no se toca: puede ser «envío» o «envió».
- Si no hay ninguna, la mejor sugerencia, si solo tiene dos letras seguidas cambiadas de sitio («qeu»).

No toca lo que empieza por mayúscula: puede ser un nombre («Martin»), y el diccionario no los distingue. Ctrl Z lo deshace y nido no vuelve a corregir esa palabra en el mensaje.

Límite: una palabra de otro idioma puede cambiar («cafe» pasa a «café» al escribir en español).

## Arquitectura
- Puerto `SpellChecker` en `domain`: revisar y sugerir.
- Crate nuevo `crates/spell`: motor y diccionarios incluidos.
- Las palabras propias, en `store`.

## Bloques
1. **Corrector (hecho):** crate, español e inglés, subrayado, menú y ajustes.
2. **Corregir al escribir (hecho).**
3. **Más idiomas (hecho):** descargarlos al elegirlos y quitarlos desde Ajustes.
