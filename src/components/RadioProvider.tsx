"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { GuionItem } from "@/lib/guion";
import { createStation, playbackView, reduceStation, type StationEvent, type StationSnapshot } from "@/lib/orchestrator";
import type { Episode, Me } from "@/lib/public-types";
import { Isotipo } from "./BrandMark";
import { IconHome, IconLive, IconPlay, IconPodcast, IconProfile } from "./Icons";
import { YouTubeDock, type YtControls } from "./YouTubeDock";

type Api = {
  me: Me | null;
  episodes: Episode[];
  refresh: () => Promise<void>;
  episode: Episode | null;
  playing: boolean;
  position: number;
  duration: number;
  rate: number;
  playEpisode: (ep: Episode, at?: number) => void;
  toggle: () => void;
  seek: (s: number) => void;
  skip: (d: number) => void;
  setRate: (r: number) => void;
  markHeard: () => void;
  station: StationSnapshot;
  stationOn: boolean;
  dispatch: (event: StationEvent) => void;
  powerStation: (on?: boolean) => void;
  setVoiceOnly: (enabled: boolean) => void;
  toast: string | null;
};

const Ctx = createContext<Api | null>(null);
export function useRadio() {
  const value = useContext(Ctx);
  if (!value) throw new Error("Radio");
  return value;
}

export function RadioProvider({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytRef = useRef<YtControls | null>(null);
  const modeRef = useRef<"episode" | "station">("episode");
  const snapRef = useRef<StationSnapshot>(createStation([]));
  const startedRef = useRef(Date.now());
  const [me, setMe] = useState<Me | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRateState] = useState(1);
  const [station, setStation] = useState<StationSnapshot>(createStation([]));
  const [stationOn, setStationOn] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const saveAt = useRef(0);
  const syncKey = useRef("");

  const refresh = async () => {
    const ep = await fetch("/api/episodes").then((r) => r.json());
    setEpisodes(ep.episodes ?? []);
    const meRes = await fetch("/api/me");
    if (meRes.ok) setMe(await meRes.json());
  };

  useEffect(() => {
    let cancel = false;
    (async () => {
      const meRes = await fetch("/api/me");
      if (meRes.status === 401) {
        location.href = "/login";
        return;
      }
      const meJson = (await meRes.json()) as Me;
      if (cancel) return;
      setMe(meJson);
      const ep = await fetch("/api/episodes").then((r) => r.json());
      if (!cancel) setEpisodes(ep.episodes ?? []);
      const st = await fetch("/api/station/script").then((r) => r.json());
      if (!cancel && st.guion?.items) {
        const next = createStation(st.guion.items as GuionItem[], { onEnd: st.guion.on_end, voiceOnly: Boolean(st.estacion?.voice_only) });
        snapRef.current = next;
        setStation(next);
      }
      if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    })();
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!me) return;
    const badge = navigator as Navigator & { setAppBadge?: (count: number) => Promise<void> };
    if (badge.setAppBadge) badge.setAppBadge(me.unread).catch(() => undefined);
  }, [me]);

  useEffect(() => {
    const seen = { id: "" };
    const es = new EventSource("/api/events");
    es.onmessage = (ev) => {
      const data = JSON.parse(ev.data) as { logout?: boolean; unread: number; avisos: { id: string; titulo: string; tipo: string }[] };
      if (data.logout) {
        es.close();
        location.href = "/login?error=lista";
        return;
      }
      setMe((current) => (current ? { ...current, unread: data.unread } : current));
      const fresh = data.avisos?.[0];
      if (fresh && fresh.id !== seen.id && (fresh.tipo === "episodio_nuevo" || fresh.tipo === "respuesta_lista")) {
        seen.id = fresh.id;
        setToast(fresh.titulo);
      }
    };
    return () => es.close();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  function dispatch(event: StationEvent) {
    const next = reduceStation(snapRef.current, event);
    if (next.index !== snapRef.current.index || next.state !== snapRef.current.state) startedRef.current = Date.now();
    snapRef.current = next;
    setStation(next);
  }

  useEffect(() => {
    const timer = setInterval(() => {
      if (modeRef.current !== "station") return;
      const snap = snapRef.current;
      if (snap.state === "idle" || snap.state === "paused" || snap.state === "waiting_more") return;
      const audio = audioRef.current;
      const positionS = snap.state === "playing_youtube" ? ytRef.current?.currentTime() ?? snap.positionS : audio?.currentTime ?? snap.positionS;
      dispatch({ type: "tick", positionS, elapsedS: (Date.now() - startedRef.current) / 1000 });
    }, 400);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onVis = () => dispatch({ type: "visibility", hidden: document.hidden });
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    const yt = ytRef.current;
    if (!audio) return;
    if (modeRef.current !== "station" || !stationOn) {
      yt?.pause();
      return;
    }
    const view = playbackView(station);
    audio.volume = Math.min(1, Math.max(0, view.volumeAudio));
    yt?.volume(view.volumeYoutube);
    const key = `${station.state}|${station.index}|${view.audioUrl}|${view.videoId}|${view.audible}|${station.needsUserGesture}|${station.insert?.id ?? ""}`;
    if (syncKey.current === key) return;
    syncKey.current = key;
    const wantAudio = view.audible === "audio" || view.audible === "both";
    if (wantAudio && view.audioUrl) {
      if (audio.dataset.src !== view.audioUrl) {
        audio.dataset.src = view.audioUrl;
        audio.src = view.audioUrl;
      }
      if (station.itemElapsedS < 0.4 && station.positionS > 1 && Math.abs(audio.currentTime - station.positionS) > 1) {
        audio.currentTime = station.positionS;
      }
      if (!station.needsUserGesture) void audio.play().catch(() => undefined);
    } else if (!audio.paused && view.audible !== "both") audio.pause();
    if (yt && view.videoId) {
      yt.cue(view.videoId);
      if ((view.audible === "youtube" || view.audible === "both") && !station.needsUserGesture) yt.play();
      else yt.pause();
    } else yt?.pause();
  }, [station, stationOn]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      if (modeRef.current !== "episode") return;
      setPosition(audio.currentTime);
      setDuration(audio.duration || episode?.duracion_s || 0);
      if (episode && audio.currentTime - saveAt.current >= 10) {
        saveAt.current = audio.currentTime;
        void fetch(`/api/episodes/${episode.id}/progress`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ posicion_s: audio.currentTime }),
        });
      }
    };
    const onEnded = () => {
      if (modeRef.current === "station") dispatch({ type: "audio_ended" });
      else {
        setPlaying(false);
        if (episode) {
          void fetch(`/api/episodes/${episode.id}/progress`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ posicion_s: audio.duration || episode.duracion_s, escuchado: true }),
          }).then(() => refresh());
        }
      }
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("ended", onEnded);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("ended", onEnded);
    };
  }, [episode]);

  const playEpisode = (ep: Episode, at?: number) => {
    modeRef.current = "episode";
    setStationOn(false);
    dispatch({ type: "power_off" });
    const audio = audioRef.current;
    if (!audio) return;
    audio.dataset.src = `/api/episodes/${ep.id}/audio`;
    audio.src = audio.dataset.src;
    audio.playbackRate = rate;
    audio.currentTime = at ?? ep.posicion_s ?? 0;
    void audio.play().catch(() => undefined);
    setEpisode(ep);
    setPlaying(true);
    setPosition(audio.currentTime);
  };

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (modeRef.current === "station") {
      dispatch(station.state === "paused" ? { type: "resume" } : { type: "pause" });
      return;
    }
    if (!episode) return;
    if (audio.paused) {
      void audio.play();
      setPlaying(true);
    } else {
      audio.pause();
      setPlaying(false);
    }
  };

  const seek = (s: number) => {
    const audio = audioRef.current;
    if (!audio || modeRef.current !== "episode") return;
    audio.currentTime = s;
    setPosition(s);
  };

  const skip = (d: number) => seek(Math.max(0, (audioRef.current?.currentTime ?? 0) + d));

  const setRate = (r: number) => {
    setRateState(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
  };

  const markHeard = () => {
    if (!episode) return;
    void fetch(`/api/episodes/${episode.id}/progress`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ posicion_s: episode.duracion_s, escuchado: true }),
    }).then(() => refresh());
  };

  const powerStation = (on = true) => {
    if (!on) {
      setStationOn(false);
      modeRef.current = "episode";
      dispatch({ type: "power_off" });
      void fetch("/api/station", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ activa: false }) });
      return;
    }
    modeRef.current = "station";
    audioRef.current?.pause();
    setPlaying(false);
    setStationOn(true);
    startedRef.current = Date.now();
    dispatch({ type: "power_on" });
    void fetch("/api/station", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ activa: true }) });
  };

  const setVoiceOnly = (enabled: boolean) => {
    dispatch({ type: "set_voice_only", enabled });
    void fetch("/api/station", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voice_only: enabled }) });
  };

  const view = playbackView(station);
  const showYt = stationOn && view.youtubeVisible;
  const nav = [
    ["/", "Inicio", IconHome],
    ["/podcasts", "Podcasts", IconPodcast],
    ["/en-vivo", "En vivo", IconLive],
    ["/perfil", "Perfil", IconProfile],
  ] as const;

  const api: Api = {
    me, episodes, refresh, episode, playing, position, duration: duration || episode?.duracion_s || 0, rate,
    playEpisode, toggle, seek, skip, setRate, markHeard, station, stationOn, dispatch, powerStation, setVoiceOnly, toast,
  };

  return (
    <Ctx.Provider value={api}>
      <div className="app">
        {toast ? <div className="toast">{toast}</div> : null}
        <div className={showYt ? "main with-yt" : "main"}>{children}</div>
        <audio ref={audioRef} preload="none" />
        <div className="dock">
          {showYt ? (
            <YouTubeDock
              videoId={view.videoId}
              onReady={(controls) => {
                ytRef.current = controls;
              }}
              onStarted={() => dispatch({ type: "youtube_started" })}
              onEnded={() => dispatch({ type: "youtube_ended" })}
              onError={() => dispatch({ type: "youtube_error" })}
              onBufferingTimeout={() => dispatch({ type: "youtube_buffering_timeout" })}
            />
          ) : null}
          <div className="mini">
            <Isotipo size={36} />
            <div className="tx">
              <b>{stationOn ? view.now?.title || "Estación" : episode?.titulo || "Nada sonando"}</b>
              <span>{stationOn ? "En vivo" : episode ? (playing ? "Reproduciendo" : "En pausa") : "Elige un episodio"}</span>
            </div>
            <button className="play" type="button" onClick={toggle} aria-label={playing ? "Pausar" : "Reproducir"}>
              {stationOn ? (station.state === "paused" ? <IconPlay /> : "⏸") : playing ? "⏸" : <IconPlay />}
            </button>
          </div>
          <nav className="tabs">
            {nav.map(([href, label, Icon]) => (
              <a key={href} href={href} className={path === href || (href === "/podcasts" && path.startsWith("/biblioteca")) ? "on" : ""} data-testid={`nav-${label.toLowerCase().replace(" ", "")}`}>
                <Icon />
                {label}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </Ctx.Provider>
  );
}
