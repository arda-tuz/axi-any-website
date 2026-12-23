import { createHash } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Output } from "./command.ts";
import type { Site } from "./site.ts";
import { cachePath, readJson, writeJsonAtomic } from "./state.ts";

/**
 * The trail: the lists this tool printed last, kept on this computer, so that an item opened from one of them can
 * say where it stood: in which list, at which row, and what is above and below. A browser shows that because the
 * list stays behind the item; a command that ends has to remember it. It costs no request and says how old it is.
 */
interface Row {
  id: string;
  label: string;
}
interface Seen {
  view: string;
  command: string;
  at: string;
  rows: Row[];
  /** How many rows were printed, when more than are kept here. */
  shown?: number;
  /** The command for the rows below the last one, and for those above the first one. */
  more?: string;
  above?: string;
  /** A list paged by a cursor: the one its rows begin below, and the one of the rows that follow. They join two outputs of one list. */
  after?: string;
  next?: string;
}
/** What lies around the rows of an output that is not the whole list. */
export type Edges = Partial<Pick<Seen, "more" | "above" | "after" | "next">>;

const LISTS = 30;
const ROWS = 500;
const DAY = 86_400_000;
/** One file for each list: commands that run at the same time then never write over each other's note. */
const folder = (site: Site): string => cachePath(site, "trail");
/** The kept lists, the newest first. */
function kept(site: Site): Array<Seen & { file: string }> {
  let names: string[] = [];
  try {
    names = readdirSync(folder(site)).filter((name) => name.endsWith(".json"));
  } catch {
    // Nothing was kept yet.
  }
  return names
    .flatMap((name) => {
      const seen = readJson<Seen>(join(folder(site), name));
      return seen ? [{ ...seen, file: join(folder(site), name) }] : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
const short = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max).trimEnd()}...`);

let printed: Omit<Seen, "command" | "at"> | undefined;

/** `who` and `what` of a row, whatever its columns are called. */
export function labelOf(row: Record<string, unknown>): string {
  const pick = (...keys: string[]): string => keys.map((key) => row[key]).find((value): value is string => typeof value === "string" && value !== "" && value !== "-") ?? "";
  const [who, what] = [pick("by", "author", "from"), pick("title", "name", "text", "subject", "summary")];
  return short([who, what].filter(Boolean).join(": ").replace(/\s+/g, " "), 90);
}

/** Called by the list views: the rows that are about to be printed. A list with a shape of its own (a tree, a grouped view) calls it itself. */
export function noteRows(view: string, rows: unknown[], more: string | undefined, { above, after, next }: Omit<Edges, "more"> = {}): void {
  const known = (rows as Array<Record<string, unknown>>).flatMap((row) => {
    // A row without an `id` is named by its first column: the handle of a person.
    const id = row?.id ?? Object.values(row ?? {})[0];
    return (typeof id === "string" && id !== "" && id.length <= 200) || typeof id === "number" ? [{ id: String(id), label: labelOf(row) }] : [];
  });
  if (known.length) printed = { view, rows: known.slice(0, ROWS), ...(known.length > ROWS ? { shown: known.length } : {}), ...(more ? { more } : {}), ...(above ? { above } : {}), ...(after ? { after } : {}), ...(next ? { next } : {}) };
}

/** Members that hold rows, but not of the list that is on the screen. */
const BESIDE = new Set(["actions", "unavailable", "changed", "help"]);
/** A view built by hand never called `noteRows`: its rows are the first list of the output that says how a row is opened. */
function noteShown(output: Output): void {
  if (printed || typeof output.view !== "string" || output.open === undefined) return;
  const rows = Object.entries(output).find(([name, value]) => !BESIDE.has(name) && Array.isArray(value) && value.length > 0 && typeof value[0] === "object")?.[1] as unknown[] | undefined;
  if (rows) noteRows(output.view, rows, undefined);
}

/** Called once the command has worked. Never fails a command: without a trail an item only lacks its `place`. */
export function saveTrail(site: Site, command: string, output: Output): void {
  noteShown(output);
  if (!printed) return;
  const now: Seen = { ...printed, command, at: new Date().toISOString() };
  printed = undefined;
  try {
    writeJsonAtomic(join(folder(site), `${createHash("sha256").update(command).digest("hex").slice(0, 16)}.json`), now, 0o600);
    if (readdirSync(folder(site)).length > LISTS) for (const old of kept(site).slice(LISTS)) rmSync(old.file, { force: true });
  } catch {
    // The trail is a convenience.
  }
}

/** `place`: where the item stood in the list it was last seen in. Empty when no list of the last day held it. */
export function place(site: Site, id: string): Output {
  const lists = kept(site);
  for (const list of lists) {
    const at = list.rows.findIndex((row) => row.id === id);
    if (at < 0 || Date.now() - Date.parse(list.at) > DAY) continue;
    const say = (row: Row | undefined): string | undefined => row && [row.id, row.label].filter(Boolean).join(" ");
    // Past an edge: the output that went on there, when it was printed too, else the command that prints it.
    const before = at === 0 && list.after ? lists.find((one) => one.next === list.after)?.rows.at(-1) : undefined;
    const following = at === list.rows.length - 1 && list.next ? lists.find((one) => one.after === list.next)?.rows[0] : undefined;
    const cut = list.shown && at === list.rows.length - 1 ? `not kept: \`${list.command}\` shows the rest` : undefined;
    return {
      place: {
        in: `${list.view} (\`${list.command}\`, read ${list.at.slice(0, 16).replace("T", " ")} UTC)`,
        row: `${at + 1} of the ${list.shown ?? list.rows.length} shown`,
        above: say(list.rows[at - 1] ?? before) ?? (list.above ? `not shown there: \`${list.above}\`` : "nothing: it was the first row"),
        below: say(list.rows[at + 1] ?? following) ?? cut ?? (list.more ? `not shown yet: \`${list.more}\`` : "nothing: it was the last row"),
      },
    };
  }
  return {};
}
