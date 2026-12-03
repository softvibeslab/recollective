import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { store } = getApp();
  return json({ guion: store.currentGuion(auth.user.id), estacion: store.getStation(auth.user.id) });
}
