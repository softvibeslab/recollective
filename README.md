# Radio AgenticOS

PWA privada, pensada para el celular, en la línea de Spotify / YouTube Music / Shazam. Roger entra con Google (o en modo demo), vincula AgenticOS con un token que se puede revocar, oye los podcasts de las 8 AM, 3 PM y 7 PM (hora de Cancún) y puede prender la estación. La estación alterna voz de Hermes y canciones **solo** en el reproductor embebido de YouTube. «¿Qué suena?» graba unos segundos, identifica y deja el análisis en un trabajo que Hermes recoge: la webapp no guarda credenciales de Hermes.

La interfaz está en español de México. Nada de esto se despliega solo. El dominio previsto es `radio.softvibes.cloud`. En el VPS el proceso sigue en el puerto 3000 del contenedor y Docker lo publica solo en `127.0.0.1:3333` (`RADIO_HOST_PORT`). El 3000 del host lo usa mirofish. Caddy pone delante un candado HTTP Basic, además del login de Google. Los pasos, las variables y la prueba del candado están en [DEPLOY.md](DEPLOY.md). La arquitectura está en [docs/arquitectura.md](docs/arquitectura.md).

## Correr en local, sin llaves

```bash
npm install
npm test
npm run dev
```

Abre http://localhost:3000 y entra con `agenticosvibes@gmail.com`. El modo demo (`AUTH_MODE=mock`, `SEED_DEMO=1`) crea episodios de ejemplo, un guion de la tarde y una playlist. YouTube, el identificador de canciones y la voz usan adaptadores simulados. Si defines las llaves y cambias el modo, entran los adaptadores reales sin tocar el resto.

`npm test` cubre el orquestador del guion, las herramientas MCP (incluida la publicación con el markdown), el tope de caracteres de la voz, la lista de correos y la ingesta de podcasts.

## Qué se ve

- Inicio, con saludo, episodio de ahora y lo que falta por oír.
- Podcasts por fecha y franja (mañana, tarde, noche), en el mismo reproductor de la estación. La biblioteca sigue para buscar. Con `SEED_DEMO=1` los tres programas de ejemplo se titulan «Demo ·». El contrato para publicarlos está en [docs/podcasts.md](docs/podcasts.md).
- Notas del programa: el `.md` que manda el productor.
- Estación en vivo: estados `idle`, `playing_hermes`, `transitioning`, `playing_youtube`, `paused`, `waiting_more`, `insert_response`. Crossfade solo de volúmenes. Si YouTube no arranca, hay que tocar. Si se bloquea la pantalla en una canción, se pausa y no se adelanta el guion. «Modo solo voz» salta las canciones a propósito.
- ¿Qué suena?: consentimiento, micrófono (o un clip demo), datos mientras esperas, respuesta y siguiente paso.
- Perfil: vínculo MCP (el token se muestra una vez), YouTube de solo lectura y, aparte, el permiso opcional para guardar en una playlist.
- Avisos dentro de la app y Web Push si hay llaves VAPID. Horario silencioso; la respuesta que acabas de pedir sí se avisa.
- Admin (`/admin`, solo si tu correo es admin): quién puede entrar, bitácora de altas y bajas, y el consumo de voz del día y del mes, con topes y frecuencia de los segmentos en vivo. El enlace está en Perfil.

## Privacidad

Los episodios pueden traer calendario, correo y tareas.

- Cada audio, cada nota y cada ruta de la API exige sesión. El correo tiene que estar en la unión de `ALLOWED_EMAILS` / `ADMIN_EMAILS` y la tabla que edita `/admin`. Quitar un correo cierra su sesión: la siguiente petición ya no entra. Un Bearer de ese correo también deja de servir hasta que vuelva a la lista.
- El MP3 se sirve con la sesión (peticiones con rango) o con una URL firmada de pocos minutos para el clip que Hermes tiene que oír. No hay archivos estáticos públicos.
- `robots.txt` hace `Disallow: /` y las respuestas llevan `X-Robots-Tag: noindex`.
- Los tokens de YouTube se guardan cifrados. El token de AgenticOS solo se guarda como hash.
- Los clips del micrófono se borran a las 24 horas (`RETENTION_CLIPS_HOURS`). Los episodios, a los 30 días (`RETENTION_EPISODES_DAYS`).

## Episodios que publica el productor

| Programa | Hora (Cancún) | Archivo | Duración orientativa | Slot |
| --- | --- | --- | --- | --- |
| Buenos días | 8:00 | `YYYY-MM-DD_buenos-dias.mp3` | ~7 min | `manana` |
| Tarde | 15:00 | `YYYY-MM-DD_tarde.mp3` | ~5.5 min | `tarde` |
| Cierre | 19:00 | `YYYY-MM-DD_cierre.mp3` | ~4 min | `noche` |

Al lado va el mismo nombre con `.md`. Ese texto se guarda y se muestra como notas. El audio es MP3 44.1 kHz, 128 kbps CBR, estéreo, solo voz. Si no coincide, el servidor publica igual y devuelve avisos.

La voz de esos programas se hace fuera de esta webapp: ElevenLabs `eleven_multilingual_v2`, host `sSlm9eNqjTlGiLUgO8tJ`, co-host `FXGrCtY3PEyfqczBAlqm`, y luego `ffmpeg -filter:a atempo=1.3`. Si ElevenLabs no está, el respaldo es edge-tts `es-MX-JorgeNeural` / `es-MX-DaliaNeural`. Esos IDs no son secretos; están en `config/.env.example`.

Los segmentos de la estación en vivo que genere esta app comparten un presupuesto mensual de caracteres, un tope por día y límites de duración y frecuencia. Se ven en `/admin`, junto con la lista de correos.

## Quién entra

`ALLOWED_EMAILS` y `ADMIN_EMAILS` siguen en el entorno. Al arrancar se copian a la tabla `allowed_emails` solo si esa fila no existe. La copia no se reescribe: una nota o un rol que ya guardaste se quedan. Lo que autoriza cada petición es la unión del entorno, leído en ese momento, y la tabla. Un correo del entorno no se puede quitar en el panel y, si es admin por `ADMIN_EMAILS`, tampoco se le puede bajar el rol ahí.

En `/admin` un admin agrega un correo (minúsculas, sin espacios, sin duplicados), le pone nota o rol, o lo quita. La bitácora muestra quién lo hizo y cuándo. Quitar cierra las sesiones de ese correo. No se puede uno quitarse a sí mismo ni dejar la radio sin admin.

En el VPS no hay variables nuevas ni cambio de Caddy. Desde el directorio del compose: `git pull` de la rama desplegada y `docker compose up -d --build`. El sitio sigue en el puerto 3333. El detalle está en [DEPLOY.md](DEPLOY.md).

## Publicar por MCP

La app expone `POST /mcp` (también `/api/mcp`) con Bearer del vínculo. Es MCP por HTTP, sin estado: `initialize`, `tools/list`, `tools/call`. Si el cliente no puede usar MCP, `POST /api/webhook` acepta `{ "tool", "arguments" }` con el mismo token.

Herramientas: `solicitar_subida_audio`, `publicar_episodio`, `publicar_playlist`, `publicar_guion`, `publicar_stream`, `estado_radio`, `ver_reproduccion`, `reconocer_audio`, `enviar_a_hermes`, `listar_trabajos_escucha`, `tomar_trabajo_escucha`, `publicar_dato_espera`, `publicar_respuesta`, `siguiente_paso`.

El MP3 no va dentro de la llamada. El flujo es:

1. `solicitar_subida_audio` devuelve `upload_url` (vence en unos minutos).
2. `PUT` del archivo a esa URL.
3. `publicar_episodio` con `upload_id`, `show`, `fecha` y `guion_md`.

```bash
RADIO_MCP_URL=http://localhost:3000/mcp \
RADIO_MCP_TOKEN=rdo_... \
node scripts/publish-episode.mjs \
  --mp3 ./2026-12-03_tarde.mp3 \
  --md  ./examples/2026-12-03_tarde.md
```

`--dry-run` solo revisa el nombre y, si hay ffprobe, la ficha técnica.

Hermes no se autentica contra esta app con un token de Hermes. El perfil nuevo `radio-escucha` (hay que crearlo aparte, sin tocar perfiles protegidos) llama `listar_trabajos_escucha`, `tomar_trabajo_escucha` y devuelve `publicar_respuesta` + `siguiente_paso`. En local, `MOCK_HERMES_AUTOREPLY=1` simula esa vuelta para poder probar la pantalla.

## YouTube

Solo el iframe visible, con controles. No se extrae audio, no se retransmite y no se mete en un stream. El primer permiso es `youtube.readonly`. Guardar en una playlist pide `youtube.force-ssl` desde el botón del perfil, no en el alta.

`publicar_stream` guarda una URL de voz (HLS, Icecast o MP3) para más adelante. Esa URL no debe llevar música de YouTube.

## Variables que faltan para salir de los mocks

| Para qué | Variable | Dónde se consigue |
| --- | --- | --- |
| Login real | `AUTH_MODE=google`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Cliente OAuth de Google. Redirect `https://radio.softvibes.cloud/api/auth/callback`. La cuenta del dueño es `agenticosvibes@gmail.com`. |
| Playlists | `YOUTUBE_MODE=google` y el mismo cliente, con la API de YouTube Data | Redirect `https://radio.softvibes.cloud/api/youtube/callback`. En prueba, el dueño tiene que ser usuario de prueba. |
| Shazam | `RECOGNITION_PROVIDER=acrcloud` o `audd` y sus llaves | ACRCloud (`ACRCLOUD_HOST`, `ACRCLOUD_ACCESS_KEY`, `ACRCLOUD_ACCESS_SECRET`) o AudD (`AUDD_API_TOKEN`). |
| Transcripción | `STT_PROVIDER=whisper` o `scribe` | `OPENAI_API_KEY` o `ELEVENLABS_API_KEY`. |
| Voz de respuestas y segmentos | `TTS_PROVIDER=elevenlabs` y `ELEVENLABS_API_KEY` | Las voces ya tienen ID por defecto. edge-tts es el respaldo si el binario está en el servidor. |
| Push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | `npx web-push generate-vapid-keys` |
| Secreto de sesión y URLs firmadas | `APP_SECRET` | Una cadena larga, solo en el servidor. |
| Hermes | Token de vínculo generado en Perfil, en el conector MCP del agente | Perfil nuevo `radio-escucha`. No se creó aquí. |

Con los mocks, la app corre de punta a punta. Los proveedores reales están detrás de `src/lib/adapters` y fallan con un mensaje claro si falta la llave, en lugar de inventar un éxito.

## Stack

Next.js y SQLite (`node:sqlite`) en un solo proceso. Un volumen guarda la base, los MP3 y los clips. Postgres no hace falta para una cuenta. El contenedor no monta nada de Hermes.
