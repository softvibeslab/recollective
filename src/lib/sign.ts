import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { AppConfig } from "./config";

function key(config: AppConfig): Buffer {
  return scryptSync(config.appSecret, "radio-agenticos-v1", 32);
}

export function encryptString(config: AppConfig, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(config), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64url");
}

export function decryptString(config: AppConfig, payload: string): string {
  const buf = Buffer.from(payload, "base64url");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(config), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

export function signSession(config: AppConfig, sessionId: string): string {
  const sig = createHmac("sha256", config.appSecret).update(`sess:${sessionId}`).digest("base64url");
  return `${sessionId}.${sig}`;
}

export function verifySession(config: AppConfig, cookie: string | undefined): string | null {
  if (!cookie) return null;
  const dot = cookie.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = cookie.slice(0, dot);
  const sig = cookie.slice(dot + 1);
  const expected = createHmac("sha256", config.appSecret).update(`sess:${id}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return id;
}

export function signMedia(config: AppConfig, resource: string, exp: number): string {
  return createHmac("sha256", config.appSecret).update(`media:${resource}:${exp}`).digest("base64url");
}

export function verifyMedia(config: AppConfig, resource: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = signMedia(config, resource, exp);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function mediaUrl(config: AppConfig, resource: string, ttlSec: number): string {
  const exp = Date.now() + ttlSec * 1000;
  const sig = signMedia(config, resource, exp);
  const q = new URLSearchParams({ key: resource, exp: String(exp), sig });
  return `${config.publicUrl}/api/media/signed?${q.toString()}`;
}
