import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  return json({ avisos: getApp().store.listNotifications(auth.user.id) });
}

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json().catch(() => ({}))) as { id?: string };
  getApp().store.markNotifications(auth.user.id, body.id);
  return json({ ok: true, unread: getApp().store.unreadCount(auth.user.id) });
}
