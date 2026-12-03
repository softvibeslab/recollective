import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { handleMcp } from "../src/lib/mcp";
import { tempApp } from "./helpers";

const apps: { db: { close: () => void } }[] = [];

afterEach(() => {
  for (const app of apps) app.db.close();
  apps.length = 0;
});

function setup() {
  const app = tempApp();
  apps.push(app);
  const user = app.store.upsertUser("agenticosvibes@gmail.com", "Roger García");
  const link = app.store.createLink(user.id, ["publicar", "lectura", "escucha"], "Radio");
  return { app, user, token: link.token };
}

async function call(token: string, app: ReturnType<typeof tempApp>, name: string, args: Record<string, unknown> = {}) {
  const res = await handleMcp(app.store, token, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  });
  const result = (res.body as { result?: { isError?: boolean; content?: { text: string }[]; structuredContent?: unknown } }).result;
  const data = result?.structuredContent ?? JSON.parse(result?.content?.[0]?.text || "{}");
  return { status: res.status, isError: Boolean(result?.isError), data: data as Record<string, unknown> };
}

function tinyMp3(): Buffer {
  const dir = mkdtempSync(path.join(tmpdir(), "mp3-"));
  const file = path.join(dir, "clip.mp3");
  execFileSync(
    "ffmpeg",
    ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ar", "44100", "-ac", "2", "-b:a", "128k", "-c:a", "libmp3lame", file],
    { stdio: "ignore" },
  );
  return readFileSync(file);
}

describe("herramientas MCP", () => {
  it("rechaza un token vacío y uno revocado", async () => {
    const { app, token } = setup();
    const anon = await handleMcp(app.store, null, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(anon.status).toBe(401);
    const links = app.store.listLinks(app.store.authToken(token)!.user.id);
    app.store.revokeLink(app.store.authToken(token)!.user.id, links[0].id);
    const again = await handleMcp(app.store, token, { jsonrpc: "2.0", id: 2, method: "estado_radio" });
    expect(again.status).toBe(401);
  });

  it("publica un episodio con guion markdown y es idempotente", async () => {
    const { app, token } = setup();
    const asked = await call(token, app, "solicitar_subida_audio", {
      nombre_archivo: "2026-12-03_tarde.mp3",
      tipo_mime: "audio/mpeg",
      bytes: 1000,
    });
    expect(asked.isError).toBe(false);
    const uploadId = String(asked.data.upload_id);
    const uploadToken = new URL(String(asked.data.upload_url)).searchParams.get("token")!;
    const mp3 = tinyMp3();
    const stored = app.store.completeUpload(uploadId, uploadToken, mp3);
    expect(stored.ok).toBe(true);
    const guion = "# Tarde\n\n## Agenda\n- Revisión ficticia.";
    const published = await call(token, app, "publicar_episodio", {
      titulo: "Reporte de las 3 PM",
      show: "tarde",
      fecha: "2026-12-03",
      upload_id: uploadId,
      guion_md: guion,
      nombre_archivo: "2026-12-03_tarde.mp3",
      idempotency_key: "2026-12-03_tarde",
    });
    expect(published.isError).toBe(false);
    expect(published.data.ya_existia).toBe(false);
    const episode = (published.data.episode as { id: string; transcripcion: string; slot: string });
    expect(episode.slot).toBe("tarde");
    expect(episode.transcripcion).toContain("Agenda");
    const again = await call(token, app, "publicar_episodio", {
      titulo: "Otra",
      show: "tarde",
      fecha: "2026-12-03",
      upload_id: uploadId,
      guion_md: "no debe reemplazar",
      idempotency_key: "2026-12-03_tarde",
    });
    expect(again.data.ya_existia).toBe(true);
    expect((again.data.episode as { id: string }).id).toBe(episode.id);
  });

  it("un token de solo lectura no puede publicar", async () => {
    const { app, user } = setup();
    const read = app.store.createLink(user.id, ["lectura"], "consulta");
    const denied = await call(read.token, app, "publicar_episodio", { titulo: "X", upload_id: "no" });
    expect(denied.isError).toBe(true);
    expect(String(denied.data.error)).toMatch(/alcance/);
    const status = await call(read.token, app, "estado_radio");
    expect(status.isError).toBe(false);
    expect(status.data.vinculado).toBe(true);
  });

  it("valida el guion y rechaza una canción sin video de YouTube", async () => {
    const { app, token } = setup();
    const bad = await call(token, app, "publicar_guion", {
      guion: {
        schema_version: 1,
        guion_id: "malo",
        items: [{ id: "s", type: "song", title: "Tema", duration_s: 30, source: { kind: "youtube" } }],
      },
    });
    expect(bad.isError).toBe(false);
    expect(bad.data.items_aceptados).toBe(0);
    expect((bad.data.errores as string[]).length).toBeGreaterThan(0);
    const good = await call(token, app, "publicar_guion", {
      guion: {
        schema_version: 1,
        guion_id: "ok",
        on_end: "request_more",
        items: [
          { id: "h", type: "hermes_segment", title: "Voz", duration_s: 20, source: { kind: "audio_url", url: "/api/episodes/x/audio" } },
          { id: "s", type: "song", title: "Tema", duration_s: 30, source: { kind: "youtube", video_id: "abcdefghijk" } },
        ],
      },
    });
    expect(good.data.items_aceptados).toBe(2);
    expect(app.store.currentGuion(app.store.authToken(token)!.user.id)?.guion_id).toBe("ok");
  });

  it("el perfil de escucha toma un trabajo y publica respuesta y CTA", async () => {
    const { app, user, token } = setup();
    const jobId = app.store.createRecognitionJob(user.id, { bytes: Buffer.from("x".repeat(800)), duracion_s: 8 });
    app.store.saveRecognition(jobId, { proveedor: "mock", tipo: "song", titulo: "Cumbia del Malecón", artista: "Los Agentes", confianza: 0.96 });
    const queued = await call(token, app, "enviar_a_hermes", { job_id: jobId });
    expect(queued.data.estado).toBe("en_hermes");
    const listed = await call(token, app, "listar_trabajos_escucha", { limite: 5 });
    const jobs = listed.data.trabajos as { id: string; clip_url: string }[];
    expect(jobs.map((job) => job.id)).toContain(jobId);
    expect(jobs[0].clip_url).toContain("/api/media/signed");
    expect(await call(token, app, "tomar_trabajo_escucha", { job_id: jobId })).toMatchObject({ isError: false });
    const second = await call(token, app, "tomar_trabajo_escucha", { job_id: jobId });
    expect(second.isError).toBe(true);
    const facts = await call(token, app, "publicar_dato_espera", { job_id: jobId, hechos: [{ texto: "Dato de prueba", fuente: "demo" }] });
    expect(facts.data.aceptados).toBe(1);
    const upload = app.store.requestUpload(user.id, { nombre_archivo: "respuesta.mp3", tipo_mime: "audio/mpeg" });
    app.store.completeUpload(upload.upload_id, upload.token, tinyMp3());
    const response = await call(token, app, "publicar_respuesta", {
      job_id: jobId,
      texto: "Esta rola encaja con lo de las 3.",
      upload_id: upload.upload_id,
      idempotency_key: `resp_${jobId}`,
    });
    expect(response.isError).toBe(false);
    const episodeId = String(response.data.episode_id);
    const episode = app.store.getEpisode(user.id, episodeId)!;
    expect(episode.slot).toBe("escuchas");
    expect(episode.transcripcion).toMatch(/rola/);
    const steps = await call(token, app, "siguiente_paso", {
      job_id: jobId,
      pasos: [
        { tipo: "deep_dive", etiqueta: "Armar un deep-dive de 10 min", principal: true, payload: { titulo: "Cumbia del Malecón" } },
        { tipo: "save_in_app", etiqueta: "Guardar en la app", payload: { video_id: "abcdefghijk", titulo: "Tema" } },
      ],
    });
    expect((steps.data.ids as string[]).length).toBe(2);
    const bundle = app.store.getJobBundle(user.id, jobId)!;
    expect(bundle.estado).toBe("respondido");
    expect(bundle.pasos[0].principal).toBe(true);
  });

  it("initialize no exige token y describe el flujo de subida", async () => {
    const { app } = setup();
    const res = await handleMcp(app.store, null, {
      jsonrpc: "2.0",
      id: 7,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "0" } },
    });
    expect(res.status).toBe(200);
    const result = (res.body as { result: { serverInfo: { name: string }; instructions: string } }).result;
    expect(result.serverInfo.name).toBe("radio-agenticos");
    expect(result.instructions).toMatch(/solicitar_subida_audio/);
  });
});
