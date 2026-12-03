export const DEV_SECRET = "dev-only-change-me";

/** IDs públicos de voces de ElevenLabs. No son secretos. */
export const DEFAULT_VOICE_HOST = "sSlm9eNqjTlGiLUgO8tJ";
export const DEFAULT_VOICE_COHOST = "FXGrCtY3PEyfqczBAlqm";

export type AppConfig = {
  authMode: "mock" | "google";
  allowedEmails: string[];
  adminEmails: string[];
  appSecret: string;
  publicUrl: string;
  dataDir: string;
  youtubeMode: "mock" | "google";
  recognitionProvider: "mock" | "acrcloud" | "audd";
  sttProvider: "mock" | "whisper" | "scribe";
  ttsProvider: "mock" | "elevenlabs" | "edge";
  mockHermes: boolean;
  mockHermesDelayMs: number;
  seedDemo: boolean;
  voiceHost: string;
  voiceCohost: string;
  ttsModel: string;
  ttsSpeed: number;
  edgeHost: string;
  edgeCohost: string;
  monthlyBudget: number;
  dailyCharCap: number;
  liveMaxDurationS: number;
  liveMinIntervalS: number;
  liveMaxPerHour: number;
  deepDiveMaxChars: number;
  replyMaxChars: number;
  retentionEpisodeDays: number;
  retentionClipHours: number;
  vapidPublic: string;
  vapidPrivate: string;
  vapidSubject: string;
  googleClientId: string;
  googleClientSecret: string;
  acrHost: string;
  acrAccessKey: string;
  acrAccessSecret: string;
  auddApiToken: string;
  elevenLabsApiKey: string;
  openAiApiKey: string;
  uploadTtlMin: number;
  maxUploadBytes: number;
};

function list(value: string | undefined, fallback: string): string[] {
  return (value ?? fallback)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const authRaw = (env.AUTH_MODE ?? "mock").toLowerCase();
  const ytRaw = (env.YOUTUBE_MODE ?? "mock").toLowerCase();
  const recRaw = (env.RECOGNITION_PROVIDER ?? "mock").toLowerCase();
  const sttRaw = (env.STT_PROVIDER ?? "mock").toLowerCase();
  const ttsRaw = (env.TTS_PROVIDER ?? "mock").toLowerCase();
  return {
    authMode: authRaw === "google" ? "google" : "mock",
    allowedEmails: list(env.ALLOWED_EMAILS, "agenticosvibes@gmail.com"),
    adminEmails: list(env.ADMIN_EMAILS, "agenticosvibes@gmail.com"),
    appSecret: env.APP_SECRET || DEV_SECRET,
    publicUrl: (env.PUBLIC_URL || "http://localhost:3000").replace(/\/$/, ""),
    dataDir: env.DATA_DIR || "",
    youtubeMode: ytRaw === "google" ? "google" : "mock",
    recognitionProvider: recRaw === "acrcloud" || recRaw === "audd" ? recRaw : "mock",
    sttProvider: sttRaw === "whisper" || sttRaw === "scribe" ? sttRaw : "mock",
    ttsProvider: ttsRaw === "elevenlabs" || ttsRaw === "edge" ? ttsRaw : "mock",
    mockHermes: (env.MOCK_HERMES_AUTOREPLY ?? "1") !== "0",
    mockHermesDelayMs: num(env.MOCK_HERMES_DELAY_MS, 3500),
    seedDemo: (env.SEED_DEMO ?? "1") !== "0",
    voiceHost: env.ELEVENLABS_VOICE_HOST || DEFAULT_VOICE_HOST,
    voiceCohost: env.ELEVENLABS_VOICE_COHOST || DEFAULT_VOICE_COHOST,
    ttsModel: env.ELEVENLABS_MODEL || "eleven_multilingual_v2",
    ttsSpeed: num(env.TTS_SPEED, 1.3),
    edgeHost: env.EDGE_TTS_HOST || "es-MX-JorgeNeural",
    edgeCohost: env.EDGE_TTS_COHOST || "es-MX-DaliaNeural",
    monthlyBudget: num(env.TTS_MONTHLY_CREDIT_BUDGET, 100_000),
    dailyCharCap: num(env.TTS_DAILY_CHAR_CAP, 8_000),
    liveMaxDurationS: num(env.LIVE_SEGMENT_MAX_DURATION_S, 90),
    liveMinIntervalS: num(env.LIVE_SEGMENT_MIN_INTERVAL_S, 300),
    liveMaxPerHour: num(env.LIVE_SEGMENT_MAX_PER_HOUR, 6),
    deepDiveMaxChars: num(env.DEEP_DIVE_MAX_CHARS, 2_500),
    replyMaxChars: num(env.REPLY_MAX_CHARS, 1_200),
    retentionEpisodeDays: num(env.RETENTION_EPISODES_DAYS, 30),
    retentionClipHours: num(env.RETENTION_CLIPS_HOURS, 24),
    vapidPublic: env.VAPID_PUBLIC_KEY || "",
    vapidPrivate: env.VAPID_PRIVATE_KEY || "",
    vapidSubject: env.VAPID_SUBJECT || "mailto:agenticosvibes@gmail.com",
    googleClientId: env.GOOGLE_CLIENT_ID || "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || "",
    acrHost: env.ACRCLOUD_HOST || "",
    acrAccessKey: env.ACRCLOUD_ACCESS_KEY || "",
    acrAccessSecret: env.ACRCLOUD_ACCESS_SECRET || "",
    auddApiToken: env.AUDD_API_TOKEN || "",
    elevenLabsApiKey: env.ELEVENLABS_API_KEY || "",
    openAiApiKey: env.OPENAI_API_KEY || "",
    uploadTtlMin: num(env.UPLOAD_TTL_MIN, 20),
    maxUploadBytes: num(env.MAX_UPLOAD_BYTES, 40 * 1024 * 1024),
  };
}

/** Solo la lista del entorno. Entrar y ser admin se deciden en `emailMayEnter` / `emailIsAdmin` (entorno ∪ base). */
export function isAllowedEmail(config: AppConfig, email: string): boolean {
  return config.allowedEmails.includes(email.trim().toLowerCase());
}

/** Solo `ADMIN_EMAILS`. Un admin guardado en la base no aparece aquí. */
export function isAdminEmail(config: AppConfig, email: string): boolean {
  return config.adminEmails.includes(email.trim().toLowerCase());
}
