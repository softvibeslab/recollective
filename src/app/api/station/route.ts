import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { store } = getApp();
  return json({ estacion: store.getStation(auth.user.id), guion: store.currentGuion(auth.user.id) });
}

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json().catch(() => ({}))) as { activa?: boolean; voice_only?: boolean; tipo?: string };
  const estacion = getApp().store.setStationPrefs(auth.user.id, body);
  return json({ estacion });
}
