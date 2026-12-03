export const TZ = "America/Cancun";

export type Slot = "manana" | "tarde" | "noche" | "escuchas";
export type ShowSlug = "buenos-dias" | "tarde" | "cierre";

export const SLOT_LABEL: Record<Slot, string> = {
  manana: "Mañana",
  tarde: "Tarde",
  noche: "Noche",
  escuchas: "Escuchas",
};

export const SHOW_LABEL: Record<ShowSlug, string> = {
  "buenos-dias": "Buenos días · 8 AM",
  tarde: "Reporte · 3 PM",
  cierre: "Cierre del día · 7 PM",
};

/** Duración objetivo del productor, en segundos. */
export const SHOW_TARGET_S: Record<ShowSlug, number> = {
  "buenos-dias": 7 * 60,
  tarde: Math.round(5.5 * 60),
  cierre: 4 * 60,
};

export function cancunParts(date = new Date()): { fecha: string; hour: number; minute: number } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    fecha: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

export function greetingForHour(hour: number): string {
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

export function formatClock(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: TZ,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export function formatDayLabel(fecha: string, today = cancunParts().fecha): string {
  if (fecha === today) return "Hoy";
  const y = shiftFecha(today, -1);
  if (fecha === y) return "Ayer";
  const [year, month, day] = fecha.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day, 17, 0, 0));
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "short",
  }).format(utc);
}

export function shiftFecha(fecha: string, days: number): string {
  const [year, month, day] = fecha.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function formatProgress(position: number, duration: number): string {
  return `${formatDuration(position)} de ${formatDuration(duration)}`;
}

export function monthStartIso(date = new Date()): string {
  const { fecha } = cancunParts(date);
  const [y, m] = fecha.split("-");
  return `${y}-${m}-01T05:00:00.000Z`;
}

export function dayStartIso(date = new Date()): string {
  const { fecha } = cancunParts(date);
  return `${fecha}T05:00:00.000Z`;
}
