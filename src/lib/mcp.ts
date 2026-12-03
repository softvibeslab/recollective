import { publishPodcast } from "./ingest";
import type { Store } from "./store";
import { ToolError } from "./store";
import type { Scope } from "./store";
import type { ShowSlug, Slot } from "./format";

type JsonRpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const TOOLS: {
  name: string;
  scope: Scope;
  description: string;
  inputSchema: Record<string, unknown>;
}[] = [
  {
    name: "solicitar_subida_audio",
    scope: "publicar",
    description: "Pide una URL temporal para subir un MP3. No mandes el archivo dentro de esta llamada. El productor usa PUT sobre upload_url y luego publicar_episodio.",
    inputSchema: objectSchema({
      nombre_archivo: { type: "string" },
      tipo_mime: { type: "string", description: "audio/mpeg" },
      bytes: { type: "number" },
      sha256: { type: "string" },
    }),
  },
  {
    name: "publicar_episodio",
    scope: "publicar",
    description: "Publica un podcast de mañana, tarde o noche. El audio es upload_id (después de solicitar_subida_audio) o audio_url (https, se guarda en el volumen). Acepta guion_md o transcripcion. Shows: buenos-dias, tarde, cierre. Slots: manana, tarde, noche, escuchas.",
    inputSchema: objectSchema({
      idempotency_key: { type: "string" },
      slot: { type: "string" },
      show: { type: "string", description: "buenos-dias | tarde | cierre" },
      fecha: { type: "string", description: "YYYY-MM-DD" },
      titulo: { type: "string" },
      resumen: { type: "string" },
      upload_id: { type: "string", description: "Una de las dos fuentes: upload_id o audio_url." },
      audio_url: { type: "string", description: "URL http(s) pública del MP3. No uses la red privada del VPS." },
      duracion_s: { type: "number" },
      capitulos: { type: "array" },
      transcripcion: { type: "string" },
      guion_md: { type: "string", description: "Guion o notas del programa en Markdown." },
      nombre_archivo: { type: "string" },
      canciones_recomendadas: { type: "array" },
    }, ["titulo"]),
  },
  {
    name: "publicar_playlist",
    scope: "publicar",
    description: "Publica una playlist de referencias YouTube (ids, no audio). La app la cruza con el reproductor embebido.",
    inputSchema: objectSchema({
      proveedor: { type: "string" },
      url_externa: { type: "string" },
      titulo: { type: "string" },
      tracks: { type: "array" },
      elegir: { type: "boolean" },
    }, ["titulo"]),
  },
  {
    name: "publicar_guion",
    scope: "publicar",
    description: "Publica el guion JSON de la estación (schema_version 1). Las canciones solo llevan video_id de YouTube.",
    inputSchema: objectSchema({
      guion: { type: "object" },
      reemplaza: { type: "boolean" },
    }, ["guion"]),
  },
  {
    name: "publicar_stream",
    scope: "publicar",
    description: "Registra una URL de stream de voz (HLS, Icecast o MP3). No debe incluir música de YouTube.",
    inputSchema: objectSchema({
      stream_url: { type: "string" },
      stream_tipo: { type: "string" },
      titulo: { type: "string" },
      vigente_hasta: { type: "string" },
    }, ["stream_url"]),
  },
  {
    name: "estado_radio",
    scope: "lectura",
    description: "Estado de la radio del usuario vinculado: últimos episodios, playlist, estación y YouTube.",
    inputSchema: objectSchema({}),
  },
  {
    name: "ver_reproduccion",
    scope: "lectura",
    description: "Qué se escuchó y qué no. Solo lectura.",
    inputSchema: objectSchema({ desde: { type: "string" }, limite: { type: "number" } }),
  },
  {
    name: "reconocer_audio",
    scope: "escucha",
    description: "Reanaliza un upload_id ya subido (pista song, speech o auto). La captura del micrófono entra por la API de la app, no por aquí.",
    inputSchema: objectSchema({
      upload_id: { type: "string" },
      pista: { type: "string" },
    }, ["upload_id"]),
  },
  {
    name: "enviar_a_hermes",
    scope: "escucha",
    description: "Encola un trabajo para que el perfil radio-escucha lo recoja. No autentica contra Hermes.",
    inputSchema: objectSchema({ job_id: { type: "string" }, contexto: { type: "object" } }, ["job_id"]),
  },
  {
    name: "listar_trabajos_escucha",
    scope: "escucha",
    description: "Lista trabajos en_hermes con resultado, contexto y URL temporal del clip.",
    inputSchema: objectSchema({ estado: { type: "string" }, limite: { type: "number" } }),
  },
  {
    name: "tomar_trabajo_escucha",
    scope: "escucha",
    description: "Reserva un trabajo para evitar dos respuestas.",
    inputSchema: objectSchema({ job_id: { type: "string" } }, ["job_id"]),
  },
  {
    name: "publicar_dato_espera",
    scope: "escucha",
    description: "Agrega datos de espera con valor mientras se genera la respuesta.",
    inputSchema: objectSchema({ job_id: { type: "string" }, hechos: { type: "array" } }, ["job_id", "hechos"]),
  },
  {
    name: "publicar_respuesta",
    scope: "escucha",
    description: "Publica texto y, si ya se subió, el MP3 de la respuesta. Queda en el slot escuchas.",
    inputSchema: objectSchema({
      job_id: { type: "string" },
      texto: { type: "string" },
      upload_id: { type: "string" },
      duracion_s: { type: "number" },
      idempotency_key: { type: "string" },
    }, ["job_id"]),
  },
  {
    name: "siguiente_paso",
    scope: "escucha",
    description: "Publica CTAs. Tipos: deep_dive, clickup_task, followup, open_youtube, save_in_app, save_youtube_playlist.",
    inputSchema: objectSchema({ job_id: { type: "string" }, pasos: { type: "array" } }, ["job_id", "pasos"]),
  },
];

function objectSchema(properties: Record<string, unknown>, required: string[] = []) {
  return { type: "object", properties, required, additionalProperties: true };
}

export async function handleMcp(store: Store, token: string | null, message: JsonRpc, deps?: McpDeps) {
  if (!message || message.jsonrpc !== "2.0" || !message.method) {
    return { status: 400, body: rpcError(message?.id ?? null, -32600, "JSON-RPC inválido.") };
  }
  if (message.method === "initialize") {
    const requested = String((message.params?.protocolVersion as string) || "2025-03-26");
    const protocolVersion = requested === "2024-11-05" ? requested : "2025-03-26";
    return {
      status: 200,
      body: rpcOk(message.id ?? null, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "radio-agenticos", version: "1.1.0" },
        instructions:
          "Servidor MCP de Radio AgenticOS. Sube el MP3 con solicitar_subida_audio (PUT a upload_url) y luego publica con publicar_episodio, incluyendo guion_md. El token Bearer identifica al usuario. La app no guarda credenciales de Hermes: recoge trabajos con listar_trabajos_escucha.",
      }),
    };
  }
  if (message.method === "notifications/initialized" || message.method === "ping") {
    if (message.id === undefined) return { status: 202, body: null };
    return { status: 200, body: rpcOk(message.id, {}) };
  }
  const auth = token ? store.authToken(token) : null;
  if (!auth) return { status: 401, body: rpcError(message.id ?? null, -32001, "Token inválido o revocado.") };
  if (message.method === "tools/list") {
    const tools = TOOLS.filter((tool) => auth.scopes.includes(tool.scope)).map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema,
    }));
    return { status: 200, body: rpcOk(message.id ?? null, { tools }) };
  }
  if (message.method === "tools/call") {
    const params = message.params ?? {};
    const name = String(params.name ?? "");
    const args = (params.arguments as Record<string, unknown>) ?? {};
    const tool = TOOLS.find((item) => item.name === name);
    if (!tool) return { status: 200, body: rpcOk(message.id ?? null, fail(`Herramienta desconocida: ${name}`)) };
    if (!auth.scopes.includes(tool.scope)) {
      return { status: 200, body: rpcOk(message.id ?? null, fail(`El token no tiene el alcance ${tool.scope}.`)) };
    }
    try {
      const data = await executeTool(store, auth.user.id, name, args, deps);
      return { status: 200, body: rpcOk(message.id ?? null, ok(data)) };
    } catch (error) {
      const messageText = error instanceof Error ? error.message : "Error";
      return { status: 200, body: rpcOk(message.id ?? null, fail(messageText)) };
    }
  }
  return { status: 200, body: rpcError(message.id ?? null, -32601, `Método no soportado: ${message.method}`) };
}

export type McpDeps = {
  recognizeUpload?: (userId: string, uploadId: string, pista?: string) => Promise<unknown>;
};

async function executeTool(store: Store, userId: string, name: string, args: Record<string, unknown>, deps?: McpDeps) {
  switch (name) {
    case "solicitar_subida_audio":
      return store.requestUpload(userId, {
        nombre_archivo: str(args.nombre_archivo),
        tipo_mime: str(args.tipo_mime) || "audio/mpeg",
        bytes: num(args.bytes),
        sha256: str(args.sha256),
        proposito: "episodio",
      });
    case "publicar_episodio":
      return publishPodcast(store, userId, {
        idempotency_key: str(args.idempotency_key),
        slot: str(args.slot) as Slot | undefined,
        show: str(args.show) as ShowSlug | undefined,
        fecha: str(args.fecha),
        titulo: str(args.titulo) || "Episodio",
        resumen: str(args.resumen),
        upload_id: str(args.upload_id),
        audio_url: str(args.audio_url),
        duracion_s: num(args.duracion_s),
        capitulos: Array.isArray(args.capitulos) ? (args.capitulos as { titulo: string; inicio_s: number }[]) : [],
        transcripcion: str(args.transcripcion),
        guion_md: str(args.guion_md),
        nombre_archivo: str(args.nombre_archivo),
        origen: "programa",
      });
    case "publicar_playlist":
      return store.publishPlaylist(userId, {
        proveedor: str(args.proveedor) || "youtube",
        url_externa: str(args.url_externa),
        titulo: str(args.titulo) || "Playlist",
        tracks: Array.isArray(args.tracks) ? (args.tracks as { titulo?: string; artista?: string; video_id?: string; duracion_s?: number }[]) : [],
        elegir: Boolean(args.elegir),
      });
    case "publicar_guion":
      return store.publishGuion(userId, args.guion, args.reemplaza !== false);
    case "publicar_stream":
      return store.publishStream(userId, {
        stream_url: str(args.stream_url) || "",
        stream_tipo: str(args.stream_tipo),
        titulo: str(args.titulo),
        vigente_hasta: str(args.vigente_hasta),
      });
    case "estado_radio":
      return store.estadoRadio(userId);
    case "ver_reproduccion":
      return { items: store.verReproduccion(userId, str(args.desde), num(args.limite) || 50) };
    case "reconocer_audio":
      if (!deps?.recognizeUpload) throw new ToolError("El reconocimiento no está disponible en este proceso.");
      return deps.recognizeUpload(userId, str(args.upload_id) || "", str(args.pista));
    case "enviar_a_hermes":
      return store.enqueueHermes(userId, str(args.job_id) || "");
    case "listar_trabajos_escucha":
      return { trabajos: store.listJobs(userId, str(args.estado) || "en_hermes", num(args.limite) || 10) };
    case "tomar_trabajo_escucha":
      return store.takeJob(userId, str(args.job_id) || "");
    case "publicar_dato_espera": {
      const jobId = str(args.job_id) || "";
      if (!store.getJobBundle(userId, jobId)) throw new ToolError("Trabajo no encontrado.");
      return { aceptados: store.addFacts(jobId, (args.hechos as { texto: string; fuente?: string }[]) || []) };
    }
    case "publicar_respuesta":
      return store.publishResponse(userId, {
        job_id: str(args.job_id) || "",
        texto: str(args.texto),
        upload_id: str(args.upload_id),
        duracion_s: num(args.duracion_s),
        idempotency_key: str(args.idempotency_key),
      });
    case "siguiente_paso":
      return { ids: store.setNextSteps(userId, str(args.job_id) || "", (args.pasos as { tipo: string; etiqueta: string; payload?: unknown; principal?: boolean }[]) || []) };
    default:
      throw new ToolError("Herramienta no implementada.");
  }
}

function ok(data: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false };
}

function fail(message: string) {
  return { content: [{ type: "text", text: JSON.stringify({ error: message }) }], isError: true };
}

function rpcOk(id: string | number | null, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function mcpResponse(accept: string | null, status: number, body: unknown): Response {
  if (status === 202 || body === null) return new Response(null, { status: 202 });
  const headers = new Headers();
  const wantsSse = (accept || "").includes("text/event-stream") && !(accept || "").includes("application/json");
  if (wantsSse) {
    headers.set("content-type", "text/event-stream; charset=utf-8");
    headers.set("cache-control", "no-store");
    return new Response(`event: message\ndata: ${JSON.stringify(body)}\n\n`, { status, headers });
  }
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

export { TOOLS };
