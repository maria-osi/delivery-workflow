# Guía del bot de Discord

Pasos del paso 0 del flujo. Guía a la persona en el chat, uno a uno, esperando su confirmación en cada uno.

1. Entrar en el Developer Portal de Discord (`https://discord.com/developers/applications`) con su cuenta y crear una aplicación con «New Application».
2. En la pestaña «Bot», crear el bot y pulsar «Reset Token». Discord muestra el token una sola vez: copiarlo directo a una línea `DISCORD_BOT_TOKEN=…` del `.env`, sin pegarlo en el chat.
3. Dejar desactivados los «Privileged Gateway Intents». No pidas activar ninguno (ni el de miembros, ni el de contenido de mensajes, ni el de presencia): el bot no los necesita.
4. Copiar el ID de la aplicación («General Information», «Application ID»). Puede ir por el chat. Con él, construye el enlace de invitación y dáselo: `https://discord.com/oauth2/authorize?client_id=ID_APLICACION&scope=bot&permissions=3072` (sustituye `ID_APLICACION`; `permissions=3072` es «View Channel» y «Send Messages»). La persona lo abre y elige su servidor.
5. En Discord, activar el modo desarrollador («Ajustes de usuario», «Avanzado») y, con el botón derecho, «Copiar ID del servidor» y «Copiar ID del canal» del canal de avisos. Estos IDs pueden ir por el chat.
Si el token se copió mal o se perdió, la persona lo regenera con «Reset Token» (el anterior deja de valer) y lo copia de nuevo al `.env`.
