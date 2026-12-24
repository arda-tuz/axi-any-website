import { join } from "node:path";
import { cachePath, dict, readJson, writeJsonAtomic, type Dict } from "axi-site-kit";
import { first, type Item } from "./items.ts";
import { site } from "./site.ts";

/**
 * What the menu of a list's row needs, kept on this computer for a day. YouTube gives the token of "Not interested" and "Remove
 * from watch history" only beside the row, and the home page is made anew for every request: the row that was just printed
 * would be gone from it.
 */
const DAY = 86_400_000;
const MOST = 2000;
interface Kept {
  at: number;
  tokens: Record<string, string>;
}
type Shelf = Record<string, Kept>;
const fileOf = (shelf: string): string => join(cachePath(site, "menus"), `${shelf}.json`);
const read = (shelf: string): Shelf => Object.fromEntries(Object.entries((readJson(fileOf(shelf)) as Shelf | undefined) ?? {}).filter(([, { at }]) => Date.now() - at < DAY));

export const tokensOf = (menu: Record<string, Dict>): Record<string, string> =>
  Object.fromEntries(Object.entries(menu).flatMap(([label, endpoint]) => {
    const token = first({ endpoint }, "feedbackEndpoint")?.feedbackToken;
    const back = first({ endpoint }, "undoFeedbackEndpoint")?.undoToken;
    return [...(typeof token === "string" ? [[label, token]] : []), ...(typeof back === "string" ? [[`undo ${label}`, back]] : [])];
  }));
export function keep(shelf: string, items: Item[]): void {
  const fresh = items.map((item) => [item.id, { at: Date.now(), tokens: tokensOf(item.menu) }] as const).filter(([, { tokens }]) => Object.keys(tokens).length);
  if (fresh.length) writeJsonAtomic(fileOf(shelf), Object.fromEntries([...Object.entries({ ...read(shelf), ...Object.fromEntries(fresh) })].slice(-MOST)));
}

/**
 * What this tool changed a moment ago: YouTube shows a new reply, a subscription or a video put into a playlist only some
 * seconds later. Until then the tool says what it did, not what the page still shows.
 */
const FRESH = 120_000;
export const did = (shelf: string, id: string, what = "yes"): void => writeJsonAtomic(fileOf(shelf), { ...read(shelf), [id]: { at: Date.now(), tokens: { what } } });
/** All of a shelf that is younger than two minutes, by id. */
export const lately = (shelf: string): Record<string, string> => Object.fromEntries(Object.entries(read(shelf)).flatMap(([id, { at, tokens }]) => (Date.now() - at < FRESH ? [[id, tokens.what ?? ""]] : [])));
export const undid = (shelf: string, gone: (id: string) => boolean): void => writeJsonAtomic(fileOf(shelf), Object.fromEntries(Object.entries(read(shelf)).filter(([id]) => !gone(id))));

/**
 * YouTube keeps its data in many copies, and a read can meet one that has not heard of the last change. Every answer to a
 * change therefore holds a token, which the page sends along with what it asks next: only a copy that knows the change then
 * answers. The newest token stands for the earlier ones, too, because each change is sent with the one before it.
 */
const TOKEN = "consistency";
let newest: { jar: string; until: number } | undefined;
export function heed(answer: unknown): void {
  const { encryptedTokenJarContents: jar, expirationSeconds } = dict(dict(dict(answer).responseContext).consistencyTokenJar);
  if (typeof jar !== "string") return;
  newest = { jar, until: Date.now() + Number(expirationSeconds ?? 600) * 1000 };
  writeJsonAtomic(fileOf(TOKEN), newest);
}
export function tokenJars(): Array<{ encryptedTokenJarContents: string }> | undefined {
  newest ??= (readJson(fileOf(TOKEN)) as typeof newest) ?? { jar: "", until: 0 };
  return newest.until > Date.now() ? [{ encryptedTokenJarContents: newest.jar }] : undefined;
}

/** The names of what was printed lately, so that a change can say in words what it is about without asking YouTube again. */
export function remember(rows: Array<{ id: string; title: string }>): void {
  const named = rows.filter(({ title }) => title && title !== "-");
  if (!named.length) return;
  const known = read("names");
  for (const { id } of named) delete known[id];
  writeJsonAtomic(fileOf("names"), Object.fromEntries([...Object.entries(known), ...named.map(({ id, title }) => [id, { at: Date.now(), tokens: { title: title.slice(0, 100) } }] as const)].slice(-MOST)));
}
export const nameOf = (id: string): string | undefined => read("names")[id]?.tokens.title;
export const quoted = (id: string): string => (nameOf(id) ? `${id} "${nameOf(id)}"` : id);

export const kept = (shelf: string, id: string): Record<string, string> => read(shelf)[id]?.tokens ?? {};
