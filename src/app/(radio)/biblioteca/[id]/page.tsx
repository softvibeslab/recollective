"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { MarkdownView } from "@/components/MarkdownView";
import { useRadio } from "@/components/RadioProvider";
import { formatDayLabel, formatDuration, SLOT_LABEL } from "@/lib/format";
import type { Episode } from "@/lib/public-types";

const RATES = [1, 1.25, 1.5, 1.75, 2];

export default function EpisodePage() {
  const params = useParams<{ id: string }>();
  const radio = useRadio();
  const [episode, setEpisode] = useState<Episode | null>(null);

  useEffect(() => {
    void fetch(`/api/episodes/${params.id}`).then(async (res) => {
      if (!res.ok) return;
      const data = await res.json();
      setEpisode(data.episode);
    });
  }, [params.id]);

  if (!episode) return <p className="muted">Cargando episodio…</p>;
  const active = radio.episode?.id === episode.id;

  return (
    <div data-testid="screen-episodio">
      <a className="muted" href="/podcasts">← Podcasts</a>
      <div className={`cover ${episode.slot}`} style={{ marginTop: 12 }}>{SLOT_LABEL[episode.slot]}</div>
      <div className="title">{episode.titulo}</div>
      <div className="chips" style={{ marginTop: 8 }}>
        {episode.origen === "demo" ? <span className="tag demo">Demo</span> : null}
        <span className="tag">{SLOT_LABEL[episode.slot]}</span>
        {episode.fecha_programa ? <span className="tag">{formatDayLabel(episode.fecha_programa)}</span> : null}
        <span className="tag">{formatDuration(episode.duracion_s)}</span>
      </div>
      <p className="muted">{episode.resumen}</p>
      <div className="ctl">
        <button className="play" type="button" onClick={() => (active ? radio.toggle() : radio.playEpisode(episode))}>{active && radio.playing ? "⏸" : "▶"}</button>
      </div>
      <div className="chips">
        {RATES.map((rate) => (
          <button key={rate} className={radio.rate === rate ? "pill on" : "pill"} type="button" onClick={() => radio.setRate(rate)}>{rate}×</button>
        ))}
      </div>
      <p className="muted">La velocidad de aquí es del reproductor. El archivo ya viene a 1.3× si el productor lo pasó por ffmpeg.</p>
      {episode.capitulos?.length ? (
        <div className="card">
          <h2>Capítulos</h2>
          {episode.capitulos.map((chapter) => (
            <button key={chapter.titulo} className="row" type="button" onClick={() => radio.playEpisode(episode, chapter.inicio_s)} style={{ width: "100%" }}>
              <div className="tx"><b>{chapter.titulo}</b><span>{formatDuration(chapter.inicio_s)}</span></div>
            </button>
          ))}
        </div>
      ) : null}
      <button className="btn ghost" type="button" onClick={() => { radio.markHeard(); }}>Marcar como escuchado</button>
      <div className="card">
        <h2>Notas del programa</h2>
        <MarkdownView text={episode.transcripcion} />
      </div>
    </div>
  );
}
