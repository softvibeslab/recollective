# Despliegue de radio.softvibes.cloud

Esto no despliega nada. Cada paso cambia el VPS y pide su propio OK de Roger. El contenedor va aislado: no monta perfiles, secretos ni discos de Hermes, y no guarda un token de Hermes.

Orden sugerido, uno por uno:

1. **Solo lectura.** Ver espacio, carga y el Caddyfile actual. No editar.
2. **DNS.** Alta de `radio.softvibes.cloud` hacia el VPS.
3. **Caddy.** Pegar `deploy/Caddyfile.snippet` como bloque nuevo. No reescribir los sitios que ya sirven. Recargar Caddy.
4. **Contenedor.** En el servidor, con un `.env` que no está en git:

   ```bash
   docker compose up -d --build
   ```

   Publica solo en `127.0.0.1:3010`. El volumen `radio_data` es la base y los MP3. La imagen trae ffmpeg para el `atempo` de la voz generada aquí.
5. **Comprobar.** `curl -sI https://radio.softvibes.cloud/api/health` debe decir 200 y traer `X-Robots-Tag: noindex`. Entrar con la cuenta de la lista. `curl https://radio.softvibes.cloud/robots.txt` debe negar todo.
6. **Secretos.** Van en el `.env` del servidor, copiados de `.env.example`. Nunca en el chat ni en el repositorio. `APP_SECRET` no puede quedarse en `dev-only-change-me`. En producción: `AUTH_MODE=google`, `SEED_DEMO=0`, `MOCK_HERMES_AUTOREPLY=0`.

El usuario del contenedor es `node` y escribe en `/data`. Si el volumen se creó como root y la app no arranca, el arreglo es un `chown` de ese volumen, no montar otra cosa.

## Variables

Están comentadas en `.env.example`. Resumen de lo que hay que crear fuera:

- Cliente OAuth de Google (login y YouTube). Redirects:
  - `https://radio.softvibes.cloud/api/auth/callback`
  - `https://radio.softvibes.cloud/api/youtube/callback`
- YouTube Data API habilitada. El primer consentimiento es de solo lectura. El de escritura, si se quiere, lo pide el botón del perfil.
- Proveedor de huella (ACRCloud o AudD) y, si hace falta, Whisper o Scribe.
- `ELEVENLABS_API_KEY` si las respuestas y los segmentos en vivo van a usar las voces del productor. Los IDs de voz van en `config/.env.example` y no son secretos.
- Llaves VAPID para Web Push.
- En el perfil de la app, generar el token y ponerlo en el conector MCP del agente Radio y, cuando exista, de `radio-escucha`. El perfil nuevo no se crea con este repositorio.

## Cómo publica el productor

Desde su máquina, con el token que salió en Perfil (no se vuelve a mostrar; si se pierde, se revoca y se genera otro):

```bash
RADIO_MCP_URL=https://radio.softvibes.cloud/mcp \
RADIO_MCP_TOKEN='el-token' \
node scripts/publish-episode.mjs \
  --mp3 ./2026-12-03_tarde.mp3 \
  --md  ./2026-12-03_tarde.md
```

Eso pide la URL temporal, sube el MP3 y llama `publicar_episodio` con el markdown. Un archivo de varios megas no va dentro del JSON del MCP.

## Qué no hacer

- No extraer audio de YouTube ni mezclarlo en un Icecast.
- No servir la carpeta de MP3 como estática.
- No pegar el token en un chat, un issue o un log.
- No montar el contenedor sobre los datos de Hermes.
- No abrir el puerto 3010 a internet: solo Caddy, en el localhost.

## Si hay que volver atrás

`docker compose down` apaga el contenedor y deja el volumen. Borrar el volumen borra episodios y la base; antes, copiar `/data`. El bloque de Caddy se quita y se recarga. El DNS se puede dejar o retirar en un paso aparte.
