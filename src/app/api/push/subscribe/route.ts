import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { config } = getApp();
  return json({ publicKey: config.vapidPublic || null });
}

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json()) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!body.endpoint) return json({ error: "Falta endpoint." }, 400);
  getApp().store.savePush(auth.user.id, { endpoint: body.endpoint, p256dh: body.keys?.p256dh, auth: body.keys?.auth });
  return json({ ok: true });
}
