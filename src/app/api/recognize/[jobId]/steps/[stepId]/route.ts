import { addVideoToPlaylist, refreshAccessToken } from "@/lib/adapters/youtube";
import { createTtsAdapter } from "@/lib/adapters/tts";
import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import { decryptString } from "@/lib/sign";
import { flushPush } from "@/lib/push-flush";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ jobId: string; stepId: string }> }) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { jobId, stepId } = await ctx.params;
  const { store, config } = getApp();
  try {
    const result = await store.acceptStep(auth.user.id, jobId, stepId, {
      tts: createTtsAdapter(config),
      youtubeWrite: async (videoId: string) => {
        if (config.youtubeMode === "mock") {
          store.publishPlaylist(auth.user.id, {
            proveedor: "youtube",
            titulo: "Guardadas desde la radio",
            tracks: [{ video_id: videoId, titulo: videoId, duracion_s: 0 }],
          });
          return "demo-guardadas";
        }
        const yt = store.getYoutube(auth.user.id);
        if (!yt?.refresh_token_cifrado) throw new Error("Falta reconectar YouTube.");
        const access = await refreshAccessToken(config, decryptString(config, yt.refresh_token_cifrado));
        const lists = store.listPlaylists(auth.user.id);
        const target = lists.find((list) => list.titulo === "Guardadas desde la radio") ?? lists[0];
        const playlistId = target?.url_externa?.split("list=")[1] || "";
        return addVideoToPlaylist(config, access, playlistId, videoId);
      },
    });
    await flushPush(store, config, auth.user.id);
    return json(result);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Error" }, 400);
  }
}
