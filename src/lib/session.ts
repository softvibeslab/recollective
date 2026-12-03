import { cookies } from "next/headers";
import { DEV_SECRET, isAdminEmail } from "./config";
import { getApp } from "./app";
import { signSession, verifySession } from "./sign";
import type { PublicUser } from "./store";

export async function readUser(): Promise<PublicUser | null> {
  const jar = await cookies();
  const app = getApp();
  const id = verifySession(app.config, jar.get("radio_sess")?.value);
  if (!id) return null;
  return app.store.userBySession(id);
}

export async function setSessionCookie(sessionId: string) {
  const app = getApp();
  const jar = await cookies();
  jar.set("radio_sess", signSession(app.config, sessionId), {
    httpOnly: true,
    sameSite: "lax",
    secure: app.config.publicUrl.startsWith("https://"),
    path: "/",
    maxAge: 30 * 24 * 3600,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set("radio_sess", "", { httpOnly: true, path: "/", maxAge: 0 });
}

export function assertBrowserOrigin(req: Request): Response | null {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  const app = getApp();
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return null;
  if (origin === app.config.publicUrl) return null;
  return new Response("Origen no permitido", { status: 403 });
}

export function devBanner() {
  const app = getApp();
  return app.config.appSecret === DEV_SECRET || app.config.authMode === "mock";
}

export function userIsAdmin(user: PublicUser) {
  return isAdminEmail(getApp().config, user.email);
}
