import { cachePath, dict, readJson, str, writeJsonAtomic, type Dict } from "axi-site-kit";
import { short } from "./ids.ts";
import { plain } from "./names.ts";
import { typesOf } from "./props.ts";
import { site } from "./site.ts";

/**
 * The types of the properties of rows this tool has just read, by page. A property is written in the form of its type, so without them
 * every `page set` would first read the page again. Kept for ten minutes and asked only for properties it knows: Notion refuses a value
 * in the form of another type, so a type that changed meanwhile can write nothing wrong.
 */
const MINUTES = 10;
const KEPT = 300;
interface Kept {
  at: number;
  types: Record<string, string>;
}
const file = (): string => cachePath(site, "types.json");
const read = (): Record<string, Kept> => dict(readJson(file())) as unknown as Record<string, Kept>;

export function rememberTypes(pages: Dict[]): void {
  const now = pages.filter((page) => str(page.id) && Object.keys(dict(page.properties)).length > 1).map((page) => [short(str(page.id)), { at: Date.now(), types: typesOf(page.properties) }] as const);
  if (!now.length) return;
  const mine = new Set<string>(now.map(([id]) => id));
  const old = Object.entries(read()).filter(([id, one]) => !mine.has(id) && one.at > Date.now() - MINUTES * 60_000);
  try {
    writeJsonAtomic(file(), Object.fromEntries([...old, ...now].slice(-KEPT)), 0o600);
  } catch {
    // Without it the next change reads the page first.
  }
}

/** The types of the page's properties, when it was read a moment ago and has every property that `given` (`<name>=<value>`) names. */
export function typesKept(id: string, given: string[]): Record<string, string> | undefined {
  const one = process.argv.includes("--fresh") ? undefined : read()[short(id)];
  if (!one || one.at < Date.now() - MINUTES * 60_000) return undefined;
  const names = Object.keys(one.types).map(plain);
  return given.every((item) => names.some((name) => plain(item).startsWith(`${name}=`))) ? one.types : undefined;
}
