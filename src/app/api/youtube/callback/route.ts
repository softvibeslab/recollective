import { YOUTUBE_READONLY, YOUTUBE_WRITE, listRemotePlaylists } from "@/lib/adapters/youtube";
import { getApp } from "@/lib/app";
import { encryptString } from "@/lib/sign";
import { exchangeCode, readState } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { config, store } = getApp();
  const url = new URL(req.url);
  const state = readState(config, url.searchParams.get("state"));
  if (!state?.uid || (state.purpose !== "youtube" && state.purpose !== "youtube-write")) {
    return Response.redirect(new URL("/perfil?error=youtube", config.publicUrl));
  }
  try {
    const token = await exchangeCode(config, url.searchParams.get("code") || "", `${config.publicUrl}/api/youtube/callback`);
    const scopes = (token.scope || "").split(" ");
    const write = state.purpose === "youtube-write" || scopes.includes(YOUTUBE_WRITE);
    store.saveYoutube(state.uid, {
      cuenta: "youtube",
      scopes: scopes.length ? scopes : [YOUTUBE_READONLY],
      write_opt_in: write,
      refresh_cifrado: token.refresh_token ? encryptString(config, token.refresh_token) : null,
      access_cifrado: encryptString(config, token.access_token),
    });
    const lists = await listRemotePlaylists(config, token.access_token);
    for (const [index, list] of lists.entries()) {
      store.publishPlaylist(state.uid, { ...list, proveedor: "youtube", elegir: index === 0 && !store.listPlaylists(state.uid).some((item) => item.elegida_para_estacion) });
    }
    return Response.redirect(new URL("/perfil?youtube=ok", config.publicUrl));
  } catch {
    return Response.redirect(new URL("/perfil?error=youtube", config.publicUrl));
  }
}
