import { getApp } from "@/lib/app";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

export function GET() {
  const { config } = getApp();
  return json({
    ok: true,
    servicio: "radio-agenticos",
    auth: config.authMode,
    youtube: config.youtubeMode,
    reconocimiento: config.recognitionProvider,
    voz: config.ttsProvider,
  });
}
