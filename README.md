# N3DAXA RPG Online v2

RPG 2D multijugador con Node.js, WebSocket, Canvas, movimiento autoritativo, interpolación de jugadores remotos y chat global. No usa base de datos.

## Local
npm install
npm start

Abre http://localhost:3000

Para otra máquina de la misma red usa la IPv4 del PC:
http://192.168.1.42:3000

## Render
Build: npm install
Start: npm start
Health: /health

Añade game.n3daxa.es como Custom Domain y configura el DNS que indique Render.

## Movimiento
El servidor actualiza el mundo a 20 Hz. El cliente envía su movimiento en pasos fijos de 1/60 s; cliente y servidor ejecutan la misma simulación, así que el cliente predice su posición y la reconcilia con la del servidor sin tirones. Los jugadores remotos, enemigos y proyectiles se dibujan interpolando entre estados del servidor, con un retardo que se adapta a la calidad de la red.

Las capas de los mapas se descargan aparte por HTTP (`/mapdata/...`), comprimidas y cacheadas por el navegador. Añade `?debug` a la URL para ver las zonas de colisión.

## Chat
El chat es global, temporal y no persistente. El servidor limita mensajes a 160 caracteres y aplica un cooldown básico.
