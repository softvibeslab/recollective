import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { posicion_s?: number; escuchado?: boolean };
  try {
    const episode = getApp().store.setProgress(auth.user.id, id, body);
    return json({ episode });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Error" }, 400);
  }
}
