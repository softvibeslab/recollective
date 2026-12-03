import { getApp } from "@/lib/app";
import { isAllowedEmail } from "@/lib/config";
import { exchangeCode, googleProfile, readState } from "@/lib/oauth";
import { displayNameFor, seedDemoUser } from "@/lib/seed";
import { setSessionCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { config, store } = getApp();
  const url = new URL(req.url);
  const state = readState(config, url.searchParams.get("state"));
  if (!state || state.purpose !== "login") return Response.redirect(new URL("/login?error=estado", config.publicUrl));
  try {
    const token = await exchangeCode(config, url.searchParams.get("code") || "", `${config.publicUrl}/api/auth/callback`);
    const profile = await googleProfile(token.access_token);
    const email = (profile.email || "").toLowerCase();
    if (!email || !isAllowedEmail(config, email)) {
      return Response.redirect(new URL("/login?error=lista", config.publicUrl));
    }
    const user = store.upsertUser(email, profile.name || displayNameFor(email));
    try {
      seedDemoUser(store, user.id);
    } catch (error) {
      console.error("seed", error instanceof Error ? error.message : "error");
    }
    await setSessionCookie(store.createSession(user.id));
    return Response.redirect(new URL("/", config.publicUrl));
  } catch {
    return Response.redirect(new URL("/login?error=google", config.publicUrl));
  }
}
