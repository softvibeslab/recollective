"use client";

import { Isotipo, Wordmark } from "@/components/BrandMark";
import { useRadio } from "@/components/RadioProvider";
import { formatDuration } from "@/lib/format";
import { playbackView } from "@/lib/orchestrator";

const TAG: Record<string, string> = { hermes_segment: "h", song: "s", jingle: "j", podcast_episode: "h", insert_response: "r" };
const NAME: Record<string, string> = { hermes_segment: "VOZ", song: "CANCIÓN", jingle: "JINGLE", podcast_episode: "EPISODIO", insert_response: "RESPUESTA" };

export default function LivePage() {
  const radio = useRadio();
  const view = playbackView(radio.station);
  const station = radio.me?.estacion;

  return (
    <div data-testid="screen-envivo">
      <div className="top">
        <Wordmark size={26} />
        <span className="pill on">{radio.stationOn ? "EN VIVO" : "LISTA"}</span>
      </div>
      <div className={radio.stationOn ? "live-mark pulse" : "live-mark"}><Isotipo size={88} /></div>
      <div style={{ textAlign: "center" }}>
        <b>{view.now?.title || "La estación está en silencio"}</b>
        <div className="meta">{view.next ? `Sigue: ${view.next.title}` : "Sigue el guion de la tarde"}</div>
      </div>
      {radio.station.needsUserGesture ? (
        <button className="btn warn" type="button" data-testid="yt-gesture" onClick={() => radio.dispatch({ type: "user_gesture" })}>
          Toca para seguir con la canción
        </button>
      ) : null}
      {radio.station.message ? <div className="banner">{radio.station.message}</div> : null}
      {radio.station.hint ? <p className="muted">{radio.station.hint}</p> : null}
      {radio.station.awaitingResume ? (
        <button className="btn brand" type="button" onClick={() => radio.dispatch({ type: "resume_itinerary" })}>Retomar la estación</button>
      ) : null}
      <div className="stack" style={{ marginTop: 12 }}>
        <button className="btn brand" type="button" data-testid="power-station" onClick={() => radio.powerStation(!radio.stationOn)}>
          {radio.stationOn ? "Apagar" : "Prender"}
        </button>
        <button className={radio.station.voiceOnly ? "btn" : "btn ghost"} type="button" data-testid="voice-only" onClick={() => radio.setVoiceOnly(!radio.station.voiceOnly)}>
          {radio.station.voiceOnly ? "Modo solo voz activo" : "Modo solo voz"}
        </button>
        <a className="btn ghost" href="/que-suena">¿Qué suena?</a>
      </div>
      {station?.stream_url ? (
        <div className="card">
          <h2>Stream de voz</h2>
          <p className="muted">{station.stream_titulo || "Stream publicado"}. YouTube no entra en este flujo: si lo prendes, la estación se queda en solo voz.</p>
          <button className="btn ghost" type="button" onClick={() => radio.powerStation(true)}>El guion sigue mandando. El stream está registrado para la v2.</button>
        </div>
      ) : null}
      <div className="section">Ahora / sigue / después</div>
      <div className="tl">
        {radio.station.items.map((item, index) => (
          <div key={item.id} className={index === radio.station.index && radio.stationOn ? "i now" : "i"}>
            <span className={`tag ${TAG[item.type] || "h"}`}>{NAME[item.type] || item.type}</span>
            <span style={{ flex: 1 }}>{item.title}{item.estado === "omitido" ? " · omitida" : ""}</span>
            <span className="muted">{formatDuration(item.duration_s)}</span>
          </div>
        ))}
      </div>
      <p className="muted">El reproductor de YouTube queda visible, aquí abajo, cuando toca una canción o ya va de salida. No se esconde ni se le quita el audio para retransmitirlo.</p>
    </div>
  );
}
