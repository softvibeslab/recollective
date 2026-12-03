import { describe, expect, it } from "vitest";
import { loadConfig, isAllowedEmail } from "../src/lib/config";
import { renderMarkdown } from "../src/lib/markdown";
import { audioSpecWarnings, parseProducerBasename, showToSlot } from "../src/lib/producer";
import { inQuietHours, shouldPush } from "../src/lib/quiet";
import { signMedia, verifyMedia } from "../src/lib/sign";
import type { TtsAdapter } from "../src/lib/store";
import { tempApp } from "./helpers";

describe("privacidad, nombres del productor y presupuesto de voz", () => {
  it("solo deja entrar correos de la lista", () => {
    const config = loadConfig({ ALLOWED_EMAILS: "agenticosvibes@gmail.com, Otro@Ejemplo.com" });
    expect(isAllowedEmail(config, "agenticosvibes@gmail.com")).toBe(true);
    expect(isAllowedEmail(config, "otro@ejemplo.com")).toBe(true);
    expect(isAllowedEmail(config, "intruso@gmail.com")).toBe(false);
  });

  it("entiende el nombre de archivo del productor", () => {
    expect(parseProducerBasename("/tmp/2026-12-03_buenos-dias.mp3")).toEqual({
      fecha: "2026-12-03",
      show: "buenos-dias",
      ext: "mp3",
    });
    expect(parseProducerBasename("2026-12-03_cierre.md")?.show).toBe("cierre");
    expect(parseProducerBasename("episodio.mp3")).toBeNull();
    expect(showToSlot("buenos-dias")).toBe("manana");
    expect(showToSlot("cierre")).toBe("noche");
  });

  it("avisa si el MP3 no cumple la ficha técnica", () => {
    const warnings = audioSpecWarnings({ sampleRate: 48000, channels: 1, bitrate: 320000, codec: "aac", duration: 30 }, "tarde");
    expect(warnings.join(" ")).toMatch(/44100/);
    expect(warnings.join(" ")).toMatch(/estéreo/);
    expect(audioSpecWarnings({ sampleRate: 44100, channels: 2, bitrate: 128000, codec: "mp3", duration: 330 }, "tarde")).toEqual([]);
  });

  it("firma URLs cortas y rechaza una firma vieja o alterada", () => {
    const config = loadConfig({ APP_SECRET: "test-secret" });
    const exp = Date.now() + 5000;
    const sig = signMedia(config, "clip:job_1", exp);
    expect(verifyMedia(config, "clip:job_1", exp, sig)).toBe(true);
    expect(verifyMedia(config, "clip:job_2", exp, sig)).toBe(false);
    expect(verifyMedia(config, "clip:job_1", Date.now() - 1000, sig)).toBe(false);
  });

  it("el horario silencioso no apaga la respuesta que acabas de pedir", () => {
    const night = new Date("2026-12-03T04:30:00.000Z");
    expect(inQuietHours(night, "23:00", "07:00")).toBe(true);
    const afternoon = new Date("2026-12-03T20:00:00.000Z");
    expect(inQuietHours(afternoon, "23:00", "07:00")).toBe(false);
    expect(shouldPush("episodio_nuevo", true)).toBe(false);
    expect(shouldPush("respuesta_lista", true)).toBe(true);
  });

  it("el markdown del guion no deja pasar HTML", () => {
    const html = renderMarkdown("# Hola\n\n- un punto\n\n<script>alert(1)</script>");
    expect(html).toContain("<h2>Hola</h2>");
    expect(html).toContain("<li>un punto</li>");
    expect(html).not.toContain("<script>");
  });

  it("el tope diario de caracteres frena el segundo segmento", async () => {
    const app = tempApp();
    const user = app.store.upsertUser("agenticosvibes@gmail.com", "Roger García");
    const adapter: TtsAdapter = {
      async synthesize({ outPath }) {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(outPath, Buffer.from("mp3"));
        return { durationS: 2, provider: "mock", voiceId: "host" };
      },
    };
    const first = await app.store.consumeTts(user.id, { text: "a".repeat(50), voice: "host", purpose: "live_segment" }, adapter);
    expect(first.ok).toBe(true);
    const second = await app.store.consumeTts(user.id, { text: "b".repeat(40), voice: "cohost", purpose: "live_segment" }, adapter);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("rechazado_dia");
    const summary = app.store.ttsSummary();
    expect(summary.hoy).toBe(50);
    app.db.close();
  });

  it("respeta el intervalo mínimo entre segmentos en vivo", async () => {
    const app = tempApp();
    app.store.updateTtsSettings({ daily_char_cap: 5000, monthly_credit_budget: 5000 });
    const user = app.store.upsertUser("agenticosvibes@gmail.com", "Roger García");
    const adapter: TtsAdapter = {
      async synthesize({ outPath }) {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(outPath, Buffer.from("mp3"));
        return { durationS: 1, provider: "mock", voiceId: "host" };
      },
    };
    const first = await app.store.consumeTts(user.id, { text: "hola radio", voice: "host", purpose: "live_segment" }, adapter);
    expect(first.ok).toBe(true);
    const second = await app.store.consumeTts(user.id, { text: "otro", voice: "host", purpose: "live_segment" }, adapter);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("rechazado_frecuencia");
    app.db.close();
  });
});
