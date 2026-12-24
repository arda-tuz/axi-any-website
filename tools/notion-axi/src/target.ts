import { at, dict, dicts, fail, flagString, str, type Dict, type Parsed } from "axi-site-kit";
import { api } from "./api.ts";
import { link, parseRef, short, type Ref } from "./ids.ts";
import { readRecords, record, time, titleOf } from "./records.ts";
import { currentWorkspace } from "./workspace.ts";
import { same } from "./names.ts";
import { unescaped } from "./escapes.ts";

/** The body of the page's search. Every filter the search window has; none depends on the plan. */
export async function searchBody(query: string, options: { limit?: number; filters?: Dict; sort?: Dict; source?: string } = {}): Promise<Dict> {
  return {
    type: "BlocksInSpace",
    query,
    spaceId: (await currentWorkspace()).id,
    limit: options.limit ?? 20,
    filters: { isDeletedOnly: false, excludeTemplates: false, navigableBlockContentOnly: false, requireEditPermissions: false, includePublicPagesWithoutExplicitAccess: false, ancestors: [], createdBy: [], editedBy: [], lastEditedTime: {}, createdTime: {}, inTeams: [], ...options.filters },
    sort: options.sort ?? { field: "relevance" },
    source: options.source ?? "quick_find_input_change",
  };
}

export interface Found {
  id: string;
  title: string;
  type: string;
  edited: string;
  record: Dict;
}

/** What a search answer found, with the records it brought along. */
export function found(answer: unknown): Found[] {
  const map = dict(answer).recordMap;
  return dicts(dict(answer).results).map((hit) => {
    const block = record(map, "block", str(hit.id));
    const collection = block?.collection_id ? record(map, "collection", str(block.collection_id)) : undefined;
    return { id: str(hit.id), title: titleOf(collection ?? block), type: /collection_view/.test(str(block?.type)) ? "database" : str(block?.type, "page"), edited: time(block?.last_edited_time), record: block ?? {} };
  });
}

/**
 * The thing a word on the command line names: an id, a link, or an exact title (letters count, capitals do not). A title that several
 * pages have is an error that lists them all; one that none has is an error with the nearest titles.
 */
export async function resolve(text: string, what: "page" | "database" | "page or database" = "page or database"): Promise<Ref & { title?: string }> {
  const ref = parseRef(text);
  if (ref) return ref;
  // As many as the site gives: a short title that many others contain can stand far below them.
  const hits = found(await api.call("find", { body: await searchBody(text, { limit: 100, filters: { navigableBlockContentOnly: true } }) })).filter((hit) => what === "page or database" || hit.type === what || (what === "database" && hit.type === "database"));
  const exact = hits.filter((hit) => same(hit.title, text));
  const only = exact.length === 1 ? exact[0] : undefined;
  if (only) return { id: only.id, title: only.title };
  // The search knows a new title after some seconds only: a page this tool has just made or read is looked up by its id.
  if (!exact.length && what !== "database") {
    const { idsKept } = await import("./features/page/names.ts");
    const kept = idsKept(text);
    const now = kept.length ? await readRecords(kept.map((id) => ({ table: "block" as const, id }))) : [];
    const mine = now.flatMap((block, i) => (block?.type === "page" && block.alive !== false && same(titleOf(block), text) ? [kept[i] as string] : []));
    if (mine.length === 1) return { id: mine[0] as string, title: text };
    if (mine.length) fail("VALIDATION_ERROR", `${mine.length} pages have the title '${text}': name one by its id`, mine.map(short));
  }
  const rows = (exact.length ? exact : hits).slice(0, 8).map((hit) => `${short(hit.id)}  ${hit.title} (${hit.type}, edited ${hit.edited})`);
  if (exact.length) fail("VALIDATION_ERROR", `${exact.length} ${what}s have the title '${text}': name one by its id`, rows);
  fail("NOT_FOUND", `no ${what} has the title '${text}'`, rows.length ? [...rows, "Those are the nearest titles; name one by its id. A title is found some seconds after the page was made or renamed"] : ['Run `notion-axi search "<words>"` to look in the content too']);
}

/** The positional at `index` as a page or database. */
export const targetOf = (parsed: Parsed, index = 0, what?: "page" | "database" | "page or database"): Promise<Ref & { title?: string }> => resolve(parsed.positionals[index] as string, what);

/** Read `--file <path>`, `--file -` (stdin), `--text <words>` or the `word` on the command line as the content of a page or a comment. */
export async function wordsGiven(parsed: Parsed, flag = "text", word?: string): Promise<string | undefined> {
  const { readFile } = await import("node:fs/promises");
  const file = flagString(parsed, "file");
  if (file === "-") return (await import("axi-site-kit")).readStdinText();
  if (file) return readFile(file, "utf8").catch(() => fail("IO_ERROR", `could not read ${file}`));
  const said = flagString(parsed, flag) ?? word;
  return said === undefined ? undefined : unescaped(said);
}

/** `$$x$$` alone on a line is a formula of its own; Notion wants its marks on lines of their own and else keeps a stray `$`. */
export function displayMath(markdown: string): string {
  let fence = "";
  return markdown
    .split("\n")
    .map((line) => {
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (mark && (!fence || line.trim().startsWith(fence))) fence = fence ? "" : mark;
      const [, indent = "", formula] = (!fence && /^(\s*)\$\$([^$]+)\$\$\s*$/.exec(line)) || [];
      return formula ? `${indent}$$\n${indent}${formula.trim()}\n${indent}$$` : line;
    })
    .join("\n");
}

/** The Markdown for a page or a block. */
export const contentOf = async (parsed: Parsed, flag = "text", word?: string): Promise<string | undefined> => {
  const text = await wordsGiven(parsed, flag, word);
  return text === undefined ? undefined : displayMath(text);
};

/** `page 'Plan' (4403...)`: how every write names what it is about to touch. */
export const named = (what: string, id: string, title?: string): string => `${what}${title ? ` '${title}'` : ""} ${link(id)}`;

export { at };
