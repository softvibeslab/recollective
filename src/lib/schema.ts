export const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  zona_horaria TEXT NOT NULL DEFAULT 'America/Cancun',
  quiet_start TEXT NOT NULL DEFAULT '23:00',
  quiet_end TEXT NOT NULL DEFAULT '07:00',
  push_enabled INTEGER NOT NULL DEFAULT 0,
  selected_playlist_id TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,
  etiqueta TEXT,
  creado_en TEXT NOT NULL,
  ultimo_uso TEXT,
  revocado_en TEXT
);

CREATE TABLE IF NOT EXISTS youtube_connections (
  user_id TEXT PRIMARY KEY,
  refresh_token_cifrado TEXT,
  access_token_cifrado TEXT,
  cuenta TEXT,
  scopes TEXT NOT NULL,
  write_opt_in INTEGER NOT NULL DEFAULT 0,
  conectado_en TEXT NOT NULL,
  ultima_sincronizacion TEXT
);

CREATE TABLE IF NOT EXISTS episodes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  slot TEXT NOT NULL,
  titulo TEXT NOT NULL,
  resumen TEXT,
  publicado_en TEXT NOT NULL,
  audio_key TEXT,
  duracion_s REAL NOT NULL DEFAULT 0,
  capitulos TEXT,
  transcripcion TEXT,
  idempotency_key TEXT,
  estado TEXT NOT NULL DEFAULT 'publicado',
  origen TEXT NOT NULL DEFAULT 'programa',
  nombre_archivo TEXT,
  fecha_programa TEXT,
  show_slug TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS episodes_idem ON episodes(user_id, idempotency_key);

CREATE TABLE IF NOT EXISTS play_state (
  user_id TEXT NOT NULL,
  episode_id TEXT NOT NULL,
  posicion_s REAL NOT NULL DEFAULT 0,
  escuchado INTEGER NOT NULL DEFAULT 0,
  escuchado_en TEXT,
  actualizado_en TEXT,
  PRIMARY KEY (user_id, episode_id)
);

CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  proveedor TEXT NOT NULL,
  url_externa TEXT,
  titulo TEXT NOT NULL,
  elegida_para_estacion INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_tracks (
  id TEXT PRIMARY KEY,
  playlist_id TEXT NOT NULL,
  titulo TEXT,
  artista TEXT,
  video_id TEXT,
  duracion_s REAL,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stations (
  user_id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL DEFAULT 'cola',
  stream_url TEXT,
  stream_tipo TEXT,
  stream_titulo TEXT,
  stream_vigente_hasta TEXT,
  activa INTEGER NOT NULL DEFAULT 0,
  voice_only INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS guiones (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  guion_id TEXT NOT NULL,
  slot TEXT,
  timezone TEXT,
  starts_at TEXT,
  generated_by TEXT,
  on_end TEXT,
  schema_version INTEGER,
  json TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  vigente INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  nombre_archivo TEXT,
  tipo_mime TEXT,
  bytes_esperados INTEGER,
  sha256 TEXT,
  token_hash TEXT NOT NULL,
  ruta TEXT,
  creado_en TEXT NOT NULL,
  expira_en TEXT NOT NULL,
  completo INTEGER NOT NULL DEFAULT 0,
  usado_en TEXT,
  proposito TEXT
);

CREATE TABLE IF NOT EXISTS recognition_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  audio_key TEXT,
  duracion_s REAL,
  consentimiento_en TEXT,
  estado TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  caduca_en TEXT NOT NULL,
  contexto_json TEXT,
  tomado_por TEXT,
  tomado_en TEXT
);

CREATE TABLE IF NOT EXISTS recognition_results (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  proveedor TEXT,
  tipo TEXT,
  titulo TEXT,
  artista TEXT,
  isrc TEXT,
  confianza REAL,
  transcripcion TEXT,
  crudo_json TEXT
);

CREATE TABLE IF NOT EXISTS wait_facts (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  texto TEXT NOT NULL,
  fuente TEXT,
  orden INTEGER NOT NULL DEFAULT 0,
  mostrado INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS hermes_responses (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL UNIQUE,
  texto TEXT,
  upload_id TEXT,
  audio_key TEXT,
  duracion_s REAL,
  episode_id TEXT,
  publicado_en TEXT
);

CREATE TABLE IF NOT EXISTS next_steps (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  etiqueta TEXT NOT NULL,
  payload_json TEXT,
  principal INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'propuesto'
);

CREATE TABLE IF NOT EXISTS consents (
  user_id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  aceptado_en TEXT NOT NULL,
  texto_version TEXT NOT NULL,
  PRIMARY KEY (user_id, tipo, texto_version)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT,
  auth TEXT,
  creado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  titulo TEXT NOT NULL,
  cuerpo TEXT,
  referencia_id TEXT,
  href TEXT,
  leida INTEGER NOT NULL DEFAULT 0,
  push_sent INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_tracks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  video_id TEXT,
  titulo TEXT,
  artista TEXT,
  creado_en TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tts_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  monthly_credit_budget INTEGER NOT NULL,
  daily_char_cap INTEGER NOT NULL,
  live_segment_max_duration_s INTEGER NOT NULL,
  live_segment_min_interval_s INTEGER NOT NULL,
  live_segment_max_per_hour INTEGER NOT NULL,
  speed REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS tts_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  creado_en TEXT NOT NULL,
  fecha_cancun TEXT NOT NULL,
  proveedor TEXT NOT NULL,
  voz TEXT,
  caracteres INTEGER NOT NULL,
  duracion_s REAL,
  proposito TEXT,
  estado TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS allowed_emails (
  email TEXT PRIMARY KEY,
  admin INTEGER NOT NULL DEFAULT 0,
  nota TEXT NOT NULL DEFAULT '',
  creado_en TEXT NOT NULL,
  creado_por TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS access_audit (
  id TEXT PRIMARY KEY,
  accion TEXT NOT NULL,
  email TEXT NOT NULL,
  actor TEXT NOT NULL,
  detalle TEXT NOT NULL DEFAULT '',
  creado_en TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS access_audit_creado ON access_audit (creado_en);
`;
