"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Isotipo, Wordmark } from "@/components/BrandMark";

function LoginForm() {
  const params = useSearchParams();
  const error = params.get("error");
  const [email, setEmail] = useState("agenticosvibes@gmail.com");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function enter(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    const res = await fetch("/api/auth/mock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    setPending(false);
    if (!res.ok) {
      setMessage(data.error || "No pude entrar.");
      return;
    }
    location.href = "/";
  }

  return (
    <div className="login">
      <form className="box" onSubmit={enter}>
        <Isotipo size={72} />
        <div style={{ marginTop: 16 }}><Wordmark size={42} /></div>
        <p className="byline">by Softvibes</p>
        <p className="eyebrow" style={{ marginTop: 18 }}>Radio</p>
        <h1 style={{ fontSize: 40, lineHeight: 0.95, letterSpacing: "-0.045em", margin: "8px 0 8px" }}>Menos prompts, más sistemas.</h1>
        <p className="muted">Tres podcasts al día, a las 8 AM, 3 PM y 7 PM, hora de Cancún. La cuenta es privada.</p>
        {error === "lista" ? <div className="banner">Esa cuenta de Google no está en la lista.</div> : null}
        {error === "google" ? <div className="banner">Google no está configurado o rechazó el acceso.</div> : null}
        <label className="field">Correo</label>
        <input className="field" value={email} onChange={(e) => setEmail(e.target.value)} inputMode="email" autoComplete="username" />
        <div className="stack" style={{ marginTop: 14 }}>
          <button className="big-btn" type="submit" disabled={pending} data-testid="login-submit">
            {pending ? "Entrando…" : "Entrar"}
          </button>
          <a className="btn ghost" href="/api/auth/google">Entrar con Google</a>
        </div>
        {message ? <p className="banner">{message}</p> : null}
        <p className="muted">En local, sin llaves, el botón de arriba entra en modo demo. Google real pide el cliente OAuth.</p>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
