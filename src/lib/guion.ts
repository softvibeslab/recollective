export type GuionItemType = "hermes_segment" | "song" | "jingle" | "podcast_episode" | "insert_response";
export type SourceKind = "audio_url" | "stream" | "youtube" | "upload";
export type OnEnd = "request_more" | "loop_playlist" | "stop";
export type ItemEstado = "pendiente" | "sonando" | "hecho" | "omitido";

export type GuionSource = {
  kind: SourceKind;
  url?: string;
  video_id?: string;
  upload_id?: string;
};

export type GuionItem = {
  id: string;
  order: number;
  type: GuionItemType;
  title: string;
  artist?: string;
  duration_s: number;
  source: GuionSource;
  fallback?: { kind: "ask_user" | "skip" | "voice_only" };
  transition?: { fade_in_s: number; fade_out_s: number };
  notes?: string;
  estado?: ItemEstado;
};

export type Guion = {
  schema_version: 1;
  guion_id: string;
  slot?: string;
  timezone?: string;
  starts_at?: string;
  generated_by?: string;
  items: GuionItem[];
  on_end: OnEnd;
};

const TYPES = new Set(["hermes_segment", "song", "jingle", "podcast_episode", "insert_response"]);
const ON_END = new Set(["request_more", "loop_playlist", "stop"]);

export function validateGuion(input: unknown): { ok: true; guion: Guion } | { ok: false; errores: string[] } {
  const errores: string[] = [];
  if (!input || typeof input !== "object") return { ok: false, errores: ["El guion tiene que ser un objeto JSON."] };
  const raw = input as Record<string, unknown>;
  if (raw.schema_version !== 1) errores.push("schema_version debe ser 1.");
  if (typeof raw.guion_id !== "string" || !raw.guion_id.trim()) errores.push("Falta guion_id.");
  if (!Array.isArray(raw.items) || raw.items.length === 0) errores.push("El guion no trae items.");
  const onEnd = typeof raw.on_end === "string" ? raw.on_end : "request_more";
  if (!ON_END.has(onEnd)) errores.push("on_end no es válido.");
  const items: GuionItem[] = [];
  if (Array.isArray(raw.items)) {
    raw.items.forEach((item, index) => {
      const err = validateItem(item, index);
      if (typeof err === "string") errores.push(err);
      else items.push(err);
    });
  }
  if (errores.length) return { ok: false, errores };
  return {
    ok: true,
    guion: {
      schema_version: 1,
      guion_id: String(raw.guion_id),
      slot: typeof raw.slot === "string" ? raw.slot : undefined,
      timezone: typeof raw.timezone === "string" ? raw.timezone : "America/Cancun",
      starts_at: typeof raw.starts_at === "string" ? raw.starts_at : undefined,
      generated_by: typeof raw.generated_by === "string" ? raw.generated_by : undefined,
      items,
      on_end: onEnd as OnEnd,
    },
  };
}

function validateItem(input: unknown, index: number): GuionItem | string {
  if (!input || typeof input !== "object") return `Item ${index + 1}: no es un objeto.`;
  const raw = input as Record<string, unknown>;
  const type = String(raw.type ?? "");
  if (!TYPES.has(type)) return `Item ${index + 1}: type no válido.`;
  if (typeof raw.title !== "string" || !raw.title.trim()) return `Item ${index + 1}: falta title.`;
  const duration = Number(raw.duration_s ?? 0);
  if (!Number.isFinite(duration) || duration < 0) return `Item ${index + 1}: duration_s no válido.`;
  if (type !== "hermes_segment" && duration === 0 && (raw.source as { kind?: string } | undefined)?.kind !== "stream") {
    if (type !== "song") return `Item ${index + 1}: duration_s debe ser mayor que 0.`;
  }
  const source = raw.source as Record<string, unknown> | undefined;
  if (!source || typeof source !== "object") return `Item ${index + 1}: falta source.`;
  const kind = String(source.kind ?? "");
  if (!["audio_url", "stream", "youtube", "upload"].includes(kind)) return `Item ${index + 1}: source.kind no válido.`;
  if ((type === "song" || kind === "youtube") && (typeof source.video_id !== "string" || source.video_id.trim().length < 6)) {
    return `Item ${index + 1}: la canción necesita source.video_id de YouTube.`;
  }
  if (kind === "audio_url" && (typeof source.url !== "string" || !source.url)) {
    return `Item ${index + 1}: falta source.url.`;
  }
  if (kind === "upload" && (typeof source.upload_id !== "string" || !source.upload_id)) {
    return `Item ${index + 1}: falta source.upload_id.`;
  }
  if (kind === "stream" && (typeof source.url !== "string" || !source.url)) {
    return `Item ${index + 1}: el stream necesita source.url.`;
  }
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id : `it_${index + 1}`;
  return {
    id,
    order: Number(raw.order ?? index + 1),
    type: type as GuionItem["type"],
    title: raw.title.trim(),
    artist: typeof raw.artist === "string" ? raw.artist : undefined,
    duration_s: duration,
    source: {
      kind: kind as GuionSource["kind"],
      url: typeof source.url === "string" ? source.url : undefined,
      video_id: typeof source.video_id === "string" ? source.video_id.trim() : undefined,
      upload_id: typeof source.upload_id === "string" ? source.upload_id : undefined,
    },
    fallback:
      raw.fallback && typeof raw.fallback === "object"
        ? { kind: ((raw.fallback as { kind?: string }).kind ?? "ask_user") as "ask_user" | "skip" | "voice_only" }
        : undefined,
    transition:
      raw.transition && typeof raw.transition === "object"
        ? {
            fade_in_s: Number((raw.transition as { fade_in_s?: number }).fade_in_s ?? 1),
            fade_out_s: Number((raw.transition as { fade_out_s?: number }).fade_out_s ?? 2),
          }
        : undefined,
    notes: typeof raw.notes === "string" ? raw.notes : undefined,
    estado: "pendiente",
  };
}
