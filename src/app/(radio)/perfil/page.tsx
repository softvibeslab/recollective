"use client";

import { useEffect, useState } from "react";
import { useRadio } from "@/components/RadioProvider";

type Link = { id: string; etiqueta: string; scopes: string[]; creado_en: string; ultimo_uso: string | null; revocado_en: string | null };
type Playlist = { id: string; titulo: string; elegida_para_estacion: boolean; tracks: { titulo: string }[] };

export default function ProfilePage() {
  const { me, refresh } = useRadio();
  const [links, setLinks] = useState<Link[]>([]);
  const [mcp, setMcp] = useState("");
  const [fresh, setFresh] = useState<{ token: string; mcp: string } | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [quietStart, setQuietStart] = useState("23:00");
  const [quietEnd, setQuietEnd] = useState("07:00");
  const [scopes, setScopes] = useState({ publicar: true, lectura: true, escucha: true });

  async function load() {
    const data = await fetch("/api/profile/link").then((r) => r.json());
    setLinks(data.vinculos ?? []);
    setMcp(data.mcp ?? "");
    const lists = await fetch("/api/youtube/playlists").then((r) => r.json());
    setPlaylists(lists.playlists ?? []);
  }

  useEffect(() => {
    void load();
    if (me) {
      setQuietStart(me.user.quiet_start);
      setQuietEnd(me.user.quiet_end);
    }
  }, [me]);

  async function createLink() {
    const chosen = (Object.keys(scopes) as (keyof typeof scopes)[]).filter((key) => scopes[key]);
    const res = await fetch("/api/profile/link", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ etiqueta: "AgenticOS", scopes: chosen }),
    });
    const data = await res.json();
    setFresh({ token: data.token, mcp: data.mcp });
    await load();
  }

  async function connectYouTube() {
    const res = await fetch("/api/youtube/connect", { method: "POST" });
    const data = await res.json();
    if (data.url) location.href = data.url;
    else {
      await refresh();
      await load();
    }
  }

  async function allowWrite() {
    const res = await fetch("/api/youtube/write", { method: "POST" });
    const data = await res.json();
    if (data.url) location.href = data.url;
    else await refresh();
  }

  return (
    <div data-testid="screen-perfil">
      <div className="top"><h1>Perfil</h1>{me?.admin ? <a href="/admin">Panel de admin</a> : null}</div>
      <div className="row">
        <div className="thumb" style={{ borderRadius: "50%", background: "#0E3B2A", border: "1px solid rgba(195,247,230,0.16)" }} />
        <div className="tx"><b>{me?.user.nombre}</b><span>{me?.user.email}<br />ID: {me?.user.id}</span></div>
      </div>
      <h2>Vínculo con AgenticOS</h2>
      <p className="muted">El ID dice a quién. El token dice quién puede publicar. Se muestra una sola vez.</p>
      <p className="muted">MCP: {mcp || "…"}</p>
      <div className="stack">
        {(["publicar", "lectura", "escucha"] as const).map((scope) => (
          <label key={scope} className="check"><input type="checkbox" checked={scopes[scope]} onChange={(e) => setScopes({ ...scopes, [scope]: e.target.checked })} /> {scope}</label>
        ))}
        <button className="btn brand" type="button" data-testid="link-generate" onClick={() => void createLink()}>Generar vínculo</button>
      </div>
      {fresh ? (
        <div className="card">
          <b>Cópialo ahora. No vuelve a mostrarse.</b>
          <div className="token" data-testid="fresh-token">{fresh.token}</div>
          <p className="muted">URL: {fresh.mcp}</p>
        </div>
      ) : null}
      {links.map((link) => (
        <div className="row" key={link.id}>
          <div className="tx">
            <b>{link.revocado_en ? "Revocado" : "Activo"} · {link.etiqueta}</b>
            <span>{link.scopes.join(", ")} · último uso {link.ultimo_uso ? new Date(link.ultimo_uso).toLocaleString("es-MX") : "nunca"}</span>
          </div>
          {!link.revocado_en ? <button className="pill" type="button" onClick={() => void fetch(`/api/profile/link/${link.id}`, { method: "DELETE" }).then(load)}>Revocar</button> : null}
        </div>
      ))}
      <hr className="sep" />
      <h2>YouTube (solo lectura)</h2>
      <p className="muted">Primero solo pedimos ver tus playlists. El permiso para guardar en una playlist se pide aparte, aquí, si tú lo quieres.</p>
      <div className="stack">
        <button className="btn" type="button" data-testid="yt-connect" onClick={() => void connectYouTube()}>
          {me?.youtube?.conectado ? `Conectado · ${me.youtube.cuenta}` : "Conectar YouTube"}
        </button>
        {me?.youtube?.conectado ? <button className="btn ghost" type="button" onClick={() => void fetch("/api/youtube/disconnect", { method: "POST" }).then(() => refresh())}>Desconectar</button> : null}
        <button className="btn ghost" type="button" data-testid="yt-write" onClick={() => void allowWrite()}>
          {me?.youtube?.write_opt_in ? "Permiso de escritura activo" : "Permitir guardar en mis playlists"}
        </button>
      </div>
      {playlists.map((list) => (
        <button className="row" key={list.id} type="button" onClick={() => void fetch("/api/youtube/playlists", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: list.id }) }).then(load)}>
          <div className="tx"><b>{list.titulo}</b><span>{list.elegida_para_estacion ? "Playlist de la estación" : `${list.tracks.length} temas`}</span></div>
          <span>{list.elegida_para_estacion ? "●" : "○"}</span>
        </button>
      ))}
      <hr className="sep" />
      <h2>Avisos</h2>
      <p className="muted">En iPhone, las notificaciones web solo llegan si instalas la app en la pantalla de inicio (iOS 16.4 o más). Si no hay llaves VAPID, igual ves la campana dentro de la app.</p>
      <label className="field">Silencio desde</label>
      <input className="field" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} />
      <label className="field">hasta</label>
      <input className="field" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} />
      <button className="btn ghost" type="button" onClick={() => void fetch("/api/profile/quiet", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ quiet_start: quietStart, quiet_end: quietEnd }) })}>Guardar horario</button>
      <button className="btn" type="button" onClick={() => void enablePush()}>Avisarme de episodios nuevos</button>
      <button className="btn ghost" type="button" onClick={() => void fetch("/api/auth/logout", { method: "POST" }).then(() => (location.href = "/login"))}>Salir</button>
    </div>
  );
}

async function enablePush() {
  const key = await fetch("/api/push/subscribe").then((r) => r.json());
  if (!key.publicKey) {
    alert("Faltan las llaves VAPID. La campana de la app sí funciona.");
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(key.publicKey),
  });
  const json = sub.toJSON();
  await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
  alert("Listo. Te aviso cuando haya un episodio, fuera del horario silencioso.");
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}
