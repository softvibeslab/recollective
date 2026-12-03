"use client";

import { useMemo, useState } from "react";
import { useRadio } from "@/components/RadioProvider";
import { formatDayLabel, formatDuration, formatProgress, SLOT_LABEL } from "@/lib/format";
import type { Episode } from "@/lib/public-types";

const FILTERS = [
  ["", "Todo"],
  ["manana", "Mañana"],
  ["tarde", "Tarde"],
  ["noche", "Noche"],
  ["escuchas", "Escuchas"],
] as const;

export default function LibraryPage() {
  const { episodes, playEpisode } = useRadio();
  const [slot, setSlot] = useState("");
  const [q, setQ] = useState("");
  const groups = useMemo(() => {
    const filtered = episodes.filter((ep) => (!slot || ep.slot === slot) && ep.titulo.toLowerCase().includes(q.toLowerCase()));
    const map = new Map<string, Episode[]>();
    for (const ep of filtered) {
      const key = ep.fecha_programa || ep.publicado_en.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), ep]);
    }
    return [...map.entries()];
  }, [episodes, slot, q]);

  return (
    <div data-testid="screen-biblioteca">
      <div className="top"><h1>Biblioteca</h1></div>
      <input className="search" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
      <div className="pills">
        {FILTERS.map(([id, label]) => (
          <button key={id} className={slot === id ? "pill on" : "pill"} type="button" onClick={() => setSlot(id)}>{label}</button>
        ))}
      </div>
      {groups.map(([day, items]) => (
        <div key={day}>
          <div className="day">{formatDayLabel(day).toUpperCase()}</div>
          {items.map((ep) => (
            <div className="row" key={ep.id} data-testid="episode-row">
              {!ep.escuchado ? <span className="dot" /> : <span style={{ width: 8 }} />}
              <a className={`thumb cover ${ep.slot}`} href={`/biblioteca/${ep.id}`} />
              <a className="tx" href={`/biblioteca/${ep.id}`}>
                <b>{ep.titulo}</b>
                <span>{ep.escuchado ? "Escuchado" : "Nuevo"} · {formatDuration(ep.duracion_s)}{ep.posicion_s > 1 && !ep.escuchado ? ` · ${formatProgress(ep.posicion_s, ep.duracion_s)}` : ""} · {SLOT_LABEL[ep.slot]}</span>
              </a>
              <button className="pill" type="button" onClick={() => playEpisode(ep)} aria-label={`Reproducir ${ep.titulo}`}>▶</button>
            </div>
          ))}
        </div>
      ))}
      {!groups.length ? <p className="muted">No hay episodios con ese filtro.</p> : null}
    </div>
  );
}
