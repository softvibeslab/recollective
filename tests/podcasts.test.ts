import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertAudioUrl, publishPodcast } from "../src/lib/ingest";
import { ToolError } from "../src/lib/store";
import { tempApp } from "./helpers";

describe("ingesta de podcasts", () => {
  it("rechaza URLs privadas y acepta una https pública", () => {
    expect(assertAudioUrl("https://cdn.example.com/manana.mp3").hostname).toBe("cdn.example.com");
    for (const bad of [
      "file:///tmp/a.mp3",
      "https://127.0.0.1/a.mp3",
      "https://10.0.0.5/a.mp3",
      "http://192.168.1.8/a.mp3",
      "https://localhost/a.mp3",
      "https://user:pass@cdn.example.com/a.mp3",
    ]) {
      expect(() => assertAudioUrl(bad)).toThrow(ToolError);
    }
    expect(assertAudioUrl("http://127.0.0.1:9/a.mp3", { allowLoopback: true }).hostname).toBe("127.0.0.1");
  });

  it("guarda el audio en el volumen y no duplica la misma clave", async () => {
    const app = tempApp();
    const user = app.store.upsertUser("agenticosvibes@gmail.com", "Roger");
    const dir = mkdtempSync(path.join(tmpdir(), "pod-"));
    const file = path.join(dir, "clip.mp3");
    execFileSync(
      "ffmpeg",
      ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-ar", "44100", "-ac", "2", "-b:a", "128k", "-c:a", "libmp3lame", file],
      { stdio: "ignore" },
    );
    const audio = readFileSync(file);
    const first = await publishPodcast(app.store, user.id, {
      titulo: "Buenos días",
      resumen: "Agenda.",
      show: "buenos-dias",
      fecha: "2026-12-03",
      guion_md: "# Notas\n\nTres puntos.",
      audio,
      idempotency_key: "2026-12-03_buenos-dias",
    });
    expect(first.ya_existia).toBe(false);
    expect(first.episode.slot).toBe("manana");
    expect(first.episode.transcripcion).toMatch(/Notas/);
    expect(app.store.episodeFile(user.id, first.episode.id)).toBeTruthy();
    const again = await publishPodcast(app.store, user.id, {
      titulo: "Otro",
      audio,
      idempotency_key: "2026-12-03_buenos-dias",
    });
    expect(again.ya_existia).toBe(true);
    expect(again.episode.id).toBe(first.episode.id);
    const listed = app.store.listEpisodes(user.id, "manana");
    expect(listed).toHaveLength(1);
    app.db.close();
  });

  it("descarga una URL de loopback solo si la prueba lo permite", async () => {
    const app = tempApp();
    const user = app.store.upsertUser("agenticosvibes@gmail.com", "Roger");
    const dir = mkdtempSync(path.join(tmpdir(), "pod-"));
    const file = path.join(dir, "clip.mp3");
    execFileSync(
      "ffmpeg",
      ["-y", "-f", "lavfi", "-i", "sine=frequency=523:duration=1", "-ar", "44100", "-ac", "2", "-b:a", "128k", "-c:a", "libmp3lame", file],
      { stdio: "ignore" },
    );
    const audio = readFileSync(file);
    const server = createServer((_req, res) => {
      res.setHeader("content-type", "audio/mpeg");
      res.end(audio);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      await expect(publishPodcast(app.store, user.id, {
        titulo: "Tarde",
        show: "tarde",
        fecha: "2026-12-03",
        audio_url: `http://127.0.0.1:${port}/tarde.mp3`,
      })).rejects.toThrow(/no está permitida/);
      const published = await publishPodcast(app.store, user.id, {
        titulo: "Tarde",
        show: "tarde",
        fecha: "2026-12-03",
        audio_url: `http://127.0.0.1:${port}/tarde.mp3`,
        idempotency_key: "url-tarde",
      }, { allowLoopback: true });
      expect(published.ya_existia).toBe(false);
      expect(published.episode.slot).toBe("tarde");
    } finally {
      server.close();
      app.db.close();
    }
  });
});
