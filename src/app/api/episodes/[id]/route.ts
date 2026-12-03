import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const episode = getApp().store.getEpisode(auth.user.id, id);
  if (!episode || episode.estado === "sistema") return json({ error: "No encontrado" }, 404);
  return json({ episode });
}
