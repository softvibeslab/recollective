"use client";

import { useEffect, useRef } from "react";

export type YtControls = {
  cue: (id: string) => void;
  play: () => void;
  pause: () => void;
  volume: (amount: number) => void;
  currentTime: () => number;
};

type Props = {
  videoId: string | null;
  onReady: (controls: YtControls) => void;
  onStarted: () => void;
  onEnded: () => void;
  onError: () => void;
  onBufferingTimeout: () => void;
};

let apiPromise: Promise<void> | null = null;

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve();
  apiPromise ??= new Promise((resolve) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve();
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    document.body.appendChild(script);
  });
  return apiPromise;
}

/**
 * Reproductor oficial de YouTube, visible y con controles.
 * No se extrae el audio ni se pasa por Web Audio.
 */
export function YouTubeDock({ videoId, onReady, onStarted, onEnded, onError, onBufferingTimeout }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const current = useRef<string | null>(null);
  const bufferTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlers = useRef({ onReady, onStarted, onEnded, onError, onBufferingTimeout });
  handlers.current = { onReady, onStarted, onEnded, onError, onBufferingTimeout };

  useEffect(() => {
    let dead = false;
    void loadYouTubeApi().then(() => {
      if (dead || !host.current || !window.YT) return;
      player.current = new window.YT.Player(host.current, {
        width: "100%",
        height: "200",
        playerVars: { rel: 0, controls: 1, fs: 1, playsinline: 1, origin: location.origin },
        events: {
          onReady: () => {
            const controls: YtControls = {
              cue: (id: string) => {
                if (current.current === id) return;
                current.current = id;
                player.current?.cueVideoById(id);
              },
              play: () => player.current?.playVideo(),
              pause: () => player.current?.pauseVideo(),
              volume: (amount: number) => player.current?.setVolume(Math.round(Math.min(1, Math.max(0, amount)) * 100)),
              currentTime: () => player.current?.getCurrentTime() ?? 0,
            };
            handlers.current.onReady(controls);
          },
          onStateChange: (event: { data: number }) => {
            if (bufferTimer.current) clearTimeout(bufferTimer.current);
            if (event.data === 1) handlers.current.onStarted();
            if (event.data === 0) handlers.current.onEnded();
            if (event.data === 3) {
              bufferTimer.current = setTimeout(() => handlers.current.onBufferingTimeout(), 8000);
            }
          },
          onError: () => handlers.current.onError(),
        },
      });
    });
    return () => {
      dead = true;
      player.current?.destroy();
      player.current = null;
    };
  }, []);

  return (
    <div className="yt" data-testid="youtube-dock">
      <div ref={host} className="yt-frame" />
      <div className="yt-note">YouTube visible{videoId ? ` · ${videoId}` : ""}. El audio no se extrae ni se retransmite.</div>
    </div>
  );
}
