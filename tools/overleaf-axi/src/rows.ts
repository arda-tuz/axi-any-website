import { flagBool, flagInt, flagList, listView, paging, pagingFlags, pickFields, usage, type Command, type Dict, type FlagSpec, type Output, type Parsed, type PositionalSpec } from "axi-site-kit";
import type { Row } from "./format.ts";

/** A list as a command. Overleaf gives its lists whole, so `--limit` and `--offset` only choose what is printed. */
export interface Rows {
  view: string;
  rows: Row[];
  page: string;
  tabs?: string;
  open: string;
  /** How many there are, when `rows` holds only the first of them. */
  total?: number;
  /** Overleaf has more below these: their number is not known. */
  more?: boolean;
  /** This command with everything that chooses this list. */
  command: string;
  emptyScope?: string;
  extra?: Output;
  help?: string[];
}
export interface RowsSpec {
  path: string;
  summary: string;
  name: string;
  noun: string;
  nouns?: string;
  columns: string[];
  /** Columns that are printed only when `--fields` asks for them. */
  more?: string[];
  /** The column that names the row, always there. */
  key?: string;
  limit?: number;
  positionals?: PositionalSpec[];
  flags?: FlagSpec[];
  needs?: string[];
  examples: string[];
  notes?: string[];
}

export function defineRows(spec: RowsSpec, plan: (parsed: Parsed, full: boolean) => Promise<Rows>): Command {
  const key = spec.key ?? "id";
  const known = [key, ...spec.columns, ...(spec.more ?? [])];
  const flags: FlagSpec[] = [
    ...(spec.flags ?? []),
    { name: "all", type: "boolean", desc: "Every row, however many" },
    { name: "full", type: "boolean", desc: "Whole texts, not their beginning" },
    { name: "fields", type: "list", value: "<columns>", desc: `Only these columns (${key} is always there): ${known.slice(1).join(", ")}` },
    ...pagingFlags(spec.limit ?? 50),
  ];
  return {
    spec: { path: spec.path, screen: "list", kind: "read", summary: spec.summary, ...(spec.positionals ? { positionals: spec.positionals } : {}), flags, ...(spec.needs ? { needs: spec.needs } : {}), notes: spec.notes ?? [], examples: spec.examples },
    run: async (parsed) => {
      const { limit, offset } = paging(parsed, 100_000);
      const wanted = flagList(parsed, "fields");
      const wrong = wanted.filter((name) => !known.includes(name));
      if (wrong.length) usage(`no column ${wrong.join(", ")}`, [`Columns: ${known.join(", ")}`]);
      const full = flagBool(parsed, "full");
      const all = flagBool(parsed, "all");
      const listed = await plan(parsed, full);
      const rows = all ? listed.rows : listed.rows.slice(offset, offset + limit);
      const again = [listed.command, flagInt(parsed, "limit") === (spec.limit ?? 50) ? "" : `--limit ${limit}`, full ? "--full" : "", wanted.length ? `--fields ${wanted.join(",")}` : ""].filter(Boolean).join(" ");
      return listView({ name: spec.name, noun: spec.noun, ...(spec.nouns ? { nouns: spec.nouns } : {}), view: listed.view, rows: pickFields(rows as Dict[], wanted.length ? wanted : spec.columns, [key]), total: listed.total ?? (listed.more ? undefined : listed.rows.length), offset: all ? 0 : offset, limit, page: listed.page, ...(listed.tabs ? { tabs: listed.tabs } : {}), open: listed.open, moreCommand: again, ...(listed.emptyScope ? { emptyScope: listed.emptyScope } : {}), ...(listed.extra ? { extra: listed.extra } : {}), ...(listed.help ? { help: listed.help } : {}) });
    },
  };
}

/** The views beside this one, this one marked, with the command that opens each. */
export const tabRow = (bin: string, current: string, tabs: Array<[name: string, command: string]>): string => tabs.map(([name, command]) => (name === current ? `${name} (this one)` : `${name}: \`${bin} ${command}\``)).join(", ");
