import { cursorView, flagBool, flagList, flagString, pageFlags, pagePaging, pickFields, usage, walkNotes, walkPages, type Command, type Dict, type FlagSpec, type Output, type Parsed, type PositionalSpec } from "axi-site-kit";
import { BIN, type Row } from "./format.ts";
import { site } from "./site.ts";

/**
 * A list of Threads as a command. The page gives its lists in parts with a cursor; `walkPages` of the kit reads them to
 * the wanted length, and this adds what all of them share: `--full`, `--fields`, `--all`, and the words around the rows.
 */
export interface Listed {
  /** Which list this is, with every choice that makes it another one. */
  list: string;
  /** What it is and its order. */
  view: string;
  ask: (cursor: string | null, missing: number | undefined) => Promise<unknown>;
  rows: (answer: Dict) => Array<Row | undefined>;
  /** Only these rows are printed. A part without any of them is not the end of the list. */
  keep?: (row: Row) => boolean;
  /** Absent: Threads gives the whole list at once. */
  next?: (answer: Dict) => string | null | undefined;
  page: string;
  tabs?: string;
  open: string;
  /** This command with everything that chooses this list. */
  command: string;
  emptyScope?: string;
  total?: (answer: Dict) => number | undefined;
  /** For rows that are not all of one kind: how many of those that Threads counts are there, and how many it counts. */
  counted?: (rows: Row[]) => { got: number; counts: number; of: string };
  extra?: (answer: Dict, rows: Row[]) => Output;
  /** What takes requests of its own once the rows are known: the pictures of the posts. */
  after?: (rows: Row[]) => Promise<Output>;
  help?: string[];
}
export interface ListSpec {
  path: string;
  summary: string;
  name: string;
  noun: string;
  nouns?: string;
  /** What one part of the page's list holds: "20 posts". */
  per: string;
  /** The columns, for `--fields`. */
  columns: string[];
  /** Columns that are printed only when `--fields` asks for them. */
  more?: string[];
  positionals?: PositionalSpec[];
  flags?: FlagSpec[];
  examples: string[];
  notes?: string[];
}

const FULL: FlagSpec = { name: "full", type: "boolean", desc: "Whole texts, not their beginning" };

export function defineList(spec: ListSpec, plan: (parsed: Parsed, full: boolean) => Promise<Listed>): Command {
  const all: FlagSpec = { name: "all", type: "boolean", desc: "The whole list, down to its end" };
  const fields: FlagSpec = { name: "fields", type: "list", value: "<columns>", desc: `Only these columns (id is always there): ${[...spec.columns, ...(spec.more ?? [])].join(", ")}` };
  return {
    spec: { path: spec.path, screen: "list", kind: "read", summary: spec.summary, ...(spec.positionals ? { positionals: spec.positionals } : {}), flags: [...(spec.flags ?? []), all, FULL, fields, ...pageFlags(spec.per)], notes: spec.notes ?? [], examples: spec.examples },
    run: async (parsed) => {
      const { limit, after } = pagePaging(parsed, 2000);
      const wanted = flagList(parsed, "fields");
      const known = ["id", ...spec.columns, ...(spec.more ?? [])];
      const wrong = wanted.filter((name) => !known.includes(name));
      if (wrong.length) usage(`no column ${wrong.join(", ")}`, [`Columns: ${known.join(", ")}`]);
      const full = flagBool(parsed, "full");
      const everything = flagBool(parsed, "all");
      const listed = await plan(parsed, full);
      const read = await walkPages<Dict, Row>(site, {
        list: listed.list,
        limit,
        after,
        all: everything,
        ask: async (cursor, missing) => (await listed.ask(cursor, missing)) as Dict,
        rows: (answer) => listed.rows(answer).filter((row): row is Row => row !== undefined),
        id: (row) => String(row.id),
        ...(listed.keep ? { keep: listed.keep } : {}),
        next: (answer) => listed.next?.(answer),
      });
      const again = [listed.command, everything ? "--all" : limit === undefined ? "" : `--limit ${limit}`, full ? "--full" : "", wanted.length ? `--fields ${wanted.join(",")}` : ""].filter(Boolean).join(" ");
      const total = !read.first || after ? undefined : (listed.total?.(read.first) ?? (listed.next ? undefined : listed.rows(read.first).filter(Boolean).length));
      // Threads counts more than it names: `whole list` would be wrong.
      const unnamed: Output = total !== undefined && read.next === undefined && total > read.rows.length ? { showing: `all ${read.rows.length} Threads gives here; it counts ${total}` } : {};
      const counted = read.next === undefined && !after ? listed.counted?.(read.rows) : undefined;
      if (counted && counted.got < counted.counts) Object.assign(unnamed, { showing: `all ${read.rows.length} Threads gives here, ${counted.got} of them ${counted.of}; it counts ${counted.counts}` });
      const later = read.rows.length ? await listed.after?.(read.rows) : undefined;
      return cursorView({
        name: spec.name,
        noun: spec.noun,
        ...(spec.nouns ? { nouns: spec.nouns } : {}),
        view: listed.view,
        rows: pickFields(read.rows, wanted.length ? wanted : spec.columns, ["id"]),
        ...(total !== undefined && total >= read.rows.length ? { total } : read.next === undefined && !after ? { total: read.rows.length } : {}),
        after,
        next: read.next,
        page: listed.page,
        ...(listed.tabs ? { tabs: listed.tabs } : {}),
        open: listed.open,
        moreCommand: again,
        ...(listed.emptyScope ? { emptyScope: listed.emptyScope } : {}),
        extra: { ...(read.rows.length ? unnamed : {}), ...walkNotes(read), ...(read.first ? listed.extra?.(read.first, read.rows) : {}), ...later },
        ...(listed.help && read.rows.length ? { help: listed.help } : {}),
      });
    },
  };
}

/** The views beside this one, this one marked, with the command that opens each. */
export const tabRow = (current: string, tabs: Array<[name: string, command: string]>): string => tabs.map(([name, command]) => (name === current ? `${name} (this one)` : `${name}: \`${BIN} ${command}\``)).join(", ");

/** A value as one shell word. */
export const word = (text: string): string => (/^[\w.:=+/@%-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`);
/** The flags that make this list, repeated in the command for the rows below. */
export const repeat = (parsed: Parsed, names: string[]): string =>
  names
    .map((name) => (parsed.flags[name] === true ? `--${name}` : flagString(parsed, name) ? `--${name} ${word(flagString(parsed, name) as string)}` : ""))
    .filter(Boolean)
    .map((text) => ` ${text}`)
    .join("");
