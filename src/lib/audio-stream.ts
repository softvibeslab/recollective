import { createReadStream } from "node:fs";
import { statSync } from "node:fs";
import { Readable } from "node:stream";

export function streamFile(file: string, req: Request): Response {
  const size = statSync(file).size;
  const range = req.headers.get("range");
  const base = {
    "content-type": "audio/mpeg",
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "x-robots-tag": "noindex, nofollow, noarchive",
  };
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) return new Response("Rango inválido", { status: 416, headers: base });
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : size - 1;
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...base, "content-range": `bytes */${size}` } });
    }
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: { ...base, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
    });
  }
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(stream, { status: 200, headers: { ...base, "content-length": String(size) } });
}
