import { describe, expect, it } from "vitest";
import type { GuionItem } from "../src/lib/guion";
import { createStation, playbackView, reduceStation } from "../src/lib/orchestrator";

const items: GuionItem[] = [
  { id: "j", order: 1, type: "jingle", title: "ID", duration_s: 10, source: { kind: "audio_url", url: "/a/j.mp3" }, transition: { fade_in_s: 0, fade_out_s: 1 } },
  { id: "h", order: 2, type: "hermes_segment", title: "Intro", duration_s: 100, source: { kind: "audio_url", url: "/a/h.mp3" }, transition: { fade_in_s: 1, fade_out_s: 2 } },
  { id: "s", order: 3, type: "song", title: "Tema", artist: "Alguien", duration_s: 200, source: { kind: "youtube", video_id: "abcdefghijk" } },
  { id: "h2", order: 4, type: "hermes_segment", title: "Cierre", duration_s: 40, source: { kind: "audio_url", url: "/a/h2.mp3" } },
];

function boot(voiceOnly = false) {
  return reduceStation(createStation(items, { voiceOnly }), { type: "power_on" });
}

describe("orquestador de la estación", () => {
  it("prende en el jingle de Hermes y deja el iframe listo para la canción que sigue", () => {
    const state = boot();
    expect(state.state).toBe("playing_hermes");
    expect(state.items[state.index].id).toBe("j");
    const view = playbackView(state);
    expect(view.audible).toBe("audio");
    expect(view.youtubeVisible).toBe(false);
  });

  it("hace crossfade de volúmenes hacia YouTube sin mezclar las pistas", () => {
    let state = boot();
    state = reduceStation(state, { type: "audio_ended" });
    expect(state.items[state.index].id).toBe("h");
    state = reduceStation(state, { type: "tick", positionS: 99, elapsedS: 99 });
    expect(state.state).toBe("transitioning");
    expect(state.volumeYoutube).toBeGreaterThan(0);
    expect(state.volumeAudio).toBeLessThan(1);
    expect(state.volumeAudio + state.volumeYoutube).toBeCloseTo(1, 2);
    const view = playbackView(state);
    expect(view.audible).toBe("both");
    expect(view.youtubeVisible).toBe(true);
    expect(view.videoId).toBe("abcdefghijk");
  });

  it("al terminar YouTube sigue con el segmento de voz", () => {
    let state = boot();
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    expect(state.state).toBe("playing_youtube");
    state = reduceStation(state, { type: "youtube_ended" });
    expect(state.state).toBe("playing_hermes");
    expect(state.items[state.index].id).toBe("h2");
    expect(state.items.find((item) => item.id === "s")?.estado).toBe("hecho");
  });

  it("si YouTube falla, omite la canción y no se rompe", () => {
    let state = boot();
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    const index = state.index;
    state = reduceStation(state, { type: "youtube_error" });
    expect(state.skipped).toContain("s");
    expect(state.items.find((item) => item.id === "s")?.estado).toBe("omitido");
    expect(state.index).not.toBe(index);
    expect(state.state).toBe("playing_hermes");
    expect(state.message).toMatch(/YouTube/);
  });

  it("el modo solo voz salta canciones y es una elección explícita", () => {
    let state = boot(true);
    expect(state.state).toBe("playing_hermes");
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    expect(state.skipped).toContain("s");
    expect(state.state).toBe("playing_hermes");
    expect(state.items[state.index].id).toBe("h2");
    expect(playbackView(state).youtubeVisible).toBe(false);
  });

  it("con la pantalla bloqueada pausa la canción y no adelanta el guion", () => {
    let state = boot();
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    const index = state.index;
    state = reduceStation(state, { type: "screen_lock", locked: true });
    expect(state.state).toBe("paused");
    expect(state.index).toBe(index);
    expect(state.message).toMatch(/Desbloquea/);
    state = reduceStation(state, { type: "user_gesture" });
    expect(state.state).toBe("playing_youtube");
    expect(state.index).toBe(index);
  });

  it("la voz de Hermes sigue si se bloquea la pantalla", () => {
    let state = boot();
    state = reduceStation(state, { type: "screen_lock", locked: true });
    expect(state.state).toBe("playing_hermes");
    expect(state.hint).toMatch(/sigue/);
  });

  it("pide un toque si YouTube no arranca solo", () => {
    let state = boot();
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "tick", positionS: 0, elapsedS: 1.6 });
    expect(state.needsUserGesture).toBe(true);
    expect(state.message).toMatch(/Toca para seguir/);
    expect(state.state).toBe("playing_youtube");
    state = reduceStation(state, { type: "youtube_started" });
    expect(state.needsUserGesture).toBe(false);
  });

  it("inserta la respuesta de reconocimiento y luego retoma el mismo punto", () => {
    let state = boot();
    state = reduceStation(state, { type: "tick", positionS: 4, elapsedS: 4 });
    state = reduceStation(state, {
      type: "insert_response",
      item: { id: "resp", order: 99, type: "insert_response", title: "Respuesta", duration_s: 8, source: { kind: "audio_url", url: "/a/r.mp3" } },
    });
    expect(state.state).toBe("insert_response");
    expect(state.volumeYoutube).toBe(0);
    state = reduceStation(state, { type: "audio_ended" });
    expect(state.awaitingResume).toBe(true);
    state = reduceStation(state, { type: "resume_itinerary" });
    expect(state.state).toBe("playing_hermes");
    expect(state.items[state.index].id).toBe("j");
    expect(state.positionS).toBe(4);
  });

  it("al acabarse el guion espera más en lugar de inventar música", () => {
    let state = boot();
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "youtube_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    expect(state.state).toBe("waiting_more");
    state = reduceStation(state, {
      type: "append_items",
      items: [{ id: "extra", order: 5, type: "jingle", title: "Otra", duration_s: 5, source: { kind: "audio_url", url: "/a/x.mp3" } }],
    });
    expect(state.state).toBe("playing_hermes");
    expect(state.items[state.index].id).toBe("extra");
  });

  it("buffering largo se trata como omisión", () => {
    let state = boot();
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "audio_ended" });
    state = reduceStation(state, { type: "youtube_buffering_timeout" });
    expect(state.skipped).toContain("s");
    expect(state.message).toMatch(/cargando/);
  });
});
