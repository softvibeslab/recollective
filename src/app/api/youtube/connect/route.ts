import { MOCK_PLAYLISTS } from "@/lib/adapters/youtube";
import { YOUTUBE_READONLY } from "@/lib/adapters/youtube";
import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import { googleAuthUrl, signState } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { config, store } = getApp();
  if (config.youtubeMode === "mock" || !config.googleClientId) {
    store.saveYoutube(auth.user.id, {
      cuenta: "demo@mock",
      scopes: [YOUTUBE_READONLY],
      write_opt_in: false,
      refresh_cifrado: null,
      access_cifrado: null,
    });
    if (!store.listPlaylists(auth.user.id).length) {
      for (const [index, list] of MOCK_PLAYLISTS.entries()) {
        store.publishPlaylist(auth.user.id, { ...list, proveedor: "youtube", elegir: index === 0 });
      }
    }
    return json({ ok: true, modo: "mock" });
  }
  const state = signState(config, { purpose: "youtube", uid: auth.user.id });
  const url = googleAuthUrl(config, `${config.publicUrl}/api/youtube/callback`, YOUTUBE_READONLY, state, { prompt: "consent" });
  return json({ url });
}
