# Podcasts

Radio AgenticOS muestra tres franjas por día: mañana (`buenos-dias` / `manana`, 8 AM), tarde (`tarde`, 3 PM) y noche (`cierre` / `noche`, 7 PM), hora de Cancún. La pantalla `/podcasts` las agrupa por fecha. El audio suena en el reproductor de abajo, el mismo de la estación: si la estación está prendida, el episodio la apaga.

Los episodios viven en la tabla `episodes` que ya existía. No hay migración nueva. El MP3 queda en `DATA_DIR` (`/data` en el contenedor), bajo `audio/episodes/`.

Con `SEED_DEMO=1` el primer login crea los tres programas de ejemplo, de ayer y de hoy, con título que empieza por `Demo ·` y `origen = demo`. En producción `SEED_DEMO=0` y no se siembran.

## Cómo publica Hermes

El perfil `radio-escucha` usa el Bearer del vínculo (alcance `publicar`), el mismo de MCP y del webhook. No hay variable de entorno nueva.

Las rutas que ya están fuera del candado de Caddy son `POST /mcp`, `POST /api/mcp` y `POST /api/webhook`. **No se tocó `deploy/Caddyfile.snippet`.** Publicar por ahí no pide la contraseña de Caddy.

`POST /api/ingest/episode` hace lo mismo, pero **sigue detrás del basic auth**. Desde fuera del VPS responde 401 de Caddy salvo que quien llama también mande el usuario y la contraseña del candado. No la dejes exenta si no hace falta: el webhook ya está exento.

El audio entra de una de estas formas, nunca las dos:

- `upload_id` de `solicitar_subida_audio` y el `PUT` del MP3, como hasta ahora.
- `audio_url`: una URL `http` o `https` pública. La app la descarga y la guarda en el volumen. Rechaza localhost, IPs privadas, credenciales en la URL y archivos más grandes que `MAX_UPLOAD_BYTES`.

La clave `idempotency_key` (o, si falta, `fecha` + `show`) hace que la segunda publicación del mismo programa devuelva el episodio que ya estaba, sin bajar el audio otra vez.

### Webhook

`RADIO_MCP_URL` puede ser `https://radio.softvibes.cloud/api/webhook`. `RADIO_MCP_TOKEN` es el token que Perfil mostró una sola vez. No lo pegues en el chat ni en git.

```bash
curl -sS -X POST "${RADIO_MCP_URL:-https://radio.softvibes.cloud/api/webhook}" \
  -H "authorization: Bearer ${RADIO_MCP_TOKEN}" \
  -H "content-type: application/json" \
  -d '{
    "tool": "publicar_episodio",
    "arguments": {
      "titulo": "Buenos días",
      "show": "buenos-dias",
      "fecha": "2026-12-03",
      "resumen": "Agenda, correo y lo que sigue a las 3.",
      "guion_md": "# Buenos días\n\n## Agenda\n- Tres puntos.",
      "audio_url": "https://cdn.example.com/2026-12-03_buenos-dias.mp3",
      "idempotency_key": "2026-12-03_buenos-dias"
    }
  }'
```

### MCP

El mismo cuerpo, en JSON-RPC, contra `https://radio.softvibes.cloud/mcp`:

```bash
curl -sS -X POST "https://radio.softvibes.cloud/mcp" \
  -H "authorization: Bearer ${RADIO_MCP_TOKEN}" \
  -H "content-type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "publicar_episodio",
      "arguments": {
        "titulo": "Reporte de las 3 PM",
        "show": "tarde",
        "fecha": "2026-12-03",
        "resumen": "Agentes y VPS.",
        "transcripcion": "Notas en texto plano, si no hay markdown.",
        "audio_url": "https://cdn.example.com/2026-12-03_tarde.mp3"
      }
    }
  }'
```

`show` puede ser `buenos-dias`, `tarde` o `cierre`. `slot`, si no hay show, es `manana`, `tarde`, `noche` o `escuchas`.

### REST, detrás del candado

Sirve para un script en el propio VPS (`127.0.0.1:3333`) o para quien ya pasó el basic auth. El Bearer sigue siendo obligatorio.

```bash
curl -sS -X POST "http://127.0.0.1:3333/api/ingest/episode" \
  -H "authorization: Bearer ${RADIO_MCP_TOKEN}" \
  -H "content-type: application/json" \
  -d '{
    "titulo": "Cierre del día",
    "show": "cierre",
    "fecha": "2026-12-03",
    "resumen": "Lo que quedó abierto.",
    "guion_md": "# Cierre\n\n## Qué quedó\n- Un pendiente.",
    "audio_url": "https://cdn.example.com/2026-12-03_cierre.mp3",
    "idempotency_key": "2026-12-03_cierre"
  }'
```

Para subir el archivo en la misma llamada, en lugar de `audio_url`:

```bash
curl -sS -X POST "http://127.0.0.1:3333/api/ingest/episode" \
  -H "authorization: Bearer ${RADIO_MCP_TOKEN}" \
  -F "titulo=Buenos días" \
  -F "show=buenos-dias" \
  -F "fecha=2026-12-03" \
  -F "resumen=Agenda." \
  -F "guion_md=# Notas" \
  -F "idempotency_key=2026-12-03_buenos-dias" \
  -F "audio=@./2026-12-03_buenos-dias.mp3;type=audio/mpeg"
```

Una respuesta nueva trae `ya_existia: false` y el episodio. La repetición de la misma clave trae `ya_existia: true`. Sin token, 401. Sin alcance `publicar`, 403.
