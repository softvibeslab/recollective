"use client";

import { useEffect, useState } from "react";
import { useRadio } from "@/components/RadioProvider";

type Note = { id: string; titulo: string; cuerpo: string; href: string; leida: boolean; creado_en: string };

export default function NotesPage() {
  const { refresh } = useRadio();
  const [notes, setNotes] = useState<Note[]>([]);
  useEffect(() => {
    void fetch("/api/notifications").then(async (res) => setNotes((await res.json()).avisos ?? []));
  }, []);
  return (
    <div data-testid="screen-avisos">
      <div className="top"><h1>Avisos</h1>
        <button className="pill" type="button" onClick={() => void fetch("/api/notifications", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then(() => refresh())}>Marcar leídos</button>
      </div>
      {notes.map((note) => (
        <a className="row" key={note.id} href={note.href}>
          {!note.leida ? <span className="dot" /> : null}
          <div className="tx"><b>{note.titulo}</b><span>{note.cuerpo}</span></div>
        </a>
      ))}
      {!notes.length ? <p className="muted">Sin avisos. Cuando se publique un episodio, cae aquí y, si activaste push, también en el celular.</p> : null}
    </div>
  );
}
