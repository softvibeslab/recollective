import { getApp } from "@/lib/app";
import { readUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await readUser();
  if (!user) return new Response("No autorizado", { status: 401 });
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  const stream = new ReadableStream({
    start(controller) {
      const send = () => {
        if (closed) return;
        const { store } = getApp();
        if (!store.emailMayEnter(user.email)) {
          closed = true;
          if (timer) clearInterval(timer);
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ logout: true })}\n\n`));
            controller.close();
          } catch {
            /* el cliente ya cerró el stream */
          }
          return;
        }
        const notes = store.listNotifications(user.id).filter((note) => !note.leida).slice(0, 5);
        const payload = { unread: store.unreadCount(user.id), avisos: notes };
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          closed = true;
          if (timer) clearInterval(timer);
        }
      };
      send();
      timer = setInterval(send, 3000);
    },
    cancel() {
      closed = true;
      if (timer) clearInterval(timer);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-robots-tag": "noindex",
    },
  });
}
