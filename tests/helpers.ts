import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createApp, type AppContext } from "../src/lib/app";

export function tempApp(): AppContext {
  const dataDir = mkdtempSync(path.join(tmpdir(), "radio-"));
  return createApp({
    dataDir,
    env: {
      ...process.env,
      APP_SECRET: "test-secret",
      AUTH_MODE: "mock",
      SEED_DEMO: "0",
      PUBLIC_URL: "http://localhost:3000",
      DATA_DIR: dataDir,
      ALLOWED_EMAILS: "agenticosvibes@gmail.com",
      ADMIN_EMAILS: "agenticosvibes@gmail.com",
      MOCK_HERMES_AUTOREPLY: "0",
      TTS_DAILY_CHAR_CAP: "80",
      TTS_MONTHLY_CREDIT_BUDGET: "200",
      LIVE_SEGMENT_MAX_DURATION_S: "30",
      LIVE_SEGMENT_MIN_INTERVAL_S: "60",
      LIVE_SEGMENT_MAX_PER_HOUR: "2",
    },
  });
}
