# Arquitectura de Radio AgenticOS

La app es una PWA privada de una sola cuenta. Este documento describe el stack y las capas de acceso. El orden para ponerla en el VPS, las variables y la prueba del candado están en [DEPLOY.md](../DEPLOY.md).

## Piezas

```
navegador  --->  Caddy :443  --->  127.0.0.1:3333  --->  contenedor :3000
                                                              |
                                                              v
                                                         volumen radio_data
                                                         (SQLite, MP3, clips)

Hermes / productor  --->  Caddy :443  --->  mismas excepciones (MCP, PUT, clip)
Google OAuth        --->  el navegador vuelve a /api/auth/callback y /api/youtube/callback
```

- **Next.js 15** en un solo proceso Node (`output: standalone`). No hay Postgres.
- **SQLite** con `node:sqlite`, archivos de audio y clips dentro de `DATA_DIR`. En el contenedor eso es `/data`, montado en el volumen `radio_data`.
- **Caddy** termina TLS, pone los encabezados de privacidad y el candado HTTP Basic, y hace de proxy hacia el puerto de localhost. No sustituye a los otros sitios del VPS.
- **ffmpeg** va dentro de la imagen. Sirve para el `atempo` de la voz que genera esta app. Los episodios de las 8 AM, 3 PM y 7 PM llegan ya grabados.
- **Hermes no se monta.** El contenedor no ve perfiles, secretos ni discos de Hermes. Hermes llama herramientas MCP con un Bearer que la app guarda solo como hash.

## Puertos

| Dónde | Puerto | Quién lo usa |
| --- | --- | --- |
| Contenedor | 3000 | Next.js (`PORT` y `EXPOSE` de la imagen). El healthcheck de Docker pega aquí. |
| Host, solo localhost | 3333 | Publicación `127.0.0.1:${RADIO_HOST_PORT:-3333}:3000`. Caddy hace `reverse_proxy` a `127.0.0.1:3333`. El 3000 del host lo usa mirofish. |
| Público | 443 | Caddy, nombre `radio.softvibes.cloud`. |

`RADIO_HOST_PORT` la interpola Compose en el host. La app no la lee. Si se cambia, el bloque de Caddy tiene que usar el mismo número.

## Capas de acceso

1. **Caddy HTTP Basic**, activo para todo el sitio salvo las excepciones de [DEPLOY.md](../DEPLOY.md). Usuario y hash: `RADIO_BASIC_USER` y `RADIO_BASIC_HASH` en el entorno de Caddy.
2. **Google OAuth** con `AUTH_MODE=google`. La sesión es la cookie `radio_sess` (HttpOnly, SameSite=Lax, Secure cuando `PUBLIC_URL` es https).
3. **Allowlist.** La unión de `ALLOWED_EMAILS` y `ADMIN_EMAILS` con la tabla `allowed_emails`. Un correo que no esté en ninguna de las dos vuelve a `/login?error=lista` y no recibe sesión. El panel `/admin` edita la tabla; los del entorno no se pueden borrar ahí. Cada petición de sesión o Bearer vuelve a mirar la unión, así que quitar un correo corta el acceso sin reiniciar.
4. **Bearer MCP** para Hermes y para el script del productor. El token en claro se muestra una vez en Perfil.
5. **URLs firmadas** de corta vida para el clip que Hermes tiene que oír, y un token de un solo uso para el `PUT` del MP3.

Quitar el candado de una ruta no abre los datos: la app sigue exigiendo sesión, Bearer, state de OAuth o firma. El candado es la capa de las personas. Las máquinas usan las otras.

## Datos en el volumen

`/data` guarda la base, los MP3 de los episodios y los clips del micrófono. Los clips vencen a las 24 horas (`RETENTION_CLIPS_HOURS`). Los episodios, a los 30 días (`RETENTION_EPISODES_DAYS`). Los tokens de YouTube se guardan cifrados con `APP_SECRET`. El token de AgenticOS solo se guarda como hash.

`SEED_DEMO=0` evita que el arranque siembre episodios, guion y playlist de ejemplo.

## Qué no entra al contenedor

- El hash de Caddy y `RADIO_BASIC_USER`.
- `RADIO_MCP_URL` y `RADIO_MCP_TOKEN` (los usa `scripts/publish-episode.mjs` en la máquina del productor).
- Cualquier directorio de Hermes.
