import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import type { Scope } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  return json({ vinculos: getApp().store.listLinks(auth.user.id), mcp: `${getApp().config.publicUrl}/mcp` });
}

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json().catch(() => ({}))) as { etiqueta?: string; scopes?: Scope[] };
  const scopes = body.scopes?.length ? body.scopes : (["publicar", "lectura", "escucha"] as Scope[]);
  const link = getApp().store.createLink(auth.user.id, scopes, body.etiqueta || "AgenticOS");
  return json({
    id: link.id,
    token: link.token,
    scopes: link.scopes,
    mcp: `${getApp().config.publicUrl}/mcp`,
    aviso: "Este token se muestra una sola vez. No lo pegues en un chat.",
  });
}
