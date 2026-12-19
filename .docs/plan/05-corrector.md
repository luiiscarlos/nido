# 05 · Corrector en el redactor

Subraya las faltas al escribir y la persona elige la sugerencia. Estado (2026-12-19): plan; sin empezar.

## Qué corrector
El que trae Windows (`ISpellChecker`), con la crate `windows`, que ya está en `Cargo.lock` a través de Tauri.

- El texto no sale del equipo: no hay servicio en la nube.
- Sin diccionarios en el repo ni licencias que revisar.
- Admite elegir idioma desde nido, sea cual sea el de Windows.
- **Probado (2026-12-19):** español e inglés disponibles; 22 ms en arrancar, menos de 80 ms para un párrafo con sus sugerencias y 290 ms para 55 000 caracteres.

Descartado: el corrector de la vista web, que no deja elegir el idioma y cuyas sugerencias van en el menú del navegador (bloqueado, #63); y los diccionarios de Hunspell, casi todos con GPL o licencia mixta, que habría que descargar, guardar y actualizar.

## En la ventana
- **Redactor:** faltas con subrayado ondulado en el mensaje y no en las direcciones ni el asunto. Clic derecho o Mayús F10 sobre la palabra: hasta 5 sugerencias, «Omitir» (en este mensaje) y «Añadir al diccionario» (el de Windows, vale para otras apps). En una palabra repetida, «Quitar la repetida».
- Se revisa al parar de escribir, solo los párrafos que cambian. La palabra a medio escribir no se marca. Ni enlaces, ni direcciones, ni el texto citado.
- **Ajustes > Redacción** (página nueva): «Revisar la ortografía» (encendido), «Idioma» (por defecto el del sistema) y «Corregir al escribir» (apagado).
- **Más idiomas:** botón que abre los ajustes de idioma de Windows, donde se descargan. Al volver a nido aparecen en la lista.

## Corregir al escribir
Windows no dice qué faltas son seguras de cambiar. Regla propuesta: solo cuando hay una única sugerencia, al terminar la palabra, y Ctrl Z lo deshace. Aun así se equivoca: «envio» da solo «envió», y no «envío». Por eso va apagado.

## Arquitectura
- Puerto `SpellChecker` en `domain`: idiomas, revisar (posiciones y sugerencias), añadir palabra.
- Crate nuevo `crates/spell` con la implementación de Windows. Necesita `unsafe` (API de Windows), aislado ahí.
- Linux: sin corrector de momento; los ajustes no aparecen.

## Bloques
1. **Corrector:** crate, subrayado, menú y ajustes de encendido e idioma.
2. **Corregir al escribir:** la opción apagada por defecto.
