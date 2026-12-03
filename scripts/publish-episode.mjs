#!/usr/bin/env node
/**
 * Publica un episodio en Radio AgenticOS.
 *
 *   RADIO_MCP_URL=https://radio.softvibes.cloud/mcp \
 *   RADIO_MCP_TOKEN=rdo_... \
 *   node scripts/publish-episode.mjs \
 *     --mp3 ./2026-12-03_tarde.mp3 \
 *     --md  ./2026-12-03_tarde.md
 *
 * El nombre YYYY-MM-DD_(buenos-dias|tarde|cierre).mp3 define fecha y programa.
 * El .md se guarda como notas / transcripción. El MP3 no viaja dentro del MCP:
 * se pide una URL temporal, se sube con PUT y luego se llama publicar_episodio.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dry = args.includes("--dry-run");
const mp3 = opt("--mp3");
const md = opt("--md");
const url = opt("--url") || process.env.RADIO_MCP_URL;
const token = opt("--token") || process.env.RADIO_MCP_TOKEN;

if (!mp3 || !md) {
  console.error("Uso: node scripts/publish-episode.mjs --mp3 archivo.mp3 --md archivo.md [--titulo] [--resumen] [--dry-run]");
  process.exit(1);
}

const base = path.basename(mp3);
const match = /^(\d{4}-\d{2}-\d{2})_(buenos-dias|tarde|cierre)\.mp3$/i.exec(base);
if (!match) {
  console.error("El MP3 tiene que llamarse YYYY-MM-DD_buenos-dias.mp3, _tarde.mp3 o _cierre.mp3");
  process.exit(1);
}
const fecha = opt("--fecha") || match[1];
const show = (opt("--show") || match[2]).toLowerCase();
const titles = { "buenos-dias": "Buenos días · 8 AM", tarde: "Reporte de las 3 PM", cierre: "Cierre del día · 7 PM" };
const targets = { "buenos-dias": 420, tarde: 330, cierre: 240 };
const titulo = opt("--titulo") || titles[show];
const resumen = opt("--resumen") || "";
const guion = readFileSync(md, "utf8");
const bytes = readFileSync(mp3);
const sha256 = createHash("sha256").update(bytes).digest("hex");

const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration,bit_rate:stream=sample_rate,channels,codec_name", "-of", "json", mp3], { encoding: "utf8" });
let duration;
const warnings = [];
if (probe.status === 0) {
  const json = JSON.parse(probe.stdout);
  const stream = json.streams?.[0] ?? {};
  duration = Number(json.format?.duration || 0);
  const rate = Number(stream.sample_rate || 0);
  const channels = Number(stream.channels || 0);
  const bitrate = Number(json.format?.bit_rate || 0);
  if (stream.codec_name && stream.codec_name !== "mp3") warnings.push(`codec ${stream.codec_name}`);
  if (rate && rate !== 44100) warnings.push(`frecuencia ${rate}`);
  if (channels && channels !== 2) warnings.push(`${channels} canales`);
  if (bitrate && Math.abs(bitrate - 128000) > 20000) warnings.push(`bitrate ~${Math.round(bitrate / 1000)} kbps`);
  if (duration && Math.abs(duration - targets[show]) > 50) warnings.push(`dura ${Math.round(duration)} s; el objetivo de ${show} es ~${targets[show]} s`);
} else {
  warnings.push("ffprobe no pudo leer el archivo");
}

console.log(`Programa ${fecha} ${show} · ${titulo}`);
console.log(`MP3 ${bytes.length} bytes · sha256 ${sha256.slice(0, 12)}…`);
if (warnings.length) console.log("Avisos:", warnings.join("; "));
else console.log("Ficha técnica: MP3 44.1 kHz, estéreo, ~128 kbps.");
if (dry) {
  console.log("Dry-run: no se llamó al servidor.");
  process.exit(0);
}
if (!url || !token) {
  console.error("Faltan RADIO_MCP_URL y RADIO_MCP_TOKEN (o --url y --token).");
  process.exit(1);
}

let rpcId = 1;
async function rpc(name, arguments_) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: rpcId++, method: "tools/call", params: { name, arguments: arguments_ } }),
  });
  const text = await res.text();
  const json = text.trim().startsWith("event:") || text.includes("\ndata:")
    ? JSON.parse(text.split("\n").find((line) => line.startsWith("data:"))?.slice(5) || "{}")
    : JSON.parse(text);
  if (!res.ok || json.error) throw new Error(json.error?.message || text);
  const payload = json.result?.structuredContent ?? JSON.parse(json.result?.content?.[0]?.text || "{}");
  if (json.result?.isError) throw new Error(payload.error || "La herramienta falló");
  return payload;
}

const upload = await rpc("solicitar_subida_audio", {
  nombre_archivo: base,
  tipo_mime: "audio/mpeg",
  bytes: bytes.length,
  sha256,
});
const put = await fetch(upload.upload_url, { method: "PUT", headers: { "content-type": "audio/mpeg" }, body: bytes });
if (!put.ok) {
  console.error(await put.text());
  process.exit(1);
}
const published = await rpc("publicar_episodio", {
  idempotency_key: `${fecha}_${show}`,
  show,
  fecha,
  titulo,
  resumen,
  upload_id: upload.upload_id,
  duracion_s: duration ? Math.round(duration) : undefined,
  guion_md: guion,
  nombre_archivo: base,
});
console.log(published.ya_existia ? "Ya estaba publicado." : "Publicado.");
console.log(published.url_en_app);
if (published.advertencias?.length) console.log("Avisos del servidor:", published.advertencias.join(" | "));
