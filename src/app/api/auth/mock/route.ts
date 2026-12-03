import { getApp } from "@/lib/app";
import { json } from "@/lib/api";
import { isAllowedEmail } from "@/lib/config";
import { displayNameFor, seedDemoUser } from "@/lib/seed";
import { assertBrowserOrigin, setSessionCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const blocked = assertBrowserOrigin(req);
  if (blocked) return blocked;
  const { config, store } = getApp();
  if (config.authMode !== "mock") return json({ error: "El modo demo está apagado." }, 404);
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const email = (body.email || "agenticosvibes@gmail.com").trim().toLowerCase();
  if (!isAllowedEmail(config, email)) return json({ error: "Esta radio es privada. Tu correo no está en la lista." }, 403);
  const user = store.upsertUser(email, displayNameFor(email));
  try {
    seedDemoUser(store, user.id);
  } catch (error) {
    console.error("seed", error instanceof Error ? error.message : "error");
  }
  const sessionId = store.createSession(user.id);
  await setSessionCookie(sessionId);
  return json({ ok: true, nombre: user.nombre });
}
