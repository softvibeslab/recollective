import type { AppConfig } from "./config";
import type { Store } from "./store";

export async function flushPush(store: Store, config: AppConfig, userId: string) {
  const notes = store.pendingPushes(userId);
  if (!notes.length) return { enviados: 0 };
  if (!config.vapidPublic || !config.vapidPrivate) return { enviados: 0, motivo: "sin_vapid" };
  const subs = store.listPush(userId);
  if (!subs.length) return { enviados: 0, motivo: "sin_suscripcion" };
  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails(config.vapidSubject, config.vapidPublic, config.vapidPrivate);
  const sent: string[] = [];
  for (const note of notes) {
    let ok = false;
    for (const sub of subs) {
      try {
        await webpush.sendNotification(sub, JSON.stringify({ title: note.titulo, body: note.cuerpo, url: note.href }));
        ok = true;
      } catch (error) {
        console.error("push_fallo", error instanceof Error ? error.message : "error");
      }
    }
    if (ok) sent.push(note.id);
  }
  store.markPushSent(sent);
  return { enviados: sent.length };
}
