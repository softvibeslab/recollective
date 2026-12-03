import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadConfig, type AppConfig } from "./config";
import { SCHEMA } from "./schema";
import { createStore, type Store } from "./store";

export type AppContext = { config: AppConfig; db: DatabaseSync; store: Store };

let cached: AppContext | null = null;

export function createApp(options?: { dataDir?: string; env?: NodeJS.ProcessEnv }): AppContext {
  const config = loadConfig(options?.env);
  if (options?.dataDir) config.dataDir = options.dataDir;
  if (!config.dataDir) config.dataDir = path.join(process.cwd(), "data");
  mkdirSync(config.dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(config.dataDir, "radio.sqlite"));
  db.exec(SCHEMA);
  const store = createStore(db, config);
  return { config, db, store };
}

export function getApp(): AppContext {
  if (!cached) cached = createApp();
  return cached;
}

export function resetAppForTests() {
  cached?.db.close();
  cached = null;
}
