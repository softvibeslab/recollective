import { isIP } from "node:net";
import { ToolError, type Store } from "./store";
import type { PublishEpisodeInput } from "./store";

const BLOCKED = new Set(["localhost", "metadata.google.internal", "metadata"]);

export function assertAudioUrl(raw: string, opts?: { allowLoopback?: boolean }): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ToolError("La URL del audio no es válida.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new ToolError("La URL del audio tiene que ser http o https.");
  if (url.username || url.password) throw new ToolError("La URL del audio no puede llevar usuario ni contraseña.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const loopback = opts?.allowLoopback && (host === "localhost" || host === "127.0.0.1" || host === "::1");
  if (!loopback && (BLOCKED.has(host) || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost"))) {
    throw new ToolError("Esa URL de audio no está permitida.");
  }
  if (isIP(host) && isBlockedAddress(host) && !loopback) throw new ToolError("Esa URL de audio no está permitida.");
  return url;
}

export async function downloadAudio(raw: string, maxBytes: number, opts?: { allowLoopback?: boolean }): Promise<Buffer> {
  let current = assertAudioUrl(raw, opts);
  for (let hop = 0; hop < 3; hop += 1) {
    const res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new ToolError("La URL del audio redirige sin destino.");
      current = assertAudioUrl(new URL(loc, current).toString(), opts);
      continue;
    }
    if (!res.ok) throw new ToolError("No pude descargar el audio.");
    const announced = Number(res.headers.get("content-length") || 0);
    if (announced > maxBytes) throw new ToolError("El archivo pasa el tamaño máximo.");
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!bytes.byteLength) throw new ToolError("El audio llegó vacío.");
    if (bytes.byteLength > maxBytes) throw new ToolError("El archivo pasa el tamaño máximo.");
    return bytes;
  }
  throw new ToolError("Demasiadas redirecciones en la URL del audio.");
}

export async function publishPodcast(
  store: Store,
  userId: string,
  input: PublishEpisodeInput & { audio_url?: string; audio?: Buffer },
  opts?: { allowLoopback?: boolean },
) {
  const idem = input.idempotency_key || (input.fecha && input.show ? `${input.fecha}_${input.show}` : "");
  if (idem) {
    const replay = store.episodeByIdempotency(userId, idem);
    if (replay) return replay;
  }
  const sources = [Boolean(input.upload_id), Boolean(input.audio_url), Boolean(input.audio)].filter(Boolean).length;
  if (sources > 1) throw new ToolError("Manda una sola fuente de audio: upload_id, audio_url o el archivo.");
  if (!sources) throw new ToolError("Falta el audio: manda upload_id, audio_url o el archivo.");
  let uploadId = input.upload_id;
  if (input.audio_url) {
    const bytes = await downloadAudio(input.audio_url, store.config.maxUploadBytes, opts);
    uploadId = storeBytes(store, userId, bytes, input.nombre_archivo);
  } else if (input.audio) {
    if (input.audio.byteLength > store.config.maxUploadBytes) throw new ToolError("El archivo pasa el tamaño máximo.");
    uploadId = storeBytes(store, userId, input.audio, input.nombre_archivo);
  }
  return store.publishEpisode(userId, { ...input, upload_id: uploadId, idempotency_key: idem || input.idempotency_key });
}

function storeBytes(store: Store, userId: string, bytes: Buffer, name?: string) {
  const upload = store.requestUpload(userId, {
    nombre_archivo: name || "episodio.mp3",
    tipo_mime: "audio/mpeg",
    bytes: bytes.byteLength,
    proposito: "episodio",
  });
  const done = store.completeUpload(upload.upload_id, upload.token, bytes);
  if (!done.ok) throw new ToolError(done.error);
  return upload.upload_id;
}

function isBlockedAddress(host: string): boolean {
  if (host.includes(":")) {
    const lower = host.toLowerCase();
    return lower === "::1" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd");
  }
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}
