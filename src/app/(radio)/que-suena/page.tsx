"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useRadio } from "@/components/RadioProvider";
import { MIC_TEXT } from "@/lib/consent";

type Job = {
  id: string;
  estado: string;
  creado_en: string;
  resultado: { tipo: string; titulo: string | null; artista: string | null; confianza: number | null; transcripcion: string | null } | null;
  hechos: { texto: string; fuente: string }[];
  respuesta: { texto: string; duracion_s: number; episode_id: string | null; tiene_audio: boolean } | null;
  pasos: { id: string; tipo: string; etiqueta: string; principal: boolean; estado: string; payload: Record<string, unknown> }[];
};

const LOCAL = [
  "Mientras Hermes piensa, el programa de las 3 sigue con agentes, VPS y el cierre de las 7.",
  "El clip dura unos segundos y se borra al día. No queda grabando el micrófono.",
];

function Recognize() {
  const radio = useRadio();
  const params = useSearchParams();
  const [phase, setPhase] = useState<"idle" | "consent" | "listening" | "waiting" | "ready">("idle");
  const [job, setJob] = useState<Job | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [factIndex, setFactIndex] = useState(0);
  const [note, setNote] = useState("");
  const rec = useRef<MediaRecorder | null>(null);
  const pending = useRef<"mic" | "demo" | null>(null);

  useEffect(() => {
    const id = params.get("job");
    if (!id) return;
    void fetch(`/api/recognize/${id}`).then(async (res) => {
      if (!res.ok) return;
      const data = await res.json();
      setJob(data.job);
      setPhase(data.job.respuesta ? "ready" : "waiting");
    });
  }, [params]);

  useEffect(() => {
    if (phase !== "waiting" || !job) return;
    const poll = setInterval(() => {
      void fetch(`/api/recognize/${job.id}`).then(async (res) => {
        const data = await res.json();
        setJob(data.job);
        if (data.job.respuesta) setPhase("ready");
      });
    }, 1500);
    const facts = setInterval(() => setFactIndex((n) => n + 1), 8000);
    return () => {
      clearInterval(poll);
      clearInterval(facts);
    };
  }, [phase, job?.id]);

  useEffect(() => {
    if (phase !== "listening") return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  function ensureConsent(next: "mic" | "demo") {
    if (radio.me?.consentimiento) return true;
    pending.current = next;
    setPhase("consent");
    return false;
  }

  async function accept() {
    await fetch("/api/consent/mic", { method: "POST" });
    await radio.refresh();
    const next = pending.current;
    pending.current = null;
    if (next === "demo") await runDemo();
    else if (next === "mic") await runMic();
    else setPhase("idle");
  }

  async function upload(blob: Blob | null, demo = false) {
    const form = new FormData();
    if (demo) form.set("demo", "1");
    if (blob) form.set("audio", blob, "clip.webm");
    const res = await fetch("/api/recognize", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) {
      setNote(data.error || "No pude identificar.");
      setPhase("idle");
      return;
    }
    const jobRes = await fetch(`/api/recognize/${data.job_id}`).then((r) => r.json());
    setJob(jobRes.job);
    setPhase("waiting");
  }

  async function startMic() {
    if (!ensureConsent("mic")) return;
    await runMic();
  }

  async function runMic() {
    setPhase("listening");
    setSeconds(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      rec.current = recorder;
      recorder.ondataavailable = (ev) => chunks.push(ev.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        void upload(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
      };
      recorder.start();
      setTimeout(() => recorder.state !== "inactive" && recorder.stop(), 10000);
    } catch {
      setNote("No hubo permiso de micrófono.");
      setPhase("idle");
    }
  }

  async function startDemo() {
    if (!ensureConsent("demo")) return;
    await runDemo();
  }

  async function runDemo() {
    setPhase("listening");
    setSeconds(0);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await upload(null, true);
  }

  function cancel() {
    rec.current?.stop();
    setPhase("idle");
  }

  async function acceptStep(stepId: string) {
    if (!job) return;
    const res = await fetch(`/api/recognize/${job.id}/steps/${stepId}`, { method: "POST" });
    const data = await res.json();
    if (data.url) window.open(data.url, "_blank", "noopener");
    if (data.copiar && navigator.clipboard) await navigator.clipboard.writeText(String(data.texto || ""));
    if (data.href) location.href = data.href;
    if (data.episode_id) location.href = `/biblioteca/${data.episode_id}`;
    setNote(data.nota || data.error || (data.copiar ? "Texto copiado. ClickUp no está conectado desde aquí." : "Listo."));
    const fresh = await fetch(`/api/recognize/${job.id}`).then((r) => r.json());
    setJob(fresh.job);
  }

  const facts = job?.hechos?.length ? job.hechos.map((fact) => fact.texto) : LOCAL;
  const fact = facts[factIndex % facts.length];
  const waited = job ? (Date.now() - new Date(job.creado_en).getTime()) / 1000 : 0;

  return (
    <div data-testid="screen-shazam">
      {phase === "idle" ? (
        <div className="listen">
          <div className="top"><h1>¿Qué suena?</h1></div>
          <button className="live-mark" type="button" data-testid="shazam" onClick={() => void startMic()}>🎙</button>
          <p>Toca para escuchar unos segundos. Hace falta tu permiso.</p>
          {radio.me?.runtime.recognitionProvider === "mock" ? (
            <button className="btn ghost" type="button" data-testid="demo-listen" onClick={() => void startDemo()}>Usar un clip de demostración</button>
          ) : null}
          {note ? <div className="banner">{note}</div> : null}
        </div>
      ) : null}
      {phase === "consent" ? (
        <div className="modal">
          <div className="sheet" data-testid="consent">
            <h2>Antes de encender el micrófono</h2>
            <p className="muted" style={{ whiteSpace: "pre-wrap" }}>{MIC_TEXT}</p>
            <div className="stack">
              <button className="btn brand" type="button" data-testid="consent-accept" onClick={() => void accept()}>Acepto y quiero continuar</button>
              <button className="btn ghost" type="button" onClick={() => setPhase("idle")}>Ahora no</button>
            </div>
          </div>
        </div>
      ) : null}
      {phase === "listening" ? (
        <div className="listen" data-testid="listening">
          <div className="top"><button className="btn ghost" type="button" onClick={cancel}>Cancelar</button><span className="pill on">MICRÓFONO</span></div>
          <div className="live-mark pulse">🎙</div>
          <b>Escuchando…</b>
          <div className="meta">Mantén el celular cerca de la fuente · 0:{String(Math.min(seconds, 12)).padStart(2, "0")} / 0:10</div>
          <div className="prog"><i style={{ width: `${Math.min(100, (seconds / 10) * 100)}%` }} /></div>
          <p className="muted">Solo se graban estos segundos y con tu permiso. El audio se envía a un identificador y a Hermes.</p>
        </div>
      ) : null}
      {phase === "waiting" && job ? (
        <div data-testid="waiting">
          <div className="top"><h1>Hermes está en ello</h1><span className="pill">~1 min</span></div>
          {job.resultado?.titulo ? (
            <div className="row"><div className="thumb cover escuchas" /><div className="tx"><b>Canción identificada</b><span>{job.resultado.titulo} · {job.resultado.artista} · {Math.round((job.resultado.confianza || 0) * 100)}%</span></div></div>
          ) : (
            <div className="row"><div className="tx"><b>Sigo intentando</b><span>{job.resultado?.transcripcion || "Todavía no hay una ficha."}</span></div></div>
          )}
          <div className="prog"><i style={{ width: `${Math.min(90, 20 + waited)}%` }} /></div>
          <p className="muted">Generando respuesta de audio…</p>
          <div className="fact"><b style={{ color: "#82E596" }}>Dato mientras esperas</b><br />{fact}</div>
          {waited > 120 && !job.respuesta ? <p className="muted">Va tardando más de 2 minutos. En cuanto haya texto, lo verás aquí sin bloquear el siguiente paso.</p> : null}
        </div>
      ) : null}
      {phase === "ready" && job?.respuesta ? (
        <div data-testid="response">
          <div className="top"><h1>Listo</h1><span className="tag r">RESPUESTA</span></div>
          {job.resultado?.titulo ? <div className="row"><div className="thumb cover escuchas" /><div className="tx"><b>Lo que sonaba</b><span>{job.resultado.titulo} · {job.resultado.artista}</span></div></div> : null}
          <div className="card">
            <b>Hermes te responde</b>
            <p>{job.respuesta.texto}</p>
            {job.respuesta.episode_id && job.respuesta.tiene_audio ? (
              <button className="play" type="button" onClick={() => {
                const ep = radio.episodes.find((item) => item.id === job.respuesta?.episode_id);
                if (ep) radio.playEpisode(ep);
                else location.href = `/biblioteca/${job.respuesta?.episode_id}`;
              }}>▶</button>
            ) : null}
          </div>
          {radio.stationOn ? (
            <button className="btn ghost" type="button" onClick={() => {
              if (!job.respuesta?.episode_id) return;
              radio.dispatch({
                type: "insert_response",
                item: {
                  id: job.id,
                  order: 99,
                  type: "insert_response",
                  title: "Respuesta",
                  duration_s: job.respuesta.duracion_s || 8,
                  source: { kind: "audio_url", url: `/api/episodes/${job.respuesta.episode_id}/audio` },
                },
              });
              location.href = "/en-vivo";
            }}>Oírla como inserto y pausar la estación</button>
          ) : null}
          <div className="day">SIGUIENTE PASO</div>
          <div className="stack">
            {job.pasos.map((step) => (
              <button key={step.id} className={step.principal ? "cta" : "btn ghost"} type="button" onClick={() => void acceptStep(step.id)}>
                {step.etiqueta}{step.estado !== "propuesto" ? ` · ${step.estado}` : ""}
              </button>
            ))}
          </div>
          {note ? <p className="muted">{note}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export default function RecognizePage() {
  return <Suspense><Recognize /></Suspense>;
}
