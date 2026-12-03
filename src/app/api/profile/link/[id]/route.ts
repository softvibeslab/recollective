import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  try {
    getApp().store.revokeLink(auth.user.id, id);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Error" }, 400);
  }
}
