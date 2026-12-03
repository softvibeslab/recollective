import { getApp } from "@/lib/app";
import { handleMcp, mcpResponse } from "@/lib/mcp";
import { identifyAudio, transcribeIfNeeded } from "@/lib/adapters/recognition";
import { readFileSync } from "node:fs";
import { flushPush } from "@/lib/push-flush";

export const dynamic = "force-dynamic";

async function recognizeUpload(userId: string, uploadId: string) {
  const { store, config } = getApp();
  const row = store.db.prepare("SELECT ruta, completo, user_id FROM uploads WHERE id = ?").get(uploadId) as
    | { ruta: string; completo: number; user_id: string }
    | undefined;
  if (!row || row.user_id !== userId || !row.completo) throw new Error("Subida no encontrada.");
  const bytes = readFileSync(row.ruta);
  const jobId = store.createRecognitionJob(userId, { bytes, contexto: { origen: "mcp" } });
  const hit = await transcribeIfNeeded(config, bytes, await identifyAudio(config, bytes, "audio/mpeg"));
  store.saveRecognition(jobId, hit);
  return { job_id: jobId, tipo: hit.tipo, titulo: hit.titulo ?? null, artista: hit.artista ?? null, confianza: hit.confianza ?? null, transcripcion: hit.transcripcion ?? null };
}

export async function POST(req: Request) {
  const { store, config } = getApp();
  const header = req.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  let message: unknown;
  try {
    message = await req.json();
  } catch {
    return mcpResponse(req.headers.get("accept"), 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } });
  }
  if (Array.isArray(message)) {
    const results = [];
    for (const item of message) {
      const one = await handleMcp(store, token, item, { recognizeUpload });
      if (one.body) results.push(one.body);
    }
    const auth = token ? store.authToken(token) : null;
    if (auth) await flushPush(store, config, auth.user.id);
    return mcpResponse(req.headers.get("accept"), 200, results);
  }
  const result = await handleMcp(store, token, message as { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }, { recognizeUpload });
  const auth = token ? store.authToken(token) : null;
  if (auth) await flushPush(store, config, auth.user.id);
  return mcpResponse(req.headers.get("accept"), result.status, result.body);
}

export function GET() {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Este servidor es sin estado. Usa POST con el token Bearer." } },
    { status: 405, headers: { allow: "POST, DELETE" } },
  );
}

export function DELETE() {
  return new Response(null, { status: 204 });
}
