# Despliegue de radio.softvibes.cloud

Esto no despliega nada por sí solo. Cada paso que cambia el VPS se hace en el servidor, con un OK de Roger. El contenedor va aislado: no monta perfiles, secretos ni discos de Hermes, y no guarda un token de Hermes.

Dominio: `https://radio.softvibes.cloud`. VPS: `2.25.231.154`. Rama de este procedimiento: `deploy/radio-3333`.

La arquitectura y el stack están resumidos abajo y con más detalle en [docs/arquitectura.md](docs/arquitectura.md).

## Arquitectura y stack

El navegador habla con Caddy en el 443. Caddy exige HTTP Basic (salvo las excepciones de más abajo), añade los encabezados de privacidad y hace de proxy a `127.0.0.1:3333`. Docker publica ahí el puerto 3000 del contenedor. Dentro corre Next.js en un solo proceso, con SQLite (`node:sqlite`) y ffmpeg. El volumen `radio_data` es `/data`: la base, los MP3 y los clips.

Hermes y el script del productor no usan la contraseña de Caddy. Entran por las rutas exentas, con Bearer o con una URL firmada. La cuenta humana entra con la contraseña de Caddy y después con Google; el correo tiene que estar en la unión de `ALLOWED_EMAILS` / `ADMIN_EMAILS` y la lista que se edita en `/admin`.

## Requisitos del VPS

- Docker y Docker Compose v2. El demonio puede hablar con el registry para construir la imagen.
- Caddy ya instalado y sirviendo los otros sitios. Este cambio agrega un bloque; no reescribe el Caddyfile entero.
- El puerto 3000 del host lo usa mirofish. Radio publica solo `127.0.0.1:3333`.
- DNS: un registro A de `radio.softvibes.cloud` hacia `2.25.231.154`, antes de recargar Caddy, para que el certificado pueda emitirse.
- Salida HTTPS hacia Google. Si se activan los proveedores reales, también hacia YouTube, ACRCloud o AudD, OpenAI y ElevenLabs.
- Espacio en disco para los MP3 del volumen.
- ffmpeg no hace falta en el host: va dentro de la imagen.

El usuario del proceso es `node` y escribe en `/data`. Si el volumen se creó como root y la app no arranca, el arreglo es un `chown` de ese volumen hacia `node`, no montar otra ruta.

## Orden

Hazlos en este orden. El `.env` existe antes del build porque Compose lo exige al crear el contenedor. La imagen no lo copia: `.dockerignore` lo deja fuera, así que los secretos no quedan horneados en las capas.

1. **DNS.** Alta de `radio.softvibes.cloud` hacia `2.25.231.154`. Comprueba con `dig +short radio.softvibes.cloud` antes del reload de Caddy.
2. **Clonar la rama** en el servidor, en un directorio nuevo, sin tocar los otros proyectos:

   ```bash
   git clone --branch deploy/radio-3333 --single-branch \
     https://github.com/softvibeslab/recollective.git radio-agenticos
   cd radio-agenticos
   ```

3. **Crear `.env` antes del build.** Copia la plantilla y rellena los huecos en el servidor, no en el chat ni en git:

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```

   Genera `APP_SECRET` con `openssl rand -base64 32`. Los valores de producción que no son secretos ya vienen en la plantilla: `AUTH_MODE=google`, `SEED_DEMO=0`, `MOCK_HERMES_AUTOREPLY=0`, `PUBLIC_URL=https://radio.softvibes.cloud`, `DATA_DIR=/data`, `YOUTUBE_MODE=google`, `RADIO_HOST_PORT=3333`. La tabla de más abajo dice qué más es obligatorio.

4. **Levantar el contenedor.**

   ```bash
   docker compose up -d --build
   ```

   Publica solo `127.0.0.1:3333`. El contenedor sigue escuchando en el 3000. El healthcheck de Docker pega a `http://127.0.0.1:3000/api/health` por dentro de la red del contenedor.

5. **Salud por localhost**, sin pasar por Caddy:

   ```bash
   curl -fsS http://127.0.0.1:3333/api/health
   ```

   Tiene que responder 200 y un JSON con `"ok": true` y `"auth": "google"`. Si aquí falla, no toques Caddy todavía. `docker compose ps` y `docker compose logs --tail 100 radio` dicen si el proceso arrancó y si `/data` se pudo abrir.

6. **Respaldar el Caddyfile y validar el que está en producción**, antes de editarlo:

   ```bash
   sudo cp -a /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%Y%m%d%H%M%S)"
   sudo caddy validate --config /etc/caddy/Caddyfile
   ```

   Si esta validación falla, detente: el archivo vivo ya no carga y el respaldo no serviría para volver.

7. **Hash del candado, vhost y validación del archivo nuevo.** Sigue la sección «Candado de Caddy». El bloque que se pega es `deploy/Caddyfile.snippet`. No borres los sitios que ya están. Vuelve a validar, esta vez con `RADIO_BASIC_USER` y `RADIO_BASIC_HASH` en el entorno, y solo entonces recarga.
8. **Recargar Caddy** cuando esa segunda validación haya salido bien:

   ```bash
   sudo systemctl reload caddy
   ```

9. **Prueba de personas.** Sin la contraseña, `/login` responde 401. Con la contraseña se ve el login y el enlace «Entrar con Google». La cuenta `agenticosvibes@gmail.com` entra a la estación. Otra cuenta de Google vuelve a `/login?error=lista` y no abre la biblioteca. Los comandos están en «Probar el candado».
10. **noindex.** Las respuestas, también el 401 del candado, llevan `X-Robots-Tag: noindex, nofollow`. Con la contraseña, `https://radio.softvibes.cloud/robots.txt` niega todo.

## Variables de entorno

Las que van en el `.env` del servidor están en [`.env.example`](.env.example), con placeholders. La tabla cubre también las que viven en otro sitio. Ningún secreto va escrito aquí.

`Obligatoria` quiere decir que producción queda mal si falta o si se deja el valor de demo. Los proveedores de reconocimiento, transcripción, voz y push pueden quedarse vacíos o en `mock`: la estación arranca y esa función sigue simulada hasta que se encienda.

| Variable | Obligatoria en producción | Valor esperado | Dónde | Qué hace |
| --- | --- | --- | --- | --- |
| `AUTH_MODE` | Sí | `google` | `.env` del contenedor | Login. `mock` deja entrar sin Google y en producción se apaga. |
| `ALLOWED_EMAILS` | Sí | `agenticosvibes@gmail.com` | `.env` | Semilla y respaldo de quien puede entrar. No hace falta editarla para sumar a alguien: eso se hace en `/admin` y queda en la base. Un correo que siga aquí entra aunque no esté en la tabla. |
| `ADMIN_EMAILS` | Sí | `agenticosvibes@gmail.com` | `.env` | Semilla y respaldo de quien ve `/admin`. El rol también se puede dar en el panel. Un correo que siga aquí es admin aunque la fila diga que no, y ese rol no se le quita desde el panel. |
| `APP_SECRET` | Sí | Una cadena larga, distinta del valor de desarrollo | `.env` | Firma la cookie, el state de OAuth y las URLs de medios. Cifra los tokens de YouTube. No uses `dev-only-change-me`. |
| `PUBLIC_URL` | Sí | `https://radio.softvibes.cloud` | `.env` | Origen canónico, cookie `Secure` y redirects de OAuth. Sin barra final. |
| `DATA_DIR` | Sí | `/data` | `.env` | Base y audio. En local, `./data`. Tiene que coincidir con el volumen. |
| `SEED_DEMO` | Sí | `0` | `.env` | `1` siembra episodios, guion y playlist de ejemplo. En producción va apagado. |
| `GOOGLE_CLIENT_ID` | Sí | El id del cliente OAuth, solo en el servidor | `.env` | Login y YouTube. |
| `GOOGLE_CLIENT_SECRET` | Sí | El secreto de ese cliente, solo en el servidor | `.env` | Intercambio del código. |
| `YOUTUBE_MODE` | Sí, para playlists reales | `google` | `.env` | `mock` inventa playlists. Con `google` hace falta el mismo cliente y la YouTube Data API. |
| `RECOGNITION_PROVIDER` | No | `mock` hasta activarlo; luego `acrcloud` o `audd` | `.env` | Identificador de «¿Qué suena?». |
| `STT_PROVIDER` | No | `mock` hasta activarlo; luego `whisper` o `scribe` | `.env` | Transcripción del clip. |
| `ACRCLOUD_HOST` | Solo con `acrcloud` | Host del proyecto | `.env` | |
| `ACRCLOUD_ACCESS_KEY` | Solo con `acrcloud` | Llave, solo en el servidor | `.env` | |
| `ACRCLOUD_ACCESS_SECRET` | Solo con `acrcloud` | Secreto, solo en el servidor | `.env` | |
| `AUDD_API_TOKEN` | Solo con `audd` | Token, solo en el servidor | `.env` | |
| `OPENAI_API_KEY` | Solo con `STT_PROVIDER=whisper` | Llave, solo en el servidor | `.env` | |
| `MOCK_HERMES_AUTOREPLY` | Sí | `0` | `.env` | `1` simula la respuesta de Hermes en la pantalla. En producción va apagado: responde el perfil `radio-escucha`. |
| `MOCK_HERMES_DELAY_MS` | No | `3500` | `.env` | Solo aplica cuando el mock está encendido. |
| `TTS_PROVIDER` | No | `mock` hasta activarlo; luego `elevenlabs` | `.env` | Voz de segmentos en vivo y respuestas. `edge` es el respaldo si ElevenLabs falla y el binario está. Los episodios publicados no pasan por aquí. |
| `ELEVENLABS_API_KEY` | Solo con `elevenlabs` o `scribe` | Llave, solo en el servidor | `.env` | |
| `ELEVENLABS_MODEL` | No | `eleven_multilingual_v2` | `.env` | No es un secreto. |
| `ELEVENLABS_VOICE_HOST` | No | `sSlm9eNqjTlGiLUgO8tJ` | `.env` | Id público. También en `config/.env.example`. |
| `ELEVENLABS_VOICE_COHOST` | No | `FXGrCtY3PEyfqczBAlqm` | `.env` | Id público. |
| `TTS_SPEED` | No | `1.3` | `.env` | Se aplica con ffmpeg `atempo` después de sintetizar. |
| `EDGE_TTS_HOST` | No | `es-MX-JorgeNeural` | `.env` | Respaldo. |
| `EDGE_TTS_COHOST` | No | `es-MX-DaliaNeural` | `.env` | Respaldo. |
| `TTS_MONTHLY_CREDIT_BUDGET` | No | `100000` | `.env` | Tope mensual de caracteres de la voz generada aquí. |
| `TTS_DAILY_CHAR_CAP` | No | `8000` | `.env` | Tope diario. |
| `LIVE_SEGMENT_MAX_DURATION_S` | No | `90` | `.env` | |
| `LIVE_SEGMENT_MIN_INTERVAL_S` | No | `300` | `.env` | |
| `LIVE_SEGMENT_MAX_PER_HOUR` | No | `6` | `.env` | |
| `DEEP_DIVE_MAX_CHARS` | No | `2500` | `.env` | |
| `REPLY_MAX_CHARS` | No | `1200` | `.env` | |
| `VAPID_PUBLIC_KEY` | No | Vacía hasta generarla | `.env` | Web Push. Sin las dos llaves, la campana de la app sigue funcionando. `npx web-push generate-vapid-keys`. |
| `VAPID_PRIVATE_KEY` | No | Vacía hasta generarla | `.env` | No sale del servidor. |
| `VAPID_SUBJECT` | No | `mailto:agenticosvibes@gmail.com` | `.env` | Contacto del VAPID. |
| `RETENTION_EPISODES_DAYS` | No | `30` | `.env` | |
| `RETENTION_CLIPS_HOURS` | No | `24` | `.env` | |
| `UPLOAD_TTL_MIN` | No | `20` | `.env` | Vida de la URL de subida del MP3. |
| `MAX_UPLOAD_BYTES` | No | `41943040` | `.env` | 40 MiB. |
| `RADIO_HOST_PORT` | No (hay default) | `3333` | `.env` de Compose, en el host | Puerto de localhost. La app no la lee. Caddy tiene que usar el mismo número. |
| `RADIO_MCP_URL` | Fuera del contenedor | `https://radio.softvibes.cloud/mcp` | Máquina del productor | La lee `scripts/publish-episode.mjs`. No la pongas en el `.env` que Compose inyecta. |
| `RADIO_MCP_TOKEN` | Fuera del contenedor | El token que mostró Perfil una sola vez | Máquina del productor | Bearer del MCP. Si se pierde, se revoca y se genera otro. No va en git, ni en el chat, ni en el `.env` del contenedor. |
| `RADIO_BASIC_USER` | Sí, para Caddy | Un usuario corto, sin espacios | Entorno de Caddy | Usuario del candado. No va en el `.env` de la app. |
| `RADIO_BASIC_HASH` | Sí, para Caddy | La salida de `caddy hash-password` | Entorno de Caddy | Hash bcrypt. Empieza por `$2a$`. No va en el repositorio ni en el `.env` de la app. |
| `PORT` | La fija la imagen | `3000` | Dockerfile | No la redefinas: Caddy y el healthcheck dependen de ese puerto interno. |
| `HOSTNAME` | La fija la imagen | `0.0.0.0` | Dockerfile | Escucha dentro de la red del contenedor. |
| `NODE_ENV` | La fija la imagen | `production` | Dockerfile | |
| `NEXT_TELEMETRY_DISABLED` | La fija la imagen | `1` | Dockerfile | |
| `BASE_URL` | No | `http://127.0.0.1:3000` en local | Solo `scripts/screenshots.mjs` | No entra al despliegue. |
| `CHROME` | No | Ruta del binario, en local | Solo `scripts/screenshots.mjs` | No entra al despliegue. |

## Callbacks de Google OAuth

En el cliente OAuth de Google, autoriza exactamente estas dos redirect URI:

- `https://radio.softvibes.cloud/api/auth/callback`
- `https://radio.softvibes.cloud/api/youtube/callback`

La primera es el login (`/api/auth/google` la arma). La segunda es conectar YouTube desde Perfil. El primer consentimiento de YouTube es `youtube.readonly`. El de escritura, si se quiere, lo pide el botón del perfil (`youtube.force-ssl`), no el alta.

YouTube Data API tiene que estar habilitada en el mismo proyecto. En modo de prueba, la cuenta del dueño tiene que figurar como usuario de prueba.

El origen autorizado de JavaScript, si la consola lo pide, es `https://radio.softvibes.cloud`.

## Variables fuera del contenedor

**Productor.** En su máquina, no en el VPS:

```bash
RADIO_MCP_URL=https://radio.softvibes.cloud/mcp \
RADIO_MCP_TOKEN='el-token-de-perfil' \
node scripts/publish-episode.mjs \
  --mp3 ./2026-12-03_tarde.mp3 \
  --md  ./2026-12-03_tarde.md
```

Eso pide la URL temporal, sube el MP3 con PUT y llama `publicar_episodio` con el markdown. El archivo no va dentro del JSON. `--dry-run` solo revisa el nombre y, si hay ffprobe, la ficha técnica. Esas dos variables no se copian al `.env` del compose: `env_file` las metería al contenedor, y ahí no hacen falta.

**Caddy.** `RADIO_BASIC_USER` y `RADIO_BASIC_HASH` las lee solo el proceso de Caddy. El procedimiento está en la sección siguiente.

## Candado de Caddy

El bloque `basicauth` de `deploy/Caddyfile.snippet` está activo. El archivo del repositorio no contiene un hash: usa `{$RADIO_BASIC_USER}` y `{$RADIO_BASIC_HASH}`. Caddy los sustituye al cargar la configuración. Caddy 2.11 escribe un aviso de que el nombre nuevo de la directiva es `basic_auth`; el aviso no invalida el archivo y este bloque se queda en `basicauth` para que también lo acepte un binario anterior.

Si las dos variables no están en el entorno, `caddy validate` puede decir igualmente que el archivo es válido. En ese caso el candado no tiene cuentas: lo protegido responde 401 aunque alguien escriba la contraseña buena, y las excepciones siguen abiertas. El script de validación de abajo se detiene si faltan. Después del reload, la prueba con contraseña tiene que salir del 401.

Los encabezados van en dos bloques, dentro del mismo `route`. El primero viaja también en el 401. El segundo se aplaza: sustituye los que manda Next.js (`X-Frame-Options: SAMEORIGIN` y un `X-Robots-Tag` que añade `noarchive`) y quita `Server` en lo que sí llega al proceso. Si se juntan en un solo bloque que además borra `Server`, Caddy aplaza el bloque entero y el 401 se queda sin `noindex`.

### Generar el hash

En el VPS, con el mismo Caddy que va a servir el sitio. El comando pide la contraseña por la terminal y no la escribe en el historial. No uses `--plaintext`: eso la dejaría en `history` y en la lista de procesos.

```bash
caddy hash-password
```

La salida es una sola línea bcrypt y empieza por `$2a$`. Esa línea es el hash. No la pegues en el repositorio, en un issue, en el chat ni en el `.env` de Radio.

### Dónde ponerlo

Créalo como archivo del entorno de systemd, que no expande `$`. Una línea `Environment=` dentro de la unidad sí expandiría `$2a` y rompería el hash. Por la misma razón no hagas `source` de este archivo en bash.

```bash
sudo install -m 600 -o root -g root /dev/null /etc/caddy/radio.env
sudo python3 - <<'PY'
from pathlib import Path
user = input("Usuario del candado: ").strip()
digest = input("Pega el hash y pulsa enter: ").strip()
if not user or any(c.isspace() for c in user):
    raise SystemExit("El usuario va en una sola palabra.")
if not digest.startswith("$2"):
    raise SystemExit("Eso no parece un hash de caddy hash-password. No guardé nada.")
Path("/etc/caddy/radio.env").write_text(
    f"RADIO_BASIC_USER={user}\nRADIO_BASIC_HASH={digest}\n",
    encoding="utf-8",
)
print("Guardado en /etc/caddy/radio.env")
PY
sudo chmod 600 /etc/caddy/radio.env
```

El script solo escribe el archivo si el hash tiene forma de bcrypt. No imprime el hash.

Engancha el archivo al servicio, sin quitar los `EnvironmentFile` que ya tenga:

```bash
sudo systemctl edit caddy
```

```
[Service]
EnvironmentFile=/etc/caddy/radio.env
```

```bash
sudo systemctl daemon-reload
```

### Validar y recargar

Pega el bloque de `deploy/Caddyfile.snippet` en `/etc/caddy/Caddyfile`, debajo de los sitios existentes. Luego valida con las variables ya cargadas, sin pasar el hash por la shell:

```bash
sudo python3 - <<'PY'
import os, subprocess
env = os.environ.copy()
for line in open("/etc/caddy/radio.env", encoding="utf-8"):
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    key, value = line.split("=", 1)
    env[key] = value
missing = [k for k in ("RADIO_BASIC_USER", "RADIO_BASIC_HASH") if not env.get(k)]
if missing:
    raise SystemExit(f"Faltan {missing}. No valido.")
raise SystemExit(subprocess.call(["caddy", "validate", "--config", "/etc/caddy/Caddyfile"], env=env))
PY
```

Si imprime que el archivo es válido:

```bash
sudo systemctl reload caddy
```

Si la validación falla, deja el Caddyfile como el respaldo `Caddyfile.bak.*` y no recargues.

## Probar el candado

Sustituye el usuario y la contraseña en tu terminal. No los escribas en un archivo del repositorio.

Sin contraseña, la página de login no pasa de Caddy:

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://radio.softvibes.cloud/login
```

Eso tiene que ser `401` y el encabezado `WWW-Authenticate` tiene que decir `Basic`. La misma respuesta lleva `X-Robots-Tag: noindex, nofollow`.

Con contraseña se llega al login de la app, que es donde está Google:

```bash
curl -fsS -u 'USUARIO:CONTRASEÑA' https://radio.softvibes.cloud/login | grep -F 'Entrar con Google'
```

Tiene que imprimir la línea del enlace. En el navegador, el mismo usuario abre `/login`, entra al candado y pulsa «Entrar con Google».

- La cuenta `agenticosvibes@gmail.com` termina en la estación.
- Otra cuenta de Google termina en `/login?error=lista`, con el aviso de que no está en la lista, y un intento de abrir `/` la devuelve al login. El candado deja pasar a quien tenga la contraseña; quien no deja entrar es la allowlist (entorno ∪ base).

Comprueba también que las excepciones no piden el candado y que no sueltan la app:

```bash
curl -s -o /dev/null -w 'health %{http_code}\n' https://radio.softvibes.cloud/api/health
curl -s -o /dev/null -w 'callback %{http_code}\n' https://radio.softvibes.cloud/api/auth/callback
curl -s -o /dev/null -w 'mcp %{http_code}\n' -X POST https://radio.softvibes.cloud/mcp \
  -H 'content-type: application/json' -d '{}'
```

`/api/health` responde 200. El callback, sin `code` ni `state`, responde 302 hacia `/login?error=estado`, no 401 de Caddy. `POST /mcp` sin Bearer lo responde la app (401 JSON-RPC de token), no el candado: no aparece `WWW-Authenticate: Basic`.

## Excepciones del candado

Cada matcher acepta solo el método y la ruta que el código usa. El resto, incluido `/login`, `/api/auth/google`, `/api/auth/mock`, `/api/push/subscribe`, los audios con cookie y `robots.txt`, pide la contraseña.

| Excepción | Matcher | Por qué está fuera | Qué la sigue protegiendo |
| --- | --- | --- | --- |
| Login Google | `GET /api/auth/callback` | Google devuelve el navegador con un navigation cross-site. Esa vuelta a menudo no trae el `Authorization` que el usuario ya escribió en Caddy. Si el candado la frena, el código no se cambia y no se crea la cookie. `/api/auth/google` se queda dentro: es un enlace same-origin desde `/login`, y el navegador ya pasó el candado. | State HMAC de 10 minutos. El correo tiene que estar en la unión del entorno y la base. Sin eso hay redirect a `/login?error=lista` o `error=estado`, sin sesión. |
| YouTube | `GET /api/youtube/callback` | La misma vuelta desde Google, disparada desde Perfil. `/api/youtube/connect`, `disconnect`, `playlists` y `write` se quedan dentro: los llama la página con la sesión. | State firmado con `uid`. Los tokens se guardan cifrados. |
| Salud | `GET` y `HEAD /api/health` | La comprobación pública y un monitor no tienen la contraseña humana. El healthcheck de Docker no pasa por Caddy: pega al puerto 3000 dentro del contenedor. | El JSON dice `ok`, el nombre del servicio y el modo de auth, YouTube, reconocimiento y voz. No lleva correos, llaves ni tokens. |
| PWA | `GET` y `HEAD` de `/manifest.webmanifest`, `/sw.js`, `/icons/icon-192.png`, `/icons/icon-512.png` | `src/app/layout.tsx` enlaza el manifest y el icono de 192. El manifest exige también el de 512 para que Chrome la considere instalable. `RadioProvider` registra `/sw.js`. El service worker, al instalarse, precarga el manifest y el icono de 192, y las notificaciones usan ese icono. Esas peticiones las hace el navegador o el worker sin el encabezado de Basic. `public/silence.mp3` no entra: solo lo lee el proceso, como tono de respaldo. | Son cuatro archivos estáticos, sin datos de la cuenta. `start_url` (`/`) sigue detrás del candado. |
| MCP | `GET`, `POST` y `DELETE` de `/mcp` y `/api/mcp` | Hermes y el productor llaman desde fuera con Bearer. `POST` es el JSON-RPC (`initialize`, `tools/list`, `tools/call`). `GET` responde 405 con `Allow: POST, DELETE`. `DELETE` responde 204 y no lee datos: algunos clientes lo mandan al cerrar la sesión. | `POST` sin un Bearer vigente recibe el error de token. `GET` y `DELETE` no devuelven episodios ni clips. |
| Webhook | `POST /api/webhook` | Mismas herramientas que el MCP, cuerpo `{ "tool", "arguments" }`, para un cliente que no habla JSON-RPC. También lo llama el perfil desde fuera. | El mismo Bearer. |
| Subida | `PUT` cuya ruta es `/api/uploads/upl_` y 12 caracteres de `base64url` | `solicitar_subida_audio` devuelve `upload_url`. El productor y Hermes hacen `PUT` desde fuera. El id sale de `newId("upl")` en `src/lib/ids.ts`: prefijo `upl_` más `randomBytes(9)` en base64url, que son 12 caracteres. Si ese generador cambia, hay que actualizar el `path_regexp` del snippet o el `PUT` se queda en el 401 de Caddy. | Token de un solo uso en la query, hasheado en la base, con vencimiento (`UPLOAD_TTL_MIN`). Sin token la app responde 400 y no escribe. |
| Clip | `GET` y `HEAD /api/media/signed` | `listar_trabajos_escucha` entrega `clip_url` hacia esta ruta. Hermes la descarga desde sus servidores, sin la contraseña de Caddy. El audio de los episodios (`/api/episodes/.../audio`) no entra: lo pide el navegador con cookie y se queda detrás del candado. | Firma HMAC y vencimiento (300 segundos). La app solo acepta claves `clip:`. Sin firma válida responde 401 y no manda audio. |

### Lo que se queda detrás, y por qué

- **`/api/push/subscribe` (GET y POST).** Lo llama Perfil, en un `fetch` same-origin, después de que el usuario ya pasó el candado y tiene sesión (`authed` en la ruta). La llave pública VAPID también viaja en `/api/me`, con la misma sesión. El push de verdad sale de este servidor hacia el servicio del navegador; FCM o Mozilla no llaman a esta ruta. El `sw.js` solo muestra la notificación. Abrir esta ruta no hace falta para instalar la PWA ni para entregar el aviso.
- **`/api/auth/mock`.** En producción `AUTH_MODE=google` la apaga (404). Sigue detrás del candado para que un POST anónimo no tenga ni siquiera esa puerta.
- **`/api/events`.** Es el SSE de la campana, con cookie de sesión, abierto desde una página que ya pasó el candado. Un `EventSource` same-origin manda esa credencial. Sacarlo del candado permitiría usar una cookie robada sin la contraseña de Caddy.
- **`robots.txt`.** Detrás del candado. Quien no tiene la contraseña recibe 401 con `X-Robots-Tag: noindex, nofollow`. Quien la tiene, ve `Disallow: /`.

## Panel de accesos

`/admin` lista los correos, deja agregar, cambiar el rol de admin o la nota, y quitar. También muestra la bitácora (quién, qué correo, cuándo). El enlace sale en Perfil y solo lo ve un admin. La ruta y `GET`/`POST`/`PATCH`/`DELETE /api/admin/accesos` no están en las excepciones de Caddy: siguen detrás del candado, igual que el resto de la sesión. No hace falta tocar `deploy/Caddyfile.snippet`.

No hay variables nuevas. `ALLOWED_EMAILS` y `ADMIN_EMAILS` siguen en el `.env`.

Al arrancar, `db.exec` del esquema crea `allowed_emails` y `access_audit` si no existen (`CREATE TABLE IF NOT EXISTS`). No borra filas viejas. En el mismo arranque se siembran los correos del entorno con `INSERT OR IGNORE`: si la fila ya existe, no se toca la nota ni el rol. La semilla no escribe la bitácora. Repetir el arranque no duplica.

Esa copia no es la autorización. En cada login, en cada sesión y en cada Bearer se une el entorno vivo con la tabla. Por eso un correo que sigue en el `.env` entra aunque alguien borre la fila, y el panel ni siquiera ofrece quitarlo: se muestra como «del .env». Un admin del `.env` no puede dejar de serlo desde el panel. Cambiar el `.env` sigue exigiendo recrear el contenedor; cambiar la tabla no.

Un admin no puede quitarse su propio correo ni bajarse el rol. Tampoco se puede dejar la radio sin ningún admin. Los correos se guardan en minúsculas, sin espacios, y un duplicado se rechaza.

Al quitar un correo se borran sus filas de `sessions`. La cookie firma un id que ya no está, así que la siguiente petición de la API responde 401. Además, `userBySession` vuelve a mirar la unión y, si el correo ya no está, borra las sesiones que quedaran. El stream de avisos (`/api/events`) lo revisa cada pocos segundos y manda al login. El vínculo MCP de ese correo deja de autenticar hasta que se vuelva a agregar; el hash del token no se borra, así que al reponer el correo el mismo Bearer sirve otra vez. La ficha del usuario (episodios, perfil) se conserva.

Las mutaciones pasan por `authed`: cookie de sesión y el mismo chequeo de `Origin` que el resto de la API (`PUBLIC_URL`, o localhost). La cookie es `SameSite=Lax`. No se suma un token CSRF aparte.

## Podcasts

`/podcasts` lista los programas por fecha y franja (mañana, tarde, noche) y los pone en el reproductor que ya usa la estación. El contrato para que `radio-escucha` publique, con `curl` y las variables `RADIO_MCP_TOKEN` y `RADIO_MCP_URL`, está en [docs/podcasts.md](docs/podcasts.md).

No hay variables nuevas. El audio llega por el Bearer que ya existe: `POST /mcp` o `POST /api/webhook` (ya exentos del candado) con `publicar_episodio` y `audio_url` o `upload_id`. `POST /api/ingest/episode` es la misma operación y **se queda detrás del basic auth**. No se modificó `deploy/Caddyfile.snippet`. Si más adelante Hermes tiene que pegarle a `/api/ingest/episode` sin la contraseña de Caddy, hay que agregar esa excepción a propósito. Hoy no hace falta.

Los MP3 se guardan en el volumen (`/data`). La base no cambia de esquema. `SEED_DEMO=1` sigue siendo solo para local: crea los tres programas marcados como demo.

## Actualizar

Desde el directorio del compose, con el `.env` que ya está. No lo regeneres encima del que tiene los secretos.

1. Respalda el volumen (sección siguiente). No podes imágenes hasta aceptar la versión nueva: la anterior es el camino de vuelta.
2. Anota la imagen que está corriendo: `docker compose images radio`.
3. `git fetch` y deja el árbol en el commit que toca. En el servidor eso es `git pull` de la rama que ya está desplegada. El `.env` no está en git y se conserva. Este panel no pide variables nuevas ni un cambio de Caddy.
4. `docker compose up -d --build`. Sigue publicado en `127.0.0.1:3333` (`RADIO_HOST_PORT`). Al primer arranque se crean las tablas de accesos sobre la SQLite que ya está en el volumen y se siembran los correos del `.env`.
5. `curl -fsS http://127.0.0.1:3333/api/health` y, en el navegador, un login de la cuenta permitida. Con esa cuenta admin, Perfil muestra «Panel de admin».

Si el bloque de Caddy también cambió, respalda, valida y recarga como en el alta. Un cambio de `RADIO_HOST_PORT` obliga a tocar el `.env` y los `reverse_proxy` del Caddyfile a la vez. El panel de accesos no cambia el Caddyfile.

## Rollback

- **App.** `docker compose down` apaga el contenedor y deja el volumen. Vuelve al commit anterior y repite `docker compose up -d --build`. No uses `docker compose down -v`: esa bandera borra `radio_data`.
- **Caddy.** Copia de vuelta el `Caddyfile.bak.*`, valida y `systemctl reload caddy`.
- **DNS.** Puede quedarse. Quitarlo es un paso aparte.
- **Hash.** Borrar o cambiar `/etc/caddy/radio.env` cierra el sitio hasta que la validación vuelva a pasar. Conserva el archivo junto al respaldo del Caddyfile, con los mismos permisos `600`, fuera del repositorio.

## Respaldo del volumen y logs

El nombre real lleva el prefijo del proyecto de Compose (el directorio, salvo que se haya fijado otro):

```bash
docker volume ls | grep radio_data
```

Para una copia consistente de SQLite, para el contenedor, archiva y vuelve a levantarlo. La pausa es solo de Radio.

```bash
mkdir -p respaldos
docker compose stop radio
docker run --rm \
  -v NOMBRE_DEL_VOLUMEN:/data:ro \
  -v "$PWD/respaldos":/backup \
  alpine:3.20 \
  tar czf "/backup/radio_data-$(date +%Y%m%d%H%M%S).tgz" -C /data .
docker compose start radio
```

Guarda ese `.tgz` fuera del VPS si el disco del VPS es el único sitio donde vive. Para restaurar, para el contenedor, vacía `/data` del volumen y extrae el tar ahí. Un `chown` hacia el uid de `node` (en la imagen, el usuario `node`) si los archivos quedaron como root.

Logs de la app:

```bash
docker compose logs --tail 200 radio
docker compose logs -f radio
```

Logs de Caddy, si la unidad es systemd:

```bash
sudo journalctl -u caddy -n 200 --no-pager
```

El snippet no abre un access log propio. No bajes el nivel de log de la app para volcar cookies, el Bearer ni el hash.

## Checklist de privacidad

- [ ] `AUTH_MODE=google`, `SEED_DEMO=0`, `MOCK_HERMES_AUTOREPLY=0`.
- [ ] `APP_SECRET` es largo y no es `dev-only-change-me`.
- [ ] `PUBLIC_URL=https://radio.softvibes.cloud`.
- [ ] `ALLOWED_EMAILS` y `ADMIN_EMAILS` incluyen `agenticosvibes@gmail.com`. Esas listas son la semilla y el respaldo. Otras cuentas se agregan en `/admin`, no hace falta recrear el contenedor para eso.
- [ ] El cliente OAuth tiene exactamente los dos callbacks de arriba, y el secreto solo está en el `.env` del servidor.
- [ ] `DATA_DIR=/data` y el volumen no monta nada de Hermes.
- [ ] El puerto publicado es `127.0.0.1:3333`, no `0.0.0.0`.
- [ ] `RADIO_BASIC_HASH` está solo en `/etc/caddy/radio.env`, modo `600`. No está en git ni en el `.env` de la app.
- [ ] Sin contraseña, `/login` da 401. Con contraseña se ve «Entrar con Google».
- [ ] La cuenta permitida entra. Otra cuenta cae en `/login?error=lista`.
- [ ] `X-Robots-Tag` es `noindex, nofollow` y, con contraseña, `robots.txt` responde `Disallow: /`.
- [ ] El token MCP no está en el chat, en un issue ni en el `.env` del contenedor.
- [ ] El Caddyfile anterior tiene respaldo y nadie ejecutó `docker compose down -v`.

## Qué no hacer

- No publicar el 3333 en una interfaz pública. Entra Caddy, y solo desde localhost.
- No reescribir los otros sitios del Caddyfile.
- No pegar un hash, una contraseña, `APP_SECRET` o un token en el repositorio.
- No montar el contenedor sobre los datos de Hermes.
- No extraer audio de YouTube ni mezclarlo en un Icecast. El reproductor es el iframe.
- No servir la carpeta de MP3 como estática. El audio sale con sesión o con URL firmada.
- No hacer `docker compose down -v` si quieres conservar episodios y la base.
