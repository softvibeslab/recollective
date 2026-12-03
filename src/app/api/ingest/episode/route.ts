import { getApp } from "@/lib/app";
import { json } from "@/lib/api";
import { publishPodcast } from "@/lib/ingest";
import { ToolError } from "@/lib/store";
import type { ShowSlug, Slot } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { store, config } = getApp();
  const header = req.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const auth = token ? store.authToken(token) : null;
  if (!auth) return json({ error: "Token inválido." }, 401);
  if (!auth.scopes.includes("publicar")) return json({ error: "El token no tiene el alcance publicar." }, 403);
  try {
    const input = await readInput(req, config.maxUploadBytes);
    const published = await publishPodcast(store, auth.user.id, input);
    return json(published, published.ya_existia ? 200 : 201);
  } catch (error) {
    const message = error instanceof ToolError || error instanceof Error ? error.message : "Error";
    return json({ error: message }, 400);
  }
}

async function readInput(req: Request, maxBytes: number) {
  const type = req.headers.get("content-type") || "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("audio");
    const bytes = file instanceof File ? Buffer.from(await file.arrayBuffer()) : undefined;
    if (bytes && bytes.byteLength > maxBytes) throw new ToolError("El archivo pasa el tamaño máximo.");
    return fields(form.get.bind(form), bytes, file instanceof File ? file.name : undefined);
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) throw new ToolError("El cuerpo no es JSON.");
  return fields((key) => body[key], undefined, undefined);
}

function fields(
  get: (key: string) => unknown,
  audio: Buffer | undefined,
  filename: string | undefined,
) {
  const text = (key: string) => {
    const value = get(key);
    return typeof value === "string" ? value : undefined;
  };
  const duracion = Number(text("duracion_s"));
  return {
    titulo: text("titulo") || "Episodio",
    resumen: text("resumen"),
    show: text("show") as ShowSlug | undefined,
    slot: text("slot") as Slot | undefined,
    fecha: text("fecha"),
    guion_md: text("guion_md"),
    transcripcion: text("transcripcion"),
    idempotency_key: text("idempotency_key"),
    upload_id: text("upload_id"),
    audio_url: text("audio_url"),
    audio,
    nombre_archivo: text("nombre_archivo") || filename,
    duracion_s: Number.isFinite(duracion) ? duracion : undefined,
    origen: "programa" as const,
  };
}
