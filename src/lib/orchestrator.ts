import type { GuionItem, ItemEstado, OnEnd } from "./guion";

export type PlayerState =
  | "idle"
  | "playing_hermes"
  | "transitioning"
  | "playing_youtube"
  | "paused"
  | "waiting_more"
  | "insert_response";

export type StationItem = GuionItem & { estado: ItemEstado };

export type ResumePoint = { state: PlayerState; index: number; positionS: number };

export type StationSnapshot = {
  state: PlayerState;
  items: StationItem[];
  index: number;
  positionS: number;
  itemElapsedS: number;
  voiceOnly: boolean;
  onEnd: OnEnd;
  volumeAudio: number;
  volumeYoutube: number;
  skipped: string[];
  needsUserGesture: boolean;
  message: string | null;
  hint: string | null;
  resume: ResumePoint | null;
  insert: StationItem | null;
  screenLocked: boolean;
  youtubeStarted: boolean;
  awaitingResume: boolean;
  pausedFrom: PlayerState | null;
};

export type StationEvent =
  | { type: "power_on" }
  | { type: "power_off" }
  | { type: "tick"; positionS: number; elapsedS: number }
  | { type: "audio_ended" }
  | { type: "youtube_ended" }
  | { type: "youtube_started" }
  | { type: "youtube_error" }
  | { type: "youtube_buffering_timeout" }
  | { type: "user_gesture" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "set_voice_only"; enabled: boolean }
  | { type: "screen_lock"; locked: boolean }
  | { type: "visibility"; hidden: boolean }
  | { type: "insert_response"; item: GuionItem }
  | { type: "resume_itinerary" }
  | { type: "append_items"; items: GuionItem[] }
  | { type: "load"; items: GuionItem[]; onEnd?: OnEnd; voiceOnly?: boolean };

const AUTOPLAY_WAIT_S = 1.5;

export function isYoutubeItem(item: { type: string; source: { kind: string } }): boolean {
  return item.type === "song" || item.source.kind === "youtube";
}

export function createStation(items: GuionItem[], opts?: { voiceOnly?: boolean; onEnd?: OnEnd }): StationSnapshot {
  return {
    state: "idle",
    items: items.map((item, index) => ({
      ...item,
      order: item.order ?? index + 1,
      estado: item.estado ?? "pendiente",
    })),
    index: 0,
    positionS: 0,
    itemElapsedS: 0,
    voiceOnly: opts?.voiceOnly ?? false,
    onEnd: opts?.onEnd ?? "request_more",
    volumeAudio: 1,
    volumeYoutube: 0,
    skipped: [],
    needsUserGesture: false,
    message: null,
    hint: opts?.voiceOnly ? "Modo solo voz: se saltan las canciones de YouTube." : null,
    resume: null,
    insert: null,
    screenLocked: false,
    youtubeStarted: false,
    awaitingResume: false,
    pausedFrom: null,
  };
}

export function reduceStation(snapshot: StationSnapshot, event: StationEvent): StationSnapshot {
  switch (event.type) {
    case "load": {
      if (snapshot.state !== "idle" && snapshot.state !== "waiting_more") return snapshot;
      return createStation(event.items, {
        voiceOnly: event.voiceOnly ?? snapshot.voiceOnly,
        onEnd: event.onEnd ?? snapshot.onEnd,
      });
    }
    case "power_off":
      return { ...snapshot, state: "idle", volumeAudio: 0, volumeYoutube: 0, needsUserGesture: false, awaitingResume: false };
    case "power_on":
      if (snapshot.state === "paused" && snapshot.pausedFrom) {
        return {
          ...snapshot,
          state: snapshot.pausedFrom,
          pausedFrom: null,
          message: null,
          needsUserGesture: false,
          itemElapsedS: 0,
          youtubeStarted: false,
        };
      }
      if (snapshot.state === "idle" || snapshot.state === "waiting_more") {
        const start = snapshot.state === "waiting_more" ? snapshot.index : snapshot.index;
        return begin(snapshot, Math.min(start, snapshot.items.length));
      }
      return snapshot;
    case "pause":
      if (!isLive(snapshot.state)) return snapshot;
      return { ...snapshot, state: "paused", pausedFrom: snapshot.state };
    case "resume":
      if (snapshot.state !== "paused" || !snapshot.pausedFrom) return snapshot;
      return {
        ...snapshot,
        state: snapshot.pausedFrom,
        pausedFrom: null,
        message: null,
        needsUserGesture: false,
        itemElapsedS: 0,
      };
    case "tick":
      return onTick(snapshot, event.positionS, event.elapsedS);
    case "audio_ended":
      if (snapshot.state === "insert_response") {
        return {
          ...snapshot,
          state: "paused",
          pausedFrom: null,
          awaitingResume: true,
          volumeAudio: 0,
          volumeYoutube: 0,
          message: "Listo. ¿Retomas la estación donde iba?",
        };
      }
      if (snapshot.state === "playing_hermes" || snapshot.state === "transitioning") {
        return begin(snapshot, snapshot.index + 1);
      }
      return snapshot;
    case "youtube_ended":
      if (snapshot.state !== "playing_youtube" && snapshot.state !== "transitioning") return snapshot;
      return begin(snapshot, snapshot.index + 1);
    case "youtube_started":
      if (snapshot.state !== "playing_youtube" && snapshot.state !== "transitioning") return snapshot;
      return {
        ...snapshot,
        youtubeStarted: true,
        needsUserGesture: false,
        message: snapshot.message === "Toca para seguir con la canción" ? null : snapshot.message,
      };
    case "youtube_error":
      return skipCurrent(snapshot, "No pude reproducir esa canción en YouTube. Sigo con lo que viene.");
    case "youtube_buffering_timeout":
      return skipCurrent(snapshot, "YouTube se quedó cargando. Paso a lo siguiente.");
    case "user_gesture":
      if (snapshot.needsUserGesture || snapshot.state === "paused") {
        const next = snapshot.state === "paused" ? snapshot.pausedFrom ?? "playing_youtube" : snapshot.state;
        return {
          ...snapshot,
          state: next,
          pausedFrom: null,
          needsUserGesture: false,
          message: null,
          youtubeStarted: false,
          itemElapsedS: 0,
          screenLocked: false,
        };
      }
      return snapshot;
    case "set_voice_only":
      return setVoiceOnly(snapshot, event.enabled);
    case "screen_lock":
      return background(snapshot, event.locked);
    case "visibility":
      return background(snapshot, event.hidden);
    case "insert_response":
      return {
        ...snapshot,
        state: "insert_response",
        resume: {
          state: snapshot.state === "paused" ? snapshot.pausedFrom ?? "idle" : snapshot.state,
          index: snapshot.index,
          positionS: snapshot.positionS,
        },
        insert: { ...event.item, estado: "sonando" },
        volumeAudio: 1,
        volumeYoutube: 0,
        positionS: 0,
        itemElapsedS: 0,
        awaitingResume: false,
        needsUserGesture: false,
        message: null,
      };
    case "resume_itinerary":
      return resumeItinerary(snapshot);
    case "append_items": {
      const items = [...snapshot.items, ...event.items.map(asItem)];
      if (snapshot.state === "waiting_more") return begin({ ...snapshot, items, message: null }, snapshot.items.length);
      return { ...snapshot, items };
    }
    default:
      return snapshot;
  }
}

export type PlaybackView = {
  audible: "audio" | "youtube" | "both" | "none";
  youtubeVisible: boolean;
  videoId: string | null;
  audioUrl: string | null;
  volumeAudio: number;
  volumeYoutube: number;
  now: StationItem | null;
  next: StationItem | null;
};

export function playbackView(snapshot: StationSnapshot): PlaybackView {
  const current = snapshot.items[snapshot.index] ?? null;
  const upcoming = peek(snapshot, snapshot.index + (snapshot.state === "playing_youtube" || (current && isYoutubeItem(current)) ? 1 : 1));
  const next = peek(snapshot, snapshot.index + 1);
  const ytSource = !snapshot.voiceOnly
    ? current && isYoutubeItem(current)
      ? current
      : next && isYoutubeItem(next)
        ? next
        : upcoming && isYoutubeItem(upcoming)
          ? upcoming
          : null
    : null;
  const youtubeVisible = Boolean(ytSource) && snapshot.state !== "idle";
  let audible: PlaybackView["audible"] = "none";
  if (snapshot.state === "transitioning") audible = "both";
  else if (snapshot.state === "playing_youtube") audible = "youtube";
  else if (snapshot.state === "playing_hermes" || snapshot.state === "insert_response") audible = "audio";
  const audioItem =
    snapshot.state === "insert_response"
      ? snapshot.insert
      : current && !isYoutubeItem(current) && (snapshot.state === "playing_hermes" || snapshot.state === "transitioning")
        ? current
        : null;
  return {
    audible,
    youtubeVisible,
    videoId: ytSource?.source.video_id ?? null,
    audioUrl: audioItem?.source.url ?? audioItem?.source.kind === "stream" ? audioItem?.source.url ?? null : audioItem?.source.url ?? null,
    volumeAudio: snapshot.volumeAudio,
    volumeYoutube: snapshot.volumeYoutube,
    now: snapshot.state === "insert_response" ? snapshot.insert : current,
    next,
  };
}

function onTick(snapshot: StationSnapshot, positionS: number, elapsedS: number): StationSnapshot {
  if (snapshot.state === "paused" || snapshot.state === "idle" || snapshot.state === "waiting_more") return snapshot;
  const next: StationSnapshot = { ...snapshot, positionS, itemElapsedS: elapsedS };
  if (snapshot.state === "playing_youtube" && !snapshot.youtubeStarted && elapsedS >= AUTOPLAY_WAIT_S) {
    next.needsUserGesture = true;
    next.message = "Toca para seguir con la canción";
  }
  if (snapshot.state === "playing_hermes" || snapshot.state === "transitioning") {
    const item = snapshot.items[snapshot.index];
    if (item && item.duration_s > 0) {
      const fade = item.transition?.fade_out_s ?? 2;
      const remaining = item.duration_s - positionS;
      const nxt = peek(snapshot, snapshot.index + 1);
      if (remaining <= fade && remaining > 0 && nxt && isYoutubeItem(nxt) && !snapshot.voiceOnly) {
        const t = Math.min(1, Math.max(0, remaining / fade));
        next.state = "transitioning";
        next.volumeAudio = round3(t);
        next.volumeYoutube = round3(1 - t);
      }
    }
  }
  return next;
}

function setVoiceOnly(snapshot: StationSnapshot, enabled: boolean): StationSnapshot {
  const hint = enabled ? "Modo solo voz: se saltan las canciones de YouTube." : null;
  const next = { ...snapshot, voiceOnly: enabled, hint };
  const current = snapshot.items[snapshot.index];
  if (enabled && current && isYoutubeItem(current) && (snapshot.state === "playing_youtube" || snapshot.state === "transitioning")) {
    const items = withEstado(snapshot.items, current.id, "omitido");
    return begin(
      { ...next, items, skipped: [...snapshot.skipped, current.id] },
      snapshot.index + 1,
      true,
    );
  }
  return next;
}

function background(snapshot: StationSnapshot, hidden: boolean): StationSnapshot {
  if (!hidden) return { ...snapshot, screenLocked: false, hint: snapshot.voiceOnly ? snapshot.hint : null };
  if (snapshot.state === "playing_youtube" || (snapshot.state === "transitioning" && youtubeComing(snapshot))) {
    return {
      ...snapshot,
      state: "paused",
      pausedFrom: "playing_youtube",
      screenLocked: true,
      needsUserGesture: true,
      message: "Desbloquea para seguir con la música",
    };
  }
  if (snapshot.state === "playing_hermes" || snapshot.state === "insert_response") {
    return { ...snapshot, screenLocked: true, hint: "La voz sigue con la pantalla bloqueada." };
  }
  return { ...snapshot, screenLocked: true };
}

function resumeItinerary(snapshot: StationSnapshot): StationSnapshot {
  if (!snapshot.resume) {
    return { ...snapshot, state: "idle", awaitingResume: false, insert: null, message: null, volumeAudio: 0, volumeYoutube: 0 };
  }
  const point = snapshot.resume;
  const item = snapshot.items[point.index];
  let state: PlayerState = point.state;
  if (state === "transitioning" || state === "paused" || state === "insert_response") {
    state = item && isYoutubeItem(item) ? "playing_youtube" : "playing_hermes";
  }
  if (state === "waiting_more" || state === "idle") {
    state = item && isYoutubeItem(item) ? "playing_youtube" : item ? "playing_hermes" : "waiting_more";
  }
  return {
    ...snapshot,
    state,
    index: point.index,
    positionS: point.positionS,
    insert: null,
    resume: null,
    awaitingResume: false,
    message: null,
    volumeAudio: state === "playing_youtube" ? 0 : 1,
    volumeYoutube: state === "playing_youtube" ? 1 : 0,
    itemElapsedS: 0,
    youtubeStarted: false,
    needsUserGesture: false,
  };
}

function skipCurrent(snapshot: StationSnapshot, message: string): StationSnapshot {
  const item = snapshot.items[snapshot.index];
  if (!item) return { ...snapshot, message };
  const items = withEstado(snapshot.items, item.id, "omitido");
  return begin(
    { ...snapshot, items, skipped: [...snapshot.skipped, item.id], message },
    snapshot.index + 1,
    true,
  );
}

function begin(snapshot: StationSnapshot, index: number, keepMessage = false): StationSnapshot {
  let items = snapshot.items;
  const previous = items[snapshot.index];
  if (previous && previous.estado === "sonando" && snapshot.index !== index) {
    items = withEstado(items, previous.id, "hecho");
  }
  const skipped = [...snapshot.skipped];
  let cursor = index;
  while (cursor < items.length && snapshot.voiceOnly && isYoutubeItem(items[cursor])) {
    items = withEstado(items, items[cursor].id, "omitido");
    if (!skipped.includes(items[cursor].id)) skipped.push(items[cursor].id);
    cursor += 1;
  }
  if (cursor >= items.length) return finish({ ...snapshot, items, skipped }, keepMessage);
  const item = items[cursor];
  items = withEstado(items, item.id, "sonando");
  const yt = isYoutubeItem(item);
  return {
    ...snapshot,
    items,
    skipped,
    index: cursor,
    positionS: 0,
    itemElapsedS: 0,
    state: yt ? "playing_youtube" : "playing_hermes",
    volumeAudio: yt ? 0 : 1,
    volumeYoutube: yt ? 1 : 0,
    youtubeStarted: false,
    needsUserGesture: false,
    awaitingResume: false,
    pausedFrom: null,
    insert: snapshot.state === "insert_response" ? snapshot.insert : null,
    message: keepMessage ? snapshot.message : null,
  };
}

function finish(snapshot: StationSnapshot, keepMessage: boolean): StationSnapshot {
  if (snapshot.onEnd === "stop") {
    return {
      ...snapshot,
      state: "idle",
      volumeAudio: 0,
      volumeYoutube: 0,
      message: keepMessage ? snapshot.message : "Aquí termina la estación.",
    };
  }
  if (snapshot.onEnd === "loop_playlist") {
    const start = firstPlayable(snapshot.items, snapshot.voiceOnly);
    if (start === null) {
      return {
        ...snapshot,
        state: "waiting_more",
        volumeAudio: 0,
        volumeYoutube: 0,
        message: "No hay nada que repetir en el guion.",
      };
    }
    const reset = snapshot.items.map((item) => ({ ...item, estado: "pendiente" as ItemEstado }));
    return begin({ ...snapshot, items: reset }, start, keepMessage);
  }
  return {
    ...snapshot,
    state: "waiting_more",
    index: snapshot.items.length,
    volumeAudio: 0,
    volumeYoutube: 0,
    message: keepMessage ? snapshot.message : "Se acabó el guion. En cuanto haya más, sigue la estación.",
  };
}

function peek(snapshot: StationSnapshot, from: number): StationItem | null {
  for (let i = from; i < snapshot.items.length; i += 1) {
    const item = snapshot.items[i];
    if (snapshot.voiceOnly && isYoutubeItem(item)) continue;
    return item;
  }
  return null;
}

function firstPlayable(items: StationItem[], voiceOnly: boolean): number | null {
  for (let i = 0; i < items.length; i += 1) {
    if (voiceOnly && isYoutubeItem(items[i])) continue;
    return i;
  }
  return null;
}

function youtubeComing(snapshot: StationSnapshot): boolean {
  const next = peek(snapshot, snapshot.index + 1);
  return Boolean(next && isYoutubeItem(next));
}

function withEstado(items: StationItem[], id: string, estado: ItemEstado): StationItem[] {
  return items.map((item) => (item.id === id ? { ...item, estado } : item));
}

function asItem(item: GuionItem): StationItem {
  return { ...item, estado: item.estado ?? "pendiente" };
}

function isLive(state: PlayerState): boolean {
  return state === "playing_hermes" || state === "playing_youtube" || state === "transitioning" || state === "insert_response";
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export const AUTO_PLAY_WAIT_S = AUTOPLAY_WAIT_S;
