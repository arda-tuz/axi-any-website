import { clip } from "../search/places.ts";
import { newest, unread } from "./commands.ts";

/** The number on the bell and the newest unread ones; both leave every notification as it is. */
export default async function home(): Promise<Record<string, unknown>> {
  const [count, notes] = await Promise.all([unread(), newest(3)]);
  return { unread_notifications: count.inbox, ...(notes.length ? { newest_unread: [...new Set(notes.slice(0, 3).map((one) => clip(String(one.text || one.what), 60)))].join("; ") } : {}) };
}
