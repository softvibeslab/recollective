import { getApp } from "@/lib/app";
import { handleMcp } from "@/lib/mcp";
import { flushPush } from "@/lib/push-flush";

export const dynamic = "force-dynamic";

/** Respaldo si el agente no puede usar MCP: el mismo token y las mismas herramientas. */
export async function POST(req: Request) {
  const { store, config } = getApp();
  const header = req.headers.get("authorization") || "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const body = (await req.json().catch(() => null)) as { tool?: string; arguments?: Record<string, unknown> } | null;
  if (!body?.tool) return Response.json({ error: "Falta tool." }, { status: 400 });
  const result = await handleMcp(store, token, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: body.tool, arguments: body.arguments ?? {} },
  });
  const auth = token ? store.authToken(token) : null;
  if (auth) await flushPush(store, config, auth.user.id);
  return Response.json(result.body, { status: result.status });
}
