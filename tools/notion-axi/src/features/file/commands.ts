import { spawnSync } from "node:child_process";
import { asOf, cursorFlags, cursorPaging, cursorView, defineWrite, dict, dicts, downloadAll, empty, flagBool, flagList, flagString, formatBytes, fullHint, head, list as listOf, listView, moves, plural, safeFilename, str, truncate, uniqueNames, usage, view, type Command, type Dict, type Group, type Output, type State } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { plain, readRecord, titleOf } from "../../records.ts";
import { resolve } from "../../target.ts";
import { callTool } from "../../tools.ts";
import { currentWorkspace } from "../../workspace.ts";
import { toOfficial } from "../block/inline.ts";
import { needBlocks, pageOf, PLACE_FLAGS, placeOf, spot, spotOf, treeOf } from "../block/tree.ts";
import { api as blockApi } from "../block/api.ts";
import { api as spaceApi } from "../workspace/api.ts";
import { api } from "./api.ts";
import { localFiles, uploaded, uploadSteps } from "./upload.ts";

const BIN = "notion-axi";
const KINDS = ["image", "file", "pdf", "video", "audio"];

/** One file that a page holds: in a block, as its cover or icon, in a property. */
export interface Held {
  /** The block it is in; the page for a cover, an icon, a property. */
  id: string;
  kind: string;
  name: string;
  size: string;
  caption: string;
  /** As Notion stores it: `attachment:<id>:<name>`, an address of its own store, or any address of the web. */
  source: string;
}

/** The name Notion gave an uploaded file: it writes some letters otherwise. */
const nameKept = (block: Dict): string => {
  const held = dict(block[str(block.type)]);
  const url = str(dict(held.file).url);
  return str(held.name) || (url ? nameOf(url) : "");
};
const nameOf = (source: string): string => (source.startsWith("attachment:") ? source.split(":").slice(2).join(":") : (() => {
  try {
    return decodeURIComponent(new URL(source).pathname.split("/").pop() || source);
  } catch {
    return source;
  }
})());
/** Does Notion keep the bytes, so that the address has to be signed? */
export const kept = (source: string): boolean => /^attachment:|secure\.notion-static\.com|prod-files-secure|^\/?(image|signed)\//.test(source);

/** Every file on a page (or in a block) in one request. */
export async function filesOf(id: string): Promise<{ page: string; title: string; files: Held[] }> {
  const { root, nodes } = await treeOf(id);
  const files: Held[] = [];
  const add = (block: Dict, kind: string, source: string, more: Partial<Held> = {}): void => void (source && /^(attachment:|https?:|\/)/.test(source) && files.push({ id: str(block.id), kind, name: nameOf(source), size: "", caption: "", source, ...more }));
  if (root.type === "page") {
    add(root, "cover", str(dict(root.format).page_cover));
    add(root, "icon", str(dict(root.format).page_icon));
    let schema: Dict | undefined;
    for (const [property, rich] of Object.entries(dict(root.properties))) {
      for (const piece of listOf(rich)) {
        const [text, marks] = listOf(piece);
        const mark = listOf(marks).map(listOf).find((one) => one[0] === "a" && /^attachment:|secure\.notion-static|prod-files/.test(str(one[1])));
        if (!mark) continue;
        // A row names its properties by short codes; their names are in the data source.
        schema ??= root.parent_table === "collection" ? dict((await readRecord("collection", str(root.parent_id)))?.schema) : {};
        add(root, "property", str(mark[1]), { name: str(text), caption: `property ${str(dict(schema[property]).name, property)}` });
      }
    }
  }
  for (const block of [root, ...nodes.map((node) => node.block)]) {
    if (!KINDS.includes(str(block.type))) continue;
    const properties = dict(block.properties);
    const source = plain(properties.source) || str(dict(block.format).display_source);
    add(block, str(block.type), source, { name: plain(properties.title) || nameOf(source), size: plain(properties.size), caption: plain(properties.caption) });
  }
  return { page: pageOf(root), title: titleOf(root), files };
}

/** Addresses that open the files now, in one request; an address of the web stays as it is. */
export async function addressesOf(files: Held[]): Promise<string[]> {
  const stored = files.filter((file) => kept(file.source));
  if (!stored.length) return files.map((file) => file.source);
  const { id: spaceId } = await currentWorkspace();
  const answer = dict(await api.call("file-addresses", { body: { urls: stored.map((file) => ({ url: file.source, download: true, downloadName: file.name, permissionRecord: { table: "block", id: file.id, spaceId } })) } }));
  const signed = listOf(answer.signedUrls).map((one) => str(one));
  return files.map((file) => (kept(file.source) ? (signed[stored.indexOf(file)] ?? "") : file.source));
}

const stateOf = (answer: Dict): State => ({ id: short(str(answer.id)), name: str(answer.filename), type: str(answer.content_type), ...(answer.content_length ? { size: formatBytes(Number(answer.content_length)) } : {}), status: str(answer.status) });

const upload = defineWrite(api, {
  spec: {
    path: "file upload",
    summary: "Upload files of this computer or of the web, and put them on a page, as its icon or cover, or into a property",
    positionals: [{ name: "file", desc: "Paths or web addresses", required: true, variadic: true }],
    flags: [
      { name: "to", type: "string", value: "<page or block>", desc: "Put them there: a picture as a picture, a PDF, sound or video as such, anything else as a file" },
      ...PLACE_FLAGS,
      { name: "as", type: "string", value: "icon|cover", choices: ["icon", "cover"], desc: "Make it the icon or cover of the page `--to`" },
      { name: "property", type: "string", value: "<name>", desc: "Add them to this files property of the page `--to`" },
      { name: "replace", type: "boolean", desc: "With --property: instead of the files that are in it" },
      { name: "caption", type: "string", value: "<markdown>", desc: "Caption under it" },
      { name: "name", type: "string", value: "<name>", desc: "Another file name" },
      { name: "kind", type: "string", value: KINDS.join("|"), choices: KINDS, desc: "Show it as this kind, whatever its type" },
    ],
    examples: [`${BIN} file upload chart.png --to <page>`, `${BIN} file upload a.pdf b.pdf --to <page> --after <block>`, `${BIN} file upload cover.jpg --to <page> --as cover`],
  },
  noDiff: "an upload has no state before it: `notion-axi file list <page>` shows the files of a page",
  plan: async (parsed) => {
    const to = flagString(parsed, "to");
    const as = flagString(parsed, "as");
    const property = flagString(parsed, "property");
    const beside = flagString(parsed, "after") ?? flagString(parsed, "before");
    if ((as || property) && !to) usage(`--${as ? "as" : "property"} needs the page: --to <page>`);
    if (as && parsed.positionals.length > 1) usage(`one file can be the ${as}`);
    const [local, id] = await Promise.all([localFiles(parsed.positionals, flagString(parsed, "name")), to ? resolve(to, "page or database").then(spot) : undefined]);
    const { files } = local;
    const { steps, ids } = await uploadSteps(files);
    await local.done();
    const names = files.map((file) => `${file.name} (${formatBytes(file.bytes)})`).join(", ");
    if (!id && !beside) return { target: "the files of this tool, on no page yet", effect: `upload ${names}`, steps, after: (answer) => (files.length === 1 ? stateOf(dict(answer)) : undefined), sets: { files: names }, done: `uploaded ${plural(files.length, "file")}`, whole: true, help: [`\`${BIN} file list\` has the ids; an upload that is put nowhere is gone after an hour`] };
    if (as || property) {
      const page = id as string;
      let value: (made: Dict[]) => Dict;
      if (as) value = ([one]) => ({ [as]: one });
      else {
        const old = flagBool(parsed, "replace") ? [] : dicts(dict(dict(dict(await api.call("rest-page", { path: { id: page } })).properties)[property as string]).files);
        value = (made) => ({ properties: { [property as string]: { files: [...old, ...made.map((one, i) => ({ ...one, name: files[i]?.name }))] } } });
      }
      return {
        target: link(page),
        effect: `upload ${names} and ${as ? `make it the ${as}` : `put ${files.length === 1 ? "it" : "them"} into '${property}'`}`,
        steps: [...steps, { says: as ? `make it the ${as}` : `put it into '${property}'`, operation: "rest-page-update", input: { path: { id: page }, body: value(files.map(() => uploaded("(the id of the upload)"))) }, from: (answers) => ({ path: { id: page }, body: value(ids(answers).map(uploaded)) }) }],
        after: (answer) => (as ? { [as]: names } : { [property as string]: dicts(dict(dict(dict(answer).properties)[property as string]).files).map((file) => str(file.name)).join(", ") }),
        whole: true,
        done: as ? `set the ${as}` : `put ${plural(files.length, "file")} into '${property}'`,
        check: `${BIN} file list ${short(page)}`,
      };
    }
    const caption = flagString(parsed, "caption");
    const children = (made: string[]): Dict[] => made.map((one, i) => {
      const kind = flagString(parsed, "kind") ?? (files[i]?.kind as string);
      return { type: kind, [kind]: { ...uploaded(one), ...(caption ? { caption: toOfficial(caption) } : {}) } };
    });
    const where = beside ? await placeOf(parsed, id) : undefined;
    const parent = where ? str(where.parent.id) : (id as string);
    const siblings = listOf(where?.parent.content).map((one) => str(one));
    const above = where?.after ?? siblings[siblings.indexOf(where?.before ?? "") - 1];
    const position = above ? { type: "after_block", after_block: { id: above } } : { type: where || flagBool(parsed, "start") ? "start" : "end" };
    return {
      target: `${link(parent)}, ${where ? where.says : `at its ${position.type}`}`,
      effect: `upload ${names} and put ${files.length === 1 ? "it" : "them"} there`,
      steps: [...steps, { says: "put it on the page", operation: "rest-block-append", input: { path: { id: parent }, body: { children: children(files.map(() => "(the id of the upload)")), position } }, from: (answers) => ({ path: { id: parent }, body: { children: children(ids(answers)), position } }) }],
      after: (answer) => ({ added: dicts(dict(answer).results).slice(0, files.length).map((block, i) => `${short(str(block.id))} ${str(block.type)} ${nameKept(block) || files[i]?.name}`).join("; ") }),
      whole: true,
      done: `uploaded ${plural(files.length, "file")} and put ${files.length === 1 ? "it" : "them"} on the page`,
      check: `${BIN} file list ${short(parent)}`,
    };
  },
});

const list: Command = {
  spec: {
    path: "file list",
    summary: "The files and pictures of a page, or without a page the uploads of this tool",
    positionals: [{ name: "page or block", desc: "Id, link or exact title; without it: what this tool uploaded" }],
    flags: [
      { name: "type", type: "list", value: KINDS.join(","), desc: "Only these kinds (also cover, icon, property)" },
      { name: "status", type: "string", value: "pending|uploaded|expired|failed", choices: ["pending", "uploaded", "expired", "failed"], desc: "Uploads in this state" },
      ...cursorFlags(30),
    ],
    examples: [`${BIN} file list <page>`, `${BIN} file list`],
    screen: "list",
  },
  run: async (parsed) => {
    if (!parsed.positionals[0]) {
      const { limit, after } = cursorPaging(parsed, 100);
      const status = flagString(parsed, "status");
      const answer = dict(await api.call("rest-uploads", { query: { page_size: limit, start_cursor: after, status } }));
      return cursorView({ name: "uploads", noun: "upload", view: view(`uploads of this tool${status ? `, ${status}` : ""}`, "newest first"), page: "https://app.notion.com", open: `${BIN} file show <id>`, rows: dicts(answer.results).map((one) => ({ ...stateOf(one), when: str(one.created_time).slice(0, 16).replace("T", " ") })), after, next: answer.has_more ? str(answer.next_cursor) : undefined, moreCommand: `${BIN} file list${status ? ` --status ${status}` : ""}${limit !== 30 ? ` --limit ${limit}` : ""}` });
    }
    const id = await spotOf(parsed);
    const kinds = flagList(parsed, "type");
    const { page, title, files } = await filesOf(id);
    const rows = files.filter((file) => !kinds.length || kinds.includes(file.kind));
    return listView({ name: "files", noun: "file", view: view(`files of '${title}'${kinds.length ? ` (${kinds.join(", ")})` : ""}`, "in the order of the page"), page: page === id ? link(id) : link(page, id), open: `${BIN} file get <id>`, rows: rows.map((file) => ({ id: short(file.id), type: file.kind, name: file.name, size: file.size, caption: file.caption, where: kept(file.source) ? "Notion" : file.source })), total: rows.length, offset: 0, emptyScope: `on '${title}'`, help: rows.length ? [`Run \`${BIN} file get ${short(id)} --out <folder>\` to download them`] : [] });
  },
};

const show: Command = {
  spec: { path: "file show", summary: "One upload of this tool: its name, type, size and state", positionals: [{ name: "upload", desc: "Its id", required: true }], examples: [`${BIN} file show <upload>`], screen: "item" },
  run: async (parsed) => {
    const id = parseRef(parsed.positionals[0] as string)?.id ?? usage(`'${parsed.positionals[0]}' is not the id of an upload`, [`Run \`${BIN} file list\` for the ids`]);
    const one = dict(await api.call("rest-upload", { path: { id } }));
    return {
      ...head(view(`upload ${short(id)}`), { page: "https://app.notion.com" }),
      ...stateOf(one),
      made: str(one.created_time).slice(0, 16).replace("T", " "),
      ...(one.expiry_time ? { gone_at: `${str(one.expiry_time).slice(0, 16).replace("T", " ")} UTC, unless it is put somewhere before` } : {}),
      ...(one.file_import_result ? { import: one.file_import_result } : {}),
      ...moves([{ action: "read its text", command: `${BIN} file text ${short(id)} --upload` }, { action: "put it on a page", command: `${BIN} block add <page> --blocks '[{"type":"file","file":{"type":"file_upload","file_upload":{"id":"${id}"}}}]'` }]),
    } as Output;
  },
};

const get: Command = {
  spec: {
    path: "file get",
    summary: "Download the files and pictures of pages or blocks",
    positionals: [{ name: "page or block", desc: "Ids, links or exact titles: a page gives all of its files, a block its own", required: true, variadic: true }],
    flags: [
      { name: "out", type: "string", value: "<folder>", desc: "Where to; default the current folder" },
      { name: "type", type: "list", value: KINDS.join(","), desc: "Only these kinds (also cover, icon, property)" },
      { name: "links", type: "boolean", desc: "Download nothing: print addresses that open the files for a short time" },
    ],
    examples: [`${BIN} file get <page> --out ./files`, `${BIN} file get <block>`, `${BIN} file get <page> --links`],
    screen: { none: "it saves files" },
  },
  run: async (parsed) => {
    const kinds = flagList(parsed, "type");
    const ids = await Promise.all(parsed.positionals.map(async (one) => spot(await resolve(one, "page or database"))));
    const files = (await Promise.all(ids.map(filesOf))).flatMap((one) => one.files).filter((file) => !kinds.length || kinds.includes(file.kind));
    if (!files.length) return { as_of: asOf(), files: empty("file", `on ${ids.map(short).join(", ")}${kinds.length ? ` of the kind ${kinds.join(", ")}` : ""}`) };
    const addresses = await addressesOf(files);
    if (flagBool(parsed, "links")) return { as_of: asOf(), files: files.map((file, i) => ({ id: short(file.id), name: file.name, address: addresses[i] })), help: ["The addresses of files that Notion keeps stop working after a while: ask again then"] };
    const out = flagString(parsed, "out") ?? ".";
    // A page can hold two files of one name, and one block (a page) several files.
    const key = (file: Held): string => `${short(file.id)}${KINDS.includes(file.kind) ? "" : `-${file.kind}-${file.name}`}`;
    const names = uniqueNames(files.map((file, i) => ({ id: key(file), group: "", name: safeFilename(file.name, `${file.kind}-${i + 1}`), created: String(i).padStart(6, "0") })));
    const { rows, manifest } = await downloadAll(api.client(), files.map((file, i) => ({ id: key(file), source: addresses[i] as string, path: names.get(key(file)) as string })), out);
    // The store asks for a cookie of its own that a session can lack; the official API gives addresses that need none, one file at a time.
    const again = files.filter((file) => KINDS.includes(file.kind) && kept(file.source) && rows.some((row) => row.id === key(file) && row.status === "failed"));
    if (again.length) {
      const open = await api.map(again, async (file) => {
        const block = dict(await blockApi.call("rest-block", { path: { id: file.id } }));
        return { id: key(file), source: str(dict(dict(block[str(block.type)]).file).url), path: names.get(key(file)) as string };
      });
      const second = await downloadAll(api.client(), open.filter((one) => one.source), out);
      for (const row of second.rows) rows[rows.findIndex((one) => one.id === row.id)] = row;
    }
    const failed = rows.filter((row) => row.status === "failed");
    if (failed.length) process.exitCode = 1;
    return { as_of: asOf(), saved: `${rows.length - failed.length} of ${plural(rows.length, "file")} in ${out}`, files: rows.map((row) => ({ path: row.path, size: formatBytes(row.bytes), status: row.status, ...(row.detail ? { why: row.detail } : {}) })), manifest } as Output;
  },
};

/** The text of a PDF, when this computer has `pdftotext` (poppler). */
function pdfText(data: Buffer): string | undefined {
  const ran = spawnSync("pdftotext", ["-layout", "-", "-"], { input: data, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return ran.status === 0 ? ran.stdout.replace(/\f/g, "\n") : undefined;
}

const text: Command = {
  spec: {
    path: "file text",
    summary: "Print what is in a file of a page: a text file, or the text of a PDF",
    positionals: [{ name: "file", desc: "The block of the file, a `notion-file-block://` reference, or with --upload the id of an upload", required: true }],
    flags: [
      { name: "upload", type: "boolean", desc: "The id is that of an upload made through MCP" },
      { name: "full", type: "boolean", desc: "All of it" },
    ],
    examples: [`${BIN} file text <block>`, `${BIN} file text <block> --full`],
    screen: { none: "it prints what is in a file" },
  },
  run: async (parsed) => {
    const given = parsed.positionals[0] as string;
    const full = flagBool(parsed, "full");
    const said = (name: string, body: string): Output => {
      const cut = truncate(body, full ? Infinity : 6000);
      return { file: name, as_of: asOf(), text: cut.text, ...(cut.truncated ? { help: [fullHint(`${BIN} file text ${given}${flagBool(parsed, "upload") ? " --upload" : ""} --full`, "text", cut.total)] } : {}) };
    };
    const id = parseRef(given)?.id;
    if (flagBool(parsed, "upload")) {
      const answer = await callTool("mcp-attachment-text", { file_upload_id: id ?? usage(`'${given}' is not the id of an upload`) });
      return said(str(answer.filename, given), str(answer.content, str(answer.text)));
    }
    let reference = given;
    let name = given;
    if (!given.startsWith("notion-file-block://")) {
      const block = (await needBlocks([spot(parseRef(given) ?? usage(`'${given}' is not the id or link of a file on a page`, [`Run \`${BIN} file list <page>\` for the ids`]))]))[0] as Dict;
      const source = plain(dict(block.properties).source);
      if (!source.startsWith("attachment:")) usage(`${short(str(block.id))} holds no file that Notion keeps${source ? `: it is ${source}` : ""}`, [`Run \`${BIN} file list <page>\` for the files`]);
      name = plain(dict(block.properties).title) || nameOf(source);
      reference = `notion-file-block://${str(block.id)}/${source.split(":")[1]}?space_id=${(await currentWorkspace()).id}&name=${encodeURIComponent(name)}`;
    }
    const answer = dict(dict(await api.call("mcp-file-content", { body: { file: reference } })).result);
    const parts = dicts(answer.content);
    const words = parts.map((part) => str(part.text, str(dict(part.resource).text))).filter(Boolean).join("\n");
    if (words) return said(name, words);
    const type = str(parts[0]?.mimeType, str(dict(parts[0]?.resource).mimeType, "unknown"));
    const bytes = str(dict(parts[0]?.resource).blob, str(parts[0]?.data));
    const read = type === "application/pdf" && bytes ? pdfText(Buffer.from(bytes, "base64")) : undefined;
    if (read?.trim()) return said(name, read.trimEnd());
    return { file: name, as_of: asOf(), text: `it holds no text: its type is ${type}`, help: [`Run \`${BIN} file get ${given} --out <folder>\` to download it`] };
  },
};

const storage: Command = {
  spec: { path: "file storage", summary: "How much room the files of the workspace take", examples: [`${BIN} file storage`], screen: { none: "it prints one number" } },
  run: async () => {
    const { id: spaceId, name } = await currentWorkspace();
    const bytes = Number(dict(await spaceApi.call("space-storage", { body: { spaceId } })).storedBytes);
    return { workspace: name, as_of: asOf(), files_take: `${formatBytes(bytes)} (${bytes} bytes)` };
  },
};

const file: Group = {
  name: "file",
  summary: "Files and pictures: upload and put on a page in one command, list, download, read their text",
  subcommands: { upload, list, get, text, show, storage },
};

export default file;
