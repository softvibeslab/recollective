import type { DatabaseSync } from "node:sqlite";
import type { AppConfig } from "./config";
import { newId, nowIso } from "./ids";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOTE_MAX = 280;

export class AccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccessError";
  }
}

export type AccessEntry = {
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

export type AccessAudit = {
  id: string;
  accion: "agregar" | "editar" | "quitar";
  email: string;
  actor: string;
  detalle: string;
  creado_en: string;
};

type EmailRow = {
  email: string;
  admin: number;
  nota: string;
  creado_en: string;
  creado_por: string;
};

/**
 * Copia una vez cada correo de ALLOWED_EMAILS y ADMIN_EMAILS.
 * INSERT OR IGNORE: no reescribe nota ni rol si la fila ya existe.
 * La autorización no depende de esta copia: en cada chequeo se une el entorno vivo con la tabla.
 */
export function seedAccessList(db: DatabaseSync, config: AppConfig) {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO allowed_emails (email, admin, nota, creado_en, creado_por)
     VALUES (?, ?, '', ?, 'entorno')`,
  );
  const now = nowIso();
  const admins = new Set(config.adminEmails);
  for (const email of envEmails(config)) {
    insert.run(email, admins.has(email) ? 1 : 0, now);
  }
}

export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254) return null;
  if (/[\s,;<>]/.test(email)) return null;
  if (!EMAIL_RE.test(email)) return null;
  return email;
}

export function envGrant(config: AppConfig, email: string): { allowed: boolean; admin: boolean } {
  const normalized = email.trim().toLowerCase();
  const admin = config.adminEmails.includes(normalized);
  const allowed = admin || config.allowedEmails.includes(normalized);
  return { allowed, admin };
}

export function emailMayEnter(db: DatabaseSync, config: AppConfig, email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if (envGrant(config, normalized).allowed) return true;
  return Boolean(db.prepare("SELECT 1 AS ok FROM allowed_emails WHERE email = ?").get(normalized));
}

export function emailIsAdmin(db: DatabaseSync, config: AppConfig, email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!emailMayEnter(db, config, normalized)) return false;
  if (envGrant(config, normalized).admin) return true;
  const row = db.prepare("SELECT admin FROM allowed_emails WHERE email = ?").get(normalized) as { admin: number } | undefined;
  return Boolean(row?.admin);
}

export function dropSessions(db: DatabaseSync, email: string): number {
  const info = db.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = ?)").run(email.trim().toLowerCase());
  return Number(info.changes ?? 0);
}

export function listAccess(db: DatabaseSync, config: AppConfig, actor: string): { accesos: AccessEntry[]; bitacora: AccessAudit[] } {
  const who = actor.trim().toLowerCase();
  const rows = new Map<string, EmailRow>();
  for (const item of db.prepare("SELECT email, admin, nota, creado_en, creado_por FROM allowed_emails").all() as EmailRow[]) {
    rows.set(item.email, item);
  }
  const emails = new Set<string>([...rows.keys(), ...envEmails(config)]);
  const accesos = [...emails].sort((a, b) => a.localeCompare(b, "es")).map((email) => toEntry(config, rows.get(email), email, who));
  const bitacora = (db.prepare(
    "SELECT id, accion, email, actor, detalle, creado_en FROM access_audit ORDER BY creado_en DESC, id DESC LIMIT 100",
  ).all() as AccessAudit[]);
  return { accesos, bitacora };
}

export function addAllowedEmail(
  db: DatabaseSync,
  config: AppConfig,
  actor: string,
  input: { email: string; admin?: boolean; nota?: string },
): AccessEntry {
  const email = mustEmail(input.email);
  const admin = mustBool(input.admin, false);
  const nota = cleanNote(input.nota);
  const who = mustActor(actor);
  if (envGrant(config, email).allowed || rowOf(db, email)) {
    throw new AccessError("Ese correo ya está en la lista.");
  }
  transaction(db, () => {
    db.prepare(
      `INSERT INTO allowed_emails (email, admin, nota, creado_en, creado_por) VALUES (?, ?, ?, ?, ?)`,
    ).run(email, admin ? 1 : 0, nota, nowIso(), who);
    writeAudit(db, "agregar", email, who, describeAdd(admin, nota));
  });
  return toEntry(config, rowOf(db, email), email, who);
}

export function updateAllowedEmail(
  db: DatabaseSync,
  config: AppConfig,
  actor: string,
  input: { email: string; admin?: boolean; nota?: string },
): AccessEntry {
  const email = mustEmail(input.email);
  const who = mustActor(actor);
  const current = rowOf(db, email);
  const env = envGrant(config, email);
  if (!current && !env.allowed) throw new AccessError("No encontré ese correo.");
  const nextAdmin = input.admin === undefined ? undefined : mustBool(input.admin, false);
  const nextNote = input.nota === undefined ? undefined : cleanNote(input.nota);
  const effectiveAdmin = env.admin || Boolean(current?.admin);
  const storedNote = current?.nota ?? "";

  if (nextAdmin === false && env.admin) {
    throw new AccessError("Este correo es admin por el .env. Ese rol no se quita desde el panel.");
  }
  if (nextAdmin === false && email === who) {
    throw new AccessError("No puedes quitarte el rol de admin.");
  }
  if (nextAdmin === false && effectiveAdmin && adminSet(db, config).size <= 1) {
    throw new AccessError("Tiene que quedar al menos un admin.");
  }

  const adminChanged = nextAdmin !== undefined && nextAdmin !== effectiveAdmin;
  const noteChanged = nextNote !== undefined && nextNote !== storedNote;
  if (!adminChanged && !noteChanged) return toEntry(config, current, email, who);

  const noteValue = nextNote === undefined ? storedNote : nextNote;
  transaction(db, () => {
    if (nextAdmin === false && adminSet(db, config).size <= 1 && (env.admin || Boolean(rowOf(db, email)?.admin))) {
      throw new AccessError("Tiene que quedar al menos un admin.");
    }
    const fresh = rowOf(db, email);
    const adminValue = nextAdmin === undefined ? (fresh ? Boolean(fresh.admin) : env.admin) : nextAdmin;
    if (fresh) {
      db.prepare("UPDATE allowed_emails SET admin = ?, nota = ? WHERE email = ?").run(adminValue ? 1 : 0, noteValue, email);
    } else {
      db.prepare(
        `INSERT INTO allowed_emails (email, admin, nota, creado_en, creado_por) VALUES (?, ?, ?, ?, 'entorno')`,
      ).run(email, adminValue ? 1 : 0, noteValue, nowIso());
    }
    writeAudit(db, "editar", email, who, describeEdit(effectiveAdmin, nextAdmin ?? effectiveAdmin, storedNote, noteValue));
  });
  return toEntry(config, rowOf(db, email), email, who);
}

export function removeAllowedEmail(db: DatabaseSync, config: AppConfig, actor: string, rawEmail: string): void {
  const email = mustEmail(rawEmail);
  const who = mustActor(actor);
  const current = rowOf(db, email);
  const env = envGrant(config, email);
  if (!current && !env.allowed) throw new AccessError("No encontré ese correo.");
  if (env.allowed) throw new AccessError("Este correo viene del .env y no se puede quitar desde el panel.");
  if (email === who) throw new AccessError("No puedes quitar tu propio correo.");
  transaction(db, () => {
    const admins = adminSet(db, config);
    if (admins.has(email) && admins.size <= 1) throw new AccessError("Tiene que quedar al menos un admin.");
    const sessions = dropSessions(db, email);
    db.prepare("DELETE FROM allowed_emails WHERE email = ?").run(email);
    const detalle = sessions > 0 ? "acceso revocado · sesiones cerradas" : "acceso revocado";
    writeAudit(db, "quitar", email, who, detalle);
  });
}

function envEmails(config: AppConfig): Set<string> {
  return new Set([...config.allowedEmails, ...config.adminEmails]);
}

function adminSet(db: DatabaseSync, config: AppConfig): Set<string> {
  const set = new Set(config.adminEmails);
  const rows = db.prepare("SELECT email FROM allowed_emails WHERE admin = 1").all() as { email: string }[];
  for (const row of rows) set.add(row.email);
  return set;
}

function rowOf(db: DatabaseSync, email: string): EmailRow | undefined {
  return db.prepare("SELECT email, admin, nota, creado_en, creado_por FROM allowed_emails WHERE email = ?").get(email) as EmailRow | undefined;
}

function toEntry(config: AppConfig, row: EmailRow | undefined, email: string, actor: string): AccessEntry {
  const env = envGrant(config, email);
  const admin = env.admin || Boolean(row?.admin);
  return {
    email,
    admin,
    nota: row?.nota ?? "",
    desde_env: env.allowed,
    admin_entorno: env.admin,
    creado_en: row?.creado_en ?? null,
    creado_por: row?.creado_por ?? null,
    es_tu_correo: email === actor,
    puede_borrar: !env.allowed && email !== actor && Boolean(row),
    puede_bajar_admin: admin && !env.admin && email !== actor,
  };
}

function mustEmail(raw: string): string {
  const email = normalizeEmail(raw || "");
  if (!email) throw new AccessError("El correo no es válido.");
  return email;
}

function mustActor(actor: string): string {
  const email = normalizeEmail(actor || "");
  if (!email) throw new AccessError("No pude identificar al admin que hace el cambio.");
  return email;
}

function mustBool(value: boolean | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new AccessError("El rol de admin tiene que ser sí o no.");
  return value;
}

function cleanNote(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new AccessError("La nota tiene que ser texto.");
  const note = value.replace(/\s+/g, " ").trim();
  if (note.length > NOTE_MAX) throw new AccessError("La nota no puede pasar de 280 caracteres.");
  return note;
}

function describeAdd(admin: boolean, nota: string): string {
  return nota ? `admin: ${admin ? "sí" : "no"} · nota: ${nota}` : `admin: ${admin ? "sí" : "no"}`;
}

function describeEdit(beforeAdmin: boolean, afterAdmin: boolean, beforeNote: string, afterNote: string): string {
  const parts: string[] = [];
  if (beforeAdmin !== afterAdmin) parts.push(`admin: ${beforeAdmin ? "sí" : "no"} → ${afterAdmin ? "sí" : "no"}`);
  if (beforeNote !== afterNote) parts.push("nota actualizada");
  return parts.join(" · ") || "sin cambios";
}

function writeAudit(db: DatabaseSync, accion: AccessAudit["accion"], email: string, actor: string, detalle: string) {
  db.prepare(
    "INSERT INTO access_audit (id, accion, email, actor, detalle, creado_en) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(newId("aud"), accion, email, actor, detalle, nowIso());
}

function transaction(db: DatabaseSync, run: () => void) {
  db.exec("BEGIN IMMEDIATE");
  try {
    run();
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* la transacción ya estaba cerrada */
    }
    throw error;
  }
}
