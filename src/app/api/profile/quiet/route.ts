import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function PUT(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json()) as { quiet_start?: string; quiet_end?: string; push_enabled?: boolean };
  const { store } = getApp();
  if (body.quiet_start && body.quiet_end) store.updateQuiet(auth.user.id, body.quiet_start, body.quiet_end);
  if (typeof body.push_enabled === "boolean") store.setPushEnabled(auth.user.id, body.push_enabled);
  return json({ ok: true });
}
