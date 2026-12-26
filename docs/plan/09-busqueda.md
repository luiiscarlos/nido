# Plan 09 · Búsqueda con palabras reservadas

El buscador de siempre entiende además condiciones, escritas en el mismo campo. Al entrar en él vacío, o con la flecha abajo, sale la lista de palabras con un ejemplo de cada una; al pulsar una, se escribe.

## Lo que se puede escribir

| Palabra | Qué busca | Valores |
|---|---|---|
| `from:` | Remitente | Nombre o dirección |
| `to:` | Destinatarios, también en copia | Nombre o dirección |
| `subject:` | Asunto | Texto |
| `in:` | Bandeja, carpeta o etiqueta | `inbox`, `sent`, `drafts`, `trash`, `spam`, `archive` o el nombre de una etiqueta |
| `before:` | Antes de ese día, sin incluirlo | `2026`, `2026-03` o `2026-03-15` (también con `/`) |
| `since:` | Desde ese día, incluido | Igual |
| `is:` | Estado | `read`, `unread`, `starred`, `flagged` (la bandera de nido) |
| `has:` | Contenido | `attachment` |

- Con o sin espacio tras los dos puntos, y en mayúsculas o minúsculas. Un valor con espacios va entre comillas: `from:"Ana Ruiz"`.
- Las condiciones seguidas se cumplen todas; `AND` es lo mismo que no poner nada. `OR` separa alternativas y une menos que `AND`: `a b OR c` es «a y b, o c». `AND` y `OR`, solo en mayúsculas.
- Una palabra reservada sin valor se ignora (se está escribiendo). Con un valor que no se entiende (`is:raro`) se busca como texto.
- La papelera y el spam quedan fuera, salvo con `in:trash` o `in:spam`.
- Las fechas empiezan por el año: `03/04/2026` es un día distinto según el país.

## Cómo

- `domain::query` interpreta el texto y da alternativas de condiciones. Sin red ni SQL. Los puertos no cambian: siguen recibiendo el texto.
- `store`: cada condición es SQL con parámetros o una expresión de FTS5 entre comillas; nada de lo escrito llega como sintaxis.
- `gmail`: se traduce a la sintaxis de Gmail (`since:` es `after:`, y el día va como instante, porque Gmail cuenta los días en la hora del Pacífico). Si hay paréntesis o llaves, la consulta va tal cual, porque es sintaxis propia de Gmail; salvo si lleva `since:` o `is:flagged`, que Gmail no entiende: entonces se traduce y los paréntesis son texto.
- `imap`: se traduce a `SEARCH`, y `in:` elige las carpetas. El servidor no puede buscar adjuntos ni texto que no sea ASCII: esas alternativas solo se buscan en la copia local. Los días los cuenta el servidor en su zona horaria: un correo de cerca de medianoche puede salir en el día de al lado.
- La bandera solo existe en este equipo: las alternativas con `is:flagged` no se piden al servidor.

## Fuera

Negación (`-palabra`), paréntesis, nombres de las palabras en español y sugerencias de valores al escribir.
