# Nido · sistema de diseño

Lo que está implementado en el fork (Mailspring 1.26.2). La maqueta de referencia es `design/nido-muestra.html`; las decisiones, `docs/nido/anotaciones.md`.

## Tokens

Viven en `ui-variables.less`: tema claro en `app/static/style/base/`, oscuro en `app/internal_packages/ui-dark/styles/`. Los componentes usan los nombres, nunca los valores.

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `@background-secondary` | `#f4f3ef` | `#191917` | Ventana, barra lateral, rail, toolbar, campos |
| `@background-primary` | `#fbfaf7` | `#1f1f1d` | Paneles: lista, lector, Ajustes |
| `@background-hover` | `#efede8` | `#282825` | Hover |
| `@background-selected` | `#e3e1da` | `#33332f` | Selección, activo, borde principal |
| `@border-color-secondary` | `#e1dfd8` | `#2e2e2a` | Separadores |
| `@text-color` | `#1d1c19` | `#eeeae0` | Texto (y acento monocromo) |
| `@text-color-subtle` | `#57534b` | `#a8a397` | Texto secundario |
| `@text-color-very-subtle` | `#6e695f` | `#958f84` | Metadatos |
| `@accent-primary` | `#1d1c19` | `#eeeae0` | No leídos, Redactar, selección de controles |
| `@color-error` | `#c2362c` | `#e5544b` | Solo errores |

- El acento es monocromo. El del sistema operativo es opcional (`core.appearance.useSystemAccent`, desactivado por defecto).
- Donde hace falta un color LESS (para `darken()`), el acento se escribe como `@text-color`; `@accent-primary` es una variable CSS.
- Enlaces en oscuro: `#82a7cc`, porque el acento marfil es igual al texto.

## Tipografía

- **Inter** (interfaz) y **Bricolage Grotesque** (titulares), variables, con licencia OFL, en `app/internal_packages/custom-fonts/fonts/`.
- `@font-family` = Inter; `@font-family-heading` = Bricolage.
- **El peso es el estado:** no leído 660, leído 400.
- Titulares: asunto del lector 30/560, título de Actividad 30/400, rango del calendario 22/400, estados vacíos 26/300.

## Forma

- Botones, filas de la barra lateral, píldoras de etiqueta, desplegables: radio completo (`999px`).
- Avisos y teselas: 12–14 px. Campos de texto: 10 px.
- Sin el estilo cuadrado que Mailspring aplicaba en Windows (`mixins/windows.less` y `body.platform-win32`).
- Sin tarjetas para los mensajes del hilo: separador de 1 px.

## Iconos

Lucide (`lucide-react` 1.67.0), trazo 1,6. `RetinaImg` traduce los mapas de bits monocromos a Lucide con la tabla de `app/src/components/nido-icons.tsx`; lo que no está en la tabla sigue como estaba.

## Layout

- **Barra de título** (Windows): `titleBarOverlay` con los botones nativos; icono a la izquierda y «Mailspring» centrado (`app/src/window-titlebar.tsx`).
- **Barra de apps** (56 px): Correo, Calendario, Contactos, Actividad y Ajustes (`app/src/app-rail.tsx`). Sustituye al menú de la app; Salir queda en la bandeja del sistema.
- **Barra lateral:** Redactar en píldora de acento arriba; Añadir cuenta fija al pie.
- **Lista:** siempre en dos líneas; Seleccionar y Filtrar bajo el buscador; acciones al pasar el ratón en una píldora flotante.
- **Ajustes:** navegación en columna, agrupada en Mail / Interface / System.
