import { getApp } from "@/lib/app";
import { googleAuthUrl, signState } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export function GET() {
  const { config } = getApp();
  if (!config.googleClientId || !config.googleClientSecret) {
    return Response.redirect(new URL("/login?error=google", config.publicUrl));
  }
  const state = signState(config, { purpose: "login" });
  const url = googleAuthUrl(config, `${config.publicUrl}/api/auth/callback`, "openid email profile", state);
  return Response.redirect(url);
}
