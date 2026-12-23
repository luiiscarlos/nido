# Seguridad

nido guarda correo, credenciales de acceso a cuentas y datos personales. Si encuentras un fallo de seguridad, gracias por avisar antes de contarlo en público.

## Cómo avisar

Usa el aviso privado de GitHub: pestaña **Security** del repositorio → **Report a vulnerability**. Solo lo ve quien mantiene el proyecto.

No abras una issue ni un pull request público para un fallo de seguridad, ni pongas los detalles en ninguna otra parte hasta que esté corregido.

Ayuda mucho incluir:

- La versión de nido y el sistema (Windows o Linux, 64 o 32 bits).
- Qué se puede conseguir con el fallo y cómo reproducirlo, paso a paso.
- Si hace falta un correo concreto para provocarlo, su código fuente (`.eml`) sin datos personales.

## Qué pasa después

Se confirma la recepción, se estudia y, si es un fallo, se corrige en una versión nueva. Cuando esté publicada, se puede contar el fallo, con crédito a quien lo encontró si así lo quiere. nido es un proyecto pequeño: no hay plazos garantizados.

## Versiones con correcciones

Solo la última versión publicada en *Releases*. Las anteriores no reciben arreglos: hay que actualizar.

## Qué cuenta como fallo de seguridad

Por ejemplo:

- Un correo que consigue ejecutar código, leer archivos del equipo o saltarse el aislamiento del contenido HTML.
- Un correo que carga imágenes o recursos remotos sin que se haya pedido, o abre un enlace sin confirmar.
- Acceso a los tokens de sesión, a la clave de la base de datos o al correo guardado sin los permisos del usuario.
- Formas de enviar, borrar o cambiar correo sin que el usuario lo pida.

No cuentan como fallo de seguridad:

- Que el secreto de cliente de Google vaya dentro del instalador: en las aplicaciones de escritorio no se puede ocultar, y Google lo asume así.
- Que el instalador no esté firmado y Windows avise al abrirlo.
- Los fallos de una dependencia que no afecten a nido: avisa directamente a ese proyecto.
