"use client";

import { useEffect, useState } from "react";
import { AccessPanel } from "@/components/AccessPanel";
import { Wordmark } from "@/components/BrandMark";
import { useRadio } from "@/components/RadioProvider";

type Summary = {
  settings: {
    monthly_credit_budget: number;
    daily_char_cap: number;
    live_segment_max_duration_s: number;
    live_segment_min_interval_s: number;
    live_segment_max_per_hour: number;
    speed: number;
  };
  voces: { host: string; cohost: string; model: string; speed: number; edge_host: string; edge_cohost: string; proveedor: string };
  hoy: number;
  mes: number;
  restantes_hoy: number;
  restantes_mes: number;
  recientes: { creado_en: string; proveedor: string; caracteres: number; proposito: string; estado: string; duracion_s: number }[];
};

export default function AdminPage() {
  const { me } = useRadio();
  const [data, setData] = useState<Summary | null>(null);
  const [text, setText] = useState("Segmento corto de prueba para la estación de la tarde.");
  const [message, setMessage] = useState("");

  async function load() {
    const res = await fetch("/api/admin/tts");
    if (res.ok) setData(await res.json());
  }
  useEffect(() => { void load(); }, []);

  if (!me) return <p className="muted">Cargando…</p>;
  if (!me.admin) return <p>Esta vista es solo para la cuenta administradora.</p>;

  async function save(partial: Partial<Summary["settings"]>) {
    await fetch("/api/admin/tts", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...data!.settings, ...partial }) });
    await load();
  }

  return (
    <div data-testid="screen-admin">
      <Wordmark size={26} />
      <h1 style={{ marginTop: 10 }}>Admin</h1>
      <AccessPanel />
      <hr className="sep" />
      <h2>Presupuesto de voz</h2>
      {!data ? <p className="muted">Cargando presupuesto…</p> : null}
      {data ? <VoiceBudget data={data} text={text} setText={setText} message={message} save={save} load={load} setMessage={setMessage} /> : null}
    </div>
  );
}

function VoiceBudget({
  data, text, setText, message, save, load, setMessage,
}: {
  data: Summary;
  text: string;
  setText: (value: string) => void;
  message: string;
  save: (partial: Partial<Summary["settings"]>) => Promise<void>;
  load: () => Promise<void>;
  setMessage: (value: string) => void;
}) {
  const dayPct = Math.min(100, (data.hoy / Math.max(1, data.settings.daily_char_cap)) * 100);
  const monthPct = Math.min(100, (data.mes / Math.max(1, data.settings.monthly_credit_budget)) * 100);
  return (
    <div>
      <p className="muted">ElevenLabs {data.voces.model}. Host {data.voces.host}. Co-host {data.voces.cohost}. Velocidad {data.voces.speed}× con ffmpeg atempo. Si ElevenLabs falla, el respaldo es edge-tts ({data.voces.edge_host} / {data.voces.edge_cohost}). Proveedor activo: {data.voces.proveedor}. El tope cuenta caracteres, un proxy de los créditos.</p>
      <div className="card">
        <b>Hoy</b>
        <div className="meta">{data.hoy} de {data.settings.daily_char_cap} · quedan {data.restantes_hoy}</div>
        <div className="meter"><i style={{ width: `${dayPct}%` }} /></div>
      </div>
      <div className="card">
        <b>Este mes</b>
        <div className="meta">{data.mes} de {data.settings.monthly_credit_budget} · quedan {data.restantes_mes}</div>
        <div className="meter"><i style={{ width: `${monthPct}%` }} /></div>
      </div>
      <label className="field">Tope del día (caracteres)</label>
      <input className="field" type="number" defaultValue={data.settings.daily_char_cap} onBlur={(e) => void save({ daily_char_cap: Number(e.target.value) })} />
      <label className="field">Presupuesto mensual</label>
      <input className="field" type="number" defaultValue={data.settings.monthly_credit_budget} onBlur={(e) => void save({ monthly_credit_budget: Number(e.target.value) })} />
      <label className="field">Duración máxima de un segmento en vivo (s)</label>
      <input className="field" type="number" defaultValue={data.settings.live_segment_max_duration_s} onBlur={(e) => void save({ live_segment_max_duration_s: Number(e.target.value) })} />
      <label className="field">Intervalo mínimo entre segmentos (s)</label>
      <input className="field" type="number" defaultValue={data.settings.live_segment_min_interval_s} onBlur={(e) => void save({ live_segment_min_interval_s: Number(e.target.value) })} />
      <label className="field">Máximo por hora</label>
      <input className="field" type="number" defaultValue={data.settings.live_segment_max_per_hour} onBlur={(e) => void save({ live_segment_max_per_hour: Number(e.target.value) })} />
      <h2>Segmento de prueba</h2>
      <textarea className="field" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn brand" type="button" onClick={() => void fetch("/api/admin/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voice: "host", agregar_al_guion: true }) }).then(async (res) => {
        const body = await res.json();
        setMessage(res.ok ? `Generado (${body.caracteres} caracteres).` : body.message || body.error);
        await load();
      })}>Generar y sumar al guion</button>
      {message ? <p className="muted">{message}</p> : null}
      <h2>Movimientos</h2>
      {data.recientes.map((row, index) => (
        <div className="row" key={index}>
          <div className="tx"><b>{row.proposito} · {row.estado}</b><span>{row.caracteres} caracteres · {row.proveedor} · {new Date(row.creado_en).toLocaleString("es-MX", { timeZone: "America/Cancun" })}</span></div>
        </div>
      ))}
    </div>
  );
}
