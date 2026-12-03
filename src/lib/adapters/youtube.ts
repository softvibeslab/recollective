import type { AppConfig } from "../config";

export type RemotePlaylist = {
  titulo: string;
  url_externa: string;
  tracks: { titulo: string; artista: string; video_id: string; duracion_s: number }[];
};

const MOCK: RemotePlaylist[] = [
  {
    titulo: "Vibes de la tarde",
    url_externa: "https://www.youtube.com/playlist?list=demo-tarde",
    tracks: [
      { titulo: "Tema de apertura", artista: "Demo", video_id: "M7lc1UVf-VE", duracion_s: 210 },
      { titulo: "Malecón", artista: "Los Agentes", video_id: "jNQXAC9IVRw", duracion_s: 200 },
    ],
  },
  {
    titulo: "Mañana suave",
    url_externa: "https://www.youtube.com/playlist?list=demo-manana",
    tracks: [{ titulo: "Café con agentes", artista: "Demo", video_id: "jNQXAC9IVRw", duracion_s: 180 }],
  },
];

export async function listRemotePlaylists(config: AppConfig, accessToken: string | null): Promise<RemotePlaylist[]> {
  if (config.youtubeMode === "mock" || !accessToken) return MOCK;
  const lists = await yt(accessToken, "playlists?part=snippet,contentDetails&mine=true&maxResults=25");
  const out: RemotePlaylist[] = [];
  for (const item of (lists.items ?? []) as { id: string; snippet?: { title?: string } }[]) {
    const tracks = await yt(accessToken, `playlistItems?part=snippet,contentDetails&maxResults=20&playlistId=${item.id}`);
    out.push({
      titulo: item.snippet?.title || "Playlist",
      url_externa: `https://www.youtube.com/playlist?list=${item.id}`,
      tracks: ((tracks.items ?? []) as { contentDetails?: { videoId?: string }; snippet?: { title?: string; videoOwnerChannelTitle?: string } }[]).map((track) => ({
        titulo: track.snippet?.title || "Video",
        artista: track.snippet?.videoOwnerChannelTitle || "",
        video_id: track.contentDetails?.videoId || "",
        duracion_s: 0,
      })),
    });
  }
  return out;
}

export async function addVideoToPlaylist(config: AppConfig, accessToken: string | null, playlistId: string, videoId: string): Promise<string> {
  if (config.youtubeMode === "mock" || !accessToken) return playlistId || "demo-guardadas";
  const res = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({
      snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } },
    }),
  });
  if (!res.ok) throw new Error(`YouTube respondió ${res.status} al guardar el video.`);
  return playlistId;
}

export async function refreshAccessToken(config: AppConfig, refreshToken: string): Promise<string> {
  const body = new URLSearchParams({
    client_id: config.googleClientId,
    client_secret: config.googleClientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) throw new Error("No pude renovar el acceso a YouTube.");
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Google no devolvió access_token.");
  return json.access_token;
}

async function yt(accessToken: string, query: string): Promise<{ items?: unknown[] }> {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${query}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`YouTube Data API respondió ${res.status}`);
  return (await res.json()) as { items?: unknown[] };
}

export const YOUTUBE_READONLY = "https://www.googleapis.com/auth/youtube.readonly";
export const YOUTUBE_WRITE = "https://www.googleapis.com/auth/youtube.force-ssl";
export { MOCK as MOCK_PLAYLISTS };
