import { getApp } from "@/lib/app";
import { streamFile } from "@/lib/audio-stream";
import { readUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await readUser();
  if (!user) return new Response("No autorizado", { status: 401 });
  const { id } = await ctx.params;
  const file = getApp().store.guionItemFile(user.id, id);
  if (!file) return new Response("No encontrado", { status: 404 });
  return streamFile(file, req);
}
