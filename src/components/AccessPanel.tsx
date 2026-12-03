"use client";

import { useEffect, useState } from "react";

type Entry = {
  email: string;
  admin: boolean;
  nota: string;
  desde_env: boolean;
  admin_entorno: boolean;
  creado_en: string | null;
  creado_por: string | null;
  es_tu_correo: boolean;
  puede_borrar: boolean;
  puede_bajar_admin: boolean;
};

type Audit = {
  id: string;
  accion: "agregar" | "editar" | "quitar";
  email: string;
  actor: string;
  detalle: string;
  creado_en: string;
};

const ACCION: Record<Audit["accion"], string> = { agregar: "Agregó", editar: "Editó", quitar: "Quitó" };

function when(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("es-MX", { timeZone: "America/Cancun" });
}

export function AccessPanel() {
  const [accesos, setAccesos] = useState<Entry[]>([]);
  const [bitacora, setBitacora] = useState<Audit[]>([]);
  const [email, setEmail] = useState("");
  const [nota, setNota] = useState("");
  const [admin, setAdmin] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftNota, setDraftNota] = useState("");
  const [draftAdmin, setDraftAdmin] = useState(false);
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/accesos");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(data.error || "No pude cargar la lista.");
      setReady(true);
      return;
    }
    setAccesos(data.accesos ?? []);
    setBitacora(data.bitacora ?? []);
    setReady(true);
  }

  useEffect(() => { void load(); }, []);

  async function send(method: string, body: unknown) {
    setMessage("");
    const res = await fetch("/api/admin/accesos", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(data.error || "No se pudo guardar.");
      return false;
    }
    return true;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const ok = await send("POST", { email, admin, nota });
    if (!ok) return;
    setEmail("");
    setNota("");
    setAdmin(false);
    await load();
  }

  function startEdit(entry: Entry) {
    setEditing(entry.email);
    setDraftNota(entry.nota);
    setDraftAdmin(entry.admin);
    setMessage("");
  }

  async function saveEdit(entry: Entry) {
    const ok = await send("PATCH", { email: entry.email, admin: draftAdmin, nota: draftNota });
    if (!ok) return;
    setEditing(null);
    await load();
  }

  async function remove(entry: Entry) {
    if (!window.confirm(`¿Quitar el acceso de ${entry.email}? Su sesión deja de servir en la siguiente petición.`)) return;
    setMessage("");
    const res = await fetch(`/api/admin/accesos?email=${encodeURIComponent(entry.email)}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: entry.email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(data.error || "No se pudo quitar.");
      return;
    }
    await load();
  }

  if (!ready) return <p className="muted">Cargando accesos…</p>;

  return (
    <section data-testid="access-panel">
      <h2>Quién puede entrar</h2>
      <p className="muted">La lista que vale es la unión del .env y esta tabla. Un correo del .env entra siempre, aunque aquí se intente quitar, y no se borra desde el panel. Agregar, editar o quitar aplica en la siguiente petición, sin reiniciar.</p>
      <form className="card" onSubmit={(event) => void add(event)}>
        <label className="field">Correo</label>
        <input className="field" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label className="field">Nota</label>
        <input className="field" value={nota} maxLength={280} onChange={(event) => setNota(event.target.value)} />
        <label className="check"><input type="checkbox" checked={admin} onChange={(event) => setAdmin(event.target.checked)} /> Es admin</label>
        <button className="btn brand" type="submit">Agregar</button>
      </form>
      {message ? <p className="banner">{message}</p> : null}
      {accesos.map((entry) => (
        <div className="card" key={entry.email}>
          <b>{entry.email}</b>
          <div className="chips" style={{ marginTop: 8 }}>
            {entry.admin ? <span className="tag adm">admin</span> : null}
            {entry.desde_env ? <span className="tag env">del .env</span> : null}
            {entry.es_tu_correo ? <span className="tag">tú</span> : null}
          </div>
          {entry.nota ? <p className="muted">{entry.nota}</p> : null}
          <p className="meta">
            {entry.creado_en ? `Alta ${when(entry.creado_en)}` : "En el entorno"}
            {entry.creado_por ? ` · ${entry.creado_por === "entorno" ? "semilla del .env" : entry.creado_por}` : ""}
          </p>
          {editing === entry.email ? (
            <div className="stack">
              <label className="field">Nota</label>
              <input className="field" value={draftNota} maxLength={280} onChange={(event) => setDraftNota(event.target.value)} />
              <label className="check">
                <input
                  type="checkbox"
                  checked={draftAdmin}
                  disabled={entry.admin && !entry.puede_bajar_admin}
                  onChange={(event) => setDraftAdmin(event.target.checked)}
                />
                {" "}Es admin
              </label>
              {entry.admin && !entry.puede_bajar_admin ? (
                <p className="muted">{entry.admin_entorno ? "El .env lo deja como admin." : "No puedes quitarte el rol."}</p>
              ) : null}
              <button className="btn brand" type="button" onClick={() => void saveEdit(entry)}>Guardar</button>
              <button className="btn ghost" type="button" onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          ) : (
            <div className="stack">
              <button className="btn ghost" type="button" onClick={() => startEdit(entry)}>Editar</button>
              {entry.puede_borrar ? (
                <button className="btn warn" type="button" onClick={() => void remove(entry)}>Quitar</button>
              ) : (
                <p className="muted">{entry.desde_env ? "Viene del .env: no se puede quitar aquí." : "No puedes quitar tu propio correo."}</p>
              )}
            </div>
          )}
        </div>
      ))}
      <h2>Bitácora</h2>
      {bitacora.length === 0 ? <p className="muted">Todavía no hay movimientos. La semilla del .env no se anota.</p> : null}
      {bitacora.map((row) => (
        <div className="row" key={row.id}>
          <div className="tx">
            <b>{ACCION[row.accion] || row.accion} · {row.email}</b>
            <span>{row.actor} · {when(row.creado_en)}{row.detalle ? ` · ${row.detalle}` : ""}</span>
          </div>
        </div>
      ))}
    </section>
  );
}
