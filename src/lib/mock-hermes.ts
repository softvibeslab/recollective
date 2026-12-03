import { readFileSync } from "node:fs";
import { createTtsAdapter } from "./adapters/tts";
import { getApp } from "./app";

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleMockHermes(jobId: string) {
  const { config } = getApp();
  if (!config.mockHermes) return;
  if (timers.has(jobId)) return;
  const timer = setTimeout(() => {
    timers.delete(jobId);
    void completeMockHermes(jobId);
  }, config.mockHermesDelayMs);
  timers.set(jobId, timer);
}

export async function completeMockHermes(jobId: string) {
  const { store, config } = getApp();
  const found = store.db.prepare("SELECT user_id, estado FROM recognition_jobs WHERE id = ?").get(jobId) as
    | { user_id: string; estado: string }
    | undefined;
  if (!found || found.estado === "respondido") return;
  const userId = found.user_id;
  if (found.estado === "en_hermes" || found.estado === "reconocido") {
    try {
      store.takeJob(userId, jobId);
    } catch {
      return;
    }
  }
  const bundle = store.getJobBundle(userId, jobId);
  const titulo = bundle?.resultado?.titulo ?? "lo que sonaba";
  const artista = bundle?.resultado?.artista ?? "";
  const texto = bundle?.resultado?.tipo === "song"
    ? `Esta rola, ${titulo}${artista ? ` de ${artista}` : ""}, encaja con lo que platicamos en el programa. El siguiente paso natural sería armarte un deep-dive de diez minutos.`
    : "No reconocí una canción con seguridad. Si era una plática, puedo resumirla o dejarla como pendiente. Tú dime el siguiente paso.";
  const tts = await store.consumeTts(userId, { text: texto, voice: "host", purpose: "recognition_reply" }, createTtsAdapter(config));
  if (tts.ok) {
    const upload = store.requestUpload(userId, { nombre_archivo: "respuesta.mp3", tipo_mime: "audio/mpeg", proposito: "respuesta" });
    const saved = store.completeUpload(upload.upload_id, upload.token, readFileSync(tts.ruta));
    if (saved.ok) {
      store.publishResponse(userId, { job_id: jobId, texto, upload_id: upload.upload_id, duracion_s: tts.duracion_s, idempotency_key: `resp_${jobId}` });
    } else {
      store.publishResponse(userId, { job_id: jobId, texto, idempotency_key: `resp_${jobId}` });
    }
  } else {
    store.publishResponse(userId, {
      job_id: jobId,
      texto: `${texto}\n\n(El audio no se generó: ${tts.message}. El texto y el siguiente paso sí están listos.)`,
      idempotency_key: `resp_${jobId}`,
    });
  }
  store.setNextSteps(userId, jobId, [
    { tipo: "deep_dive", etiqueta: "Armar un deep-dive de 10 min", principal: true, payload: { titulo, artista, guion: `Deep-dive corto sobre ${titulo}. ${texto}` } },
    { tipo: "clickup_task", etiqueta: "Crear tarea en ClickUp", payload: { texto: `Investigar: ${titulo}${artista ? ` — ${artista}` : ""}` } },
    { tipo: "followup", etiqueta: "Preguntarle algo más", payload: {} },
    { tipo: "open_youtube", etiqueta: "Abrir en YouTube", payload: { video_id: "M7lc1UVf-VE", titulo } },
    { tipo: "save_in_app", etiqueta: "Guardar en la app", payload: { video_id: "M7lc1UVf-VE", titulo, artista } },
  ]);
}
