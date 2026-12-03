import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { cancunParts, shiftFecha } from "./format";
import { newId } from "./ids";
import { probeMp3 } from "./probe";
import type { Store } from "./store";

const SHOWS = [
  { show: "buenos-dias", slot: "manana", titulo: "Demo · Buenos días · 8 AM", hz: 440, seconds: 16, resumen: "Episodio de demostración. Agenda ficticia y el tono de la mañana." },
  { show: "tarde", slot: "tarde", titulo: "Demo · Reporte de las 3 PM", hz: 523, seconds: 18, resumen: "Episodio de demostración. Agentes, VPS y un deep-dive de ejemplo." },
  { show: "cierre", slot: "noche", titulo: "Demo · Cierre del día · 7 PM", hz: 349, seconds: 14, resumen: "Episodio de demostración. Lo que quedó abierto y lo que puede esperar." },
] as const;

export function seedDemoUser(store: Store, userId: string) {
  if (!store.config.seedDemo) return;
  const existing = store.listEpisodes(userId);
  if (existing.length) return;
  const today = cancunParts().fecha;
  const yesterday = shiftFecha(today, -1);
  const dir = path.join(store.audioDir, "seed");
  mkdirSync(dir, { recursive: true });

  const make = (name: string, hz: number, seconds: number) => {
    const file = path.join(dir, `${name}.mp3`);
    execFileSync(
      "ffmpeg",
      ["-y", "-f", "lavfi", "-i", `sine=frequency=${hz}:duration=${seconds}`, "-ar", "44100", "-ac", "2", "-b:a", "128k", "-c:a", "libmp3lame", file],
      { stdio: "ignore" },
    );
    const probe = probeMp3(file);
    return { file, duration: probe?.duration ?? seconds, key: path.relative(store.config.dataDir, file) };
  };

  const jingle = make("jingle", 880, 3);
  const jingleId = newId("ep");
  store.insertDirectEpisode({
    id: jingleId,
    user_id: userId,
    slot: "manana",
    titulo: "Identificación de estación",
    resumen: "Jingle de sistema",
    publicado_en: new Date().toISOString(),
    audio_key: jingle.key,
    duracion_s: jingle.duration,
    transcripcion: "Radio AgenticOS, en vivo desde Cancún.",
    idempotency_key: "seed-jingle",
    estado: "sistema",
    origen: "sistema",
    nombre_archivo: "jingle.mp3",
    fecha_programa: today,
    show_slug: null,
    capitulos: [],
  });

  const files = {
    today: {} as Record<string, { id: string; duration: number; key: string }>,
    yesterday: {} as Record<string, { id: string; duration: number; key: string }>,
  };

  for (const day of [yesterday, today] as const) {
    const bucket = day === today ? files.today : files.yesterday;
    for (const show of SHOWS) {
      if (day === today && show.show === "cierre") continue;
      const audio = make(`${day}-${show.show}`, show.hz, show.seconds);
      const id = newId("ep");
      const listened = (day === yesterday && show.show !== "cierre") || (day === today && show.show === "buenos-dias");
      const partial = day === yesterday && show.show === "cierre";
      store.insertDirectEpisode({
        id,
        user_id: userId,
        slot: show.slot,
        titulo: show.titulo,
        resumen: show.resumen,
        publicado_en: publishedAt(day, show.show),
        audio_key: audio.key,
        duracion_s: audio.duration,
        transcripcion: scriptFor(show.show, day),
        idempotency_key: `seed-${day}-${show.show}`,
        estado: "publicado",
        origen: "demo",
        nombre_archivo: `${day}_${show.show}.mp3`,
        fecha_programa: day,
        show_slug: show.show,
        capitulos:
          show.show === "tarde"
            ? [
                { titulo: "Agenda", inicio_s: 0 },
                { titulo: "Correo", inicio_s: Math.round(audio.duration * 0.35) },
                { titulo: "Noticias", inicio_s: Math.round(audio.duration * 0.7) },
              ]
            : [],
      });
      if (listened) store.setProgress(userId, id, { posicion_s: audio.duration, escuchado: true });
      if (partial) store.setProgress(userId, id, { posicion_s: Math.min(4, audio.duration / 3) });
      bucket[show.show] = { id, duration: audio.duration, key: audio.key };
    }
  }

  const tarde = files.today.tarde;
  store.publishGuion(
    userId,
    {
      schema_version: 1,
      guion_id: `${today}-tarde`,
      slot: "tarde",
      timezone: "America/Cancun",
      starts_at: `${today}T15:00:00-05:00`,
      generated_by: "radio-agenticos-demo",
      on_end: "request_more",
      items: [
        {
          id: "it_jingle",
          order: 1,
          type: "jingle",
          title: "Identificación de estación",
          duration_s: Math.round(jingle.duration),
          source: { kind: "audio_url", url: `/api/episodes/${jingleId}/audio` },
          transition: { fade_in_s: 0.4, fade_out_s: 0.8 },
        },
        {
          id: "it_reporte",
          order: 2,
          type: "hermes_segment",
          title: "Reporte de agentes y VPS",
          duration_s: Math.round(tarde?.duration ?? 18),
          source: { kind: "audio_url", url: `/api/episodes/${tarde?.id}/audio` },
          transition: { fade_in_s: 1, fade_out_s: 2 },
          notes: "Demo local. El episodio real de las 3 PM dura cerca de 5.5 min.",
        },
        {
          id: "it_song",
          order: 3,
          type: "song",
          title: "Tema de apertura",
          artist: "Demo",
          duration_s: 210,
          source: { kind: "youtube", video_id: "M7lc1UVf-VE" },
          fallback: { kind: "ask_user" },
        },
        {
          id: "it_cierre",
          order: 4,
          type: "hermes_segment",
          title: "Avance de las 7 PM",
          duration_s: Math.round(jingle.duration),
          source: { kind: "audio_url", url: `/api/episodes/${jingleId}/audio` },
        },
      ],
    },
    true,
  );

  store.publishPlaylist(userId, {
    proveedor: "youtube",
    titulo: "Vibes de la tarde",
    url_externa: "https://www.youtube.com/playlist?list=demo-tarde",
    elegir: true,
    tracks: [
      { titulo: "Tema de apertura", artista: "Demo", video_id: "M7lc1UVf-VE", duracion_s: 210 },
      { titulo: "Malecón", artista: "Los Agentes", video_id: "jNQXAC9IVRw", duracion_s: 200 },
    ],
  });
}

function publishedAt(fecha: string, show: string): string {
  const hour = show === "buenos-dias" ? "13:05:00" : show === "tarde" ? "20:01:00" : "00:10:00";
  const day = show === "cierre" ? shiftFecha(fecha, 1) : fecha;
  return `${show === "cierre" ? day : fecha}T${hour}.000Z`;
}

function scriptFor(show: string, fecha: string): string {
  if (show === "buenos-dias") {
    return `# Buenos días · ${fecha}

Demo local, sin datos reales de calendario ni correo.

## Agenda
- 10:00 Reunión ficticia con el equipo de Vibes.
- Tres agentes de ejemplo aparecen en verde.

## Correo
Nada sensible. En producción este bloque resume el correo del dueño y por eso el audio no es público.

## Para la tarde
Deep-dive de agentes y VPS, alrededor de las 3 PM.`;
  }
  if (show === "tarde") {
    return `# Reporte de las 3 PM · ${fecha}

## Agenda
El bloque de la tarde cabe en unos 5.5 minutos de voz, a 44.1 kHz y 128 kbps.

## Correo
- Un mensaje de ejemplo pide revisar el dominio de la radio.
- No hay adjuntos reales en esta demo.

## Noticias
Dos servicios de muestra siguen arriba. El deep-dive de la estación parte de aquí.`;
  }
  return `# Cierre del día · ${fecha}

## Qué quedó
- Un pendiente ficticio para mañana a las 8.
- La estación puede seguir en modo solo voz si el celular se bloquea.

## Mañana
Buenos días sale cerca de las 8 AM, hora de Cancún.`;
}

export function displayNameFor(email: string): string {
  if (email.toLowerCase() === "agenticosvibes@gmail.com") return "Roger García";
  const local = email.split("@")[0] ?? "Oyente";
  return local.charAt(0).toUpperCase() + local.slice(1);
}
