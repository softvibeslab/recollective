"use client";

import { useRadio } from "@/components/RadioProvider";
import { cancunParts, formatClock, formatDuration, greetingForHour, SHOW_LABEL, SLOT_LABEL } from "@/lib/format";
import type { Episode } from "@/lib/public-types";

function pick(episodes: Episode[]) {
  return episodes.find((ep) => !ep.escuchado) ?? episodes[0] ?? null;
}

export default function HomePage() {
  const radio = useRadio();
  const { me, episodes } = radio;
  const now = cancunParts();
  const featured = radio.episode ?? pick(episodes);
  const progress = featured && radio.episode?.id === featured.id && radio.duration ? radio.position / radio.duration : featured ? featured.posicion_s / Math.max(featured.duracion_s, 1) : 0;
  const slots = ["manana", "tarde", "noche"] as const;

  return (
    <div data-testid="screen-inicio">
      <div className="top">
        <h1>{me ? `${greetingForHour(now.hour)}, ${me.user.nombre.split(" ")[0]}` : "Radio"}</h1>
        <a className="icon-btn" href="/notificaciones" aria-label="Avisos" data-testid="bell">
          🔔{me?.unread ? <i className="badge">{me.unread}</i> : null}
        </a>
      </div>
      {me?.devSecret ? <div className="banner">Modo local. Cambia APP_SECRET antes de salir a internet.</div> : null}
      {featured ? (
        <>
          <div className={`cover ${featured.slot}`}>{SLOT_LABEL[featured.slot]}</div>
          <div className="title">{featured.titulo}</div>
          <div className="meta">{formatClock(featured.publicado_en)} · {formatDuration(featured.duracion_s)}{featured.escuchado ? " · Escuchado" : " · Nuevo"}</div>
          <div className="prog" aria-hidden><i style={{ width: `${Math.min(100, progress * 100)}%` }} /></div>
          <div className="times"><span>{formatDuration(radio.episode?.id === featured.id ? radio.position : featured.posicion_s)}</span><span>{formatDuration(featured.duracion_s)}</span></div>
          <div className="ctl">
            <button type="button" onClick={() => radio.skip(-15)}>↺15</button>
            <button className="play" type="button" data-testid="hero-play" onClick={() => (radio.episode?.id === featured.id ? radio.toggle() : radio.playEpisode(featured))}>
              {radio.playing && radio.episode?.id === featured.id ? "⏸" : "▶"}
            </button>
            <button type="button" onClick={() => radio.skip(30)}>↻30</button>
          </div>
        </>
      ) : (
        <div className="card">Todavía no hay episodios. Cuando el productor publique el primero, aparece aquí.</div>
      )}
      <div className="section">Para ti</div>
      {slots.map((slot) => {
        const ep = episodes.find((item) => item.slot === slot && item.fecha_programa === now.fecha);
        return (
          <a className="row" key={slot} href={ep ? `/biblioteca/${ep.id}` : "/biblioteca"}>
            <div className={`thumb cover ${slot}`} />
            <div className="tx">
              <b>{ep?.show_slug && ep.show_slug in SHOW_LABEL ? SHOW_LABEL[ep.show_slug as keyof typeof SHOW_LABEL] : SLOT_LABEL[slot]}</b>
              <span>{!ep ? "Aún no sale" : ep.escuchado ? "Escuchado" : "Listo para oír"}</span>
            </div>
          </a>
        );
      })}
    </div>
  );
}
