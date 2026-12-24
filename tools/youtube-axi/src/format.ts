import { site } from "./site.ts";
import type { Item } from "./items.ts";

export const BIN = site.bin;
export type Row = Record<string, string | number>;
export const OPEN_VIDEO = `\`${BIN} video view <id>\``;
export const OPEN_CHANNEL = `\`${BIN} channel view <id>\``;
export const OPEN_ANY = `by \`kind\`: video, short, live: \`${BIN} video view <id>\`; playlist, mix: \`${BIN} playlist view <id>\`; channel: \`${BIN} channel view <id>\`; post: \`${BIN} post view <id>\``;
export const watchPage = (id: string): string => `${site.origin}/watch?v=${id}`;
export const listPage = (id: string): string => `${site.origin}/playlist?list=${id}`;
export const channelPage = (id: string, tab = ""): string => `${site.origin}/${id.startsWith("@") ? id : `channel/${id}`}${tab ? `/${tab}` : ""}`;

/** `1:02:03` or `754` as seconds. */
export function seconds(text: string): number | undefined {
  if (!/^\d+(:\d\d?){0,2}(\.\d+)?$/.test(text)) return undefined;
  return text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}
export function clock(value: number): string {
  const all = Math.floor(value);
  const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

const TEXT = 160;
export const short = (text: string, full: boolean, most = TEXT): string => {
  const flat = full ? text : text.replace(/\s+/g, " ").trim();
  return full || flat.length <= most ? flat || "-" : `${flat.slice(0, most).trimEnd()}... (${text.length} chars)`;
};

/** A thing of a list as a table row. An empty field is `-`: YouTube says nothing there. */
export const itemRow = (item: Item, full: boolean): Row => ({
  id: item.id,
  kind: item.kind,
  title: item.kind === "post" ? short(item.title, full) : item.title || "-",
  by: item.by || "-",
  channel: item.by_id || "-",
  length: item.length || "-",
  views: item.views || "-",
  when: item.when || "-",
  watched: item.watched || "-",
  note: item.note || "-",
  section: item.section || "-",
  text: short(item.text, full),
  entry: item.entry || "-",
});
