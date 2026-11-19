# Examen de la primera pasada (captura 2026-11-19 18:27)

> **Histórico.** Esta pasada se hizo con el **plugin** `nido` (LESS cargado encima de Mailspring). El mismo día se decidió hacer un **fork** (ver «Cambio de enfoque» en [anotaciones.md](anotaciones.md)). Abajo, qué se aprendió y cómo cambia cada arreglo en el fork. El plan vigente está en [plan.md](plan.md).

## Causa raíz

| # | Problema | Causa | En el fork |
|---|----------|-------|------------|
| 1 | La mayoría de reglas de Nido no se aplicaban (toolbar, colores, filas) | **Especificidad**: Mailspring y el tema cargan después y con selectores más fuertes (p. ej. `body.platform-win32 .sheet-toolbar-container .btn-toolbar`). | **Desaparece**: se edita el LESS original de cada zona, no se sobrescribe. |
| 2 | Lista en una línea con columnas, no en dos líneas como la maqueta | Mailspring pasa a 2 líneas solo si la lista mide menos de 540 px (`thread-list-narrow-style-width`). | Fijar el modo estrecho en `thread-list` (fase 5). |
| 3 | Barra de título nativa con el asunto | Windows usa marco nativo (`frame: true` en `window-launcher.ts`); un plugin no puede cambiarlo. | **Desbloqueado**: `frame: false` + `.toolbar-window-controls` de `sheet-toolbar.tsx` (fase 2). |

## Zona por zona

| Zona | Maqueta | Captura | Arreglo en el fork | Fase |
|------|---------|---------|--------------------|------|
| Barra de título | Icono · «Mailspring» centrado · botones | Marco nativo con el asunto | Ventana sin marco y barra propia | 2 |
| Redactar | Píldora blanca con icono negro | Icono casi invisible (oscuro sobre oscuro) | Fondo y máscara en el LESS de la toolbar | 3 |
| Toolbar | Fundida con cada panel, 44 px, botones planos | Barra separada, 34 px, buscador rectangular gris | Altura, fondos, buscador en píldora en `workspace.less` | 3 |
| Barra lateral | Filas redondeadas, contadores tabulares | Casi por defecto | Editar `account-sidebar` y `outline-view`; triángulos más discretos | 4 |
| Lista | 2 líneas; peso según leído | 1 línea con columnas; mismo peso; avatares grandes | Modo 2 líneas fijo; pesos; avatares a 32 px | 5 |
| Acciones al pasar el ratón | Grupo flotante redondeado | Botones con borde cuadrado | Botones sin borde, redondos | 5 |
| Lector · etiquetas | Pills neutras | Etiqueta beige de Gmail | Pills neutras | 6 |
| Lector · asunto | Bricolage 30 px | Correcto | — | 6 |
| Banner de traducción | — | Azul por defecto | Neutro con la paleta | 6 |
| Fuentes | Inter en la interfaz | Parece Segoe en la lista | Definir la fuente en `ui-variables` (tokens) | 1 |

## Avatares

Los iconos grandes de la lista vienen del plugin **mailspring-avatars** (instalado aparte), no de Nido. Nido solo ajusta su tamaño.

## Qué se reutiliza del plugin

- Fuentes empaquetadas (Bricolage Grotesque e Inter, OFL).
- Valores de la maqueta (escala tipográfica, paleta, radios) para los `ui-variables`.
- El plugin se desinstala de `%APPDATA%\Mailspring\packages\nido` para que no se mezcle con el fork.
