import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config";
import { probeMp3 } from "../probe";

const TONE_HZ: Record<"host" | "cohost", number> = { host: 392, cohost: 494 };

export async function synthesizeSpeech(
  config: AppConfig,
  input: { text: string; voice: "host" | "cohost"; speed: number; outPath: string },
): Promise<{ durationS: number; provider: string; voiceId: string }> {
  mkdirSync(path.dirname(input.outPath), { recursive: true });
  if (config.ttsProvider === "elevenlabs") {
    try {
      return await elevenLabs(config, input);
    } catch (error) {
      if (config.ttsProvider === "elevenlabs") {
        try {
          return await edgeTts(config, input);
        } catch {
          throw error;
        }
      }
      throw error;
    }
  }
  if (config.ttsProvider === "edge") return edgeTts(config, input);
  return mockTone(input);
}

async function elevenLabs(config: AppConfig, input: { text: string; voice: "host" | "cohost"; speed: number; outPath: string }) {
  if (!config.elevenLabsApiKey) throw new Error("Falta ELEVENLABS_API_KEY.");
  const voiceId = input.voice === "host" ? config.voiceHost : config.voiceCohost;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: "POST",
    headers: { "xi-api-key": config.elevenLabsApiKey, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text: input.text, model_id: config.ttsModel }),
  });
  if (!res.ok) throw new Error(`ElevenLabs respondió ${res.status}`);
  const rawPath = `${input.outPath}.raw.mp3`;
  const { writeFileSync } = await import("node:fs");
  writeFileSync(rawPath, Buffer.from(await res.arrayBuffer()));
  applyAtempo(rawPath, input.outPath, input.speed);
  const probe = probeMp3(input.outPath);
  return { durationS: probe?.duration ?? estimate(input.text, input.speed), provider: "elevenlabs", voiceId };
}

async function edgeTts(config: AppConfig, input: { text: string; voice: "host" | "cohost"; speed: number; outPath: string }) {
  const voice = input.voice === "host" ? config.edgeHost : config.edgeCohost;
  const rawPath = `${input.outPath}.raw.mp3`;
  execFileSync("edge-tts", ["--voice", voice, "--text", input.text, "--write-media", rawPath], { timeout: 60_000 });
  applyAtempo(rawPath, input.outPath, input.speed);
  const probe = probeMp3(input.outPath);
  return { durationS: probe?.duration ?? estimate(input.text, input.speed), provider: "edge-tts", voiceId: voice };
}

function mockTone(input: { text: string; voice: "host" | "cohost"; speed: number; outPath: string }) {
  const duration = Math.max(1.2, Math.min(12, estimate(input.text, input.speed)));
  const hz = TONE_HZ[input.voice];
  try {
    execFileSync(
      "ffmpeg",
      ["-y", "-f", "lavfi", "-i", `sine=frequency=${hz}:duration=${duration.toFixed(2)}`, "-ar", "44100", "-ac", "2", "-b:a", "128k", "-c:a", "libmp3lame", input.outPath],
      { stdio: "ignore", timeout: 20_000 },
    );
  } catch {
    copyFileSync(path.join(process.cwd(), "public", "silence.mp3"), input.outPath);
  }
  const probe = probeMp3(input.outPath);
  return Promise.resolve({
    durationS: probe?.duration ?? duration,
    provider: "mock",
    voiceId: input.voice === "host" ? "mock-jorge" : "mock-dalia",
  });
}

function applyAtempo(rawPath: string, outPath: string, speed: number) {
  const tempo = Math.min(2, Math.max(0.5, speed || 1));
  execFileSync(
    "ffmpeg",
    ["-y", "-i", rawPath, "-filter:a", `atempo=${tempo}`, "-ar", "44100", "-ac", "2", "-b:a", "128k", "-c:a", "libmp3lame", outPath],
    { stdio: "ignore", timeout: 30_000 },
  );
}

function estimate(text: string, speed: number): number {
  return Array.from(text).length / (14 * (speed || 1));
}

export function createTtsAdapter(config: AppConfig) {
  return {
    synthesize: (input: { text: string; voice: "host" | "cohost"; speed: number; outPath: string }) => synthesizeSpeech(config, input),
  };
}
