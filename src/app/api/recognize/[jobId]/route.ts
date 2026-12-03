import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import { flushPush } from "@/lib/push-flush";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ jobId: string }> }) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { jobId } = await ctx.params;
  const { store, config } = getApp();
  const job = store.getJobBundle(auth.user.id, jobId);
  if (!job) return json({ error: "No encontrado" }, 404);
  await flushPush(store, config, auth.user.id);
  return json({ job });
}
