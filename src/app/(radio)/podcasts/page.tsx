"use client";

import { useMemo } from "react";
import { Wordmark } from "@/components/BrandMark";
import { IconPlay } from "@/components/Icons";
import { useRadio } from "@/components/RadioProvider";
import { formatDayLabel, formatDuration, SLOT_LABEL, type Slot } from "@/lib/format";
import type { Episode } from "@/lib/public-types";

const ORDER: Slot[] = ["manana", "tarde", "noche", "escuchas"];

export default function PodcastsPage() {
  const { episodes, playEpisode, episode, playing } = useRadio();
  const days = useMemo(() => groupByDay(episodes), [episodes]);

  return (
    <div data-testid="screen-podcasts">
      <div className="top">
        <div>
          <Wordmark size={22} />
          <h1 style={{ marginTop: 8 }}>Podcasts</h1>
        </div>
      </div>
      <p className="muted">Mañana, tarde y noche. Suenan en el mismo reproductor de la radio: si la estación está prendida, el episodio la apaga.</p>
      {days.map(([day, items]) => (
        <section key={day}>
          <div className="day">{formatDayLabel(day)}</div>
          {ORDER.filter((slot) => slot === "escuchas" ? items.some((ep) => ep.slot === "escuchas") : true).map((slot) => {
            const ep = items.find((item) => item.slot === slot);
            if (!ep) {
              return (
                <div className="row" key={slot}>
                  <div className="slot-mark">{slot.slice(0, 1).toUpperCase()}</div>
                  <div className="tx"><b>{SLOT_LABEL[slot]}</b><span>Aún no sale</span></div>
                </div>
              );
            }
            const on = episode?.id === ep.id && playing;
            return (
              <div className="row" key={ep.id} data-testid="podcast-row">
                <a className="slot-mark" href={`/biblioteca/${ep.id}`}>{SLOT_LABEL[ep.slot].slice(0, 1)}</a>
                <a className="tx" href={`/biblioteca/${ep.id}`}>
                  <b className="wrap">{ep.titulo}</b>
                  <span>
                    {SLOT_LABEL[ep.slot]} · {formatDuration(ep.duracion_s)}
                    {ep.origen === "demo" ? " · Demo" : ""}
                    {ep.escuchado ? " · Escuchado" : ""}
                  </span>
                </a>
                {ep.origen === "demo" ? <span className="tag demo">Demo</span> : null}
                <button className="pill" type="button" onClick={() => playEpisode(ep)} aria-label={`Reproducir ${ep.titulo}`}>
                  {on ? "⏸" : <IconPlay />}
                </button>
              </div>
            );
          })}
        </section>
      ))}
      {!days.length ? <p className="muted">Todavía no hay podcasts. Cuando radio-escucha publique el primero, aparece aquí.</p> : null}
      <p className="muted"><a href="/biblioteca">Buscar en la biblioteca</a></p>
    </div>
  );
}

function groupByDay(episodes: Episode[]) {
  const map = new Map<string, Episode[]>();
  for (const ep of episodes) {
    const key = ep.fecha_programa || ep.publicado_en.slice(0, 10);
    map.set(key, [...(map.get(key) ?? []), ep]);
  }
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}
