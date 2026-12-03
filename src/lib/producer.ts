import { SHOW_TARGET_S, type ShowSlug, type Slot } from "./format";

const FILE_RE = /^(\d{4}-\d{2}-\d{2})_(buenos-dias|tarde|cierre)\.(mp3|md)$/i;

export function parseProducerBasename(name: string): { fecha: string; show: ShowSlug; ext: "mp3" | "md" } | null {
  const base = name.split(/[/\\]/).pop() ?? name;
  const match = FILE_RE.exec(base.trim());
  if (!match) return null;
  return {
    fecha: match[1],
    show: match[2].toLowerCase() as ShowSlug,
    ext: match[3].toLowerCase() as "mp3" | "md",
  };
}

export function showToSlot(show: ShowSlug): Slot {
  if (show === "buenos-dias") return "manana";
  if (show === "tarde") return "tarde";
  return "noche";
}

export function producerFilename(fecha: string, show: ShowSlug, ext: "mp3" | "md"): string {
  return `${fecha}_${show}.${ext}`;
}

export function targetDurationS(show: ShowSlug): number {
  return SHOW_TARGET_S[show];
}

export const AUDIO_SPEC = {
  sampleRate: 44100,
  channels: 2,
  bitrate: 128000,
  codec: "mp3",
  mode: "cbr",
  content: "voice-only",
} as const;

export function audioSpecWarnings(probe: {
  sampleRate?: number;
  channels?: number;
  bitrate?: number;
  duration?: number;
  codec?: string;
} | null, show?: ShowSlug): string[] {
  if (!probe) return ["No pude leer el MP3 con ffprobe. Confirma 44.1 kHz, 128 kbps CBR, estéreo y solo voz."];
  const warnings: string[] = [];
  if (probe.codec && probe.codec !== "mp3") warnings.push(`El codec es ${probe.codec}; se espera MP3.`);
  if (probe.sampleRate && probe.sampleRate !== AUDIO_SPEC.sampleRate) {
    warnings.push(`Frecuencia ${probe.sampleRate} Hz; se espera 44100 Hz.`);
  }
  if (probe.channels && probe.channels !== AUDIO_SPEC.channels) {
    warnings.push(`${probe.channels} canales; se espera estéreo (2).`);
  }
  if (probe.bitrate && Math.abs(probe.bitrate - AUDIO_SPEC.bitrate) > 20_000) {
    warnings.push(`Bitrate ~${Math.round(probe.bitrate / 1000)} kbps; se espera 128 kbps CBR.`);
  }
  if (show && probe.duration && Math.abs(probe.duration - SHOW_TARGET_S[show]) > 50) {
    warnings.push(
      `Dura ${Math.round(probe.duration)} s. ${show} suele ir cerca de ${Math.round(SHOW_TARGET_S[show] / 60 * 10) / 10} min.`,
    );
  }
  return warnings;
}
