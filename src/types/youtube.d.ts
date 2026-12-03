export {};

declare global {
  interface YTPlayer {
    playVideo(): void;
    pauseVideo(): void;
    loadVideoById(id: string): void;
    cueVideoById(id: string): void;
    setVolume(volume: number): void;
    getCurrentTime(): number;
    getPlayerState(): number;
    destroy(): void;
  }

  interface Window {
    YT?: {
      Player: new (el: string | HTMLElement, opts: unknown) => YTPlayer;
      PlayerState?: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}
