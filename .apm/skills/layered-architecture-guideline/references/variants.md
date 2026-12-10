# Qué incluye cada variante

Detalle de «Intensidad y variante» de `SKILL.md`.

Ligera: presentación, servicios (aplicación + dominio) e infraestructura; repositorios opcionales; datos y funciones; transferencias solo en la frontera exterior. Completa: las cuatro capas; repositorios obligatorios; entidades y value objects; transferencias en todas las fronteras.

La ligera separa presentación e infraestructura y aplica las reglas de errores INV (**R-GEN-05 (INV)**). En la completa, el dominio define las interfaces de repositorio de sus agregados (**R-DOM-05 (DEF)**). Proyecto nuevo: variante invertida. La clásica se documenta en el mapa (**R-GEN-03 (DEF)**). Consultas de solo lectura: transferencias sin entidades; las escrituras no (**R-FLU-07 (DEF)**). Única excepción a **R-GEN-01**.
