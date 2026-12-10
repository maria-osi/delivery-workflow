# Motivos de fallo de `verify`

- **`token` con `fallo` (HTTP 401)**: Discord rechazó el token. Está mal copiado o ya no vale. Pide regenerarlo con «Reset Token» en la pestaña «Bot» (invalida el anterior) y copiarlo de nuevo al `.env` sin pasarlo por el chat. `servidor` y `canal` salen `omitida`.
- **`servidor` con `fallo` (HTTP 403 o 404)**: el bot no está en el servidor, o el ID del servidor es otro. Pide invitar el bot con el enlace de `references/bot-guide.md` (paso 4) y revisar el ID del servidor.
- **`canal` con `fallo` (HTTP 403 o 404)**: el canal no existe o el bot no lo ve. Pide revisar el ID del canal y que el rol del bot tenga «View Channel» en él.
- **`canal` con `fallo` y «pertenece a otro servidor»**: el canal existe pero no es del servidor dado. Pide copiar el ID del canal del servidor correcto.
- **Cualquier comprobación con `fallo` (HTTP 429)**: Discord limita las peticiones. Espera un momento y repite `verify`; no es un token inválido.
- **`fallo` por error de red**: no se pudo contactar con `discord.com` (o el token tiene caracteres no válidos para una cabecera). Revisa la conexión y que el valor de `DISCORD_BOT_TOKEN` no tenga espacios ni comillas; repite.
- **Error de código 2**: falta `DISCORD_BOT_TOKEN` en el `.env`, o falta `--guild-id` o `--channel-id`, o no es numérico. No se llamó a Discord.
