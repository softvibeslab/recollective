import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { store } = (await import("@/lib/app")).getApp();
  const slot = new URL(req.url).searchParams.get("slot") || undefined;
  return json({ episodes: store.listEpisodes(auth.user.id, slot) });
}
