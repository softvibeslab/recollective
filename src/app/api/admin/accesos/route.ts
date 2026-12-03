import { getApp } from "@/lib/app";
import { AccessError } from "@/lib/access";
import { json, requireAdmin } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if (auth instanceof Response) return auth;
  const { store } = getApp();
  return json(store.listAccess(auth.user.email));
}

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json().catch(() => null)) as { email?: string; admin?: boolean; nota?: string } | null;
  if (!body || typeof body.email !== "string") return json({ error: "Falta el correo." }, 400);
  try {
    const acceso = getApp().store.addAccess(auth.user.email, { email: body.email, admin: body.admin, nota: body.nota });
    return json({ acceso }, 201);
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(req: Request) {
  const auth = await requireAdmin(req);
  if (auth instanceof Response) return auth;
  const body = (await req.json().catch(() => null)) as { email?: string; admin?: boolean; nota?: string } | null;
  if (!body || typeof body.email !== "string") return json({ error: "Falta el correo." }, 400);
  if (body.admin !== undefined && typeof body.admin !== "boolean") return json({ error: "El rol de admin tiene que ser sí o no." }, 400);
  try {
    const acceso = getApp().store.updateAccess(auth.user.email, { email: body.email, admin: body.admin, nota: body.nota });
    return json({ acceso });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(req: Request) {
  const auth = await requireAdmin(req);
  if (auth instanceof Response) return auth;
  const url = new URL(req.url);
  const body = (await req.json().catch(() => null)) as { email?: string } | null;
  const email = body?.email || url.searchParams.get("email") || "";
  if (!email) return json({ error: "Falta el correo." }, 400);
  try {
    getApp().store.removeAccess(auth.user.email, email);
    return json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}

function fail(error: unknown) {
  if (error instanceof AccessError) {
    const status = error.message.includes("ya está en la lista") ? 409 : 400;
    return json({ error: error.message }, status);
  }
  return json({ error: error instanceof Error ? error.message : "Error" }, 400);
}
