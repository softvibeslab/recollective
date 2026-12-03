import { createHmac } from "node:crypto";
import type { AppConfig } from "../config";

function audioBlob(bytes: Buffer, type = "application/octet-stream") {
  return new Blob([Uint8Array.from(bytes)], { type });
}

export type RecognitionHit = {
  proveedor: string;
  tipo: "song" | "speech" | "unknown";
  titulo?: string | null;
  artista?: string | null;
  isrc?: string | null;
  confianza?: number | null;
  transcripcion?: string | null;
  crudo?: unknown;
};

export async function identifyAudio(config: AppConfig, bytes: Buffer, mime: string): Promise<RecognitionHit> {
  if (config.recognitionProvider === "acrcloud") return acrIdentify(config, bytes);
  if (config.recognitionProvider === "audd") return auddIdentify(config, bytes, mime);
  return mockIdentify(bytes);
}

export async function transcribeIfNeeded(config: AppConfig, bytes: Buffer, hit: RecognitionHit): Promise<RecognitionHit> {
  if (hit.tipo === "song" && (hit.confianza ?? 0) >= 0.6) return hit;
  try {
    const text = await transcribe(config, bytes);
    if (!text) return hit;
    return {
      ...hit,
      tipo: hit.tipo === "song" ? "song" : "speech",
      transcripcion: text,
    };
  } catch (error) {
    return { ...hit, crudo: { ...(hit.crudo as object), stt_error: error instanceof Error ? error.message : "stt" } };
  }
}

async function transcribe(config: AppConfig, bytes: Buffer): Promise<string | null> {
  if (config.sttProvider === "mock") {
    if (bytes.byteLength < 400) return null;
    return "Se oye a alguien platicar de la agenda de la tarde y de un agente que quedó en verde.";
  }
  if (config.sttProvider === "whisper") {
    if (!config.openAiApiKey) throw new Error("Falta OPENAI_API_KEY para Whisper.");
    const form = new FormData();
    form.set("model", "whisper-1");
    form.set("language", "es");
    form.set("file", audioBlob(bytes, "audio/webm"), "clip.webm");
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${config.openAiApiKey}` },
      body: form,
    });
    if (!res.ok) throw new Error(`Whisper respondió ${res.status}`);
    const json = (await res.json()) as { text?: string };
    return json.text ?? null;
  }
  if (!config.elevenLabsApiKey) throw new Error("Falta ELEVENLABS_API_KEY para Scribe.");
  const form = new FormData();
  form.set("model_id", "scribe_v1");
  form.set("file", audioBlob(bytes, "audio/webm"), "clip.webm");
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": config.elevenLabsApiKey },
    body: form,
  });
  if (!res.ok) throw new Error(`Scribe respondió ${res.status}`);
  const json = (await res.json()) as { text?: string };
  return json.text ?? null;
}

function mockIdentify(bytes: Buffer): RecognitionHit {
  if (bytes.byteLength < 400) {
    return { proveedor: "mock", tipo: "unknown", confianza: 0, titulo: null, artista: null, transcripcion: null, crudo: { motivo: "clip_corto" } };
  }
  return {
    proveedor: "mock",
    tipo: "song",
    titulo: "Cumbia del Malecón",
    artista: "Los Agentes",
    isrc: "MX-DEMO-00001",
    confianza: 0.96,
    transcripcion: null,
    crudo: { demo: true },
  };
}

async function auddIdentify(config: AppConfig, bytes: Buffer, mime: string): Promise<RecognitionHit> {
  if (!config.auddApiToken) throw new Error("Falta AUDD_API_TOKEN.");
  const form = new FormData();
  form.set("api_token", config.auddApiToken);
  form.set("return", "timecode,apple_music,spotify");
  form.set("file", audioBlob(bytes, mime || "audio/wav"), "clip.bin");
  const res = await fetch("https://api.audd.io/", { method: "POST", body: form });
  if (!res.ok) throw new Error(`AudD respondió ${res.status}`);
  const json = (await res.json()) as { status?: string; result?: { title?: string; artist?: string; isrc?: string } | null };
  if (!json.result) return { proveedor: "audd", tipo: "unknown", confianza: 0, crudo: json };
  return {
    proveedor: "audd",
    tipo: "song",
    titulo: json.result.title ?? null,
    artista: json.result.artist ?? null,
    isrc: json.result.isrc ?? null,
    confianza: 0.9,
    crudo: json,
  };
}

async function acrIdentify(config: AppConfig, bytes: Buffer): Promise<RecognitionHit> {
  if (!config.acrHost || !config.acrAccessKey || !config.acrAccessSecret) {
    throw new Error("Faltan ACRCLOUD_HOST, ACRCLOUD_ACCESS_KEY o ACRCLOUD_ACCESS_SECRET.");
  }
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const stringToSign = ["POST", "/v1/identify", config.acrAccessKey, "audio", "1", timestamp].join("\n");
  const signature = createHmac("sha1", config.acrAccessSecret).update(stringToSign).digest("base64");
  const form = new FormData();
  form.set("sample", audioBlob(bytes), "sample.wav");
  form.set("sample_bytes", String(bytes.byteLength));
  form.set("access_key", config.acrAccessKey);
  form.set("data_type", "audio");
  form.set("signature_version", "1");
  form.set("signature", signature);
  form.set("timestamp", timestamp);
  const host = config.acrHost.replace(/^https?:\/\//, "");
  const res = await fetch(`https://${host}/v1/identify`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`ACRCloud respondió ${res.status}`);
  const json = (await res.json()) as {
    status?: { msg?: string };
    metadata?: { music?: { title?: string; artists?: { name?: string }[]; external_ids?: { isrc?: string }; score?: number }[] };
  };
  const music = json.metadata?.music?.[0];
  if (!music) return { proveedor: "acrcloud", tipo: "unknown", confianza: 0, crudo: json };
  return {
    proveedor: "acrcloud",
    tipo: "song",
    titulo: music.title ?? null,
    artista: music.artists?.map((artist) => artist.name).filter(Boolean).join(", ") || null,
    isrc: music.external_ids?.isrc ?? null,
    confianza: music.score ? music.score / 100 : 0.8,
    crudo: json,
  };
}

export function buildWaitFacts(hit: RecognitionHit, context: { slot?: string; titulo?: string }): { texto: string; fuente: string }[] {
  const facts: { texto: string; fuente: string }[] = [];
  if (hit.tipo === "song" && hit.titulo) {
    facts.push({
      texto: `${hit.titulo} de ${hit.artista ?? "un artista sin ficha"} encaja con el programa de esta tarde: el locutor la deja entre los dos bloques del deep-dive.`,
      fuente: "guion de la estación",
    });
    facts.push({
      texto: "El álbum de demostración llegó a disco de oro en México. Si quieres, Hermes puede armarte un deep-dive de diez minutos.",
      fuente: "ficha demo",
    });
  } else if (hit.transcripcion) {
    facts.push({
      texto: "No parece una canción. Estoy oyendo habla: la respuesta va a resumir de qué se trata, no a inventar un título.",
      fuente: "transcripción",
    });
  } else {
    facts.push({
      texto: "No alcancé a identificar una canción. Mientras tanto, el programa de hoy sigue con agentes, VPS y el cierre de las 7.",
      fuente: "programa del día",
    });
  }
  if (context.titulo) {
    facts.push({
      texto: `En la estación iba «${context.titulo}». La respuesta puede retomar ese hilo cuando llegue el audio.`,
      fuente: "ahora suena",
    });
  } else if (context.slot) {
    facts.push({
      texto: `Estás en el bloque de ${context.slot}. Los datos rotan mientras el perfil radio-escucha arma la respuesta.`,
      fuente: "estación",
    });
  }
  facts.push({
    texto: "El clip se borra a las 24 horas. No se usa para entrenar un modelo nuestro.",
    fuente: "privacidad",
  });
  return facts;
}
