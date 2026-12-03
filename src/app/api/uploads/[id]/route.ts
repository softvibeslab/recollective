import { getApp } from "@/lib/app";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const token = new URL(req.url).searchParams.get("token") || "";
  const { store, config } = getApp();
  const len = Number(req.headers.get("content-length") || 0);
  if (len > config.maxUploadBytes) return Response.json({ error: "Archivo demasiado grande." }, { status: 413 });
  const body = Buffer.from(await req.arrayBuffer());
  const result = store.completeUpload(id, token, body);
  if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
  return Response.json({ ok: true, bytes: result.bytes });
}
