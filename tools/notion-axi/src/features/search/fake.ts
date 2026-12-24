import assert from "node:assert/strict";
import { after, before } from "node:test";
import type { Fake, FakeResponse } from "axi-site-kit/testing";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

export const SPACE = "0e0e18de-293e-4f2a-8292-b63833aea3a4";
export const ME = "0e0e70ff-6bc8-48e0-8cd0-6c882077435f";
export const ANN = "0e0ea000-0000-4000-8000-0000000000aa";
/** An id of the test workspace: `idOf(7)`. */
export const idOf = (n: number): string => `0e0e0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const bare = (id: string): string => id.replace(/-/g, "");
/** Noon of a day of May 2026. */
export const may = (n: number): number => Date.UTC(2026, 4, n, 12);

export interface Doc {
  id: string;
  title: string;
  type?: string;
  parent?: string;
  table?: string;
  text?: string;
  by?: string;
  created?: number;
  edited?: number;
  team?: string;
  status?: "verified" | "archived";
  source?: string;
  content?: string[];
}

/** An answer of the MCP server, in both forms it sends. */
export const says = (value: unknown): FakeResponse => ({ body: { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value } }, unchecked: true });
export const saysText = (text: string): FakeResponse => ({ body: { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } }, unchecked: true });
export const asked = (body: unknown): Json => ((body as Json).params?.arguments ?? {}) as Json;

export const wrapped = (value: Json): Json => ({ spaceId: SPACE, value: { value, role: "editor" } });
const blockOf = (doc: Doc): Json => ({
  id: doc.id,
  version: 3,
  type: doc.type ?? "page",
  properties: { title: [[doc.source ? "" : doc.title]] },
  created_time: doc.created ?? may(1),
  last_edited_time: doc.edited ?? may(2),
  parent_id: doc.parent ?? SPACE,
  parent_table: doc.table ?? (doc.parent ? "block" : "space"),
  alive: true,
  space_id: SPACE,
  ...(doc.content ? { content: doc.content } : {}),
  ...(doc.source ? { collection_id: doc.source } : {}),
});

/** The records of these pages with everything above them, as every answer of the page brings them. */
export function mapFor(docs: Doc[], ids: string[]): Json {
  const block: Json = {};
  const collection: Json = {};
  const add = (id: string | undefined): void => {
    const doc = docs.find((one) => one.id === id);
    const owner = docs.find((one) => one.source && one.source === id);
    if (owner) {
      collection[owner.source as string] = wrapped({ id: owner.source, version: 2, name: [[owner.title]], parent_id: owner.id, parent_table: "block", alive: true, space_id: SPACE });
      if (!block[owner.id]) add(owner.id);
    }
    if (!doc || block[doc.id]) return;
    block[doc.id] = wrapped(blockOf(doc));
    if (doc.source) add(doc.source);
    add(doc.parent);
  };
  ids.forEach(add);
  return { __version__: 3, block, collection };
}

/** The page's search: every filter the tool sends does what it does on the site. */
export function searchIn(docs: Doc[], body: Json, fixture: Json): FakeResponse {
  const { query, filters = {}, sort, limit, excludedBlockIds = [] } = body;
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  const under = (doc: Doc, id: string): boolean => doc.id === id || doc.source === id || (doc.parent ? doc.parent === id || docs.some((one) => (one.id === doc.parent || one.source === doc.parent) && under(one, id)) : false);
  const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
  const within = (ms: number, range: Json = {}): boolean => (!range.starting || day(ms) >= range.starting.start_date) && (!range.ending || day(ms) <= range.ending.start_date);
  const status = filters.contentStatusFilter ?? "all_without_archived";
  const hits = docs.filter(
    (doc) =>
      words.every((word) => doc.title.toLowerCase().includes(word) || (!filters.navigableBlockContentOnly && (doc.text ?? "").toLowerCase().includes(word))) &&
      (!filters.ancestors?.length || filters.ancestors.some((id: string) => under(doc, id))) &&
      (!filters.createdBy?.length || filters.createdBy.includes(doc.by ?? ME)) &&
      (!filters.editedBy?.length || filters.editedBy.includes(doc.by ?? ME)) &&
      (!filters.inTeams?.length || filters.inTeams.includes(doc.team)) &&
      (!filters.blockTypes?.length || filters.blockTypes.includes(doc.type ?? "page")) &&
      within(doc.edited ?? may(2), filters.lastEditedTime) &&
      within(doc.created ?? may(1), filters.createdTime) &&
      (status === "verified_only" ? doc.status === "verified" : status === "archived_only" ? doc.status === "archived" : status === "all_with_archived" || doc.status !== "archived"),
  );
  const key = sort.field === "created" ? "created" : "edited";
  if (sort.field !== "relevance") hits.sort((a, b) => ((a[key] ?? may(1)) - (b[key] ?? may(1))) * (sort.direction === "asc" ? 1 : -1));
  const left = hits.filter((doc) => !excludedBlockIds.includes(doc.id));
  const shown = left.slice(0, limit);
  const mark = (text: string): string => words.reduce((all, word) => all.replace(new RegExp(`(${word})`, "gi"), "<gzkNfoUU>$1</gzkNfoUU>"), text);
  const results = shown.map((doc) => ({
    id: doc.id,
    highlight: { ...(doc.text && words.some((word) => doc.text?.toLowerCase().includes(word)) ? { text: mark(doc.text) } : {}), pathText: "", title: mark(doc.title) },
    ...(doc.text ? { highlightBlockId: idOf(900) } : {}),
    highlights: { textHighlights: [], pathTextHighlight: "", titleHighlight: mark(doc.title) },
    score: 1.5,
    spaceId: SPACE,
    sources: ["es"],
    analytics: { pageViews: {}, uniquePageViews: {} },
    isSurrogateCollection: false,
    badges: [],
  }));
  return { body: { ...fixture.response.body, results, total: Math.min(100, left.length), recordMap: mapFor(docs, shown.map((doc) => doc.id)) } };
}

export interface SearchWorld {
  docs: Doc[];
}

/** 130 notes below a page, and a few pages for the filters. */
export default function install(fake: Fake): SearchWorld {
  const docs: Doc[] = [
    { id: idOf(1), title: "Garden", edited: may(3) },
    { id: idOf(2), title: "Mint", parent: idOf(1), text: `${"soil and light ".repeat(20)}and then the river water it needs, twice a day in summer`, edited: may(20), created: may(4), by: ANN, status: "verified" },
    { id: idOf(3), title: "River walk", parent: idOf(1), text: "Bring boots", edited: may(10) },
    { id: idOf(4), title: "Plants", type: "collection_view_page", source: idOf(40), parent: idOf(1), edited: may(11) },
    { id: idOf(5), title: "Sage", parent: idOf(40), table: "collection", text: "by the river", edited: may(12) },
    { id: idOf(6), title: "Old river map", status: "archived", edited: may(5) },
    { id: idOf(7), title: "Shared river plan", team: "0e0e54ea-524f-40d5-875b-933f8a350c9e", edited: may(6) },
    { id: idOf(8), title: "Notes" },
    ...Array.from({ length: 130 }, (_, i) => ({ id: idOf(100 + i), title: `Note ${i + 1}`, parent: idOf(8), created: may(1) + i * 1000, edited: may(1) + i * 1000 })),
  ];
  fake.handle("search-find", ({ body }, fixture) => searchIn(docs, body as Json, fixture as Json));
  fake.handle(["mcp-search", "mcp-search-people"], ({ body }) => {
    const { query, query_type, page_size, filters = {} } = asked(body);
    if (query_type === "user") {
      const people = [["Sample Reader", ME, "reader@example.com"], ["Ann \"Mint\" Herb", ANN, "ann@example.com"]].filter(([name, , mail]) => `${name} ${mail}`.toLowerCase().includes(String(query).toLowerCase()));
      return says({ type: "user_search", results: [{ text: `<users-search-results>\n${people.map(([name, id, mail]) => `<user id="{{user://${id}}}" name="${name?.replace(/"/g, "&quot;")}" email="${mail}"/>`).join("\n")}\n</users-search-results>` }] });
    }
    // This plan has not every filter there: it says so and searches nothing.
    if (filters.edited_by_user_ids) return says({ results: [], notices: ["edited_by_user_ids needs a Business plan. No search was run. See https://www.notion.com/pricing"] });
    const hits = docs.filter((doc) => `${doc.title} ${doc.text ?? ""}`.toLowerCase().includes(String(query).toLowerCase())).slice(0, page_size);
    return says({ type: "workspace_search", results: hits.map((doc) => ({ id: doc.id, title: doc.title, url: `https://app.notion.com/p/${bare(doc.id)}`, type: "page", highlight: `**${doc.title}**`, timestamp: new Date(doc.edited ?? may(2)).toISOString(), path: "Garden" })) });
  });
  return { docs };
}

export interface Bench<State> {
  world: TestWorld;
  state: State;
  /** The JSON answer of a command that has to succeed; `text` is what it prints without `--json`. */
  ok: (...args: string[]) => Promise<Json>;
  text: (...args: string[]) => Promise<string>;
  /** A command that has to fail with this code; its whole answer as text. */
  no: (code: string, ...args: string[]) => Promise<string>;
  sent: (fixture: string) => Json;
}

/** What the test files of the groups search, list, favorite, sidebar, inbox, activity and context do the same way. */
export function bench<State>(group: string): Bench<State> {
  const it = {} as Bench<State>;
  before(async () => {
    it.world = await openWorld();
    it.state = it.world.stateOf<State>(group);
    await it.world.signIn();
  });
  after(async () => {
    await it.world.close();
    assert.deepEqual(it.world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
    assert.deepEqual(it.world.fake.problems, []);
  });
  const run = async (args: string[]) => {
    const result = await it.world.run([group, ...args]);
    assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
    return result;
  };
  it.ok = async (...args) => (await run([...args, "--json"])).json() as Json;
  it.text = async (...args) => (await run(args)).stdout;
  it.no = async (code, ...args) => {
    const result = await it.world.run([group, ...args]);
    assert.notEqual(result.code, 0, result.stdout);
    assert.ok(result.stdout.includes(`code: ${code}`), result.stdout);
    return result.stdout;
  };
  it.sent = (fixture) => {
    const request = it.world.fake.sent(fixture).at(-1);
    assert.ok(request, `nothing was sent to ${fixture}`);
    return request.body as Json;
  };
  return it;
}
