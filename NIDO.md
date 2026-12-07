# Nido · reglas del proyecto

Fork personal de Mailspring congelado en la versión 1.26.2. No se fusionan versiones nuevas de Mailspring.

## Ramas

- `main`: solo versiones estables. Nunca se hace commit directo.
- `develop`: rama de trabajo. Todo se integra aquí.
- Ramas de tarea (opcionales) salen de `develop`: `feat/<tema>`, `fix/<tema>`, `chore/<tema>`.
- `develop` → `main` solo cuando hay algo publicable, con merge y etiqueta `vX.Y.Z`.

## Commits (Conventional Commits)

Formato:

```
<tipo>(<ámbito opcional>): <descripción en imperativo, minúsculas, sin punto final>
```

Tipos permitidos:

| Tipo       | Uso                                             |
|------------|-------------------------------------------------|
| `feat`     | Nueva funcionalidad o cambio visual nuevo       |
| `fix`      | Corrección de un error                          |
| `style`    | Solo estilos (LESS/CSS), sin cambiar lógica     |
| `refactor` | Cambio de código sin cambiar comportamiento     |
| `docs`     | Documentación                                   |
| `chore`    | Configuración, dependencias, tareas varias      |
| `test`     | Pruebas                                         |

Ejemplos:

```
feat(titlebar): mostrar solo icono y nombre de la app
style(sidebar): reducir padding de las carpetas
fix(titlebar): corregir arrastre de ventana en Windows
```

- Descripción de máximo 72 caracteres.
- Un commit = un cambio lógico.
- Cambio que rompe compatibilidad: `feat!:` y explicarlo en el cuerpo.

## Código

- Se pueden arreglar, modificar y crear funcionalidades, además de layout y estilos. Lo nuevo se pregunta antes; lo que queda sin decidir va a «Pendiente de discutir» en `docs/nido/plan.md`.
- Cambiar el aspecto con estilos (LESS) antes que con componentes React.
- Nada que empiece por punto se sube al repo (salvo `.gitignore`).
- Probar con `npm start` (modo desarrollo, datos en la carpeta `Mailspring-dev`) antes de hacer commit.
