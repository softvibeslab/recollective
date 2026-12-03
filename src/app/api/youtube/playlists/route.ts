import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  return json({ playlists: getApp().store.listPlaylists(auth.user.id) });
}

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json()) as { id?: string };
  if (!body.id) return json({ error: "Falta la playlist." }, 400);
  try {
    getApp().store.choosePlaylist(auth.user.id, body.id);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Error" }, 400);
  }
}
