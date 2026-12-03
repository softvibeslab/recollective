import { buildWaitFacts, identifyAudio, transcribeIfNeeded } from "@/lib/adapters/recognition";
import { getApp } from "@/lib/app";
import { authed, json } from "@/lib/api";
import { MIC_VERSION } from "@/lib/consent";
import { scheduleMockHermes } from "@/lib/mock-hermes";
import { flushPush } from "@/lib/push-flush";

export const dynamic = "force-dynamic";

const hits = new Map<string, number[]>();

export async function POST(req: Request) {
  const auth = await authed(req);
  if (auth instanceof Response) return auth;
  const { config, store } = getApp();
  if (!store.hasConsent(auth.user.id, MIC_VERSION)) return json({ error: "Falta el consentimiento del micrófono." }, 403);
  const now = Date.now();
  const recent = (hits.get(auth.user.id) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= 12) return json({ error: "Demasiadas escuchas en esta hora." }, 429);
  recent.push(now);
  hits.set(auth.user.id, recent);

  const form = await req.formData();
  const demo = form.get("demo") === "1" && config.recognitionProvider === "mock";
  const file = form.get("audio");
  let bytes: Buffer;
  if (demo) bytes = Buffer.alloc(2400, 7);
  else if (file instanceof File) bytes = Buffer.from(await file.arrayBuffer());
  else return json({ error: "No llegó audio." }, 400);
  if (bytes.byteLength > 2_000_000) return json({ error: "El clip es demasiado largo." }, 413);

  const guion = store.currentGuion(auth.user.id);
  const actual = guion?.items.find((item) => item.estado === "sonando") ?? guion?.items[0];
  const jobId = store.createRecognitionJob(auth.user.id, {
    bytes,
    duracion_s: demo ? 10 : undefined,
    consentimiento_en: new Date().toISOString(),
    contexto: { guion_id: guion?.guion_id ?? null, item_actual: actual?.id ?? null, slot: guion?.slot ?? null, titulo: actual?.title ?? null },
  });
  try {
    const hit = await transcribeIfNeeded(config, bytes, await identifyAudio(config, bytes, "audio/webm"));
    store.saveRecognition(jobId, hit);
    store.addFacts(jobId, buildWaitFacts(hit, { slot: guion?.slot, titulo: actual?.title }));
  } catch (error) {
    store.saveRecognition(jobId, { proveedor: config.recognitionProvider, tipo: "unknown", confianza: 0, transcripcion: null });
    store.addFacts(jobId, buildWaitFacts({ proveedor: config.recognitionProvider, tipo: "unknown" }, { slot: guion?.slot, titulo: actual?.title }));
    console.error("reconocer", error instanceof Error ? error.message : "error");
  }
  store.enqueueHermes(auth.user.id, jobId);
  scheduleMockHermes(jobId);
  await flushPush(store, config, auth.user.id);
  return json({ job_id: jobId });
}
