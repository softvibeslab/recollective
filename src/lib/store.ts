import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  addAllowedEmail,
  dropSessions,
  emailIsAdmin as emailIsAdminRow,
  emailMayEnter as emailMayEnterRow,
  listAccess as listAccessRows,
  removeAllowedEmail,
  seedAccessList,
  updateAllowedEmail,
} from "./access";
import type { AppConfig } from "./config";
import { cancunParts, monthStartIso, type ShowSlug, type Slot } from "./format";
import { validateGuion, type Guion } from "./guion";
import { addMs, newId, newSecret, nowIso, sha256 } from "./ids";
import { probeMp3 } from "./probe";
import { audioSpecWarnings, showToSlot } from "./producer";
import { inQuietHours, shouldPush } from "./quiet";
import { mediaUrl } from "./sign";

export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

export type Scope = "publicar" | "lectura" | "escucha";

export type TtsPurpose = "live_segment" | "deep_dive" | "recognition_reply" | "preview";

export type TtsAdapter = {
  synthesize(input: {
    text: string;
    voice: "host" | "cohost";
    speed: number;
    outPath: string;
  }): Promise<{ durationS: number; provider: string; voiceId: string }>;
};

type Row = Record<string, unknown>;

function row(value: unknown): Row {
  return { ...(value as object) } as Row;
}

export function createStore(db: DatabaseSync, config: AppConfig) {
  const audioDir = path.join(config.dataDir, "audio");
  const uploadDir = path.join(config.dataDir, "uploads");
  const clipDir = path.join(config.dataDir, "clips");
  for (const dir of [config.dataDir, audioDir, uploadDir, clipDir]) mkdirSync(dir, { recursive: true });

  ensureTtsRow();
  seedAccessList(db, config);

  function ensureTtsRow() {
    const existing = db.prepare("SELECT id FROM tts_settings WHERE id = 1").get();
    if (existing) return;
    db.prepare(
      `INSERT INTO tts_settings (id, monthly_credit_budget, daily_char_cap, live_segment_max_duration_s, live_segment_min_interval_s, live_segment_max_per_hour, speed)
       VALUES (1, ?, ?, ?, ?, ?, ?)`,
    ).run(
      config.monthlyBudget,
      config.dailyCharCap,
      config.liveMaxDurationS,
      config.liveMinIntervalS,
      config.liveMaxPerHour,
      config.ttsSpeed,
    );
  }

  function userById(id: string) {
    const found = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    return found ? mapUser(row(found)) : null;
  }

  function upsertUser(email: string, nombre: string) {
    const normalized = email.trim().toLowerCase();
    const existing = db.prepare("SELECT * FROM users WHERE email = ?").get(normalized);
    if (existing) return mapUser(row(existing));
    const id = newId("usr");
    const creado = nowIso();
    db.prepare("INSERT INTO users (id, email, nombre, creado_en) VALUES (?, ?, ?, ?)").run(id, normalized, nombre, creado);
    db.prepare("INSERT INTO stations (user_id) VALUES (?)").run(id);
    return userById(id)!;
  }

  function createSession(userId: string) {
    const id = newId("ses");
    const expires = addMs(new Date(), 30 * 24 * 3600 * 1000);
    db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(id, userId, expires);
    return id;
  }

  function userBySession(sessionId: string) {
    const session = db.prepare("SELECT * FROM sessions WHERE id = ?").get(sessionId);
    if (!session) return null;
    const data = row(session);
    if (String(data.expires_at) < nowIso()) {
      db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
      return null;
    }
    const user = userById(String(data.user_id));
    if (!user) return null;
    if (!emailMayEnterRow(db, config, user.email)) {
      dropSessions(db, user.email);
      return null;
    }
    return user;
  }

  function deleteSession(sessionId: string) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
  }

  function updateQuiet(userId: string, start: string, end: string) {
    db.prepare("UPDATE users SET quiet_start = ?, quiet_end = ? WHERE id = ?").run(start, end, userId);
  }

  function setPushEnabled(userId: string, enabled: boolean) {
    db.prepare("UPDATE users SET push_enabled = ? WHERE id = ?").run(enabled ? 1 : 0, userId);
  }

  function createLink(userId: string, scopes: Scope[], etiqueta: string) {
    const clean = scopes.filter((s) => s === "publicar" || s === "lectura" || s === "escucha");
    if (!clean.length) throw new ToolError("Elige al menos un alcance.");
    const token = newSecret("rdo");
    const id = newId("lnk");
    db.prepare(
      "INSERT INTO agent_links (id, user_id, token_hash, scopes, etiqueta, creado_en) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, userId, sha256(token), JSON.stringify(clean), etiqueta || "AgenticOS", nowIso());
    return { id, token, scopes: clean, etiqueta: etiqueta || "AgenticOS" };
  }

  function listLinks(userId: string) {
    return db
      .prepare(
        "SELECT id, etiqueta, scopes, creado_en, ultimo_uso, revocado_en FROM agent_links WHERE user_id = ? ORDER BY creado_en DESC",
      )
      .all(userId)
      .map((item) => {
        const data = row(item);
        return {
          id: String(data.id),
          etiqueta: String(data.etiqueta ?? ""),
          scopes: JSON.parse(String(data.scopes)) as Scope[],
          creado_en: String(data.creado_en),
          ultimo_uso: data.ultimo_uso ? String(data.ultimo_uso) : null,
          revocado_en: data.revocado_en ? String(data.revocado_en) : null,
        };
      });
  }

  function revokeLink(userId: string, linkId: string) {
    const info = db.prepare("UPDATE agent_links SET revocado_en = ? WHERE id = ? AND user_id = ? AND revocado_en IS NULL").run(
      nowIso(),
      linkId,
      userId,
    );
    if (!info.changes) throw new ToolError("No encontré ese vínculo activo.");
  }

  function authToken(token: string) {
    if (!token) return null;
    const found = db.prepare("SELECT * FROM agent_links WHERE token_hash = ?").get(sha256(token));
    if (!found) return null;
    const link = row(found);
    if (link.revocado_en) return null;
    db.prepare("UPDATE agent_links SET ultimo_uso = ? WHERE id = ?").run(nowIso(), String(link.id));
    const user = userById(String(link.user_id));
    if (!user) return null;
    if (!emailMayEnterRow(db, config, user.email)) return null;
    return { user, scopes: JSON.parse(String(link.scopes)) as Scope[], linkId: String(link.id) };
  }

  function requestUpload(userId: string, input: { nombre_archivo?: string; tipo_mime?: string; bytes?: number; sha256?: string; proposito?: string }) {
    const bytes = Number(input.bytes ?? 0);
    if (bytes > config.maxUploadBytes) throw new ToolError("El archivo pasa el tamaño máximo.");
    const mime = input.tipo_mime || "audio/mpeg";
    if (!mime.includes("audio") && mime !== "application/octet-stream") {
      throw new ToolError("Solo acepto audio (audio/mpeg).");
    }
    const id = newId("upl");
    const token = newSecret("up");
    const ruta = path.join(uploadDir, `${id}.mp3`);
    const expira = addMs(new Date(), config.uploadTtlMin * 60 * 1000);
    db.prepare(
      `INSERT INTO uploads (id, user_id, nombre_archivo, tipo_mime, bytes_esperados, sha256, token_hash, ruta, creado_en, expira_en, proposito)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      userId,
      input.nombre_archivo ?? `${id}.mp3`,
      mime,
      bytes || null,
      input.sha256 ?? null,
      sha256(token),
      ruta,
      nowIso(),
      expira,
      input.proposito ?? "episodio",
    );
    const uploadUrl = `${config.publicUrl}/api/uploads/${id}?token=${encodeURIComponent(token)}`;
    return { upload_id: id, upload_url: uploadUrl, expira_en: expira, metodo: "PUT", token };
  }

  function completeUpload(uploadId: string, token: string, body: Buffer) {
    const found = db.prepare("SELECT * FROM uploads WHERE id = ?").get(uploadId);
    if (!found) return { ok: false as const, error: "Subida desconocida." };
    const upload = row(found);
    if (String(upload.token_hash) !== sha256(token)) return { ok: false as const, error: "Token de subida inválido." };
    if (String(upload.expira_en) < nowIso()) return { ok: false as const, error: "La URL de subida ya venció." };
    if (upload.completo) return { ok: false as const, error: "Esa subida ya se completó." };
    if (body.byteLength === 0) return { ok: false as const, error: "El archivo llegó vacío." };
    if (body.byteLength > config.maxUploadBytes) return { ok: false as const, error: "El archivo pasa el tamaño máximo." };
    if (upload.sha256 && sha256(body) !== String(upload.sha256)) return { ok: false as const, error: "El sha256 no coincide." };
    writeFileSync(String(upload.ruta), body);
    db.prepare("UPDATE uploads SET completo = 1, bytes_esperados = ? WHERE id = ?").run(body.byteLength, uploadId);
    return { ok: true as const, bytes: body.byteLength };
  }

  function takeUploadFile(userId: string, uploadId: string, dest: string) {
    const found = db.prepare("SELECT * FROM uploads WHERE id = ? AND user_id = ?").get(uploadId, userId);
    if (!found) throw new ToolError("No encontré esa subida.");
    const upload = row(found);
    if (!upload.completo) throw new ToolError("La subida todavía no termina.");
    if (upload.usado_en) throw new ToolError("Esa subida ya se usó.");
    mkdirSync(path.dirname(dest), { recursive: true });
    try {
      renameSync(String(upload.ruta), dest);
    } catch {
      copyFileSync(String(upload.ruta), dest);
      unlinkSync(String(upload.ruta));
    }
    db.prepare("UPDATE uploads SET usado_en = ?, ruta = ? WHERE id = ?").run(nowIso(), dest, uploadId);
    return dest;
  }

  function episodeByIdempotency(userId: string, idem: string) {
    if (!idem) return null;
    const existing = db.prepare("SELECT * FROM episodes WHERE user_id = ? AND idempotency_key = ?").get(userId, idem);
    if (!existing) return null;
    const episode = mapEpisode(row(existing), null);
    return { episode, ya_existia: true as const, advertencias: [] as string[], notificados: 0, url_en_app: episodeUrl(episode.id) };
  }

  function publishEpisode(userId: string, input: PublishEpisodeInput) {
    const slot = resolveSlot(input);
    const idem = input.idempotency_key || (input.fecha && input.show ? `${input.fecha}_${input.show}` : newId("idem"));
    const existing = db.prepare("SELECT * FROM episodes WHERE user_id = ? AND idempotency_key = ?").get(userId, idem);
    if (existing) {
      const episode = mapEpisode(row(existing), null);
      return { episode, ya_existia: true, advertencias: [] as string[], notificados: 0, url_en_app: episodeUrl(episode.id) };
    }
    if (!input.upload_id) throw new ToolError("Falta upload_id. Primero solicita una subida y manda el MP3.");
    const id = newId("ep");
    const dest = path.join(audioDir, "episodes", `${id}.mp3`);
    takeUploadFile(userId, input.upload_id, dest);
    const probe = probeMp3(dest);
    const advertencias = audioSpecWarnings(probe, input.show);
    const duracion = input.duracion_s || probe?.duration || 0;
    const guion = input.guion_md || input.transcripcion || "";
    const publicado = nowIso();
    db.prepare(
      `INSERT INTO episodes (id, user_id, slot, titulo, resumen, publicado_en, audio_key, duracion_s, capitulos, transcripcion, idempotency_key, estado, origen, nombre_archivo, fecha_programa, show_slug)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'publicado', ?, ?, ?, ?)`,
    ).run(
      id,
      userId,
      slot,
      input.titulo,
      input.resumen ?? "",
      publicado,
      path.relative(config.dataDir, dest),
      duracion,
      JSON.stringify(input.capitulos ?? []),
      guion,
      idem,
      input.origen ?? "programa",
      input.nombre_archivo ?? null,
      input.fecha ?? null,
      input.show ?? null,
    );
    const note = notify(userId, {
      tipo: input.origen === "reconocimiento" ? "respuesta_lista" : "episodio_nuevo",
      titulo: input.origen === "reconocimiento" ? "Tu respuesta ya está lista" : "Episodio nuevo",
      cuerpo: input.titulo,
      referencia_id: id,
      href: `/biblioteca/${id}`,
    });
    return {
      episode: getEpisode(userId, id)!,
      ya_existia: false,
      advertencias,
      notificados: note ? 1 : 0,
      url_en_app: episodeUrl(id),
    };
  }

  function listEpisodes(userId: string, slot?: string) {
    const rows = db
      .prepare(
        `SELECT e.*, p.posicion_s, p.escuchado, p.escuchado_en
         FROM episodes e
         LEFT JOIN play_state p ON p.episode_id = e.id AND p.user_id = e.user_id
         WHERE e.user_id = ? AND e.estado = 'publicado' ${slot ? "AND e.slot = ?" : ""}
         ORDER BY e.publicado_en DESC`,
      )
      .all(...(slot ? [userId, slot] : [userId]));
    return rows.map((item) => mapEpisode(row(item), row(item)));
  }

  function getEpisode(userId: string, id: string) {
    const found = db
      .prepare(
        `SELECT e.*, p.posicion_s, p.escuchado, p.escuchado_en
         FROM episodes e LEFT JOIN play_state p ON p.episode_id = e.id AND p.user_id = e.user_id
         WHERE e.id = ? AND e.user_id = ?`,
      )
      .get(id, userId);
    if (!found) return null;
    const episode = mapEpisode(row(found), row(found));
    if (episode.estado === "sistema") return episode;
    return episode;
  }

  function episodeFile(userId: string, id: string) {
    const episode = db.prepare("SELECT * FROM episodes WHERE id = ? AND user_id = ?").get(id, userId);
    if (!episode) return null;
    const key = String(row(episode).audio_key ?? "");
    if (!key) return null;
    const full = path.resolve(config.dataDir, key);
    if (!full.startsWith(path.resolve(config.dataDir))) return null;
    return full;
  }

  function setProgress(userId: string, episodeId: string, input: { posicion_s?: number; escuchado?: boolean }) {
    const episode = getEpisode(userId, episodeId);
    if (!episode || episode.estado !== "publicado") throw new ToolError("Episodio no encontrado.");
    const posicion = Math.max(0, Number(input.posicion_s ?? episode.posicion_s ?? 0));
    let escuchado = Boolean(input.escuchado) || Boolean(episode.escuchado);
    if (episode.duracion_s > 0 && posicion / episode.duracion_s >= 0.9) escuchado = true;
    const now = nowIso();
    db.prepare(
      `INSERT INTO play_state (user_id, episode_id, posicion_s, escuchado, escuchado_en, actualizado_en)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, episode_id) DO UPDATE SET
         posicion_s = excluded.posicion_s,
         escuchado = excluded.escuchado,
         escuchado_en = CASE WHEN excluded.escuchado = 1 THEN COALESCE(play_state.escuchado_en, excluded.escuchado_en) ELSE play_state.escuchado_en END,
         actualizado_en = excluded.actualizado_en`,
    ).run(userId, episodeId, posicion, escuchado ? 1 : 0, escuchado ? now : null, now);
    return getEpisode(userId, episodeId)!;
  }

  function publishPlaylist(userId: string, input: { proveedor?: string; url_externa?: string; titulo: string; tracks?: TrackInput[]; elegir?: boolean }) {
    const id = newId("pl");
    const elegir = Boolean(input.elegir);
    if (elegir) db.prepare("UPDATE playlists SET elegida_para_estacion = 0 WHERE user_id = ?").run(userId);
    db.prepare(
      "INSERT INTO playlists (id, user_id, proveedor, url_externa, titulo, elegida_para_estacion, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, userId, input.proveedor ?? "youtube", input.url_externa ?? null, input.titulo, elegir ? 1 : 0, nowIso());
    const tracks = input.tracks ?? [];
    tracks.forEach((track, index) => {
      db.prepare(
        "INSERT INTO playlist_tracks (id, playlist_id, titulo, artista, video_id, duracion_s, orden) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).run(newId("tr"), id, track.titulo ?? "", track.artista ?? "", track.video_id ?? "", track.duracion_s ?? 0, index);
    });
    if (elegir) db.prepare("UPDATE users SET selected_playlist_id = ? WHERE id = ?").run(id, userId);
    return { playlist_id: id, tracks_guardados: tracks.length };
  }

  function listPlaylists(userId: string) {
    const lists = db.prepare("SELECT * FROM playlists WHERE user_id = ? ORDER BY creado_en DESC").all(userId).map((item) => row(item));
    return lists.map((list) => ({
      id: String(list.id),
      proveedor: String(list.proveedor),
      url_externa: list.url_externa ? String(list.url_externa) : null,
      titulo: String(list.titulo),
      elegida_para_estacion: Boolean(list.elegida_para_estacion),
      tracks: tracksOf(String(list.id)),
    }));
  }

  function tracksOf(playlistId: string) {
    return db
      .prepare("SELECT titulo, artista, video_id, duracion_s, orden FROM playlist_tracks WHERE playlist_id = ? ORDER BY orden")
      .all(playlistId)
      .map((item) => {
        const data = row(item);
        return {
          titulo: String(data.titulo ?? ""),
          artista: String(data.artista ?? ""),
          video_id: String(data.video_id ?? ""),
          duracion_s: Number(data.duracion_s ?? 0),
        };
      });
  }

  function choosePlaylist(userId: string, playlistId: string) {
    const found = db.prepare("SELECT id FROM playlists WHERE id = ? AND user_id = ?").get(playlistId, userId);
    if (!found) throw new ToolError("No encontré esa playlist.");
    db.prepare("UPDATE playlists SET elegida_para_estacion = 0 WHERE user_id = ?").run(userId);
    db.prepare("UPDATE playlists SET elegida_para_estacion = 1 WHERE id = ?").run(playlistId);
    db.prepare("UPDATE users SET selected_playlist_id = ? WHERE id = ?").run(playlistId, userId);
  }

  function publishGuion(userId: string, guionInput: unknown, reemplaza = true) {
    const validated = validateGuion(guionInput);
    if (!validated.ok) return { guion_id: null as string | null, items_aceptados: 0, errores: validated.errores };
    const guion = bindUploads(userId, validated.guion);
    if (reemplaza) db.prepare("UPDATE guiones SET vigente = 0 WHERE user_id = ?").run(userId);
    const id = newId("gui");
    db.prepare(
      `INSERT INTO guiones (id, user_id, guion_id, slot, timezone, starts_at, generated_by, on_end, schema_version, json, creado_en, vigente)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(
      id,
      userId,
      guion.guion_id,
      guion.slot ?? null,
      guion.timezone ?? "America/Cancun",
      guion.starts_at ?? null,
      guion.generated_by ?? null,
      guion.on_end,
      1,
      JSON.stringify(guion),
      nowIso(),
    );
    return { guion_id: guion.guion_id, items_aceptados: guion.items.length, errores: [] as string[], id };
  }

  function bindUploads(userId: string, guion: Guion): Guion {
    const items = guion.items.map((item) => {
      if (item.source.kind !== "upload" || !item.source.upload_id) return item;
      const dest = path.join(audioDir, "guion", `${item.id}.mp3`);
      takeUploadFile(userId, item.source.upload_id, dest);
      return {
        ...item,
        source: { kind: "audio_url" as const, url: `/api/station/items/${encodeURIComponent(item.id)}/audio` },
      };
    });
    return { ...guion, items };
  }

  function currentGuion(userId: string): Guion | null {
    const found = db.prepare("SELECT json FROM guiones WHERE user_id = ? AND vigente = 1 ORDER BY creado_en DESC LIMIT 1").get(userId);
    if (!found) return null;
    return JSON.parse(String(row(found).json)) as Guion;
  }

  function guionItemFile(userId: string, itemId: string) {
    const guion = currentGuion(userId);
    const item = guion?.items.find((entry) => entry.id === itemId);
    if (!item) return null;
    const full = path.join(audioDir, "guion", `${itemId}.mp3`);
    try {
      statSync(full);
      return full;
    } catch {
      return null;
    }
  }

  function setItemEstado(userId: string, itemId: string, estado: string) {
    const guion = currentGuion(userId);
    if (!guion) return;
    const items = guion.items.map((item) => (item.id === itemId ? { ...item, estado } : item));
    const next = { ...guion, items };
    db.prepare("UPDATE guiones SET json = ? WHERE user_id = ? AND vigente = 1").run(JSON.stringify(next), userId);
  }

  function publishStream(userId: string, input: { stream_url: string; stream_tipo?: string; titulo?: string; vigente_hasta?: string }) {
    if (!/^https?:\/\//.test(input.stream_url)) throw new ToolError("stream_url tiene que ser http(s). YouTube no se mete en el stream.");
    db.prepare(
      `INSERT INTO stations (user_id, tipo, stream_url, stream_tipo, stream_titulo, stream_vigente_hasta, activa)
       VALUES (?, 'stream', ?, ?, ?, ?, 1)
       ON CONFLICT(user_id) DO UPDATE SET
         tipo = 'stream', stream_url = excluded.stream_url, stream_tipo = excluded.stream_tipo,
         stream_titulo = excluded.stream_titulo, stream_vigente_hasta = excluded.stream_vigente_hasta, activa = 1`,
    ).run(userId, input.stream_url, input.stream_tipo ?? "mp3", input.titulo ?? "Stream de voz", input.vigente_hasta ?? null);
    return { station_id: userId, estado: "stream_publicado" };
  }

  function getStation(userId: string) {
    const found = db.prepare("SELECT * FROM stations WHERE user_id = ?").get(userId);
    if (!found) return { tipo: "cola", activa: false, voice_only: false, stream_url: null as string | null, stream_tipo: null as string | null, stream_titulo: null as string | null };
    const data = row(found);
    return {
      tipo: String(data.tipo),
      activa: Boolean(data.activa),
      voice_only: Boolean(data.voice_only),
      stream_url: data.stream_url ? String(data.stream_url) : null,
      stream_tipo: data.stream_tipo ? String(data.stream_tipo) : null,
      stream_titulo: data.stream_titulo ? String(data.stream_titulo) : null,
      stream_vigente_hasta: data.stream_vigente_hasta ? String(data.stream_vigente_hasta) : null,
    };
  }

  function setStationPrefs(userId: string, input: { activa?: boolean; voice_only?: boolean; tipo?: string }) {
    const current = getStation(userId);
    db.prepare(
      `INSERT INTO stations (user_id, tipo, activa, voice_only) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET tipo = excluded.tipo, activa = excluded.activa, voice_only = excluded.voice_only`,
    ).run(
      userId,
      input.tipo ?? current.tipo,
      input.activa === undefined ? Number(current.activa) : input.activa ? 1 : 0,
      input.voice_only === undefined ? Number(current.voice_only) : input.voice_only ? 1 : 0,
    );
    return getStation(userId);
  }

  function estadoRadio(userId: string) {
    const slots = ["manana", "tarde", "noche", "escuchas"] as const;
    const ultimo: Record<string, unknown> = {};
    for (const slot of slots) {
      const ep = listEpisodes(userId, slot)[0];
      ultimo[slot] = ep
        ? { episode_id: ep.id, titulo: ep.titulo, publicado_en: ep.publicado_en, escuchado: ep.escuchado }
        : null;
    }
    const playlist = listPlaylists(userId).find((item) => item.elegida_para_estacion) ?? null;
    const yt = getYoutube(userId);
    return {
      vinculado: true,
      ultimo_episodio_por_slot: ultimo,
      playlist_vigente: playlist ? { id: playlist.id, titulo: playlist.titulo, proveedor: playlist.proveedor } : null,
      estacion_activa: getStation(userId),
      guion_vigente: currentGuion(userId)?.guion_id ?? null,
      version_esquema: 1,
      youtube_conectado: Boolean(yt),
      youtube_escritura: Boolean(yt?.write_opt_in),
    };
  }

  function verReproduccion(userId: string, desde?: string, limite = 50) {
    const all = listEpisodes(userId).filter((ep) => !desde || ep.publicado_en >= desde).slice(0, limite);
    return all.map((ep) => ({
      episode_id: ep.id,
      titulo: ep.titulo,
      slot: ep.slot,
      publicado_en: ep.publicado_en,
      posicion_s: ep.posicion_s,
      escuchado: ep.escuchado,
      duracion_s: ep.duracion_s,
    }));
  }

  function saveConsent(userId: string, version: string) {
    db.prepare(
      `INSERT INTO consents (user_id, tipo, aceptado_en, texto_version) VALUES (?, 'mic_reconocimiento', ?, ?)
       ON CONFLICT(user_id, tipo, texto_version) DO UPDATE SET aceptado_en = excluded.aceptado_en`,
    ).run(userId, nowIso(), version);
  }

  function hasConsent(userId: string, version: string) {
    return Boolean(db.prepare("SELECT 1 FROM consents WHERE user_id = ? AND tipo = 'mic_reconocimiento' AND texto_version = ?").get(userId, version));
  }

  function createRecognitionJob(userId: string, input: { bytes: Buffer; duracion_s?: number; contexto?: unknown; consentimiento_en?: string }) {
    const id = newId("job");
    const dest = path.join(clipDir, `${id}.webm`);
    writeFileSync(dest, input.bytes);
    const creado = nowIso();
    const caduca = addMs(new Date(), config.retentionClipHours * 3600 * 1000);
    db.prepare(
      `INSERT INTO recognition_jobs (id, user_id, audio_key, duracion_s, consentimiento_en, estado, creado_en, caduca_en, contexto_json)
       VALUES (?, ?, ?, ?, ?, 'capturado', ?, ?, ?)`,
    ).run(id, userId, path.relative(config.dataDir, dest), input.duracion_s ?? null, input.consentimiento_en ?? creado, creado, caduca, JSON.stringify(input.contexto ?? {}));
    return id;
  }

  function saveRecognition(jobId: string, result: RecognitionResultInput) {
    db.prepare("DELETE FROM recognition_results WHERE job_id = ?").run(jobId);
    db.prepare(
      `INSERT INTO recognition_results (id, job_id, proveedor, tipo, titulo, artista, isrc, confianza, transcripcion, crudo_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId("res"),
      jobId,
      result.proveedor,
      result.tipo,
      result.titulo ?? null,
      result.artista ?? null,
      result.isrc ?? null,
      result.confianza ?? null,
      result.transcripcion ?? null,
      JSON.stringify(result.crudo ?? {}),
    );
    db.prepare("UPDATE recognition_jobs SET estado = 'reconocido' WHERE id = ?").run(jobId);
  }

  function addFacts(jobId: string, hechos: { texto: string; fuente?: string }[]) {
    const current = db.prepare("SELECT COUNT(*) AS n FROM wait_facts WHERE job_id = ?").get(jobId);
    let orden = Number(row(current ?? { n: 0 }).n ?? 0);
    let aceptados = 0;
    for (const hecho of hechos) {
      if (!hecho.texto?.trim()) continue;
      orden += 1;
      db.prepare("INSERT INTO wait_facts (id, job_id, texto, fuente, orden) VALUES (?, ?, ?, ?, ?)").run(
        newId("fact"),
        jobId,
        hecho.texto.trim(),
        hecho.fuente ?? "radio",
        orden,
      );
      aceptados += 1;
    }
    return aceptados;
  }

  function enqueueHermes(userId: string, jobId: string) {
    const job = ownJob(userId, jobId);
    if (!job) throw new ToolError("Trabajo no encontrado.");
    db.prepare("UPDATE recognition_jobs SET estado = 'en_hermes' WHERE id = ?").run(jobId);
    return { job_id: jobId, estado: "en_hermes" };
  }

  function listJobs(userId: string, estado = "en_hermes", limite = 10) {
    const rows = db
      .prepare("SELECT * FROM recognition_jobs WHERE user_id = ? AND estado = ? ORDER BY creado_en ASC LIMIT ?")
      .all(userId, estado, limite);
    return rows.map((item) => jobPayload(row(item), true));
  }

  function takeJob(userId: string, jobId: string) {
    const job = ownJob(userId, jobId);
    if (!job) throw new ToolError("Trabajo no encontrado.");
    if (job.estado === "tomado") throw new ToolError("Ese trabajo ya está tomado.");
    if (job.estado !== "en_hermes" && job.estado !== "reconocido") throw new ToolError("El trabajo no está listo para tomarse.");
    db.prepare("UPDATE recognition_jobs SET estado = 'tomado', tomado_en = ?, tomado_por = 'radio-escucha' WHERE id = ?").run(nowIso(), jobId);
    return { job_id: jobId, estado: "tomado" };
  }

  function getJobBundle(userId: string, jobId: string) {
    const job = ownJob(userId, jobId);
    if (!job) return null;
    return jobPayload(job, false);
  }

  function publishResponse(userId: string, input: { job_id: string; texto?: string; upload_id?: string; duracion_s?: number; idempotency_key?: string }) {
    const job = ownJob(userId, input.job_id);
    if (!job) throw new ToolError("Trabajo no encontrado.");
    const existing = db.prepare("SELECT * FROM hermes_responses WHERE job_id = ?").get(input.job_id);
    let episodeId: string | null = existing ? String(row(existing).episode_id ?? "") || null : null;
    let audioKey: string | null = existing ? (row(existing).audio_key ? String(row(existing).audio_key) : null) : null;
    let duracion = input.duracion_s ?? 0;
    if (input.upload_id) {
      const id = episodeId || newId("ep");
      const dest = path.join(audioDir, "episodes", `${id}.mp3`);
      takeUploadFile(userId, input.upload_id, dest);
      const probe = probeMp3(dest);
      duracion = input.duracion_s || probe?.duration || duracion;
      audioKey = path.relative(config.dataDir, dest);
      const titulo = `Respuesta · ${jobResultTitle(input.job_id)}`;
      if (!episodeId) {
        db.prepare(
          `INSERT INTO episodes (id, user_id, slot, titulo, resumen, publicado_en, audio_key, duracion_s, capitulos, transcripcion, idempotency_key, estado, origen, fecha_programa)
           VALUES (?, ?, 'escuchas', ?, ?, ?, ?, ?, '[]', ?, ?, 'publicado', 'reconocimiento', ?)`,
        ).run(id, userId, titulo, input.texto ?? "", nowIso(), audioKey, duracion, input.texto ?? "", input.idempotency_key || `resp_${input.job_id}`, cancunParts().fecha);
        episodeId = id;
      } else {
        db.prepare("UPDATE episodes SET audio_key = ?, duracion_s = ?, transcripcion = COALESCE(?, transcripcion) WHERE id = ?").run(
          audioKey,
          duracion,
          input.texto ?? null,
          episodeId,
        );
      }
    } else if (!episodeId) {
      const id = newId("ep");
      db.prepare(
        `INSERT INTO episodes (id, user_id, slot, titulo, resumen, publicado_en, audio_key, duracion_s, capitulos, transcripcion, idempotency_key, estado, origen, fecha_programa)
         VALUES (?, ?, 'escuchas', ?, ?, ?, NULL, 0, '[]', ?, ?, 'publicado', 'reconocimiento', ?)`,
      ).run(
        id,
        userId,
        `Respuesta · ${jobResultTitle(input.job_id)}`,
        input.texto ?? "",
        nowIso(),
        input.texto ?? "",
        input.idempotency_key || `resp_${input.job_id}`,
        cancunParts().fecha,
      );
      episodeId = id;
    } else if (input.texto) {
      db.prepare("UPDATE episodes SET transcripcion = ?, resumen = ? WHERE id = ?").run(input.texto, input.texto, episodeId);
    }
    if (existing) {
      db.prepare("UPDATE hermes_responses SET texto = COALESCE(?, texto), upload_id = COALESCE(?, upload_id), audio_key = COALESCE(?, audio_key), duracion_s = ?, episode_id = ?, publicado_en = ? WHERE job_id = ?").run(
        input.texto ?? null,
        input.upload_id ?? null,
        audioKey,
        duracion,
        episodeId,
        nowIso(),
        input.job_id,
      );
    } else {
      db.prepare(
        "INSERT INTO hermes_responses (id, job_id, texto, upload_id, audio_key, duracion_s, episode_id, publicado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(newId("hr"), input.job_id, input.texto ?? "", input.upload_id ?? null, audioKey, duracion, episodeId, nowIso());
    }
    db.prepare("UPDATE recognition_jobs SET estado = 'respondido' WHERE id = ?").run(input.job_id);
    notify(userId, {
      tipo: "respuesta_lista",
      titulo: "Hermes ya te respondió",
      cuerpo: input.texto?.slice(0, 140) || "Tu audio está listo",
      referencia_id: input.job_id,
      href: `/que-suena?job=${input.job_id}`,
    });
    return { episode_id: episodeId, url_en_app: episodeId ? episodeUrl(episodeId) : null, job_id: input.job_id };
  }

  function setNextSteps(userId: string, jobId: string, pasos: { tipo: string; etiqueta: string; payload?: unknown; principal?: boolean }[]) {
    ownJob(userId, jobId);
    db.prepare("DELETE FROM next_steps WHERE job_id = ? AND estado = 'propuesto'").run(jobId);
    const ids: string[] = [];
    for (const paso of pasos) {
      const id = newId("step");
      db.prepare(
        "INSERT INTO next_steps (id, job_id, tipo, etiqueta, payload_json, principal, estado) VALUES (?, ?, ?, ?, ?, ?, 'propuesto')",
      ).run(id, jobId, paso.tipo, paso.etiqueta, JSON.stringify(paso.payload ?? {}), paso.principal ? 1 : 0);
      ids.push(id);
    }
    return ids;
  }

  function markStep(stepId: string, estado: string) {
    db.prepare("UPDATE next_steps SET estado = ? WHERE id = ?").run(estado, stepId);
  }

  function acceptStep(userId: string, jobId: string, stepId: string, deps: { tts?: TtsAdapter; youtubeWrite?: (videoId: string) => Promise<string> }) {
    const job = ownJob(userId, jobId);
    if (!job) throw new ToolError("Trabajo no encontrado.");
    const found = db.prepare("SELECT * FROM next_steps WHERE id = ? AND job_id = ?").get(stepId, jobId);
    if (!found) throw new ToolError("No encontré ese paso.");
    const step = row(found);
    const tipo = String(step.tipo);
    const payload = JSON.parse(String(step.payload_json || "{}")) as Record<string, unknown>;
    if (tipo === "save_in_app") {
      saveTrack(userId, { video_id: String(payload.video_id ?? ""), titulo: String(payload.titulo ?? ""), artista: String(payload.artista ?? "") });
      markStep(stepId, "hecho");
      return { estado: "hecho", guardado: true };
    }
    if (tipo === "open_youtube") {
      markStep(stepId, "aceptado");
      const videoId = String(payload.video_id ?? "");
      return { estado: "aceptado", url: videoId ? `https://www.youtube.com/watch?v=${videoId}` : null };
    }
    if (tipo === "clickup_task") {
      markStep(stepId, "aceptado");
      return {
        estado: "aceptado",
        copiar: true,
        texto: String(payload.texto ?? step.etiqueta),
        nota: "La webapp no guarda credenciales de ClickUp. Copia el texto o déjalo para el perfil radio-escucha.",
      };
    }
    if (tipo === "followup") {
      markStep(stepId, "aceptado");
      return { estado: "aceptado", href: `/que-suena?followup=${jobId}` };
    }
    if (tipo === "save_youtube_playlist") {
      const yt = getYoutube(userId);
      if (!yt?.write_opt_in) {
        return { estado: "propuesto", necesita_permiso: true, href: "/perfil" };
      }
      if (!deps.youtubeWrite) throw new ToolError("Falta el adaptador de YouTube.");
      return deps.youtubeWrite(String(payload.video_id ?? "")).then((playlistId) => {
        markStep(stepId, "hecho");
        return { estado: "hecho", playlist_id: playlistId };
      });
    }
    if (tipo === "deep_dive") {
      if (!deps.tts) throw new ToolError("No hay adaptador de voz para el deep-dive.");
      const text = String(payload.guion ?? `Un deep-dive corto sobre ${payload.titulo ?? "esto"}.`);
      return consumeTts(userId, { text, voice: "host", purpose: "deep_dive" }, deps.tts).then((tts) => {
        if (!tts.ok) return { estado: "propuesto", error: tts.message };
        const upload = requestUpload(userId, { nombre_archivo: "deep-dive.mp3", tipo_mime: "audio/mpeg", proposito: "deep_dive" });
        const body = readFileSync(tts.ruta);
        const done = completeUpload(upload.upload_id, upload.token, body);
        if (!done.ok) return { estado: "propuesto", error: done.error };
        const published = publishEpisode(userId, {
          titulo: String(payload.titulo ? `Deep-dive · ${payload.titulo}` : step.etiqueta),
          resumen: text.slice(0, 240),
          upload_id: upload.upload_id,
          guion_md: text,
          slot: "escuchas",
          origen: "reconocimiento",
          idempotency_key: `deep_${jobId}_${stepId}`,
          duracion_s: tts.duracion_s,
        });
        markStep(stepId, "hecho");
        return { estado: "hecho", episode_id: published.episode.id, url_en_app: published.url_en_app };
      });
    }
    markStep(stepId, "aceptado");
    return { estado: "aceptado" };
  }

  function notify(userId: string, input: { tipo: string; titulo: string; cuerpo?: string; referencia_id?: string; href?: string }) {
    const id = newId("ntf");
    db.prepare(
      "INSERT INTO notifications (id, user_id, tipo, titulo, cuerpo, referencia_id, href, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, userId, input.tipo, input.titulo, input.cuerpo ?? "", input.referencia_id ?? null, input.href ?? "/", nowIso());
    const user = userById(userId);
    const quiet = user ? inQuietHours(new Date(), user.quiet_start, user.quiet_end) : false;
    return { id, push: Boolean(user?.push_enabled) && shouldPush(input.tipo, quiet), quiet };
  }

  function listNotifications(userId: string) {
    return db
      .prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY creado_en DESC LIMIT 40")
      .all(userId)
      .map((item) => {
        const data = row(item);
        return {
          id: String(data.id),
          tipo: String(data.tipo),
          titulo: String(data.titulo),
          cuerpo: String(data.cuerpo ?? ""),
          href: String(data.href ?? "/"),
          leida: Boolean(data.leida),
          creado_en: String(data.creado_en),
        };
      });
  }

  function unreadCount(userId: string) {
    const found = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND leida = 0").get(userId);
    return Number(row(found ?? { n: 0 }).n ?? 0);
  }

  function markNotifications(userId: string, id?: string) {
    if (id) db.prepare("UPDATE notifications SET leida = 1 WHERE user_id = ? AND id = ?").run(userId, id);
    else db.prepare("UPDATE notifications SET leida = 1 WHERE user_id = ?").run(userId);
  }

  function savePush(userId: string, sub: { endpoint: string; p256dh?: string; auth?: string }) {
    db.prepare("DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?").run(userId, sub.endpoint);
    db.prepare("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, creado_en) VALUES (?, ?, ?, ?, ?, ?)").run(
      newId("push"),
      userId,
      sub.endpoint,
      sub.p256dh ?? "",
      sub.auth ?? "",
      nowIso(),
    );
    setPushEnabled(userId, true);
  }

  function pendingPushes(userId: string) {
    const user = userById(userId);
    if (!user?.push_enabled) return [];
    const quiet = inQuietHours(new Date(), user.quiet_start, user.quiet_end);
    return db
      .prepare("SELECT * FROM notifications WHERE user_id = ? AND push_sent = 0 ORDER BY creado_en ASC")
      .all(userId)
      .map((item) => row(item))
      .filter((item) => shouldPush(String(item.tipo), quiet))
      .map((item) => ({
        id: String(item.id),
        titulo: String(item.titulo),
        cuerpo: String(item.cuerpo ?? ""),
        href: String(item.href ?? "/"),
      }));
  }

  function markPushSent(ids: string[]) {
    for (const id of ids) db.prepare("UPDATE notifications SET push_sent = 1 WHERE id = ?").run(id);
    db.prepare("UPDATE notifications SET push_sent = 1 WHERE push_sent = 0 AND creado_en < ?").run(addMs(new Date(), -7 * 24 * 3600 * 1000));
  }

  function listPush(userId: string) {
    return db
      .prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?")
      .all(userId)
      .map((item) => {
        const data = row(item);
        return { endpoint: String(data.endpoint), keys: { p256dh: String(data.p256dh), auth: String(data.auth) } };
      });
  }

  function saveTrack(userId: string, track: { video_id?: string; titulo?: string; artista?: string }) {
    const id = newId("sv");
    db.prepare("INSERT INTO saved_tracks (id, user_id, video_id, titulo, artista, creado_en) VALUES (?, ?, ?, ?, ?, ?)").run(
      id,
      userId,
      track.video_id ?? "",
      track.titulo ?? "",
      track.artista ?? "",
      nowIso(),
    );
    return id;
  }

  function listSaved(userId: string) {
    return db
      .prepare("SELECT id, video_id, titulo, artista, creado_en FROM saved_tracks WHERE user_id = ? ORDER BY creado_en DESC")
      .all(userId)
      .map((item) => row(item));
  }

  function saveYoutube(userId: string, input: { refresh_cifrado?: string | null; access_cifrado?: string | null; cuenta?: string; scopes: string[]; write_opt_in: boolean }) {
    db.prepare(
      `INSERT INTO youtube_connections (user_id, refresh_token_cifrado, access_token_cifrado, cuenta, scopes, write_opt_in, conectado_en, ultima_sincronizacion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         refresh_token_cifrado = COALESCE(excluded.refresh_token_cifrado, youtube_connections.refresh_token_cifrado),
         access_token_cifrado = excluded.access_token_cifrado,
         cuenta = excluded.cuenta,
         scopes = excluded.scopes,
         write_opt_in = excluded.write_opt_in,
         ultima_sincronizacion = excluded.ultima_sincronizacion`,
    ).run(
      userId,
      input.refresh_cifrado ?? null,
      input.access_cifrado ?? null,
      input.cuenta ?? "",
      JSON.stringify(input.scopes),
      input.write_opt_in ? 1 : 0,
      nowIso(),
      nowIso(),
    );
  }

  function getYoutube(userId: string) {
    const found = db.prepare("SELECT * FROM youtube_connections WHERE user_id = ?").get(userId);
    if (!found) return null;
    const data = row(found);
    return {
      cuenta: String(data.cuenta ?? ""),
      scopes: JSON.parse(String(data.scopes || "[]")) as string[],
      write_opt_in: Boolean(data.write_opt_in),
      refresh_token_cifrado: data.refresh_token_cifrado ? String(data.refresh_token_cifrado) : null,
      conectado_en: String(data.conectado_en),
      ultima_sincronizacion: data.ultima_sincronizacion ? String(data.ultima_sincronizacion) : null,
    };
  }

  function clearYoutube(userId: string) {
    db.prepare("DELETE FROM youtube_connections WHERE user_id = ?").run(userId);
  }

  function getTtsSettings() {
    const found = db.prepare("SELECT * FROM tts_settings WHERE id = 1").get();
    const data = row(found);
    return {
      monthly_credit_budget: Number(data.monthly_credit_budget),
      daily_char_cap: Number(data.daily_char_cap),
      live_segment_max_duration_s: Number(data.live_segment_max_duration_s),
      live_segment_min_interval_s: Number(data.live_segment_min_interval_s),
      live_segment_max_per_hour: Number(data.live_segment_max_per_hour),
      speed: Number(data.speed),
    };
  }

  function updateTtsSettings(patch: Partial<ReturnType<typeof getTtsSettings>>) {
    const current = getTtsSettings();
    const next = { ...current, ...patch };
    if (next.speed < 0.8 || next.speed > 2) throw new ToolError("La velocidad tiene que estar entre 0.8 y 2.");
    for (const key of ["monthly_credit_budget", "daily_char_cap", "live_segment_max_duration_s", "live_segment_min_interval_s", "live_segment_max_per_hour"] as const) {
      if (next[key] < 0) throw new ToolError("Los topes no pueden ser negativos.");
    }
    db.prepare(
      `UPDATE tts_settings SET monthly_credit_budget = ?, daily_char_cap = ?, live_segment_max_duration_s = ?, live_segment_min_interval_s = ?, live_segment_max_per_hour = ?, speed = ? WHERE id = 1`,
    ).run(next.monthly_credit_budget, next.daily_char_cap, next.live_segment_max_duration_s, next.live_segment_min_interval_s, next.live_segment_max_per_hour, next.speed);
    return getTtsSettings();
  }

  function ttsSummary() {
    const settings = getTtsSettings();
    const hoy = sumChars("fecha_cancun = ?", cancunParts().fecha);
    const mes = sumChars("creado_en >= ?", monthStartIso());
    const recientes = db
      .prepare("SELECT creado_en, proveedor, voz, caracteres, duracion_s, proposito, estado FROM tts_usage ORDER BY creado_en DESC LIMIT 20")
      .all()
      .map((item) => row(item));
    return {
      settings,
      voces: {
        host: config.voiceHost,
        cohost: config.voiceCohost,
        model: config.ttsModel,
        speed: settings.speed,
        edge_host: config.edgeHost,
        edge_cohost: config.edgeCohost,
        proveedor: config.ttsProvider,
      },
      hoy,
      mes,
      restantes_hoy: Math.max(0, settings.daily_char_cap - hoy),
      restantes_mes: Math.max(0, settings.monthly_credit_budget - mes),
      recientes,
    };
  }

  function sumChars(where: string, arg: string) {
    const found = db.prepare(`SELECT COALESCE(SUM(caracteres), 0) AS n FROM tts_usage WHERE estado = 'ok' AND ${where}`).get(arg);
    return Number(row(found ?? { n: 0 }).n ?? 0);
  }

  async function consumeTts(
    userId: string,
    input: { text: string; voice: "host" | "cohost"; purpose: TtsPurpose },
    adapter: TtsAdapter,
  ) {
    const settings = getTtsSettings();
    const caracteres = Array.from(input.text).length;
    const estimate = caracteres / (14 * settings.speed);
    const reject = (reason: string, message: string) => {
      recordUsage(userId, { caracteres, proposito: input.purpose, estado: reason, proveedor: "ninguno", voz: input.voice, duracion_s: 0 });
      return { ok: false as const, reason, message };
    };
    if (!caracteres) return reject("vacio", "El texto está vacío.");
    if (input.purpose === "live_segment" && estimate > settings.live_segment_max_duration_s) {
      return reject("rechazado_duracion", `Ese segmento duraría ~${Math.round(estimate)} s y el tope es ${settings.live_segment_max_duration_s} s.`);
    }
    if (input.purpose === "deep_dive" && caracteres > config.deepDiveMaxChars) {
      return reject("rechazado_duracion", `El deep-dive pasa de ${config.deepDiveMaxChars} caracteres.`);
    }
    if (input.purpose === "recognition_reply" && caracteres > config.replyMaxChars) {
      return reject("rechazado_duracion", `La respuesta pasa de ${config.replyMaxChars} caracteres.`);
    }
    const hoy = sumChars("fecha_cancun = ?", cancunParts().fecha);
    if (hoy + caracteres > settings.daily_char_cap) {
      return reject("rechazado_dia", "Se alcanzó el tope de caracteres de voz de hoy.");
    }
    const mes = sumChars("creado_en >= ?", monthStartIso());
    if (mes + caracteres > settings.monthly_credit_budget) {
      return reject("rechazado_mes", "Se alcanzó el presupuesto mensual de voz.");
    }
    if (input.purpose === "live_segment") {
      const last = db
        .prepare("SELECT creado_en FROM tts_usage WHERE estado = 'ok' AND proposito = 'live_segment' ORDER BY creado_en DESC LIMIT 1")
        .get();
      if (last) {
        const delta = (Date.now() - new Date(String(row(last).creado_en)).getTime()) / 1000;
        if (delta < settings.live_segment_min_interval_s) {
          return reject("rechazado_frecuencia", `Espera ${Math.ceil(settings.live_segment_min_interval_s - delta)} s antes de otro segmento en vivo.`);
        }
      }
      const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
      const count = db
        .prepare("SELECT COUNT(*) AS n FROM tts_usage WHERE estado = 'ok' AND proposito = 'live_segment' AND creado_en >= ?")
        .get(hourAgo);
      if (Number(row(count ?? { n: 0 }).n) >= settings.live_segment_max_per_hour) {
        return reject("rechazado_frecuencia", "Ya se generó el máximo de segmentos en vivo de esta hora.");
      }
    }
    const id = newId("tts");
    const outPath = path.join(audioDir, "tts", `${id}.mp3`);
    mkdirSync(path.dirname(outPath), { recursive: true });
    try {
      const made = await adapter.synthesize({ text: input.text, voice: input.voice, speed: settings.speed, outPath });
      recordUsage(userId, {
        caracteres,
        proposito: input.purpose,
        estado: "ok",
        proveedor: made.provider,
        voz: made.voiceId,
        duracion_s: made.durationS,
      });
      return { ok: true as const, usageId: id, ruta: outPath, duracion_s: made.durationS, caracteres, proveedor: made.provider, voz: made.voiceId };
    } catch (error) {
      recordUsage(userId, { caracteres: 0, proposito: input.purpose, estado: "fallido", proveedor: config.ttsProvider, voz: input.voice, duracion_s: 0 });
      return { ok: false as const, reason: "fallido", message: error instanceof Error ? error.message : "No se pudo generar la voz." };
    }
  }

  function recordUsage(userId: string, input: { caracteres: number; proposito: string; estado: string; proveedor: string; voz: string; duracion_s: number }) {
    db.prepare(
      "INSERT INTO tts_usage (id, user_id, creado_en, fecha_cancun, proveedor, voz, caracteres, duracion_s, proposito, estado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(newId("use"), userId, nowIso(), cancunParts().fecha, input.proveedor, input.voz, input.caracteres, input.duracion_s, input.proposito, input.estado);
  }

  function cleanupExpired() {
    const clips = db.prepare("SELECT id, audio_key FROM recognition_jobs WHERE caduca_en < ?").all(nowIso());
    for (const item of clips) {
      const data = row(item);
      if (data.audio_key) {
        try {
          rmSync(path.resolve(config.dataDir, String(data.audio_key)), { force: true });
        } catch {
          /* ya no está */
        }
      }
      db.prepare("UPDATE recognition_jobs SET audio_key = NULL WHERE id = ?").run(String(data.id));
    }
    if (config.retentionEpisodeDays > 0) {
      const cutoff = addMs(new Date(), -config.retentionEpisodeDays * 24 * 3600 * 1000);
      const old = db.prepare("SELECT id, audio_key FROM episodes WHERE publicado_en < ? AND estado = 'publicado'").all(cutoff);
      for (const item of old) {
        const data = row(item);
        if (data.audio_key) {
          try {
            rmSync(path.resolve(config.dataDir, String(data.audio_key)), { force: true });
          } catch {
            /* ya no está */
          }
        }
        db.prepare("UPDATE episodes SET estado = 'expirado', audio_key = NULL, transcripcion = '' WHERE id = ?").run(String(data.id));
      }
    }
  }

  function clipSignedUrl(userId: string, jobId: string) {
    const job = ownJob(userId, jobId);
    if (!job?.audio_key) return null;
    return mediaUrl(config, `clip:${jobId}`, 300);
  }

  function ownJob(userId: string, jobId: string) {
    const found = db.prepare("SELECT * FROM recognition_jobs WHERE id = ? AND user_id = ?").get(jobId, userId);
    return found ? row(found) : null;
  }

  function jobResultTitle(jobId: string) {
    const found = db.prepare("SELECT titulo, artista, tipo FROM recognition_results WHERE job_id = ?").get(jobId);
    if (!found) return "escucha";
    const data = row(found);
    if (data.titulo) return `${data.titulo}${data.artista ? ` · ${data.artista}` : ""}`;
    return String(data.tipo ?? "escucha");
  }

  function jobPayload(job: Row, withClipUrl: boolean) {
    const jobId = String(job.id);
    const result = db.prepare("SELECT * FROM recognition_results WHERE job_id = ?").get(jobId);
    const facts = db.prepare("SELECT texto, fuente, orden FROM wait_facts WHERE job_id = ? ORDER BY orden").all(jobId).map((item) => row(item));
    const response = db.prepare("SELECT * FROM hermes_responses WHERE job_id = ?").get(jobId);
    const steps = db.prepare("SELECT * FROM next_steps WHERE job_id = ? ORDER BY principal DESC").all(jobId).map((item) => {
      const data = row(item);
      return {
        id: String(data.id),
        tipo: String(data.tipo),
        etiqueta: String(data.etiqueta),
        payload: JSON.parse(String(data.payload_json || "{}")),
        principal: Boolean(data.principal),
        estado: String(data.estado),
      };
    });
    return {
      id: String(job.id),
      estado: String(job.estado),
      creado_en: String(job.creado_en),
      caduca_en: String(job.caduca_en),
      duracion_s: job.duracion_s === null || job.duracion_s === undefined ? null : Number(job.duracion_s),
      contexto: JSON.parse(String(job.contexto_json || "{}")),
      clip_url: withClipUrl && job.audio_key ? mediaUrl(config, `clip:${job.id}`, 300) : null,
      resultado: result
        ? {
            proveedor: String(row(result).proveedor ?? ""),
            tipo: String(row(result).tipo ?? ""),
            titulo: row(result).titulo ? String(row(result).titulo) : null,
            artista: row(result).artista ? String(row(result).artista) : null,
            isrc: row(result).isrc ? String(row(result).isrc) : null,
            confianza: row(result).confianza === null || row(result).confianza === undefined ? null : Number(row(result).confianza),
            transcripcion: row(result).transcripcion ? String(row(result).transcripcion) : null,
          }
        : null,
      hechos: facts.map((fact) => ({ texto: String(fact.texto), fuente: String(fact.fuente ?? "") })),
      respuesta: response
        ? {
            texto: String(row(response).texto ?? ""),
            duracion_s: Number(row(response).duracion_s ?? 0),
            episode_id: row(response).episode_id ? String(row(response).episode_id) : null,
            tiene_audio: Boolean(row(response).audio_key),
          }
        : null,
      pasos: steps,
    };
  }

  function resolveClipFile(jobId: string) {
    const found = db.prepare("SELECT audio_key, caduca_en FROM recognition_jobs WHERE id = ?").get(jobId);
    if (!found) return null;
    const data = row(found);
    if (!data.audio_key || String(data.caduca_en) < nowIso()) return null;
    return path.resolve(config.dataDir, String(data.audio_key));
  }

  function episodeUrl(id: string) {
    return `${config.publicUrl}/biblioteca/${id}`;
  }

  function insertDirectEpisode(input: DirectEpisode) {
    db.prepare(
      `INSERT INTO episodes (id, user_id, slot, titulo, resumen, publicado_en, audio_key, duracion_s, capitulos, transcripcion, idempotency_key, estado, origen, nombre_archivo, fecha_programa, show_slug)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.id,
      input.user_id,
      input.slot,
      input.titulo,
      input.resumen,
      input.publicado_en,
      input.audio_key,
      input.duracion_s,
      JSON.stringify(input.capitulos ?? []),
      input.transcripcion,
      input.idempotency_key,
      input.estado,
      input.origen,
      input.nombre_archivo,
      input.fecha_programa,
      input.show_slug,
    );
  }

  return {
    db,
    config,
    audioDir,
    upsertUser,
    createSession,
    userBySession,
    deleteSession,
    updateQuiet,
    setPushEnabled,
    createLink,
    listLinks,
    revokeLink,
    authToken,
    requestUpload,
    completeUpload,
    publishEpisode,
    episodeByIdempotency,
    listEpisodes,
    getEpisode,
    episodeFile,
    setProgress,
    publishPlaylist,
    listPlaylists,
    choosePlaylist,
    publishGuion,
    currentGuion,
    guionItemFile,
    setItemEstado,
    publishStream,
    getStation,
    setStationPrefs,
    estadoRadio,
    verReproduccion,
    saveConsent,
    hasConsent,
    createRecognitionJob,
    saveRecognition,
    addFacts,
    enqueueHermes,
    listJobs,
    takeJob,
    getJobBundle,
    publishResponse,
    setNextSteps,
    acceptStep,
    notify,
    listNotifications,
    unreadCount,
    markNotifications,
    savePush,
    listPush,
    pendingPushes,
    markPushSent,
    saveTrack,
    listSaved,
    saveYoutube,
    getYoutube,
    clearYoutube,
    getTtsSettings,
    updateTtsSettings,
    ttsSummary,
    consumeTts,
    cleanupExpired,
    clipSignedUrl,
    resolveClipFile,
    insertDirectEpisode,
    userById,
    emailMayEnter: (email: string) => emailMayEnterRow(db, config, email),
    emailIsAdmin: (email: string) => emailIsAdminRow(db, config, email),
    listAccess: (actor: string) => listAccessRows(db, config, actor),
    addAccess: (actor: string, input: { email: string; admin?: boolean; nota?: string }) => addAllowedEmail(db, config, actor, input),
    updateAccess: (actor: string, input: { email: string; admin?: boolean; nota?: string }) => updateAllowedEmail(db, config, actor, input),
    removeAccess: (actor: string, email: string) => removeAllowedEmail(db, config, actor, email),
  };
}

export type Store = ReturnType<typeof createStore>;

type TrackInput = { titulo?: string; artista?: string; video_id?: string; duracion_s?: number };

export type PublishEpisodeInput = {
  idempotency_key?: string;
  slot?: Slot;
  show?: ShowSlug;
  fecha?: string;
  titulo: string;
  resumen?: string;
  upload_id?: string;
  duracion_s?: number;
  capitulos?: { titulo: string; inicio_s: number }[];
  transcripcion?: string;
  guion_md?: string;
  nombre_archivo?: string;
  origen?: string;
};

type RecognitionResultInput = {
  proveedor: string;
  tipo: "song" | "speech" | "unknown";
  titulo?: string | null;
  artista?: string | null;
  isrc?: string | null;
  confianza?: number | null;
  transcripcion?: string | null;
  crudo?: unknown;
};

type DirectEpisode = {
  id: string;
  user_id: string;
  slot: string;
  titulo: string;
  resumen: string;
  publicado_en: string;
  audio_key: string | null;
  duracion_s: number;
  capitulos?: unknown[];
  transcripcion: string;
  idempotency_key: string;
  estado: string;
  origen: string;
  nombre_archivo: string | null;
  fecha_programa: string | null;
  show_slug: string | null;
};

function resolveSlot(input: PublishEpisodeInput): Slot {
  if (input.show) return showToSlot(input.show);
  if (input.slot === "manana" || input.slot === "tarde" || input.slot === "noche" || input.slot === "escuchas") return input.slot;
  throw new ToolError("Indica slot (manana, tarde, noche, escuchas) o show (buenos-dias, tarde, cierre).");
}

function mapUser(data: Row) {
  return {
    id: String(data.id),
    email: String(data.email),
    nombre: String(data.nombre),
    creado_en: String(data.creado_en),
    zona_horaria: String(data.zona_horaria),
    quiet_start: String(data.quiet_start),
    quiet_end: String(data.quiet_end),
    push_enabled: Boolean(data.push_enabled),
    selected_playlist_id: data.selected_playlist_id ? String(data.selected_playlist_id) : null,
  };
}

function mapEpisode(data: Row, play: Row | null) {
  let capitulos: { titulo: string; inicio_s: number }[] = [];
  try {
    capitulos = JSON.parse(String(data.capitulos || "[]"));
  } catch {
    capitulos = [];
  }
  return {
    id: String(data.id),
    slot: String(data.slot) as Slot,
    titulo: String(data.titulo),
    resumen: String(data.resumen ?? ""),
    publicado_en: String(data.publicado_en),
    duracion_s: Number(data.duracion_s ?? 0),
    capitulos,
    transcripcion: String(data.transcripcion ?? ""),
    estado: String(data.estado),
    origen: String(data.origen),
    nombre_archivo: data.nombre_archivo ? String(data.nombre_archivo) : null,
    fecha_programa: data.fecha_programa ? String(data.fecha_programa) : null,
    show_slug: data.show_slug ? String(data.show_slug) : null,
    posicion_s: Number(play?.posicion_s ?? data.posicion_s ?? 0),
    escuchado: Boolean(play?.escuchado ?? data.escuchado),
    tiene_audio: Boolean(data.audio_key),
  };
}

export type PublicUser = ReturnType<typeof mapUser>;
export type PublicEpisode = ReturnType<typeof mapEpisode>;
