import { getApp } from "./app";
import { MIC_VERSION } from "./consent";
import { assertBrowserOrigin, readUser } from "./session";
import type { PublicUser } from "./store";

export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow, noarchive" },
  });
}

export async function authed(req: Request): Promise<{ user: PublicUser } | Response> {
  const origin = assertBrowserOrigin(req);
  if (origin) return origin;
  const user = await readUser();
  if (!user) return json({ error: "Necesitas entrar." }, 401);
  return { user };
}

export async function requireAdmin(req: Request): Promise<{ user: PublicUser } | Response> {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  if (!getApp().store.emailIsAdmin(auth.user.email)) return json({ error: "Solo el admin." }, 403);
  return auth;
}

export function mePayload(user: PublicUser) {
  const { store, config } = getApp();
  const yt = store.getYoutube(user.id);
  return {
    user: {
      id: user.id,
      email: user.email,
      nombre: user.nombre,
      quiet_start: user.quiet_start,
      quiet_end: user.quiet_end,
      push_enabled: user.push_enabled,
    },
    unread: store.unreadCount(user.id),
    admin: store.emailIsAdmin(user.email),
    demo: config.seedDemo,
    devSecret: config.appSecret === "dev-only-change-me",
    youtube: yt
      ? { conectado: true, cuenta: yt.cuenta, write_opt_in: yt.write_opt_in, modo: config.youtubeMode }
      : { conectado: false, cuenta: "", write_opt_in: false, modo: config.youtubeMode },
    estacion: store.getStation(user.id),
    consentimiento: store.hasConsent(user.id, MIC_VERSION),
    runtime: {
      authMode: config.authMode,
      youtubeMode: config.youtubeMode,
      recognitionProvider: config.recognitionProvider,
      sttProvider: config.sttProvider,
      ttsProvider: config.ttsProvider,
      mockHermes: config.mockHermes,
      vapidPublicKey: config.vapidPublic,
    },
  };
}

export const dynamic = "force-dynamic";
