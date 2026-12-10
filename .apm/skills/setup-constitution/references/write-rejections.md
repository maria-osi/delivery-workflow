# Rechazos de `write`

`write` sale con código distinto de 0, sin escribir, y nombra cada problema en stderr cuando:

- falta una sección `##` de la plantilla, o una sección de la plantilla no tiene más texto que espacios y comentarios HTML (el código cuenta como texto). Un encabezado `##` dentro de un bloque de código no cuenta como sección, ni abre ni cierra `## Datos personales`;
- `AGENTS.md` conserva el título `#` de la plantilla, o le falta el enlace a `docs/CONSTITUTION.md` antes de su primera sección;
- a `## Datos personales` (el encabezado se reconoce sin distinguir mayúsculas) le falta uno de sus cuatro campos, o un campo trae un comentario HTML que no es todo su valor;
- un enlace relativo apunta a algo que no existe. Los destinos se leen decodificados (`mi%20doc.md`) y con paréntesis equilibrados, y no cuenta lo que está en código en línea o en un bloque de código;
- la carpeta de destino, con su ruta real, queda fuera de la raíz del proyecto;
- la ruta del temporal junto al destino (`<destino>.<pid>.tmp`) ya existe, sea fichero, carpeta o enlace simbólico: `write` no la sigue, no la pisa ni la borra, y el error nombra esa ruta. No se arregla corrigiendo el contenido: díselo a la persona para que la borre y repitas;
- `--root`, `--doc` o `--from` llegan sin valor. Sale con código 2, también en `detect` (ver «Especificación de Argumentos»).

Corrige el contenido y repite.
