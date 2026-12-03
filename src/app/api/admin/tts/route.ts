import { createTtsAdapter } from "@/lib/adapters/tts";
import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import { isAdminEmail } from "@/lib/config";
import path from "node:path";
import { newId } from "@/lib/ids";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  if (!isAdminEmail(getApp().config, auth.user.email)) return json({ error: "Solo el admin." }, 403);
  return json(getApp().store.ttsSummary());
}

export async function PATCH(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { config, store } = getApp();
  if (!isAdminEmail(config, auth.user.email)) return json({ error: "Solo el admin." }, 403);
  const body = (await req.json()) as Record<string, number>;
  try {
    const settings = store.updateTtsSettings({
      monthly_credit_budget: body.monthly_credit_budget,
      daily_char_cap: body.daily_char_cap,
      live_segment_max_duration_s: body.live_segment_max_duration_s,
      live_segment_min_interval_s: body.live_segment_min_interval_s,
      live_segment_max_per_hour: body.live_segment_max_per_hour,
      speed: body.speed,
    });
    return json({ settings });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Error" }, 400);
  }
}

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { config, store } = getApp();
  if (!isAdminEmail(config, auth.user.email)) return json({ error: "Solo el admin." }, 403);
  const body = (await req.json()) as { text?: string; voice?: "host" | "cohost"; agregar_al_guion?: boolean };
  const made = await store.consumeTts(
    auth.user.id,
    { text: body.text || "", voice: body.voice === "cohost" ? "cohost" : "host", purpose: "live_segment" },
    createTtsAdapter(config),
  );
  if (!made.ok) return json(made, 409);
  const id = newId("ep");
  store.insertDirectEpisode({
    id,
    user_id: auth.user.id,
    slot: "escuchas",
    titulo: "Segmento en vivo",
    resumen: (body.text || "").slice(0, 180),
    publicado_en: new Date().toISOString(),
    audio_key: path.relative(config.dataDir, made.ruta),
    duracion_s: made.duracion_s,
    transcripcion: body.text || "",
    idempotency_key: `live-${id}`,
    estado: "sistema",
    origen: "segmento",
    nombre_archivo: null,
    fecha_programa: null,
    show_slug: null,
  });
  if (body.agregar_al_guion) {
    const current = store.currentGuion(auth.user.id);
    const item = {
      id: `live_${id}`,
      order: (current?.items.length ?? 0) + 1,
      type: "hermes_segment" as const,
      title: "Segmento en vivo",
      duration_s: Math.max(1, Math.round(made.duracion_s)),
      source: { kind: "audio_url" as const, url: `/api/episodes/${id}/audio` },
    };
    store.publishGuion(
      auth.user.id,
      {
        schema_version: 1,
        guion_id: current?.guion_id ?? `live-${id}`,
        on_end: current?.on_end ?? "request_more",
        timezone: "America/Cancun",
        items: [...(current?.items ?? []), item],
      },
      true,
    );
  }
  return json({ ok: true, episode_id: id, caracteres: made.caracteres, duracion_s: made.duracion_s, proveedor: made.proveedor });
}
