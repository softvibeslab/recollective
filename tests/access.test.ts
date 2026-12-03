import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { seedAccessList, normalizeEmail } from "../src/lib/access";
import { createApp, type AppContext } from "../src/lib/app";
import { isAllowedEmail, loadConfig } from "../src/lib/config";

const apps: AppContext[] = [];

afterEach(() => {
  for (const app of apps) app.db.close();
  apps.length = 0;
});

function open(env: Record<string, string> = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "radio-access-"));
  const app = createApp({
    dataDir,
    env: {
      APP_SECRET: "test-secret",
      AUTH_MODE: "mock",
      SEED_DEMO: "0",
      PUBLIC_URL: "http://localhost:3000",
      DATA_DIR: dataDir,
      ALLOWED_EMAILS: "dueno@ejemplo.com",
      ADMIN_EMAILS: "dueno@ejemplo.com",
      ...env,
    },
  });
  apps.push(app);
  return app;
}

describe("autorización y CRUD de correos", () => {
  it("normaliza y rechaza correos mal formados", () => {
    expect(normalizeEmail("  Invitado@Ejemplo.com ")).toBe("invitado@ejemplo.com");
    expect(normalizeEmail("a b@c.com")).toBeNull();
    expect(normalizeEmail("no-es-correo")).toBeNull();
    expect(normalizeEmail("a@b")).toBeNull();
    expect(normalizeEmail("a@b,c.com")).toBeNull();
    expect(normalizeEmail("")).toBeNull();
  });

  it("une el entorno y la base: el .env sigue entrando y un admin del entorno entra aunque no esté en ALLOWED_EMAILS", () => {
    const app = open({ ALLOWED_EMAILS: "oyente@ejemplo.com", ADMIN_EMAILS: "solo-admin@ejemplo.com" });
    expect(app.store.emailMayEnter("solo-admin@ejemplo.com")).toBe(true);
    expect(app.store.emailIsAdmin("solo-admin@ejemplo.com")).toBe(true);
    expect(app.store.emailMayEnter("oyente@ejemplo.com")).toBe(true);
    expect(app.store.emailIsAdmin("oyente@ejemplo.com")).toBe(false);
    expect(app.store.emailMayEnter("intruso@gmail.com")).toBe(false);
    const config = loadConfig({ ALLOWED_EMAILS: "oyente@ejemplo.com", ADMIN_EMAILS: "solo-admin@ejemplo.com" });
    expect(isAllowedEmail(config, "invitado@ejemplo.com")).toBe(false);
    app.store.addAccess("solo-admin@ejemplo.com", { email: "invitado@ejemplo.com", admin: true, nota: "  pareja  " });
    expect(app.store.emailMayEnter("invitado@ejemplo.com")).toBe(true);
    expect(app.store.emailIsAdmin("invitado@ejemplo.com")).toBe(true);
    expect(isAllowedEmail(config, "invitado@ejemplo.com")).toBe(false);
  });

  it("agrega en minúsculas, evita duplicados y anota la bitácora", () => {
    const app = open();
    const actor = "dueno@ejemplo.com";
    const added = app.store.addAccess(actor, { email: "  Invitado@Ejemplo.com ", nota: "de la casa", admin: false });
    expect(added.email).toBe("invitado@ejemplo.com");
    expect(added.nota).toBe("de la casa");
    expect(added.admin).toBe(false);
    expect(added.desde_env).toBe(false);
    expect(() => app.store.addAccess(actor, { email: "INVITADO@ejemplo.com" })).toThrow(/ya está en la lista/);
    expect(() => app.store.addAccess(actor, { email: "Dueno@ejemplo.com" })).toThrow(/ya está en la lista/);
    expect(() => app.store.addAccess(actor, { email: "mal" })).toThrow(/no es válido/);
    expect(() => app.store.addAccess(actor, { email: "largo@ejemplo.com", nota: "x".repeat(281) })).toThrow(/280/);
    const log = app.store.listAccess(actor).bitacora;
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ accion: "agregar", email: "invitado@ejemplo.com", actor });
  });

  it("no deja quitar un correo del .env, ni el propio, ni el último admin", () => {
    const app = open({ ALLOWED_EMAILS: "dueno@ejemplo.com,oyente@ejemplo.com", ADMIN_EMAILS: "" });
    const dueno = "dueno@ejemplo.com";
    app.store.addAccess(dueno, { email: "editor@ejemplo.com", admin: true });
    expect(() => app.store.removeAccess(dueno, "oyente@ejemplo.com")).toThrow(/viene del \.env/);
    expect(() => app.store.removeAccess("editor@ejemplo.com", "editor@ejemplo.com")).toThrow(/propio correo/);
    expect(() => app.store.updateAccess("editor@ejemplo.com", { email: "editor@ejemplo.com", admin: false })).toThrow(/rol de admin/);
    expect(() => app.store.updateAccess(dueno, { email: "editor@ejemplo.com", admin: false })).toThrow(/al menos un admin/);
    expect(() => app.store.removeAccess(dueno, "editor@ejemplo.com")).toThrow(/al menos un admin/);
    app.store.addAccess(dueno, { email: "segundo@ejemplo.com", admin: true });
    app.store.updateAccess(dueno, { email: "editor@ejemplo.com", admin: false, nota: "ya no edita" });
    expect(app.store.emailIsAdmin("editor@ejemplo.com")).toBe(false);
    expect(app.store.emailMayEnter("editor@ejemplo.com")).toBe(true);
    const edited = app.store.listAccess(dueno).accesos.find((item) => item.email === "editor@ejemplo.com");
    expect(edited?.nota).toBe("ya no edita");
    expect(edited?.puede_borrar).toBe(true);
  });

  it("no baja el rol de un admin que viene del entorno y no pisa la nota al volver a sembrar", () => {
    const app = open();
    const actor = "dueno@ejemplo.com";
    expect(() => app.store.updateAccess(actor, { email: actor, admin: false })).toThrow(/admin por el \.env/);
    app.store.updateAccess(actor, { email: actor, nota: "dueño" });
    const before = app.db.prepare("SELECT COUNT(*) AS n FROM allowed_emails").get() as { n: number };
    seedAccessList(app.db, app.config);
    const after = app.db.prepare("SELECT COUNT(*) AS n FROM allowed_emails").get() as { n: number };
    expect(after.n).toBe(before.n);
    const entry = app.store.listAccess(actor).accesos.find((item) => item.email === actor);
    expect(entry).toMatchObject({ nota: "dueño", desde_env: true, admin: true, puede_borrar: false, admin_entorno: true });
    const acciones = app.store.listAccess(actor).bitacora.map((row) => row.accion);
    expect(acciones).toEqual(["editar"]);
  });

  it("al quitar un correo cierra su sesión y el Bearer deja de servir hasta que vuelva a la lista", () => {
    const app = open();
    const actor = "dueno@ejemplo.com";
    app.store.addAccess(actor, { email: "invitado@ejemplo.com" });
    const user = app.store.upsertUser("invitado@ejemplo.com", "Invitado");
    const sessionId = app.store.createSession(user.id);
    const link = app.store.createLink(user.id, ["lectura"], "prueba");
    expect(app.store.userBySession(sessionId)?.email).toBe("invitado@ejemplo.com");
    expect(app.store.authToken(link.token)?.user.email).toBe("invitado@ejemplo.com");
    app.store.removeAccess(actor, "Invitado@Ejemplo.com");
    expect(app.store.userBySession(sessionId)).toBeNull();
    expect(app.store.authToken(link.token)).toBeNull();
    expect(app.store.emailMayEnter("invitado@ejemplo.com")).toBe(false);
    const gone = app.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(user.id) as { n: number };
    expect(gone.n).toBe(0);
    const quitar = app.store.listAccess(actor).bitacora[0];
    expect(quitar).toMatchObject({ accion: "quitar", actor, email: "invitado@ejemplo.com" });
    expect(quitar.detalle).toMatch(/sesiones cerradas/);
    app.store.addAccess(actor, { email: "invitado@ejemplo.com" });
    expect(app.store.authToken(link.token)?.user.email).toBe("invitado@ejemplo.com");
  });

  it("una sesión de alguien que ya no está en la unión no pasa el siguiente chequeo", () => {
    const app = open();
    const intruso = app.store.upsertUser("intruso@gmail.com", "Intruso");
    const sessionId = app.store.createSession(intruso.id);
    expect(app.store.userBySession(sessionId)).toBeNull();
    const left = app.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE id = ?").get(sessionId) as { n: number };
    expect(left.n).toBe(0);
  });

  it("migra una SQLite vieja sin perder usuarios y la segunda arrancada no duplica la semilla", () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), "radio-migrate-"));
    const legacy = new DatabaseSync(path.join(dataDir, "radio.sqlite"));
    legacy.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        nombre TEXT NOT NULL,
        creado_en TEXT NOT NULL,
        zona_horaria TEXT NOT NULL DEFAULT 'America/Cancun',
        quiet_start TEXT NOT NULL DEFAULT '23:00',
        quiet_end TEXT NOT NULL DEFAULT '07:00',
        push_enabled INTEGER NOT NULL DEFAULT 0,
        selected_playlist_id TEXT
      );
      INSERT INTO users (id, email, nombre, creado_en) VALUES ('usr_old', 'dueno@ejemplo.com', 'Roger', '2026-01-01T00:00:00.000Z');
    `);
    legacy.close();
    const env = {
      APP_SECRET: "test-secret",
      AUTH_MODE: "mock",
      SEED_DEMO: "0",
      PUBLIC_URL: "http://localhost:3000",
      DATA_DIR: dataDir,
      ALLOWED_EMAILS: "dueno@ejemplo.com",
      ADMIN_EMAILS: "dueno@ejemplo.com",
    };
    const first = createApp({ dataDir, env });
    apps.push(first);
    expect(first.store.userById("usr_old")?.nombre).toBe("Roger");
    expect(first.store.emailIsAdmin("dueno@ejemplo.com")).toBe(true);
    first.store.updateAccess("dueno@ejemplo.com", { email: "dueno@ejemplo.com", nota: "conservada" });
    first.db.close();
    apps.pop();
    const second = createApp({ dataDir, env: { ...env, ALLOWED_EMAILS: "dueno@ejemplo.com,nueva@ejemplo.com" } });
    apps.push(second);
    expect(second.store.userById("usr_old")?.nombre).toBe("Roger");
    const list = second.store.listAccess("dueno@ejemplo.com");
    expect(list.accesos.map((item) => item.email)).toEqual(["dueno@ejemplo.com", "nueva@ejemplo.com"]);
    expect(list.accesos[0]?.nota).toBe("conservada");
    expect(list.bitacora.filter((row) => row.accion === "agregar")).toHaveLength(0);
    const rows = second.db.prepare("SELECT COUNT(*) AS n FROM allowed_emails WHERE email = ?").get("dueno@ejemplo.com") as { n: number };
    expect(rows.n).toBe(1);
  });
});
