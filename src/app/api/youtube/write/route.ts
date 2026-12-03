import { YOUTUBE_READONLY, YOUTUBE_WRITE } from "@/lib/adapters/youtube";
import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import { googleAuthUrl, signState } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { config, store } = getApp();
  if (config.youtubeMode === "mock" || !config.googleClientId) {
    const current = store.getYoutube(auth.user.id);
    store.saveYoutube(auth.user.id, {
      cuenta: current?.cuenta || "demo@mock",
      scopes: [YOUTUBE_READONLY, YOUTUBE_WRITE],
      write_opt_in: true,
      refresh_cifrado: current?.refresh_token_cifrado ?? null,
      access_cifrado: null,
    });
    return json({ ok: true, modo: "mock", aviso: "En modo demo el permiso de escritura no llama a YouTube." });
  }
  const state = signState(config, { purpose: "youtube-write", uid: auth.user.id });
  const url = googleAuthUrl(
    config,
    `${config.publicUrl}/api/youtube/callback`,
    `${YOUTUBE_READONLY} ${YOUTUBE_WRITE}`,
    state,
    { prompt: "consent", includeGranted: true },
  );
  return json({ url });
}
