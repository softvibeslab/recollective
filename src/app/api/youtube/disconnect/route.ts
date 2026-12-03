import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  getApp().store.clearYoutube(auth.user.id);
  return json({ ok: true });
}
