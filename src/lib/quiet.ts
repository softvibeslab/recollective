import { cancunParts } from "./format";

export function inQuietHours(date: Date, start: string, end: string): boolean {
  const { hour, minute } = cancunParts(date);
  const current = hour * 60 + minute;
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === null || e === null || s === e) return false;
  if (s < e) return current >= s && current < e;
  return current >= s || current < e;
}

function toMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** El aviso de una respuesta que la persona acaba de pedir sí se envía de noche. */
export function shouldPush(tipo: string, quiet: boolean): boolean {
  if (tipo === "respuesta_lista" || tipo === "reconocimiento") return true;
  return !quiet;
}
