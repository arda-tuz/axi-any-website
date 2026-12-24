import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before } from "node:test";
import { at, dict, dicts, list, str, type Dict } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { KINDS, toMarkdown, toOfficial, toRich, typeOf } from "./inline.ts";

/** A record as a test looks into it. */
export type Rec = Record<string, any>;

/**
 * An invented Notion for the groups that work inside a page (block, comment, suggest, file, folder, skill, memory). It starts with the
 * records of a captured page and keeps them as Notion does: a transaction changes them, all of it or nothing, and every way in (the page,
 * the official API, the MCP server) reads and changes the same records.
 */
export interface Desk {
  /** The page of the captured fixture. */
  page: string;
  user: string;
  space: string;
  get: (table: string, id: string) => Rec | undefined;
  /** The living block whose text is this. */
  block: (text: string) => Rec;
  all: (table: string) => Rec[];
  put: (table: string, record: Dict) => Rec;
  /** The blocks right in a page or block, as `type text`. */
  inside: (id: string) => string[];
  /** Uploads by id. */
  uploads: Map<string, Dict>;
  make: (type: string, parent: string, more?: Dict) => Rec;
  /** Give a fixture of this group its behaviour; nothing happens when the group has none of that id. */
  on: (id: string, handler: (request: FakeRequest) => FakeResponse | undefined) => void;
}

const SPACE = "0e0e18de-293e-4f2a-8292-b63833aea3a4";
const USER = "0e0e70ff-6bc8-48e0-8cd0-6c882077435f";
export const FILES = "https://file.notion.com";
export const STORE = "https://prod-files-secure.s3.us-west-2.amazonaws.com";

const words = (rich: unknown): string => list(rich).map((piece) => str(list(piece)[0])).join("");
const now = (): string => "2026-12-24T21:00:00.000Z";
const id = (value: unknown): string => {
  const hex = str(value).replace(/-/g, "");
  return hex.length === 32 ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : str(value);
};

/** An id as the invented ones of the fixtures. */
export const newId = (): string => `0e0e${randomUUID().slice(4)}`;

/** The official API's refusal. */
export const refusal = (status: number, code: string, message: string): FakeResponse => ({ status, body: { object: "error", status, code, message, request_id: newId() }, unchecked: true });
export const missing = (what: string, given: string): FakeResponse => refusal(404, "object_not_found", `Could not find ${what} with ID: ${given}. Make sure the relevant pages and databases are shared with your integration.`);
const refusedByPage = (name: string, message: string): FakeResponse => ({ status: 400, body: { errorId: newId(), name, debugMessage: message, message, clientData: { type: name, message } }, unchecked: true });

/** What a tool of the MCP server answers. */
export const said = (value: Dict): FakeResponse => ({ body: { result: { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value }, jsonrpc: "2.0", id: 1 } });
export const refused = (message: string): FakeResponse => ({ body: { result: { isError: true, content: [{ type: "text", text: JSON.stringify({ code: "validation_error", message }) }] }, jsonrpc: "2.0", id: 1 }, unchecked: true });
/** The arguments of a call of a tool. */
export const args = (request: FakeRequest): Dict => dict(at(request.body, "params.arguments"));

/** The text of the official API, as it answers it: with the plain text beside each piece. */
const official = (rich: unknown): Dict[] =>
  toOfficial(toMarkdown(rich)).map((piece) => {
    const text = dict(piece.text);
    return { type: "text", text: { content: text.content, link: text.link ?? null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default", ...dict(piece.annotations) }, plain_text: text.content, href: dict(text.link).url ?? null };
  });
const markdownOf = (pieces: unknown): string => dicts(pieces).map((piece) => {
  const [text, look] = [str(dict(piece.text).content), dict(piece.annotations)];
  const link = str(dict(dict(piece.text).link).url);
  const marked = look.bold ? `**${text}**` : look.italic ? `*${text}*` : look.code ? `\`${text}\`` : text;
  return link ? `[${marked}](${link})` : marked;
}).join("");

export const last = (request: FakeRequest, back = 1): string => id(decodeURIComponent(request.path.split("/").at(-back) as string));

export function desk(fake: Fake, group: string): Desk {
  const own = new Set(fake.fixtures.filter((one) => one.dir?.includes(`/${group}/`) || !one.dir?.includes("/features/")).map((one) => one.id));
  const tables = new Map<string, Map<string, Dict>>();
  const get = (table: string, given: string): Dict | undefined => tables.get(table)?.get(id(given));
  const put = (table: string, record: Dict): Dict => {
    if (!tables.has(table)) tables.set(table, new Map());
    tables.get(table)?.set(str(record.id), record);
    return record;
  };
  const all = (table: string): Dict[] => [...(tables.get(table)?.values() ?? [])];
  for (const fixture of fake.fixtures.filter((one) => one.dir?.includes(`/${group}/`))) {
    const body = dict(fixture.response.body);
    for (const map of [body.subtreeRecordMap, body.recordMap]) {
      for (const [table, records] of Object.entries(dict(map))) {
        for (const held of Object.values(dict(records))) {
          const outer = dict(dict(held).value);
          const inner = structuredClone(typeof outer.id === "string" ? outer : dict(outer.value));
          // The answer that holds the whole page comes first: a later one may show a moment in between.
          if (typeof inner.id === "string" && (!get(table, inner.id) || body.subtreeRecordMap)) put(table, inner);
        }
      }
    }
  }
  const page = str(all("block").find((one) => one.type === "page" && words(dict(one.properties).title) === "deneme fixture")?.id);
  const kids = (parent: Dict | undefined): Dict[] => list(parent?.content).map((one) => get("block", str(one))).filter((one): one is Dict => one !== undefined && one.alive !== false);
  const textIn = (block: Dict): string => words(dict(block.properties).title);

  const wrapped = (records: Array<[string, Dict | undefined]>): Dict => {
    const map: Dict = { __version__: 3 };
    for (const [table, record] of records) if (record) (map[table] = dict(map[table]))[str(record.id)] = { spaceId: SPACE, value: { value: record, role: "editor" } };
    return map;
  };

  const make = (type: string, parent: string, more: Dict = {}): Dict => put("block", { id: newId(), version: 1, type, parent_id: parent, parent_table: "block", alive: true, space_id: SPACE, created_time: 1767298800000, last_edited_time: 1767298800000, created_by_id: USER, created_by_table: "notion_user", nav_parent_table: "block", nav_parent_id: str(get("block", parent)?.type) === "page" ? parent : str(get("block", parent)?.nav_parent_id, page), ...more });

  /** One operation of a transaction on the records in `of`. */
  const apply = (operation: Dict): string | undefined => {
    const { table, id: which } = dict(operation.pointer);
    const way = list(operation.path).map((one) => str(one));
    const given = operation.args;
    if (operation.command === "set" && !way.length) {
      const record = structuredClone(dict(given));
      if (table === "block") Object.assign(record, { nav_parent_table: "block", nav_parent_id: get("block", str(record.parent_id))?.type === "page" ? record.parent_id : (get("block", str(record.parent_id))?.nav_parent_id ?? page) });
      put(str(table), record);
      return undefined;
    }
    const record = get(str(table), str(which));
    if (!record) return `Record ${str(table)}:${str(which)} does not exist`;
    let holder = record;
    for (const key of way.slice(0, -1)) holder = (holder[key] ??= {}) as Dict;
    const key = way.at(-1);
    const isList = /[lL]ist/.test(str(operation.command));
    const items = (key && isList ? (holder[key] ??= []) : []) as unknown[];
    const args = dict(given);
    switch (operation.command) {
      case "set":
        if (key) holder[key] = structuredClone(given);
        return undefined;
      case "update":
        if (way[0] === "properties") return "Block property value updates must use high-level property operations";
        for (const [name, value] of Object.entries(args)) (key ? ((holder[key] ??= {}) as Dict) : record)[name] = structuredClone(value);
        return undefined;
      case "updateBlockPropertyValue":
        record.properties = { ...dict(record.properties), ...dict(dict(args.primitiveOp).args) };
        return undefined;
      case "listAfter":
      case "listBefore": {
        const after = operation.command === "listAfter";
        const old = items.indexOf(args.id);
        if (old >= 0) items.splice(old, 1);
        const beside = items.indexOf(after ? args.after : args.before);
        items.splice(beside < 0 ? (after ? items.length : 0) : beside + (after ? 1 : 0), 0, args.id);
        return undefined;
      }
      case "listRemove":
        if (items.includes(args.id)) items.splice(items.indexOf(args.id), 1);
        return undefined;
      case "keyedObjectListAfter":
        items.push(structuredClone(args.value));
        return undefined;
      case "keyedObjectListRemove": {
        const gone = dicts(items).findIndex((one) => one.id === dict(args.remove).id);
        if (gone >= 0) items.splice(gone, 1);
        return undefined;
      }
      default:
        return `Unknown command ${str(operation.command)}`;
    }
  };

  const on: Desk["on"] = (name, handler) => {
    if (own.has(name)) fake.handle(name, handler);
  };
  // The records of a page are of many kinds and hold what their kind has, so an answer made here is not held to the shape of the captured one.
  const open = (body: Dict): FakeResponse => ({ body, unchecked: true });

  on("transact", ({ body }) => {
    const before = structuredClone(tables);
    for (const operation of dicts(dicts(dict(body).transactions)[0]?.operations)) {
      const wrong = apply(operation);
      if (wrong) {
        // All of a transaction or nothing.
        tables.clear();
        for (const [table, records] of before) tables.set(table, records);
        return refusedByPage("unsaved_transactions", `Unsaved transactions: ${wrong}`);
      }
    }
    return { body: {} };
  });
  for (const name of ["records", `${group}-records`]) on(name, ({ body }) => open({ recordMap: wrapped(dicts(dict(body).requests).map((one) => [str(dict(one.pointer).table), get(str(dict(one.pointer).table), str(dict(one.pointer).id))])) }));
  on(`${group}-subtree`, ({ body }) => {
    const root = get("block", str(dict(dict(body).block).id));
    if (!root) return open({ subtreeRecordMap: { __version__: 3 } });
    const inside: Dict[] = [];
    const walk = (block: Dict): void => {
      inside.push(block);
      if (block === root || block.type !== "page") kids(block).forEach(walk);
    };
    walk(root);
    const held = inside.map((one) => one.id);
    const threads = all("discussion").filter((one) => held.includes(one.parent_id) && (one.type !== "suggestion" || one.resolved !== true));
    const comments = threads.flatMap((one) => list(one.comments).map((each) => get("comment", str(each)))).filter((one): one is Dict => one !== undefined);
    const attached = comments.flatMap((one) => list(one.content).map((each) => get("block", str(each))));
    return open({ subtreeRecordMap: wrapped([...inside.map((one): [string, Dict] => ["block", one]), ...attached.map((one): [string, Dict | undefined] => ["block", one]), ...threads.map((one): [string, Dict] => ["discussion", one]), ...comments.map((one): [string, Dict] => ["comment", one]), ...all("reaction").map((one): [string, Dict] => ["reaction", one]), ...all("notion_user").map((one): [string, Dict] => ["notion_user", one])]) });
  });

  // ---- the official API on the same records ----
  const person = { object: "user", id: USER };
  const uploads = new Map<string, Dict>();
  const asOfficial = (block: Dict): Dict => {
    const kind = KINDS[str(block.type)] ?? str(block.type);
    const properties = dict(block.properties);
    const source = words(properties.source);
    const color = str(dict(block.format).block_color, "default").replace(/^teal/, "green");
    const body: Dict = block.type === "table_row" ? { cells: Object.values(properties).map(official) } : source ? { caption: official(properties.caption), type: "file", file: { url: `${fake.urls[STORE] ?? STORE}/${SPACE}/${source.split(":")[1]}/${encodeURIComponent(source.split(":")[2] ?? "")}`, expiry_time: now() } } : { rich_text: official(properties.title), color, ...(block.type === "to_do" ? { checked: words(properties.checked) === "Yes" } : {}) };
    return { object: "block", id: block.id, parent: block.parent_id === page ? { type: "page_id", page_id: page } : { type: "block_id", block_id: block.parent_id }, created_time: now(), last_edited_time: now(), created_by: person, last_edited_by: person, has_children: kids(block).length > 0, in_trash: block.alive === false, type: kind, [kind]: body };
  };
  const setFrom = (block: Dict, body: Dict): void => {
    const properties = (block.properties ??= {}) as Dict;
    const pieces = body.rich_text;
    if (pieces) properties.title = toRich(markdownOf(pieces));
    if (body.caption) properties.caption = toRich(markdownOf(body.caption));
    if (typeof body.checked === "boolean") properties.checked = [[body.checked ? "Yes" : "No"]];
    if (body.color) block.format = { ...dict(block.format), block_color: body.color };
    if (body.language) properties.language = [[body.language]];
    if (body.file_upload) {
      const made = uploads.get(str(dict(body.file_upload).id));
      const name = str(made?.filename, "file");
      Object.assign(properties, { source: [[`attachment:${newId()}:${name}`]], size: [[`${str(made?.content_length, "8")} B`]], title: [[name]] });
    }
  };
  const makeFrom = (given: Dict, parent: Dict): Dict => {
    const kind = str(given.type, Object.keys(given)[0]);
    const body = dict(given[kind]);
    const block = make(typeOf(kind), str(parent.id));
    if (body.cells) block.properties = Object.fromEntries(list(dict(parent.format).table_block_column_order).map((column, i) => [str(column), toRich(markdownOf(list(body.cells)[i]))]));
    else setFrom(block, body);
    return block;
  };
  const missingBlock = (request: FakeRequest, back = 1): FakeResponse => missing("block", last(request, back));

  for (const name of ["rest-block", "file-block"]) on(name, (request) => {
    const block = get("block", last(request));
    return block ? open({ ...asOfficial(block), request_id: newId() }) : missingBlock(request);
  });
  on("rest-block-children", (request) => {
    const block = get("block", last(request, 2));
    return block ? open({ object: "list", results: kids(block).map(asOfficial), next_cursor: null, has_more: false, type: "block", block: {}, request_id: newId() }) : missingBlock(request, 2);
  });
  for (const name of ["rest-block-append", "file-block-append"]) on(name, (request) => {
    const parent = get("block", last(request, 2));
    if (!parent) return missingBlock(request, 2);
    if (parent.type === "folder") return refusal(400, "validation_error", "Block type folder is not supported via the API.");
    const { children, position } = dict(request.body);
    const made = dicts(children).map((one) => makeFrom(one, parent));
    const content = (parent.content ??= []) as unknown[];
    const { type, after_block: beside } = dict(position);
    const place = type === "start" ? 0 : type === "after_block" ? content.indexOf(id(dict(beside).id)) + 1 : content.length;
    if (type === "after_block" && !place) return refusal(400, "validation_error", "The block to insert after is not a child of the parent.");
    content.splice(place, 0, ...made.map((one) => one.id));
    // Notion answers with the new blocks and, after them, with every block below the place.
    return open({ object: "list", results: content.slice(place).map((one) => asOfficial(get("block", str(one)) as Dict)), next_cursor: null, has_more: false, type: "block", block: {}, request_id: newId() });
  });
  on("rest-block-update", (request) => {
    const block = get("block", last(request));
    if (!block) return missingBlock(request);
    for (const [kind, body] of Object.entries(dict(request.body))) {
      if (kind !== (KINDS[str(block.type)] ?? block.type)) return refusal(400, "validation_error", `body.${kind} should be not present, the block is a ${KINDS[str(block.type)] ?? str(block.type)}`);
      setFrom(block, dict(body));
    }
    return open({ ...asOfficial(block), request_id: newId() });
  });
  on("rest-block-delete", (request) => {
    const block = get("block", last(request));
    if (!block) return missingBlock(request);
    block.alive = false;
    const siblings = list(get("block", str(block.parent_id))?.content) as unknown[];
    if (siblings.includes(block.id)) siblings.splice(siblings.indexOf(block.id), 1);
    return open({ ...asOfficial(block), request_id: newId() });
  });
  on("rest-page-markdown-insert", (request) => {
    const target = get("block", last(request, 2));
    if (!target) return missing("page", last(request, 2));
    const { content, position } = dict(dict(request.body).insert_content);
    // Enough of Notion's reader for the tests: columns with one line each, else a paragraph for each line.
    const lines = str(content).split("\n").map((line) => line.trim()).filter(Boolean);
    let made: Dict[];
    if (lines[0] === "<columns>") {
      const outer = make("column_list", str(target.id));
      outer.content = lines.filter((line) => !line.startsWith("<")).map((line) => {
        const column = make("column", str(outer.id));
        column.content = [make("text", str(column.id), { properties: { title: toRich(line) } }).id];
        return column.id;
      });
      made = [outer];
    } else made = lines.map((line) => make("text", str(target.id), { properties: { title: toRich(line) } }));
    const into = (target.content ??= []) as unknown[];
    into.splice(dict(position).type === "start" ? 0 : into.length, 0, ...made.map((one) => one.id));
    return { body: { object: "page_markdown", id: target.id, markdown: str(content), truncated: false, unknown_block_ids: [], request_id: newId() }, unchecked: true };
  });
  on("block-restore", ({ body }) => {
    const block = get("block", str(dict(dict(body).pointer).id));
    const parent = get("block", str(block?.parent_id));
    if (!block || !parent) return refusedByPage("ValidationError", "Record does not exist");
    block.alive = true;
    const content = (parent.content ??= []) as unknown[];
    if (!content.includes(block.id)) content.push(block.id);
    return open({ recordMap: wrapped([["block", block], ["block", parent]]) });
  });

  // Files on their way in: announced, then sent, whole or in parts.
  for (const [create, send] of [["rest-upload-create", "rest-upload-send"], ["comment-upload-create", "comment-upload-send"]] as const) {
    on(create, ({ body }) => {
      const { filename, content_type, number_of_parts } = dict(body);
      const made: Dict = { object: "file_upload", id: newId(), created_time: now(), created_by: { id: USER, type: "bot" }, last_edited_time: now(), expiry_time: now(), upload_url: "https://api.notion.com/v1/file_uploads/x/send", in_trash: false, status: "pending", filename, content_type: content_type ?? "application/octet-stream", content_length: null, request_id: newId(), ...(number_of_parts ? { number_of_parts: { total: number_of_parts, sent: 0 } } : {}) };
      uploads.set(str(made.id), made);
      return { body: made, unchecked: Boolean(number_of_parts) };
    });
    on(send, (request) => {
      const one = uploads.get(last(request, 2));
      if (!one) return missing("file_upload", last(request, 2));
      const parts = dict(one.number_of_parts);
      if (parts.total) parts.sent = Number(parts.sent) + 1;
      else Object.assign(one, { status: "uploaded" });
      // The size of the form less its frame is near enough to the size of the file.
      one.content_length = Number(one.content_length ?? 0) + request.raw.length;
      const { upload_url: _, ...rest } = one;
      return { body: rest, unchecked: true };
    });
  }

  return { page, user: USER, space: SPACE, get, all, put, make, on, uploads, block: (text) => all("block").find((one) => one.alive !== false && textIn(one) === text) as Dict, inside: (parent) => kids(get("block", parent)).map((one) => `${KINDS[str(one.type)] ?? str(one.type)}${textIn(one) ? ` ${textIn(one)}` : ""}`) };
}

export interface Bench {
  desk: Desk;
  fake: Fake;
  /** The JSON answer of a command that has to succeed; the name of the group stands in front unless the first word begins with `/`. */
  ok: (...words: string[]) => Promise<any>;
  /** A command that has to fail with this code: its whole answer as text. */
  no: (code: string, ...words: string[]) => Promise<string>;
  /** What a write says it changed. */
  changed: (...words: string[]) => Promise<Dict>;
  /** The write as `--dry-run` shows it, after a look that nothing was sent by it; then the write itself. */
  both: (...words: string[]) => Promise<Dict>;
  text: (...words: string[]) => Promise<string>;
  /** How many requests of these operations' fixtures came in since the last call. */
  requests: () => string[];
}

/** What every test file of these groups does the same way. */
export function bench(group: string): Bench {
  const it = {} as Bench;
  let run: (words: string[]) => Promise<{ stdout: string; stderr: string; code: number | null; json: () => unknown }>;
  let close: () => Promise<void>;
  before(async () => {
    const { openWorld } = await import("../../../test/e2e/harness.ts");
    const world = await openWorld();
    run = (words) => world.run(words) as ReturnType<typeof run>;
    it.fake = world.fake;
    await world.signIn();
    it.desk = world.stateOf(group) as Desk;
    close = world.close;
  });
  after(async () => {
    // Closed first: a fake that still listens would keep a failed run alive.
    await close();
    assert.deepEqual(it.fake.unmatched.map((request) => `${request.method} ${request.origin}${request.path}`), []);
    assert.deepEqual(it.fake.problems, []);
  });
  const line = (words: string[]): string[] => (words[0]?.startsWith("/") ? [words[0].slice(1), ...words.slice(1)] : [group, ...words]);
  it.ok = async (...words) => {
    const result = await run([...line(words), "--json"]);
    assert.equal(result.code, 0, `${words.join(" ")}: ${result.stdout}${result.stderr}`);
    return result.json();
  };
  it.no = async (code, ...words) => {
    const result = await run([...line(words), "--json"]);
    assert.notEqual(result.code, 0, result.stdout);
    assert.equal((result.json() as Dict).code, code, result.stdout);
    return result.stdout;
  };
  it.changed = async (...words) => {
    const answer = await it.ok(...words);
    assert.equal(answer.outcome, "applied", JSON.stringify(answer));
    return Object.fromEntries(dicts(answer.changed).map((one) => [str(one.what), one.after]));
  };
  it.both = async (...words) => {
    it.requests();
    const plan = await run([...line(words), "--dry-run"]);
    assert.equal(plan.code, 0, `${words.join(" ")} --dry-run: ${plan.stdout}`);
    assert.deepEqual(it.requests().filter((one) => it.fake.fixtures.find((fixture) => fixture.id === one)?.request.effect === "write"), [], "a dry run changed something");
    return it.changed(...words);
  };
  it.text = async (...words) => {
    const result = await run(line(words));
    assert.equal(result.code, 0, result.stdout);
    return result.stdout;
  };
  let seen = 0;
  it.requests = () => {
    const fresh = it.fake.requests.slice(seen).map((one) => one.fixture ?? "?");
    seen = it.fake.requests.length;
    return fresh;
  };
  return it;
}

export default function install(fake: Fake): Desk {
  // The only answer this plan has ever given.
  if (fake.fixtures.some((one) => one.id === "block-purge")) fake.select("block-purge", Number.POSITIVE_INFINITY);
  return desk(fake, "block");
}
