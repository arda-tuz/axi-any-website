import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { asOf, defineWrite, dict, downloadAll, empty, flagString, formatBytes, listView, plural, safeFilename, str, usage, view, type Command, type Dict, type Group, type Output, type State, type WriteStep } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { plain, readRecords, titleOf, transaction, type Change } from "../../records.ts";
import { resolve } from "../../target.ts";
import { toolAnswer } from "../../tools.ts";
import { needBlocks, spot, treeOf, type Node, type Tree } from "../block/tree.ts";
import { addressesOf, type Held } from "../file/commands.ts";
import { localFiles, type LocalFile } from "../file/upload.ts";
import { api } from "./api.ts";

const BIN = "notion-axi";
const FOLDER = { name: "folder", desc: "Id or link of a folder", required: true } as const;

const folderId = (text: string): string => {
  const ref = parseRef(text);
  return ref ? spot(ref) : usage(`'${text}' is not the id or link of a folder`, [`\`${BIN} folder create <title> --in <page>\` prints the id of a new one`]);
};

async function folderOf(text: string): Promise<Tree> {
  const tree = await treeOf(folderId(text));
  if (tree.root.type !== "folder") usage(`${short(str(tree.root.id))} is a ${str(tree.root.type)}, not a folder`);
  return tree;
}

const nameOf = (block: Dict): string => plain(dict(block.properties).title) || "Untitled";
/** `sub/deeper/file.pdf`: where a file stands inside the folder. */
function pathOf(node: Node, tree: Tree): string {
  const above = tree.nodes.find((one) => one.id === node.parent.id);
  return `${above ? `${pathOf(above, tree)}/` : ""}${nameOf(node.block)}`;
}

const show: Command = {
  spec: { path: "folder show", summary: "What is in a folder and in the folders inside it (`folder <folder>` does the same)", positionals: [FOLDER], examples: [`${BIN} folder <folder>`], screen: "list" },
  run: async (parsed) => {
    const tree = await folderOf(parsed.positionals[0] as string);
    const id = short(str(tree.root.id));
    return listView({
      name: "items",
      noun: "item",
      view: view(`the folder '${titleOf(tree.root)}'`, "in its own order"),
      page: link(id),
      open: `${BIN} block get <id>`,
      rows: tree.nodes.map((node) => ({ id: short(node.id), type: str(node.block.type), path: pathOf(node, tree), size: plain(dict(node.block.properties).size) })),
      total: tree.nodes.length,
      offset: 0,
      emptyScope: `in the folder '${titleOf(tree.root)}'`,
      help: [`Put files in: \`${BIN} folder add ${id} <file...>\``, ...(tree.nodes.some((node) => node.block.type === "file") ? [`Download them all: \`${BIN} folder get ${id} --out <folder>\``] : [])],
    });
  },
};

const get: Command = {
  spec: { path: "folder get", summary: "Download a folder with the folders inside it", positionals: [FOLDER], flags: [{ name: "out", type: "string", value: "<folder>", desc: "Where to; default the current folder" }], examples: [`${BIN} folder get <folder> --out ./docs`], screen: { none: "it saves files" } },
  run: async (parsed) => {
    const tree = await folderOf(parsed.positionals[0] as string);
    const nodes = tree.nodes.filter((node) => plain(dict(node.block.properties).source));
    if (!nodes.length) return { as_of: asOf(), files: empty("file", `in the folder '${titleOf(tree.root)}'`) };
    const files = nodes.map((node): Held => ({ id: node.id, kind: str(node.block.type), name: nameOf(node.block), size: "", caption: "", source: plain(dict(node.block.properties).source) }));
    const addresses = await addressesOf(files);
    const out = flagString(parsed, "out") ?? ".";
    const taken = new Set<string>();
    const { rows, manifest } = await downloadAll(api.client(), nodes.map((node, i) => {
      const path = pathOf(node, tree).split("/").map((part) => safeFilename(part, "file")).join("/");
      const mine = taken.has(path) ? path.replace(/(\.\w+)?$/, ` (${short(node.id).slice(-6)})$1`) : path;
      taken.add(path);
      return { id: short(node.id), source: addresses[i] as string, path: mine };
    }), out);
    const failed = rows.filter((row) => row.status === "failed").length;
    if (failed) process.exitCode = 1;
    return { as_of: asOf(), saved: `${rows.length - failed} of ${plural(rows.length, "file")} in ${out}`, files: rows.map((row) => ({ path: row.path, size: formatBytes(row.bytes), status: row.status, ...(row.detail ? { why: row.detail } : {}) })), manifest } as Output;
  },
};

const create = defineWrite(api, {
  spec: {
    path: "folder create",
    summary: "Make a folder that belongs to a page or stands in another folder",
    positionals: [{ name: "title", desc: "Its name", required: true }],
    flags: [{ name: "in", type: "string", value: "<page or folder>", required: true, desc: "The page it belongs to, or the folder it goes into" }],
    examples: [`${BIN} folder create "Contracts" --in <page>`],
  },
  noDiff: "a new folder has no state before it: `notion-axi folder <folder>` shows it",
  plan: async (parsed) => {
    const title = parsed.positionals[0] as string;
    const id = spot(await resolve(flagString(parsed, "in") as string, "page"));
    const [parent] = await needBlocks([id]);
    return {
      target: link(id),
      effect: `make the folder '${title}'`,
      operation: "mcp-folder-create",
      input: { body: { title, parent: parent?.type === "folder" ? { folder_id: id } : { page_id: id } } },
      after: (answer) => {
        const made = toolAnswer(answer);
        const its = parseRef(str(made.id, str(made.url)))?.id;
        return its ? { id: short(its), title, page: link(its) } : undefined;
      },
      whole: true,
      done: `made the folder '${title}'`,
      help: [`A folder is not in the content of its page: keep its id. \`${BIN} folder add <folder> <file...>\` puts files in`],
    };
  },
});

/** A file as the form a browser would send: this way in wants a form, and a header that differs from file to file. */
async function formOf(file: LocalFile): Promise<{ name: string; data: Uint8Array; type: string }> {
  const line = `----notion-axi-${randomUUID()}`;
  const head = `--${line}\r\nContent-Disposition: form-data; name="file"; filename="${file.name.replace(/"/g, "%22").replace(/[\r\n]/g, " ")}"\r\nContent-Type: ${file.type ?? "application/octet-stream"}\r\n\r\n`;
  return { name: file.name, data: Buffer.concat([Buffer.from(head), await readFile(file.path), Buffer.from(`\r\n--${line}--\r\n`)]), type: `multipart/form-data; boundary=${line}` };
}

/** The requests that hand files to the MCP server. */
export async function ticketSteps(files: LocalFile[]): Promise<{ steps: WriteStep[]; ids: (answers: unknown[]) => string[] }> {
  const steps: WriteStep[] = [];
  for (const [i, file] of files.entries()) {
    const form = await formOf(file);
    const made = (answers: unknown[]): Dict => toolAnswer(answers[2 * i]);
    steps.push(
      { says: `announce ${file.name} (${formatBytes(file.bytes)})`, operation: "mcp-upload-create", input: { body: { filename: file.name, ...(file.type ? { content_type: file.type } : {}) } } },
      { says: `send ${file.name}`, operation: "ticket-upload-send", input: { path: { id: "(the id of the upload)" }, files: { file: form } }, from: (answers) => ({ path: { id: str(made(answers).file_upload_id) }, headers: dict(made(answers).upload_headers) as Record<string, string>, files: { file: form } }) },
    );
  }
  return { steps, ids: (answers) => files.map((_, i) => str(toolAnswer(answers[2 * i]).file_upload_id)) };
}

const add = defineWrite(api, {
  spec: { path: "folder add", summary: "Put files of this computer or of the web into a folder", positionals: [FOLDER, { name: "file", desc: "Paths or web addresses", required: true, variadic: true }], flags: [{ name: "name", type: "string", value: "<name>", desc: "Another file name" }], examples: [`${BIN} folder add <folder> contract.pdf notes.md`] },
  plan: async (parsed) => {
    const id = folderId(parsed.positionals[0] as string);
    const local = await localFiles(parsed.positionals.slice(1), flagString(parsed, "name"));
    const { steps, ids } = await ticketSteps(local.files);
    await local.done();
    const names = local.files.map((file) => `${file.name} (${formatBytes(file.bytes)})`).join(", ");
    const body = (uploads: string[]): Dict => ({ folder_id: id, command: "add_files", file_upload_ids: uploads });
    return {
      target: link(id),
      effect: `put in ${names}`,
      steps: [...steps, { says: "put them into the folder", operation: "mcp-folder-update", input: { body: body(local.files.map(() => "(the id of the upload)")) }, from: (answers) => ({ body: body(ids(answers)) }) }],
      after: (answer) => (Number(toolAnswer(answer).updated_item_count) === local.files.length ? { added: names } : undefined),
      read: async () => {
        const tree = await folderOf(id);
        return { holds: tree.nodes.map((node) => pathOf(node, tree)).join(", ") };
      },
      whole: true,
      done: `put ${plural(local.files.length, "file")} into the folder`,
      check: `${BIN} folder ${short(id)}`,
    };
  },
});

const trash = (ids: string[], blocks: Array<Dict | undefined>): State => Object.fromEntries(ids.map((id, i) => [short(id), blocks[i] === undefined || blocks[i]?.alive === false ? "in the trash" : "there"]));

const remove = defineWrite(api, {
  spec: { path: "folder remove", summary: "Take files or folders out of a folder, into the trash", positionals: [FOLDER, { name: "item", desc: "Names, paths inside the folder or ids", required: true, variadic: true }], examples: [`${BIN} folder remove <folder> contract.pdf`] },
  plan: async (parsed) => {
    const tree = await folderOf(parsed.positionals[0] as string);
    const nodes = parsed.positionals.slice(1).map((given) => {
      const id = parseRef(given)?.id;
      const hits = tree.nodes.filter((node) => (id ? node.id === id : nameOf(node.block) === given || pathOf(node, tree) === given));
      return hits.length === 1 ? (hits[0] as Node) : usage(hits.length ? `${hits.length} items are called '${given}': name one by its id` : `nothing in the folder is called '${given}'`, (hits.length ? hits : tree.nodes).slice(0, 20).map((node) => `${short(node.id)}  ${pathOf(node, tree)}`));
    });
    const ids = nodes.map((node) => node.id);
    return {
      target: `the folder '${titleOf(tree.root)}' ${link(str(tree.root.id))}`,
      effect: `move to the trash: ${nodes.map((node) => pathOf(node, tree)).join(", ")}`,
      operation: "transact",
      input: { body: await transaction(nodes.flatMap((node): Change[] => [{ table: "block", id: node.id, command: "update", args: { alive: false } }, { table: "block", id: str(node.parent.id), path: ["content"], command: "listRemove", args: { id: node.id } }])) },
      sets: Object.fromEntries(ids.map((id) => [short(id), "in the trash"])),
      read: async () => trash(ids, await readRecords(ids.map((id) => ({ table: "block", id })))),
      done: `took out ${plural(ids.length, "item")}`,
      help: [`Undo: \`${BIN} block restore ${ids.map(short).join(" ")}\``],
    };
  },
});

const rename = defineWrite(api, {
  spec: { path: "folder rename", summary: "Give a folder another name", positionals: [FOLDER, { name: "title", desc: "The new name", required: true }], examples: [`${BIN} folder rename <folder> "Contracts 2026"`] },
  plan: async (parsed) => {
    const id = folderId(parsed.positionals[0] as string);
    const title = parsed.positionals[1] as string;
    return {
      target: link(id),
      effect: `call it '${title}'`,
      operation: "transact",
      input: { body: await transaction([{ table: "block", id, path: ["properties", "title"], command: "set", args: [[title]] }], { touch: [id] }) },
      sets: { title },
      read: async () => ({ title: titleOf((await needBlocks([id]))[0]) }),
      noop: (now) => (now.title === title ? "that is its name already" : undefined),
      done: "renamed the folder",
    };
  },
});

const del = defineWrite(api, {
  spec: { path: "folder delete", summary: "Move folders, with all that is in them, to the trash", positionals: [{ ...FOLDER, variadic: true, desc: "Ids or links of folders" }], examples: [`${BIN} folder delete <folder>`] },
  plan: async (parsed) => {
    const ids = parsed.positionals.map(folderId);
    const blocks = await needBlocks(ids);
    const inside = blocks.filter((block) => block.parent_table === "block");
    const parents = await readRecords(inside.map((block) => ({ table: "block", id: str(block.parent_id) })));
    return {
      target: blocks.map((block) => `'${titleOf(block)}' ${link(str(block.id))}`).join(", "),
      effect: "move to the trash",
      operation: "transact",
      // A folder of a page is not in its content, one inside a folder is.
      input: { body: await transaction([...ids.map((id): Change => ({ table: "block", id, command: "update", args: { alive: false } })), ...inside.filter((_, i) => parents[i]?.type === "folder").map((block): Change => ({ table: "block", id: str(block.parent_id), path: ["content"], command: "listRemove", args: { id: block.id } }))]) },
      sets: Object.fromEntries(ids.map((id) => [short(id), "in the trash"])),
      read: async () => trash(ids, await readRecords(ids.map((id) => ({ table: "block", id })))),
      done: `deleted ${plural(ids.length, "folder")}`,
      help: [`Undo: \`${BIN} block restore ${ids.map(short).join(" ")}\``],
    };
  },
});

const folder: Group = {
  name: "folder",
  summary: "Folders of files: make one, put files in, see what is inside, download it whole, rename, delete",
  subcommands: { show, get, create, add, remove, rename, delete: del },
  fallback: "show",
};

export default folder;
