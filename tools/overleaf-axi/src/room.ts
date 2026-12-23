import { dict, dicts, fail, isDict, list, str, usage, type CallInput, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { inFiles, run } from "./diff.ts";
import { projectName } from "./format.ts";

/**
 * The live channel of the editor. Overleaf gives the ids of files and folders, and a document together with its comments and
 * tracked changes, only here, and it takes a change inside a document only here. The page speaks socket.io 0.9 over a
 * websocket; the same server speaks it over plain requests, where one waiting GET brings the next messages.
 */
export interface Entity {
  /** Without the leading slash; a folder's ends with one. */
  path: string;
  id: string;
  kind: "doc" | "file" | "folder";
  parent: string;
  hash?: string;
  created?: string;
  linked?: Dict;
}
export interface Comment { id: string; at: number; quote: string; by: string; time: string }
export interface Change { id: string; at: number; kind: "insert" | "delete"; text: string; by: string; time: string }
export interface Doc { id: string; path: string; text: string; version: number; comments: Comment[]; changes: Change[] }

/** The channel sends text as the bytes of its UTF-8, one character for each byte. */
const heard = (text: unknown): string => Buffer.from(str(text), "latin1").toString("utf8");
/** Several messages in one answer are each led by their length. */
const messages = (answer: string): string[] => (answer.startsWith("\ufffd") ? answer.split(/\ufffd\d+\ufffd/).filter(Boolean) : [answer]);
const PATIENCE = 20_000;

function flatten(folder: Dict, at: string, out: Entity[]): Entity[] {
  const parent = str(folder._id);
  for (const doc of dicts(folder.docs)) out.push({ path: at + str(doc.name), id: str(doc._id), kind: "doc", parent });
  for (const file of dicts(folder.fileRefs)) out.push({ path: at + str(file.name), id: str(file._id), kind: "file", parent, hash: str(file.hash), created: str(file.created), ...(isDict(file.linkedFileData) && file.linkedFileData.provider ? { linked: file.linkedFileData } : {}) });
  for (const inner of dicts(folder.folders)) {
    out.push({ path: `${at}${str(inner.name)}/`, id: str(inner._id), kind: "folder", parent });
    flatten(inner, `${at}${str(inner.name)}/`, out);
  }
  return out;
}

export class Room {
  project: Dict = {};
  level = "";
  root = "";
  entities: Entity[] = [];
  private readonly waiting: string[] = [];
  private asked = 0;
  private readonly id: string;
  private readonly sid: string;
  private constructor(id: string, sid: string) {
    this.id = id;
    this.sid = sid;
  }

  static async open(id: string): Promise<Room> {
    const sid = String(await api.call("room-open", { query: { projectId: id } })).split(":")[0] as string;
    const room = new Room(id, sid);
    const joined = await room.next((message) => message.includes('"joinProjectResponse"') || message.startsWith("7:"));
    if (joined.startsWith("7:")) fail("NOT_FOUND", `there is no project ${id}, or this account may not open it`, ["Run `overleaf-axi projects list` for the projects of the account"]);
    const answer = dict(list(dict(JSON.parse(joined.slice(joined.indexOf("{")))).args)[0]);
    room.project = dict(answer.project);
    room.level = str(answer.permissionsLevel);
    const top = dict(dicts(room.project.rootFolder)[0]);
    room.root = str(top._id);
    room.entities = flatten(top, "", []).sort((a, b) => (a.path < b.path ? -1 : 1));
    return room;
  }

  get name(): string {
    return projectName(this.id, str(this.project.name));
  }

  /** The next message that fits; the others wait for whoever asks for them. */
  private async next(fits: (message: string) => boolean): Promise<string> {
    for (const until = Date.now() + PATIENCE; Date.now() < until; ) {
      const found = this.waiting.findIndex(fits);
      if (found >= 0) return this.waiting.splice(found, 1)[0] as string;
      this.waiting.push(...messages(String(await api.call("room-hear", { path: { sid: this.sid }, query: { projectId: this.id } }))));
      if (this.waiting.some((message) => message.startsWith("7:")) && !this.waiting.some(fits)) break;
    }
    return fail("OVERLEAF_ERROR", "Overleaf's editor channel closed or stayed silent", ["Look at the project before you repeat a change: it may have arrived"], { retry: "yes" });
  }

  /** One frame of a call on the channel, as the input of a request. */
  frame(name: string, args: unknown[]): CallInput {
    this.asked += 1;
    return { path: { sid: this.sid }, query: { projectId: this.id }, files: { file: { name: "frame", type: "text/plain;charset=UTF-8", data: Buffer.from(`5:${this.asked}+::${JSON.stringify({ name, args })}`) } } };
  }

  /** The entity at a path, as `files tree` prints it. */
  find(given: string, kinds: Array<Entity["kind"]> = ["doc", "file", "folder"]): Entity {
    const wanted = given.trim().replace(/^\.?\//, "").replace(/\/$/, "");
    const found = this.entities.find((one) => one.path.replace(/\/$/, "") === wanted);
    if (found && kinds.includes(found.kind)) return found;
    if (found) usage(`${given} is a ${found.kind === "doc" ? "text document" : found.kind === "file" ? "file without editable text" : "folder"} here`, [`This command takes: ${kinds.map((kind) => (kind === "doc" ? "a text document" : kind === "file" ? "a file" : "a folder")).join(", ")}`]);
    return fail("NOT_FOUND", `there is no '${given}' in ${this.name}`, near(wanted, this.entities.map((one) => one.path)));
  }

  async doc(path: string): Promise<Doc> {
    const entity = this.find(path, ["doc"]);
    await api.call("room-ask", this.frame("joinDoc", [entity.id, { encodeRanges: true, age: 0, supportsHistoryOT: true }]));
    const mark = `6:::${this.asked}`;
    const said = await this.next((message) => message.startsWith(mark));
    const [error, lines, version, , ranges, type] = list(JSON.parse(said.slice(said.indexOf("+") + 1)));
    if (error) fail("OVERLEAF_ERROR", `Overleaf does not open ${entity.path}: ${str(dict(error).message)}`);
    if (type && type !== "sharejs-text-ot") fail("OVERLEAF_CHANGED", `${entity.path} is kept in a new form (${str(type)}) that this tool does not know`);
    const kept = dict(ranges);
    const about = (one: Dict): { by: string; time: string } => ({ by: str(dict(one.metadata).user_id), time: str(dict(one.metadata).ts) });
    return {
      id: entity.id,
      path: entity.path,
      text: list(lines).map(heard).join("\n"),
      version: Number(version),
      comments: dicts(kept.comments).map((one) => ({ id: str(dict(one.op).t) || str(one.id), at: Number(dict(one.op).p), quote: heard(dict(one.op).c), ...about(one) })),
      changes: dicts(kept.changes).map((one) => ({ id: str(one.id), at: Number(dict(one.op).p), kind: dict(one.op).i === undefined ? "delete" : "insert", text: heard(dict(one.op).i ?? dict(one.op).d), ...about(one) })),
    };
  }

  /** The request that changes a document; Overleaf takes the parts one after the other. */
  change(doc: Pick<Doc, "id" | "version">, op: Dict[]): CallInput {
    return this.frame("applyOtUpdate", [doc.id, { doc: doc.id, op, v: doc.version }]);
  }

  /** Overleaf's word that the last change is in. What others type comes under the same name, with its text (`op`). */
  async applied(): Promise<string> {
    const said = await this.next((message) => message.includes('"otUpdateError"') || (message.includes('"otUpdateApplied"') && !message.includes('"op":')) || (message.startsWith(`6:::${this.asked}+`) && message.includes("message")));
    if (!said.includes('"otUpdateApplied"')) fail("OVERLEAF_ERROR", `Overleaf refused the change: ${said.slice(0, 200)}`, ["Read the file again: somebody may have changed it in the meantime"]);
    return said;
  }
  /** Waits for the first part of a change, which was sent, and sends the others, each when the one before is in. */
  async finish(doc: Pick<Doc, "id" | "path" | "version">, parts: Dict[][]): Promise<void> {
    for (let i = 0; ; i += 1) {
      const version = doc.version + i;
      const said = await this.applied();
      const next = parts[i + 1];
      if (!next) return;
      // The places of the next part are counted in the text as it was read: with something else in between they would be wrong.
      if (!said.includes(`"v":${version},`)) fail("OVERLEAF_ERROR", `somebody else changed ${doc.path} at the same time: ${i + 1} of ${parts.length} parts of the change are in`, ["Run the same command again: it changes what is left"]);
      await api.call("room-change", this.change({ id: doc.id, version: version + 1 }, next));
    }
  }
}

/** The closest names to one that does not exist. */
export function near(wanted: string, names: string[], what = "The files"): string[] {
  const parts = wanted.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((part) => part.length > 1);
  const close = names.map((name) => ({ name, hits: parts.filter((part) => name.toLowerCase().includes(part)).length })).filter((one) => one.hits).sort((a, b) => b.hits - a.hits);
  const shown = (close.length ? close.map((one) => one.name) : names).slice(0, 12);
  return shown.length ? [`${close.length ? "Close to it" : what}: ${shown.join(", ")}`] : [];
}

/** Characters outside the first 65,536 (emoji): Overleaf's editor breaks them, and an uploaded text that has one becomes a file nobody can edit. */
export const beyond = (text: string): string | undefined => /[\u{10000}-\u{10ffff}]/u.exec(text)?.[0];

export interface Cut { at: number; old: string; now: string }
const PIECE = /[\p{L}\p{N}_]+|\n|[^\S\n]+|[^\p{L}\p{N}_\s]/gu;
/** The words that differ between two texts, first place first. What stands in both is never touched, so its comments stay. */
export function cuts(before: string, after: string): Cut[] {
  if (before === after) return [];
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  const [old, now] = [before.slice(head, before.length - tail), after.slice(head, after.length - tail)];
  if (!old || !now) return [{ at: head, old, now }];
  // git compares lines: each word is one here.
  const [a, b] = [old.match(PIECE) ?? [], now.match(PIECE) ?? []];
  const lines = (pieces: string[]): Buffer => Buffer.from(`${pieces.map((piece) => JSON.stringify(piece)).join("\n")}\n`);
  const said = inFiles([lines(a), lines(b)], ([x = "", y = ""]) => run("git", ["diff", "--no-index", "--no-color", "--no-ext-diff", "--text", "-U0", x, y]).stdout);
  const found: Cut[] = [];
  let [read, at] = [0, head];
  for (const [, from, gone = "1", to, come = "1"] of said.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    // With no line of its own a side names the line before.
    const [i, j] = [Number(from) - (gone === "0" ? 0 : 1), Number(to) - (come === "0" ? 0 : 1)];
    const same = a.slice(read, i).join("");
    at += same.length;
    const cut = { at, old: a.slice(i, i + Number(gone)).join(""), now: b.slice(j, j + Number(come)).join("") };
    const last = found.at(-1);
    // Two places with nothing but blanks and signs between them are one.
    if (last && !/[\p{L}\p{N}]/u.test(same)) Object.assign(last, { old: last.old + same + cut.old, now: last.now + same + cut.now });
    else found.push(cut);
    at += cut.old.length;
    read = i + Number(gone);
  }
  return found;
}
/** So much goes into one change: with 35,000 places in one a project's history, zip and compile were broken for good, and a message of 2 MB closes the channel. */
const MOST = { places: 2_000, characters: 500_000 };
/** The request's form of some places, in parts. The last place comes first, so that those before it keep their numbers. */
export function inParts(places: Cut[]): Dict[][] {
  const parts: Dict[][] = [];
  let [count, size] = [0, 0];
  for (const { at, old, now } of places.toReversed()) {
    if (!parts.length || count >= MOST.places || size + old.length + now.length > MOST.characters) {
      parts.push([]);
      [count, size] = [0, 0];
    }
    parts.at(-1)?.push(...(old ? [{ p: at, d: old }] : []), ...(now ? [{ p: at, i: now }] : []));
    count += 1;
    size += old.length + now.length;
  }
  return parts;
}
/** The change that makes one text of another. */
export const difference = (before: string, after: string): Dict[][] => inParts(cuts(before, after));
