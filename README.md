# Nido

Cliente de correo de escritorio para Windows 11. Es un fork de [Mailspring](https://github.com/Foundry376/Mailspring) 1.26.2 con otro diseño y otra maquetación: menos controles en pantalla, todo lo secundario en Ajustes o en su propia página, y modo claro y oscuro que siguen al sistema.

![Correo](docs/nido/capturas/01-correo.png)

## Qué cambia respecto a Mailspring

- Barra de título propia y sin barra de herramientas ni menú de aplicación; un rail lateral lleva a Correo, Calendario, Contactos, Actividad y Ajustes.
- Barra lateral con buzones comunes a todas las cuentas (que se eligen y ordenan) y, debajo, las carpetas de cada cuenta.
- Sistema visual nuevo: tipografía Bricolage Grotesque + Inter, acento monocromo y componentes rehechos (menús, diálogos, campos, botones).
- Calendario con importación y exportación de `.ics`.

La sincronización, las cuentas y el resto de funciones son las de Mailspring.

| Calendario | Contactos |
|---|---|
| ![Calendario](docs/nido/capturas/02-calendario.png) | ![Contactos](docs/nido/capturas/03-contactos.png) |
| **Actividad** | **Ajustes** |
| ![Actividad](docs/nido/capturas/04-actividad.png) | ![Ajustes](docs/nido/capturas/05-ajustes.png) |

## Descargar

El instalador de Windows está en [Releases](https://github.com/luiiscarlos/nido/releases).

## Compilar

Requiere Node.js y npm.

```bash
npm install --allow-git=all   # slate viene de GitHub
npm start                     # modo desarrollo (datos en Mailspring-dev)
npm test
npm run build                 # app/dist/Nido-win32-x64/Nido.exe
```

El motor de sincronización (C++, [Mailspring-Sync](https://github.com/Foundry376/Mailspring-Sync)) no se compila: `npm install` descarga el binario publicado.

## Licencia

GPLv3, igual que Mailspring. Ver [LICENSE.md](LICENSE.md). El código original es de Foundry 376, LLC y sus colaboradores.
