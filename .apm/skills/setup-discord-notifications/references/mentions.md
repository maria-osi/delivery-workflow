# Menciones de Discord

Qué decir a la persona tras `apply`, sin preguntar los valores de `DISCORD_USER_MAP` ni crear la variable.

- **Cuándo hace falta mapear:** la mención sale sin configurar nada si el nombre de usuario de Discord del revisor coincide con su login de GitHub (coincidencia exacta y única, sin distinguir mayúsculas) y es miembro del servidor. Si difieren, sin mapa ni `/discord-map` el aviso sale sin mencionarlo («sin mención de Discord») y no es un fallo.
- **Mapa permanente:** la variable `DISCORD_USER_MAP` del entorno `discord-pr-notifications` (en GitHub, «Settings», «Environments»), con un valor JSON como `{"login-de-github":"ID_DE_DISCORD"}` y cada ID entre comillas. No caduca y prevalece sobre `/discord-map` y la caché. Hacen fallar el aviso un JSON mal formado, un login inválido, un login repetido con distinta capitalización, un ID que no sea un texto de 17 a 20 dígitos y el ID de un revisor pedido que no esté en el servidor. Dos claves idénticas en el JSON no dan error: gana la última.
- **Comentario en la PR:** `/discord-map LOGIN_GITHUB ID_DISCORD`, sin más texto en el comentario. Cuenta si lo escribe el autor de la PR o alguien que GitHub marca como `OWNER`, `MEMBER` o `COLLABORATOR`, para un revisor pedido y con el ID de un miembro del servidor. Dura 48 horas desde que se publica o se edita y es visible en la PR.
- **El ID:** sale de Discord con el modo desarrollador y «Copiar ID de usuario». Los IDs no son secretos: van en la variable o en el comentario y pueden pasar por el chat. El token del bot, nunca.
