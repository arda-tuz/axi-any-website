import type { Fake, FakeResponse } from "axi-site-kit/testing";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

export const SPACE = "0e0e18de-293e-4f2a-8292-b63833aea3a4";
export const ME = "0e0e70ff-6bc8-48e0-8cd0-6c882077435f";
export const BOT = "0e0ea781-5984-4c9d-822f-a2a0479c8285";
/** Ids of this fake alone: a request about any other id is left to whoever answers it. */
export const idOf = (n: number): string => `0a0a0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const bare = (id: string): string => id.replace(/-/g, "");
const dashed = (id: string): string => bare(id).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
const OURS = /0a0a0000-?0000-?4000-?8000-?[0-9a-f]{12}/;
export const at = (minute: number): number => Date.UTC(2026, 4, 20, 12, minute);
const iso = (ms: number): string => new Date(ms).toISOString();

export interface Item {
  id: string;
  title: string;
  kind: "page" | "database" | "source" | "team";
  parent: { table: string; id: string };
  md: string;
  alive: boolean;
  /** Properties beside the title, in the form of the official API. */
  props: Json;
  icon: Json | null;
  cover: Json | null;
  format: Json;
  edited: number;
  deleted?: number;
  /** What the record says besides. */
  more: Json;
  may: boolean;
}

export const GARDEN = idOf(1);
export const PLAN = idOf(2);
export const EMPTY = idOf(3);
export const TASKS = idOf(4);
export const TASKS_SOURCE = idOf(5);
export const MINT = idOf(6);
export const TEAM = idOf(7);
export const LONG_PAGE = idOf(8);
export const OLD = idOf(20);
export const OLDER = idOf(21);
export const OLD_BASE = idOf(22);
export const KEPT = idOf(23);

export const PLAN_TEXT = [
  "Mint & sage need < 2 litres. A [link](https://example.com/a?b=1&c=2) and <b>bold</b>.",
  "",
  "## Next steps",
  "",
  "- [ ] Buy mint",
  "- [ ] Buy mint seeds",
  "- [x] Water sage",
  "",
  "### Notes",
  "",
  "| Herb | Litres |",
  "| --- | --- |",
  "| mint \\| sage | 3 |",
  "",
  "```sh",
  "# not a heading",
  "echo \"<tag> & more\"",
  "```",
  "",
  "## Ideas",
  "",
  "First",
  "",
  "## Ideas",
  "",
  "Second",
].join("\n");

export interface Shelf {
  items: Map<string, Item>;
  follow: Json | undefined;
  /** Bodies of the changes, by operation. */
  writes: Array<{ of: string; body: Json }>;
  add: (n: number, one: Partial<Item> & { title: string }) => Item;
  of: (id: string) => Item;
}

const shelves = new WeakMap<Fake, Shelf>();

export const says = (value: unknown): FakeResponse => ({ body: { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value } }, unchecked: true });
export const saysText = (text: string): FakeResponse => ({ body: { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text }] } }, unchecked: true });
export const asked = (body: unknown): Json => ((body as Json).params?.arguments ?? {}) as Json;
export const wrapped = (value: Json): Json => ({ spaceId: SPACE, value: { value, role: "editor" } });
export const refused = (status: number, code: string, message: string): FakeResponse => ({ status, body: { object: "error", status, code, message, request_id: "0e0e94f9-4691-4c56-843b-fa49fd68a1f8" }, unchecked: true });
const rich = (text: string): Json[] => (text ? [{ type: "text", text: { content: text, link: null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, plain_text: text, href: null }] : []);

export function recordOf(one: Item): Json {
  if (one.kind === "team") return { id: one.id, version: 1, name: one.title, space_id: SPACE, parent_table: "space", parent_id: SPACE };
  const common = { id: one.id, version: 3, parent_id: one.parent.id, parent_table: one.parent.table, alive: one.alive, space_id: SPACE, ...(one.deleted ? { moved_to_trash_time: one.deleted, moved_to_trash_id: ME, moved_to_trash_table: "notion_user" } : {}) };
  if (one.kind === "source") return { ...common, name: [[one.title]], schema: { title: { name: "Name", type: "title" }, st: { name: "Status", type: "select", options: [{ id: "a", value: "Open" }, { id: "b", value: "Done" }] }, li: { name: "Litres", type: "number" } }, ...one.more };
  return { ...common, type: one.kind === "database" ? "collection_view_page" : "page", properties: { title: [[one.kind === "database" ? "" : one.title]] }, created_time: at(0), last_edited_time: one.edited, created_by_table: "notion_user", created_by_id: ME, last_edited_by_table: "notion_user", last_edited_by_id: ME, format: { ...one.format, ...(one.icon?.type === "emoji" ? { page_icon: one.icon.emoji } : {}) }, ...one.more };
}

/** A garden in Notion: pages with ugly content, a database, a teamspace, a trash. What a change sends is there for the next read. */
export function shelfOf(fake: Fake): Shelf {
  const there = shelves.get(fake);
  if (there) return there;
  const items = new Map<string, Item>();
  const shelf: Shelf = {
    items,
    follow: undefined,
    writes: [],
    of: (id) => items.get(dashed(id)) as Item,
    add: (n, one) => {
      const item: Item = { id: idOf(n), kind: "page", parent: { table: "block", id: GARDEN }, md: "", alive: true, props: {}, icon: null, cover: null, format: {}, edited: at(n), more: {}, may: true, ...one };
      items.set(item.id, item);
      return item;
    },
  };
  shelves.set(fake, shelf);
  let next = 100;
  const herb = (status: string | null, litres: number | null, note = ""): Json => ({ Status: { id: "st", type: "select", select: status ? { id: "a", name: status, color: "default" } : null }, Litres: { id: "li", type: "number", number: litres }, Note: { id: "no", type: "rich_text", rich_text: rich(note) } });
  shelf.add(1, { title: "Garden", parent: { table: "space", id: SPACE }, md: `<page url="https://app.notion.com/p/${bare(PLAN)}">\nPlan\n</page>` });
  shelf.add(2, { title: "Plan", md: PLAN_TEXT, icon: { type: "emoji", emoji: "🌿" }, format: { page_font: "serif", page_full_width: true } });
  shelf.add(3, { title: "Empty" });
  shelf.add(4, { title: "", kind: "database", more: { collection_id: TASKS_SOURCE, view_ids: [idOf(40)] } });
  shelf.add(5, { title: "Tasks", kind: "source", parent: { table: "block", id: TASKS } });
  shelf.add(6, { title: "Water mint", parent: { table: "collection", id: TASKS_SOURCE }, props: herb("Open", 3, "a < b & c"), md: "Row body" });
  shelf.add(7, { title: "Gardeners", kind: "team", parent: { table: "space", id: SPACE } });
  shelf.add(8, { title: "Long", md: Array.from({ length: 60 }, (_, i) => `## Part ${i + 1}\n\n${`word${i + 1} `.repeat(90).trim()}`).join("\n\n") });
  shelf.add(20, { title: "Old plan", alive: false, deleted: at(41) });
  shelf.add(21, { title: "Old plan", alive: false, deleted: at(42), parent: { table: "space", id: SPACE } });
  shelf.add(22, { title: "", kind: "database", alive: false, deleted: at(43), more: { collection_id: idOf(24) } });
  shelf.add(24, { title: "Old tasks", kind: "source", alive: false, parent: { table: "block", id: OLD_BASE } });
  shelf.add(23, { title: "Not yours", alive: false, deleted: at(44), may: false });

  /** A group's own run has its own fixtures only; what the trash and the pages share has a fixture in both groups. */
  const on = (id: string, handler: Parameters<Fake["handle"]>[1]): void => {
    const ids = [id, `page-${id}`].filter((one) => fake.fixtures.some((fixture) => fixture.id === one));
    if (ids.length) fake.handle(ids, handler);
  };

  const known = (id: unknown): Item | undefined => (typeof id === "string" ? items.get(dashed(id)) : undefined);
  const inPath = (path: string): string | undefined => OURS.exec(path)?.[0];
  const mapOf = (list: Array<Item | undefined>): Json => {
    const map: Json = { __version__: 3, block: {}, collection: {}, collection_view: {} };
    const put = (one: Item | undefined): void => {
      if (!one) return;
      const table = one.kind === "source" ? "collection" : one.kind === "team" ? "team" : "block";
      if (map[table]?.[one.id]) return;
      (map[table] ??= {})[one.id] = wrapped(recordOf(one));
      put(known(one.more.collection_id));
      for (const view of one.more.view_ids ?? []) map.collection_view[view] = wrapped({ id: view, version: 1, type: "table", name: "All tasks", parent_id: one.id, parent_table: "block", alive: true, format: {} });
      put(known(one.parent.id));
    };
    list.forEach(put);
    return map;
  };
  const parentOf = (one: Item): Json => (one.parent.table === "space" ? { type: "workspace", workspace: true } : one.parent.table === "collection" ? { type: "data_source_id", data_source_id: one.parent.id, database_id: TASKS } : { type: "page_id", page_id: one.parent.id });
  const pageOf = (one: Item): Json => ({
    object: "page",
    id: one.id,
    created_time: iso(at(0)),
    last_edited_time: iso(one.edited),
    created_by: { object: "user", id: ME },
    last_edited_by: { object: "user", id: ME },
    cover: one.cover,
    icon: one.icon,
    parent: parentOf(one),
    in_trash: !one.alive,
    is_archived: false,
    is_locked: Boolean(one.format.block_locked),
    properties: { ...one.props, [one.parent.table === "collection" ? "Name" : "title"]: { id: "title", type: "title", title: rich(one.title) } },
    url: `https://app.notion.com/p/${bare(one.id)}`,
    public_url: null,
    request_id: "0e0e94f9-4691-4c56-843b-fa49fd68a1f8",
  });
  // As the site: a page in the trash comes without its content.
  const text = (one: Item): Json => ({ object: "page_markdown", id: one.id, markdown: one.alive || !fake.fixtures.some((fixture) => fixture.id === "block-subtree") ? one.md : "", truncated: false, unknown_block_ids: [], request_id: "0e0e94f9-4691-4c56-843b-fa49fd68a1f8" });
  const noPage = (id: string): FakeResponse => refused(404, "object_not_found", `Could not find page with ID: ${dashed(id)}.`);
  const notPage = (one: Item): FakeResponse => refused(400, "validation_error", `Provided ID ${one.id} is a database, not a page. Use the retrieve database API instead.`);
  const guard = (path: string): Item | FakeResponse | undefined => {
    const id = inPath(path);
    if (!id) return undefined;
    const one = known(id);
    return !one || one.kind === "source" || one.kind === "team" ? noPage(id) : one.kind === "database" ? notPage(one) : one;
  };
  const isItem = (one: Item | FakeResponse): one is Item => "kind" in one;
  const write = (of: string, body: unknown): void => void shelf.writes.push({ of, body: structuredClone(body) as Json });

  // ---- the official API ----
  on("rest-page", ({ path }) => {
    const one = guard(path);
    return one && (isItem(one) ? { body: pageOf(one), unchecked: true } : one);
  });
  on("rest-data-source", ({ path }) => {
    const id = inPath(path);
    const one = known(id);
    if (!id) return undefined;
    if (one?.kind !== "source") return refused(404, "object_not_found", `Could not find data source with ID: ${dashed(id)}.`);
    return { body: { object: "data_source", id: one.id, title: rich(one.title), url: `https://app.notion.com/p/${bare(TASKS)}`, properties: { Status: { id: "st", name: "Status", type: "select", select: { options: [{ name: "Open" }, { name: "Done" }] } }, Litres: { id: "li", name: "Litres", type: "number", number: {} }, Note: { id: "no", name: "Note", type: "rich_text", rich_text: {} }, Name: { id: "title", name: "Name", type: "title", title: {} } } }, unchecked: true };
  });
  on("rest-page-markdown", ({ path }) => {
    const one = guard(path);
    return one && (isItem(one) ? { body: text(one) } : one);
  });
  /** Find and replace, insert at a place, or all of it anew, with the refusals Notion has for each. */
  const edit = (one: Item, type: string, change: Json): FakeResponse | undefined => {
    if (type === "update_content") {
      let md = one.md;
      for (const { old_str, new_str, replace_all_matches } of change.content_updates as Json[]) {
        const count = md.split(old_str).length - 1;
        if (!count) return refused(400, "validation_error", `No matches found for ${old_str}. Fetch the page again and base old_str on the current page text.`);
        if (count > 1 && !replace_all_matches) return refused(400, "validation_error", `Multiple matches found for "${old_str}". Found ${count} matches. Set replace_all_matches to true if you want to replace all occurrences, otherwise make your search string more specific to match only one occurrence.`);
        md = md.split(old_str).join(new_str);
      }
      one.md = md;
    } else if (type === "replace_content") {
      if (/<page /.test(one.md) && !/<page /.test(change.new_str) && !change.allow_deleting_content) return refused(400, "validation_error", "This would delete child pages. Set allow_deleting_content to true.");
      one.md = change.new_str;
    } else {
      const { position = { type: "end" }, content } = change;
      const blocks = one.md ? one.md.split("\n") : [];
      const line = position.anchor === undefined ? -1 : blocks.findIndex((row) => row.startsWith(position.anchor));
      if (position.anchor !== undefined && line < 0) return refused(400, "validation_error", `No matches found for ${position.anchor}.`);
      blocks.splice(position.type === "start" ? 0 : position.type === "end" ? blocks.length : position.type === "after_content" ? line + 1 : line, 0, content);
      one.md = blocks.join("\n");
    }
    return undefined;
  };
  const tasks = new Map<string, Json>();
  const later = (result: Json, id: string): Json => {
    const task = { object: "async_task", id, status: "queued", status_url: "https://api.notion.com/v1/async_tasks/x", created_time: iso(at(50)), poll_after_seconds: 0.1, operation: { surface: "rest", name: "x" }, request_id: "0e0e94f9-4691-4c56-843b-fa49fd68a1f8" };
    tasks.set(id, { ...task, status: "succeeded", result });
    return task;
  };
  on("rest-page-markdown-update", ({ path, body }) => {
    const one = guard(path);
    if (!one || !isItem(one)) return one;
    const sent = body as Json;
    write("edit", sent);
    const wrong = edit(one, sent.type, sent[sent.type]);
    if (wrong) return wrong;
    return sent.allow_async ? { status: 202, body: later(text(one), "task_edit"), unchecked: true } : { body: text(one) };
  });
  on("rest-async-task", ({ path }) => {
    const id = path.split("/").at(-1) as string;
    if (id === "task_bad") return { body: { object: "async_task", id, status: "failed", error: { message: "the garden was locked" } }, unchecked: true };
    return tasks.has(id) ? { body: tasks.get(id), unchecked: true } : refused(404, "object_not_found", `Could not find async_task with ID: ${id}.`);
  });
  const make = (one: Partial<Item> & { title: string }): Item => shelf.add(++next, one);
  on("rest-page-create", ({ body }) => {
    const sent = body as Json;
    const to = sent.parent.page_id ?? sent.parent.data_source_id;
    if (to && !known(to)) return undefined;
    write("create", sent);
    const { title, ...props } = sent.properties;
    const one = make({
      title: title.title[0]?.text.content ?? "",
      parent: sent.parent.workspace ? { table: "space", id: SPACE } : { table: sent.parent.page_id ? "block" : "collection", id: dashed(to) },
      // The site takes a first heading for the title unless something stands above it.
      md: String(sent.markdown ?? "").replace(/^# .*\n*/, "").trim(),
      props: Object.fromEntries(Object.entries(props as Json).map(([name, value]) => [name, { type: Object.keys(value)[0], ...value }])),
      icon: sent.icon ?? null,
      cover: sent.cover ?? null,
    });
    return sent.allow_async ? { status: 202, body: later(pageOf(one), "task_make"), unchecked: true } : { body: pageOf(one), unchecked: true };
  });
  on("rest-page-update", ({ path, body }) => {
    const one = guard(path);
    if (!one || !isItem(one)) return one;
    const sent = body as Json;
    write("update", sent);
    for (const [name, value] of Object.entries((sent.properties ?? {}) as Json)) {
      const type = Object.keys(value)[0] as string;
      if (type === "title") one.title = value.title[0]?.text.content ?? "";
      else one.props[name] = { ...one.props[name], type, [type]: type === "rich_text" ? rich(value.rich_text.map((piece: Json) => piece.text.content).join("")) : value[type] };
    }
    if ("icon" in sent) one.icon = sent.icon;
    if ("cover" in sent) one.cover = sent.cover;
    if (sent.erase_content) one.md = "";
    if (sent.template) one.md += known(sent.template.template_id)?.md ?? "From the default template";
    return { body: pageOf(one), unchecked: true };
  });
  on("rest-page-property", ({ path, query }) => {
    const one = known(inPath(path));
    if (!one) return undefined;
    const name = Object.keys(one.props).find((key) => one.props[key].id === decodeURIComponent(path.split("/").at(-1) as string)) as string;
    const all = (one.more.long_note as string[]).map((piece) => ({ object: "property_item", type: "rich_text", id: one.props[name].id, rich_text: rich(piece)[0] }));
    // Two pages, whatever size was asked for, so that the second one is read too.
    const second = Boolean((query as Json).start_cursor);
    return { body: { object: "list", results: second ? all.slice(20) : all.slice(0, 20), next_cursor: second ? null : "more", has_more: !second, type: "property_item", property_item: {}, request_id: "0e0e94f9-4691-4c56-843b-fa49fd68a1f8" }, unchecked: true };
  });
  on("rest-custom-emojis", () => ({ body: { object: "list", type: "custom_emoji", results: [{ id: idOf(90), name: "sprout", url: "https://example.com/s.png" }], has_more: false, next_cursor: null, request_id: "0e0e94f9-4691-4c56-843b-fa49fd68a1f8" }, unchecked: true }));

  // ---- the page's own API ----
  on("page-chunk", ({ body }) => {
    const one = known((body as Json).page.id);
    if (one) return { body: { cursors: [], recordMap: mapOf([one]) }, unchecked: true };
    return OURS.test((body as Json).page.id) ? { body: { cursors: [], recordMap: { __version__: 3 } }, unchecked: true } : undefined;
  });
  on("records", ({ body }) => {
    const pointers = ((body as Json).requests as Json[]).map((one) => one.pointer);
    const ours = pointers.some((one) => OURS.test(one.id));
    const follow = pointers.some((one) => one.table === "follow");
    if (!ours && !follow) return undefined;
    const map: Json = { __version__: 3 };
    for (const { table, id } of pointers) {
      const one = known(id);
      const own = one && (one.kind === "source" ? "collection" : one.kind === "team" ? "team" : "block") === table ? recordOf(one) : table === "follow" ? shelf.follow : undefined;
      (map[table] ??= {})[id] = own ? wrapped(own) : { value: { role: "none" } };
    }
    return { body: { recordMap: map }, unchecked: true };
  });
  on("transact", ({ body }) => {
    const operations = ((body as Json).transactions as Json[]).flatMap((one) => one.operations as Json[]);
    if (!operations.some((one) => OURS.test(one.pointer.id) || one.pointer.table === "follow")) return undefined;
    write("transact", body);
    for (const { pointer, path, command, args } of operations) {
      if (pointer.table === "follow") shelf.follow = args;
      const one = known(pointer.id);
      if (!one) continue;
      if (command === "insertChildrenAfter") for (const id of args.ids) shelf.of(id).parent = { table: "team", id: one.id };
      if (command !== "update") continue;
      const [part, sub] = path as string[];
      if (part === "format") {
        const target = sub ? (one.format[sub] ??= {}) : one.format;
        Object.assign(target, args);
        for (const key of Object.keys(target)) if (target[key] === null) delete target[key];
      } else if (!part && args.type === "collection_view_page") {
        one.kind = "database";
        Object.assign(one.more, { collection_id: args.collection_id, view_ids: args.view_ids });
      } else if (!part && args.type === "page") {
        // Notion turns no database into a page unless the transaction says that it takes a change back.
        if (!((body as Json).transactions as Json[])[0]?.isUndoTransaction) return { status: 400, body: { errorId: "x", name: "ValidationError", message: "Cannot convert a full page database to a non-collection view block" }, unchecked: true };
        one.kind = "page";
      }
    }
    return { body: {} };
  });
  on("find", ({ body }) => {
    const { query, filters, limit } = body as Json;
    const words = String(query).toLowerCase();
    const below = (one: Item, id: string): boolean => one.parent.id === id || Boolean(known(one.parent.id) && below(known(one.parent.id) as Item, id));
    const name = (one: Item): string => (one.kind === "database" ? known(one.more.collection_id)?.title : one.title) ?? "";
    const hits = [...items.values()].filter((one) => (one.kind === "page" || one.kind === "database") && one.alive !== filters.isDeletedOnly && name(one).toLowerCase().includes(words) && (!filters.ancestors.length || filters.ancestors.some((id: string) => below(one, id))) && !filters.inTeams.length && (!filters.editedBy.length || filters.editedBy.includes(ME)));
    if (!hits.length && !filters.isDeletedOnly) return undefined;
    hits.sort((a, b) => (b.deleted ?? b.edited) - (a.deleted ?? a.edited));
    const shown = hits.slice(0, limit);
    return { body: { results: shown.map((one) => ({ id: one.id, score: 1, spaceId: SPACE, canDeleteFromTrash: one.may })), total: hits.length, recordMap: mapOf(shown) }, unchecked: true };
  });
  on("delete-records", ({ body }) => {
    const { records, permanentlyDelete } = body as Json;
    write("delete", body);
    const map: Json = { __version__: 3 };
    for (const { table, id } of records as Json[]) {
      const one = known(id);
      if (!one) continue;
      if (permanentlyDelete) items.delete(one.id);
      else Object.assign(one, { alive: false, deleted: at(55) });
      (map[table] ??= {})[id] = permanentlyDelete ? { value: { role: "none" } } : wrapped(recordOf(one));
    }
    return { body: { recordMap: map }, unchecked: true };
  });
  const back = (one: Item): void => {
    one.alive = true;
    delete one.deleted;
  };
  on("restore-record", ({ body }) => {
    const { pointer, deletedFromTrashRestorationOption } = body as Json;
    const one = known(pointer.id);
    if (!one) return undefined;
    write("restore", body);
    if (one.alive) return { status: 400, body: { errorId: "x", name: "ValidationError", message: "This block is not deleted." }, unchecked: true };
    back(one);
    if (deletedFromTrashRestorationOption === "restore_to_private") one.parent = { table: "space", id: SPACE };
    return { body: { recordMap: mapOf([one]) }, unchecked: true };
  });
  on("export-start", ({ body }) => {
    write("export", body);
    return { body: { outputKey: (body as Json).block.id === EMPTY ? idOf(81) : idOf(80), spaceId: SPACE } };
  });
  let looks = 0;
  on("task-output", ({ body }) => {
    const { id } = (body as Json).requests[0].pointer;
    // The first look comes too early.
    const early = looks++ === 0;
    const value = id === idOf(81) ? { type: "error", message: "the export is too big" } : id === idOf(82) ? { status: "failure", error: { name: "PaymentRequiredError", message: "Please upgrade to use AI page translation." } } : early ? { type: "progress", exportedCount: 1 } : { type: "complete", exportURL: "https://file.notion.com/f/t/Export-1.zip?table=user_export&id=x", pagesExported: 3 };
    return { body: { recordMap: { __version__: 3, task_output: { [id]: wrapped({ id, version: 2, lifecycle: early && id === idOf(80) ? "in_progress" : id === idOf(81) ? "failure" : "success", value }) } } }, unchecked: true };
  });
  on("page-analytics", ({ body }) => ({ body: (body as Json).pageId === EMPTY ? [] : [{ ds: "2026-05-19", total_views: 4, unique_views: 2 }, { ds: "2026-05-20", total_views: 5, unique_views: 1 }], unchecked: true }));
  on("page-visitors", ({ body }) => ({ body: { recordMap: { __version__: 3 }, pageVisits: (body as Json).block.id === EMPTY ? [] : [{ user_id: ME, visited_at: at(30), total_visits: 7 }], totalCount: (body as Json).block.id === EMPTY ? 0 : 3, hasMore: false }, unchecked: true }));
  on("translate-copy", ({ body }) => {
    write("translate", body);
    return { body: { outputKey: idOf(82), jobId: idOf(83), spaceId: SPACE } };
  });

  // ---- the MCP server ----
  on("mcp-users", () => says({ results: [{ type: "person", id: ME, name: "Ann Herb", email: "ann@example.com" }, { type: "bot", id: BOT, name: "Robot" }], has_more: false }));
  on("mcp-fetch", ({ body }) => {
    const { id } = asked(body);
    const one = known(id);
    if (!one) return undefined;
    if (one.kind === "database") return says({ title: one.title, text: `<database url="x" inline="false">\n<wiki-home-content>\n${one.md}\n</wiki-home-content>\n</database>` });
    return says({ title: one.title, text: `<page url="x">\n<content>\n${one.md}\n</content>\n${one.id === PLAN ? '<page-discussions>\n<discussion id="d1" text-context="Mint & sage">Ann Herb: is it enough?</discussion>\n</page-discussions>\n' : ""}</page>` });
  });
  on("mcp-create-pages", ({ body }) => {
    const sent = asked(body);
    write("create-pages", sent);
    const to = known(sent.parent?.page_id ?? sent.parent?.data_source_id ?? sent.parent?.teamspace_id);
    const made = (sent.pages as Json[]).map((page) => make({ title: page.properties.title ?? page.properties.Name ?? "", md: String(page.content ?? "").trim(), parent: to ? { table: to.kind === "team" ? "team" : to.kind === "source" ? "collection" : "block", id: to.id } : { table: "space", id: SPACE } }));
    const result = { pages: made.map((one) => ({ id: one.id, url: `https://app.notion.com/p/${bare(one.id)}?pvs=204`, properties: { title: one.title } })) };
    return says(sent.allow_async ? later(result, "task_mcp") : result);
  });
  on("mcp-get-async-task", ({ body }) => (tasks.has(asked(body).task_id) ? says(tasks.get(asked(body).task_id)) : { ...saysText(`Could not find async_task with ID: ${asked(body).task_id}.`) }));
  on("mcp-update-page", ({ body }) => {
    const { page_id, command, ...change } = asked(body);
    const one = known(page_id);
    if (!one) return undefined;
    write("update-page", asked(body));
    if (/content$/.test(command)) edit(one, command, change);
    if (command === "update_verification") one.more.verified = change.verification_status;
    return says({ page_id: one.id });
  });
  on("mcp-move-pages", ({ body }) => {
    const { page_or_database_ids, new_parent } = asked(body);
    write("move", asked(body));
    for (const id of page_or_database_ids) shelf.of(id).parent = new_parent.type === "workspace" ? { table: "space", id: SPACE } : { table: new_parent.page_id ? "block" : "collection", id: dashed(new_parent.page_id ?? new_parent.data_source_id) };
    return says({ result: "Successfully moved" });
  });
  on("mcp-duplicate-page", ({ body }) => {
    const one = shelf.of(asked(body).page_id);
    const copy = make({ ...structuredClone(one), id: idOf(next + 1), title: `${one.title} (1)` });
    return says({ page_id: copy.id, page_url: `https://app.notion.com/p/${bare(copy.id)}?pvs=204` });
  });
  on("mcp-restore-pages", ({ body }) => {
    const { page_ids } = asked(body);
    write("restore-pages", asked(body));
    for (const id of page_ids) back(shelf.of(id));
    return says({ results: page_ids.map((id: string) => ({ id, url: "x", type: "page", title: shelf.of(id).title })) });
  });
  on("mcp-list-page-backlinks", ({ body }) => {
    const { page_id, types, cursor } = asked(body);
    if (dashed(page_id) !== PLAN) return says({ backlinks: [] });
    const all = [
      { type: "page_mention", source: { id: GARDEN, url: "x", title: "Garden", last_edited_time: iso(at(11)) }, block_id: idOf(61) },
      { type: "comment_mention", source: { id: MINT, url: "x", title: "Water mint", last_edited_time: iso(at(12)) } },
      { type: "link_to_page", source: { id: EMPTY, url: "x", title: "Empty", last_edited_time: iso(at(13)) }, block_id: idOf(62) },
    ].filter((one) => !types || types.includes(one.type));
    return says(cursor ? { backlinks: all.slice(2) } : { backlinks: all.slice(0, 2), ...(all.length > 2 ? { next_cursor: "c2" } : {}) });
  });
  return shelf;
}

export default function install(fake: Fake): Shelf {
  return shelfOf(fake);
}
