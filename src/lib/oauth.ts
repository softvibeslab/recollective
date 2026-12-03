import { createHmac, timingSafeEqual } from "node:crypto";
import type { AppConfig } from "./config";

export function signState(config: AppConfig, payload: Record<string, string>): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: String(Date.now() + 10 * 60 * 1000) })).toString("base64url");
  const sig = createHmac("sha256", config.appSecret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readState(config: AppConfig, state: string | null): Record<string, string> | null {
  if (!state) return null;
  const dot = state.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = state.slice(0, dot);
  const sig = state.slice(dot + 1);
  const expected = createHmac("sha256", config.appSecret).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const json = JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, string>;
  if (Number(json.exp) < Date.now()) return null;
  return json;
}

export function googleAuthUrl(config: AppConfig, redirectUri: string, scope: string, state: string, opts?: { prompt?: string; includeGranted?: boolean }) {
  const q = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope,
    state,
    access_type: "offline",
    prompt: opts?.prompt ?? "consent",
  });
  if (opts?.includeGranted) q.set("include_granted_scopes", "true");
  return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
}

export async function exchangeCode(config: AppConfig, code: string, redirectUri: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new Error("Google no aceptó el código.");
  return (await res.json()) as { access_token: string; refresh_token?: string; scope?: string };
}

export async function googleProfile(accessToken: string) {
  const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("No pude leer el perfil de Google.");
  return (await res.json()) as { email?: string; name?: string };
}
