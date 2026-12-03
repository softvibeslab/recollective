import { execFileSync } from "node:child_process";

export type Probe = {
  sampleRate?: number;
  channels?: number;
  bitrate?: number;
  duration?: number;
  codec?: string;
};

export function probeMp3(file: string): Probe | null {
  try {
    const out = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration,bit_rate:stream=sample_rate,channels,codec_name", "-of", "json", file],
      { encoding: "utf8", timeout: 8000 },
    );
    const json = JSON.parse(out) as {
      format?: { duration?: string; bit_rate?: string };
      streams?: { sample_rate?: string; channels?: number; codec_name?: string }[];
    };
    const stream = json.streams?.[0];
    return {
      sampleRate: stream?.sample_rate ? Number(stream.sample_rate) : undefined,
      channels: stream?.channels,
      bitrate: json.format?.bit_rate ? Number(json.format.bit_rate) : undefined,
      duration: json.format?.duration ? Number(json.format.duration) : undefined,
      codec: stream?.codec_name,
    };
  } catch {
    return null;
  }
}
