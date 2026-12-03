import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import { MIC_VERSION } from "@/lib/consent";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  getApp().store.saveConsent(auth.user.id, MIC_VERSION);
  return json({ ok: true, version: MIC_VERSION });
}
