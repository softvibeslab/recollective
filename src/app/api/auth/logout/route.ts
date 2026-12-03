import { getApp } from "@/lib/app";
import { json } from "@/lib/api";
import { clearSessionCookie } from "@/lib/session";
import { verifySession } from "@/lib/sign";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export async function POST() {
  const jar = await cookies();
  const { config, store } = getApp();
  const id = verifySession(config, jar.get("radio_sess")?.value);
  if (id) store.deleteSession(id);
  await clearSessionCookie();
  return json({ ok: true });
}
