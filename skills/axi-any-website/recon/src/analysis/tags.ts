import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Type tags: values that say what kind of thing an entry of an answer is (`__typename`, `type`, `entryType`).
 * They are words of the API, not content. A fixture keeps them, because the code under test decides by them,
 * and a packet lists them, because a kind nobody reads is a row the command silently leaves out.
 */
const TAG_KEY = /^(?:__typename|typename|kind|type|[a-z]+(?:_t|T)ype|[a-z]+(?:_k|K)ind)$/;
const TAG_VALUE = /^[A-Za-z][A-Za-z_-]{1,59}$/;
export const isTag = (key: string, value: unknown): value is string => typeof value === "string" && TAG_KEY.test(key) && TAG_VALUE.test(value);

/** An entry id that begins with its kind (`tweet-123`, `cursor-bottom-9`): the words stay, the numbers are content. */
export const ENTRY_KEY = /^(?:entry|sort)_?id$/i;
export const isEntryId = (key: string, value: unknown): value is string => typeof value === "string" && ENTRY_KEY.test(key) && /^[a-z]+(?:-[a-z]+)*-\d+$/i.test(value);

export interface Tagged {
  /** `$.entries[].content.__typename` */
  path: string;
  /** Each kind and how often it was seen. */
  kinds: Map<string, number>;
}

/** Every tag of the values, by the place it sits in. */
export function tagsOf(values: unknown[]): Tagged[] {
  const found = new Map<string, Map<string, number>>();
  const walk = (v: unknown, path: string, depth: number): void => {
    if (depth > 60 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item, `${path}[]`, depth + 1);
      return;
    }
    for (const [key, item] of Object.entries(v)) {
      const tag = isTag(key, item) ? item : isEntryId(key, item) ? item.replace(/-\d+$/, "-<n>") : undefined;
      if (tag !== undefined) {
        const kinds = found.get(`${path}.${key}`) ?? new Map<string, number>();
        kinds.set(tag, (kinds.get(tag) ?? 0) + 1);
        found.set(`${path}.${key}`, kinds);
      } else walk(item, `${path}.${key}`, depth + 1);
    }
  };
  for (const value of values) walk(value, "$", 0);
  // Only where an entry can be of more than one kind, or sits in a list, does the kind decide anything.
  return [...found].filter(([path, kinds]) => kinds.size > 1 || path.includes("[]")).map(([path, kinds]) => ({ path, kinds }));
}

/** The text of every source file under the paths, to ask whether a word occurs in it. */
export function sourceText(paths: string[]): string {
  const parts: string[] = [];
  const read = (path: string): void => {
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path)) if (!/^(?:node_modules|dist|fixtures|\..*)$/.test(name)) read(join(path, name));
    } else if (/\.[cm]?[jt]sx?$/.test(path)) parts.push(readFileSync(path, "utf8"));
  };
  for (const path of paths) read(path);
  return parts.join("\n");
}

/** The kinds of the tags that the source never names. */
export function unread(tags: Tagged[], source: string): { path: string; kind: string; seen: number }[] {
  const named = (kind: string): boolean => new RegExp(`(?<![A-Za-z0-9])${kind.replace(/-<n>$/, "").replace(/[-]/g, "\\-")}(?![A-Za-z0-9])`).test(source);
  return tags.flatMap(({ path, kinds }) => [...kinds].filter(([kind]) => !named(kind)).map(([kind, seen]) => ({ path, kind, seen })));
}
