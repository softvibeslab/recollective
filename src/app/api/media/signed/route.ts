import { getApp } from "@/lib/app";
import { streamFile } from "@/lib/audio-stream";
import { verifyMedia } from "@/lib/sign";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key") || "";
  const exp = Number(url.searchParams.get("exp") || 0);
  const sig = url.searchParams.get("sig") || "";
  const { config, store } = getApp();
  if (!verifyMedia(config, key, exp, sig)) return new Response("Enlace vencido o inválido", { status: 401 });
  if (!key.startsWith("clip:")) return new Response("No encontrado", { status: 404 });
  const file = store.resolveClipFile(key.slice(5));
  if (!file) return new Response("El clip ya no está", { status: 404 });
  return streamFile(file, req);
}
