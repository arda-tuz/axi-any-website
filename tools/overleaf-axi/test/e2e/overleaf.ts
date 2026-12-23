import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";

/**
 * An invented Overleaf that behaves like the real one: projects with their files, comments and tracked changes, a history
 * that every change adds to, the live channel of the editor (socket.io 0.9 over plain requests), a compiler that reads the
 * text. Where the real one has a trap, this one has it too: text on the channel comes as bytes, a wrong version is refused, an
 * upload over a text keeps its comments, a text with an emoji becomes a file.
 */
// biome-ignore lint/suspicious/noExplicitAny: test data
export type Json = any;

let made = 0;
const T0 = Date.UTC(2026, 2, 2, 9, 0);
/** When what is made now was made: long ago while the invented projects are laid out, then the present. */
let born = (): number => T0;
/** 24 signs of base 16, as all ids of Overleaf, the first eight the second it was made; each a new one. */
export const newId = (): string => `${Math.floor(born() / 1000).toString(16)}${(made += 1).toString(16).padStart(16, "0")}`;
/** A time that goes on with each use, one minute each. */
let minutes = 0;
const tick = (): number => T0 + (minutes += 1) * 60_000;

export const TOKEN = "csrf-3b1f";
export interface Person { id: string; first_name: string; last_name: string; email: string }
const person = (first: string, last: string): Person => ({ id: newId(), first_name: first, last_name: last, email: `${first.toLowerCase()}@example.org` });
export const ME = person("Sam", "Sample");
export const ADA = person("Ada", "Example");
export const BOB = person("Bob", "Muster");
export const CEM = person("Cem", "Örnek");
/** The same person as the list of projects writes it. */
const camel = ({ id, first_name, last_name, email }: Person): Json => ({ id, email, firstName: first_name, lastName: last_name });
const under = ({ id, ...rest }: Person): Json => ({ _id: id, ...rest });

export interface Node { id: string; name: string; kind: "doc" | "file" | "folder"; parent: string; text?: string; data?: Buffer; linked?: Json; created: string; version: number; comments: Json[]; changes: Json[] }
interface Seen { id: string; path: string; editable: boolean; content: Buffer }
interface Version { files: Map<string, Seen>; by: Person; at: number; origin?: Json }
export interface Project {
  id: string; name: string; owner: Person; level: string; archived: boolean; trashed: boolean; changed: number; changedBy: Person;
  compiler: string; image: string; spelling: string; main: string; root: string; nodes: Map<string, Node>; versions: Version[]; labels: Json[];
  chat: Json[]; threads: Record<string, { messages: Json[]; resolved?: boolean }>; members: Array<{ who: Person; may: string }>; invites: Json[]; asks: Person[];
  link: string; tracking: boolean; mayTrack: boolean; mails: Json; broken?: boolean;
}
const FEATURES = { collaborators: 1, versioning: false, dropbox: false, github: false, gitBridge: false, compileTimeout: 10, compileGroup: "standard", trackChanges: false, mendeley: false, zotero: false, referencesSearch: false, symbolPalette: false, papers: false, aiUsageQuota: "free", offlineMode: false };
const MAILS = ["commentOnOwnProject", "commentOnInvitedProject", "repliesOnAuthoredThread", "repliesOnParticipatingThread", "mentionsInThread", "commentResolvedOnAuthoredThread", "commentResolvedOnParticipatingThread", "commentReopenedOnAuthoredThread", "commentReopenedOnParticipatingThread", "trackedChangesOnOwnProject", "trackedChangesOnInvitedProject", "trackChangesAcceptedOnAuthoredChange", "trackChangesRejectedOnAuthoredChange", "muteAllNotifications"];

/** A zip with its files as they are; enough for whoever reads one. */
export function zip(files: Array<[path: string, data: Buffer]>): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [path, data] of files) {
    const name = Buffer.from(path);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(at, 42);
    parts.push(head, name, data);
    list.push(entry, name);
    at += 30 + name.length + data.length;
  }
  const middle = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(middle.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, middle, end]);
}
/** The names in such a zip and what they hold. */
export function unzip(data: Buffer): Record<string, Buffer> {
  const out: Record<string, Buffer> = {};
  for (let at = 0; data.readUInt32LE(at) === 0x04034b50; ) {
    const [size, name] = [data.readUInt32LE(at + 18), data.readUInt16LE(at + 26)];
    out[data.toString("utf8", at + 30, at + 30 + name)] = data.subarray(at + 30 + name, at + 30 + name + size);
    at += 30 + name + size;
  }
  return out;
}
/** A PDF with one line of text on each page. */
export function pdf(lines: string[]): Buffer {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${lines.length} /Kids [${lines.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for (const [i, line] of lines.entries()) {
    const text = `BT /F1 18 Tf 72 700 Td (${line}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const places = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const start = out.length;
  return Buffer.from(`${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}

const TEXT = /\.(tex|bib|txt|cls|sty|md)$/i;
/** Text on the live channel: the bytes of its UTF-8, a sign for each. */
const wire = (text: string): string => Buffer.from(text, "utf8").toString("latin1");
export const hashOf = (data: Buffer): string => createHash("sha1").update(data).digest("hex");

export class Overleaf {
  projects = new Map<string, Project>();
  tags: Json[] = [];
  library: Json[] = [];
  trash: Json[] = [];
  /** What somebody else does right after the files of a project were sent. */
  meanwhile: (() => void) | undefined;
  /** The token every request has to carry; the page of the projects names the present one. */
  token = TOKEN;
  /** The key for the search, as Overleaf's pages name it. */
  searchKey = "search-key-1";
  settings: Json = { overallTheme: "light-", editorTheme: "textmate", editorLightTheme: "textmate", editorDarkTheme: "cobalt", fontSize: 12, fontFamily: "lucida", lineHeight: "normal", mode: "none", autoComplete: true, autoPairDelimiters: true, syntaxValidation: false, mathPreview: true, pdfViewer: "pdfjs", darkModePdf: false, breadcrumbs: true, editorTabs: true, nonBlinkingCursor: false };
  words = ["arXiv", "Überleaf"];
  notices: Json[] = [];
  builds = new Map<string, { project: Project; files: Map<string, Buffer> }>();
  private readonly rooms = new Map<string, { project: Project | undefined; waiting: string[] }>();

  constructor() {
    const thesis = this.make("Sample thesis", {
      "main.tex": "\\documentclass{report}\n\\begin{document}\n% \\section{Not a heading}\n\\title{A Sample Thesis}\n\\include{chapters/intro}\n\\chapter{Results}\\label{ch:results}\nWe show that the way is short.\n\\begin{figure}\n\\includegraphics{figures/plot.png}\n\\caption{The \\emph{long} way}\\label{fig:way}\n\\end{figure}\n\\bibliography{refs}\n\\end{document}\n",
      "chapters/intro.tex": "\\chapter{Introduction}\\label{ch:intro}\nThis is where we begin: ğüş – ∑.\n\\section[Short]{Why {we} begin}\n",
      "refs.bib": "@book{knuth84,\n  title = {The {TeX}book},\n  author = {Donald E. Knuth},\n  year = 1984,\n  month = oct\n}\n@article{shannon48,\n  title = {A Mathematical Theory},\n  author = {Claude Shannon},\n  journal = {Bell System Technical Journal},\n  doi = {10.1002/j.1538-7305.1948.tb01338.x},\n  year = {1948}\n}\n",
      "figures/plot.png": Buffer.from("89504e470d0a1a0a00ff00ff", "hex"),
    });
    thesis.members.push({ who: ADA, may: "readAndWrite" });
    this.put(thesis, "data.csv", Buffer.from("a,b\n1,2\n"), { provider: "url", url: "https://data.example.org/data.csv" });
    this.commit(thesis, ADA, { kind: "upload" });
    const intro = this.at(thesis, "chapters/intro.tex");
    this.remark(thesis, intro, "we begin", ADA, ["Is this the right place?", "I think so"]);
    this.remark(thesis, this.at(thesis, "main.tex"), "the way is short", ME, ["Shorter than what?"], true);
    const report = this.make("Group report", { "main.tex": "\\documentclass{article}\n\\begin{document}\nTogether, 2 are more than 1.\n\\end{document}\n" }, { owner: ADA, level: "readAndWrite" });
    report.mayTrack = true;
    this.track(report, this.at(report, "main.tex"), "Together, ", "insert");
    this.track(report, this.at(report, "main.tex"), "much ", "delete", "more");
    this.make("Lecture notes", { "main.tex": "\\documentclass{article}\n" }, { owner: BOB, level: "readOnly" });
    this.make("Old draft", { "main.tex": "x\n" }).archived = true;
    this.make("Scrap", { "main.tex": "x\n" }).trashed = true;
    this.make("Twin", { "main.tex": "one\n" });
    this.make("Twin", { "main.tex": "two\n" });
    for (const [text, by] of [["Shall we start?", ADA], ["Yes, on Monday", ME], ["Good", ADA]] as const) thesis.chat.unshift(this.message(text, by));
    this.tags.push({ _id: newId(), user_id: ME.id, name: "Thesis", color: "#2DA94F", project_ids: [thesis.id], __v: 0 });
    const entry = (key: string, type: string, fields: Record<string, string>): Json => ({ id: newId(), key, type, fields: Object.entries(fields).map(([name, editableValue]) => ({ name, editableValue })), updatedAt: new Date(tick()).toISOString() });
    this.library.push(entry("lamport94", "book", { title: "{LaTeX}: A Document Preparation System", author: "Leslie Lamport", year: "1994" }), entry("turing50", "article", { title: "Computing Machinery and Intelligence", author: "Alan Turing", journal: "Mind", year: "1950" }), entry("hopper52", "inproceedings", { title: "The Education of a Computer", author: "Grace Hopper", booktitle: "Proceedings of the ACM", year: "1952" }));
    this.trash.push(entry("old60", "misc", { title: "An Old Note", author: "Nobody", year: "1960" }));
    // The last thing that happened to any project happened to this one.
    this.apply(intro, [{ p: (intro.text as string).length, i: "We show nothing here.\n" }]);
    this.commit(thesis, ME);
    born = Date.now;
  }

  named(name: string): Project {
    return [...this.projects.values()].find((one) => one.name === name) as Project;
  }
  make(name: string, files: Record<string, string | Buffer>, more: { owner?: Person; level?: string } = {}): Project {
    const root = newId();
    const project: Project = { id: newId(), name, owner: more.owner ?? ME, level: more.level ?? "owner", archived: false, trashed: false, changed: 0, changedBy: ME, compiler: "pdflatex", image: "texlive-full:2026.1", spelling: "en_US", main: "", root, nodes: new Map(), versions: [{ files: new Map(), by: ME, at: tick() }], labels: [], chat: [], threads: {}, members: [], invites: [], asks: [], link: "private", tracking: false, mayTrack: false, mails: Object.fromEntries(MAILS.map((key) => [key, !["commentOnInvitedProject", "muteAllNotifications"].includes(key)])) };
    this.projects.set(project.id, project);
    for (const [path, data] of Object.entries(files)) this.put(project, path, data);
    project.main = this.find(project, "main.tex")?.id ?? "";
    this.commit(project, project.owner);
    return project;
  }

  // Files.
  path(project: Project, node: Node): string {
    const above = node.parent === project.root ? "" : `${this.path(project, project.nodes.get(node.parent) as Node)}/`;
    return above + node.name;
  }
  find(project: Project, path: string): Node | undefined {
    return [...project.nodes.values()].find((one) => this.path(project, one) === path);
  }
  at(project: Project, path: string): Node {
    const node = this.find(project, path);
    if (!node) throw new Error(`the invented project ${project.name} has no ${path}`);
    return node;
  }
  text(project: Project, path: string): string {
    return this.at(project, path).text as string;
  }
  folder(project: Project, path: string, from = project.root): string {
    if (!path || path === ".") return from;
    let parent = from;
    for (const name of path.split("/")) {
      const there = [...project.nodes.values()].find((one) => one.parent === parent && one.name === name);
      parent = there?.id ?? this.add(project, { name, kind: "folder", parent }).id;
    }
    return parent;
  }
  add(project: Project, one: Pick<Node, "name" | "kind" | "parent"> & Partial<Node>): Node {
    const node: Node = { id: newId(), created: new Date(tick()).toISOString(), version: 1, comments: [], changes: [], ...one };
    project.nodes.set(node.id, node);
    return node;
  }
  /** What an upload does: a text changes in place, a file becomes a new one, a text that the editor cannot hold becomes a file. */
  put(project: Project, path: string, given: string | Buffer, linked?: Json, from = project.root): Node {
    const data = Buffer.from(given);
    const text = data.toString("utf8");
    const parent = this.folder(project, path.split("/").slice(0, -1).join("/"), from);
    const name = path.split("/").at(-1) as string;
    const old = [...project.nodes.values()].find((one) => one.parent === parent && one.name === name);
    const isDoc = !linked && TEXT.test(name) && !/[\u{10000}-\u{10ffff}]/u.test(text);
    if (old?.kind === "doc" && isDoc) {
      let [head, tail] = [0, 0];
      const before = old.text as string;
      while (head < before.length && before[head] === text[head]) head += 1;
      while (tail < Math.min(before.length, text.length) - head && before.at(-1 - tail) === text.at(-1 - tail)) tail += 1;
      this.apply(old, [...(before.length - tail > head ? [{ p: head, d: before.slice(head, before.length - tail) }] : []), ...(text.length - tail > head ? [{ p: head, i: text.slice(head, text.length - tail) }] : [])]);
      return old;
    }
    if (old) project.nodes.delete(old.id);
    return this.add(project, { name, parent, ...(isDoc ? { kind: "doc", text } : { kind: "file", data, ...(linked ? { linked: { ...linked, importedAt: new Date(tick()).toISOString() } } : {}) }) });
  }
  drop(project: Project, id: string): void {
    for (const one of project.nodes.values()) if (one.parent === id) this.drop(project, one.id);
    project.nodes.delete(id);
  }
  files(project: Project): Array<[path: string, node: Node]> {
    return [...project.nodes.values()].filter((one) => one.kind !== "folder").map((one): [string, Node] => [this.path(project, one), one]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }
  content = (node: Node): Buffer => node.data ?? Buffer.from(node.text as string);

  /** Changes of a text, one after the other, as the editor sends them. False: they do not fit the text. */
  apply(doc: Node, ops: Json[]): boolean {
    for (const op of ops) {
      const text = doc.text as string;
      if ("c" in op) {
        if (text.slice(op.p, op.p + op.c.length) !== op.c) return false;
        doc.comments.push({ id: op.t, op: { c: op.c, p: op.p, t: op.t }, metadata: { user_id: ME.id, ts: new Date(tick()).toISOString() } });
      } else if ("d" in op) {
        if (text.slice(op.p, op.p + op.d.length) !== op.d) return false;
        doc.text = text.slice(0, op.p) + text.slice(op.p + op.d.length);
        // A comment loses the words that go, and does not get them back.
        for (const { op: on } of doc.comments) on.c = on.c.slice(0, Math.max(0, op.p - on.p)) + on.c.slice(Math.max(0, op.p + op.d.length - on.p));
        for (const mark of [...doc.comments, ...doc.changes]) if (mark.op.p > op.p) mark.op.p = Math.max(op.p, mark.op.p - op.d.length);
      } else {
        doc.text = text.slice(0, op.p) + op.i + text.slice(op.p);
        for (const { op: on } of doc.comments) if (op.p > on.p && op.p < on.p + on.c.length) on.c = on.c.slice(0, op.p - on.p) + op.i + on.c.slice(op.p - on.p);
        for (const mark of [...doc.comments, ...doc.changes]) if (mark.op.p >= op.p) mark.op.p += op.i.length;
      }
      // An undo settles the tracked change that stood there.
      if (op.u) doc.changes = doc.changes.filter((one) => one.op.i !== op.d || one.op.d !== op.i);
    }
    doc.version += 1;
    return true;
  }
  message(content: string, by: Person): Json {
    return { id: newId(), content, timestamp: tick(), user_id: by.id, user: by };
  }
  remark(project: Project, doc: Node, words: string, by: Person, says: string[], resolved = false): string {
    const thread = newId();
    doc.comments.push({ id: thread, op: { c: words, p: (doc.text as string).indexOf(words), t: thread }, metadata: { user_id: by.id, ts: new Date(tick()).toISOString() } });
    project.threads[thread] = { messages: says.map((text, i) => this.message(text, i % 2 ? ME : by)), ...(resolved ? { resolved } : {}) };
    return thread;
  }
  /** A tracked change: words that were put in, or words that were taken out before others. */
  track(project: Project, doc: Node, words: string, kind: "insert" | "delete", before = words): void {
    doc.changes.push({ id: newId(), op: { [kind === "insert" ? "i" : "d"]: words, p: (doc.text as string).indexOf(before) }, metadata: { user_id: project.owner.id, ts: new Date(tick()).toISOString() } });
  }

  // History.
  commit(project: Project, by: Person = ME, origin?: Json): void {
    const files = new Map(this.files(project).map(([path, node]) => [path, { id: node.id, path, editable: node.kind === "doc", content: this.content(node) }]));
    const at = tick();
    project.versions.push({ files, by, at, ...(origin ? { origin } : {}) });
    Object.assign(project, { changed: at, changedBy: by });
  }
  compare(project: Project, from: number, to: number): Json[] {
    const [old, now] = [project.versions[from] as Version, project.versions[to] as Version];
    const out: Json[] = [];
    for (const file of now.files.values()) {
      const before = [...old.files.values()].find((one) => one.id === file.id);
      const one = { pathname: before?.path ?? file.path, editable: file.editable };
      out.push(!before ? { ...one, operation: "added" } : before.path !== file.path ? { ...one, newPathname: file.path, operation: "renamed" } : before.content.equals(file.content) ? one : { ...one, operation: "edited" });
    }
    const gone = new Map<string, Json>();
    for (let v = from; v <= to; v += 1) for (const file of project.versions[v]?.files.values() ?? []) if (![...now.files.values()].some((one) => one.id === file.id)) gone.set(file.id, { pathname: file.path, operation: "removed", deletedAtV: v, editable: file.editable });
    return [...out, ...gone.values()];
  }
  /** What the page lists as one version: from which to which, by whom, what happened. */
  update(project: Project, v: number): Json {
    const { by, at, origin } = project.versions[v] as Version;
    const diff = this.compare(project, v - 1, v);
    return { fromV: v - 1, toV: v, meta: { users: [by], start_ts: at, end_ts: at, ...(origin ? { origin } : {}) }, labels: project.labels.filter((one) => one.version === v), pathnames: diff.filter((one) => one.operation === "edited").map((one) => one.pathname), project_ops: diff.flatMap((one): Json[] => (one.operation === "added" ? [{ add: { pathname: one.pathname } }] : one.operation === "removed" ? [{ remove: { pathname: one.pathname } }] : one.operation === "renamed" ? [{ rename: { pathname: one.pathname, newPathname: one.newPathname } }] : [])) };
  }

  // The live channel.
  join(id: string): string {
    const sid = `s${(made += 1)}`;
    const project = this.projects.get(id);
    this.rooms.set(sid, { project, waiting: ["1::", project ? `5:::${JSON.stringify({ name: "joinProjectResponse", args: [{ publicId: `P.${sid}`, project: this.inside(project), permissionsLevel: project.level, protocolVersion: 2 }] })}` : "7:::1+0"] });
    return `${sid}:60:60:websocket,htmlfile,xhr-polling,jsonp-polling`;
  }
  /** What waits for the caller: alone as it is, several each behind its length. */
  hear(sid: string): string {
    const waiting = this.rooms.get(sid)?.waiting.splice(0) ?? ["7:::1+0"];
    return waiting.length > 1 ? waiting.map((one) => `\ufffd${one.length}\ufffd${one}`).join("") : (waiting[0] ?? "8::");
  }
  /** One frame: a document is given with everything on it, a change is taken when it fits. */
  frame(sid: string, said: string): void {
    const room = this.rooms.get(sid);
    const [, number, rest] = /^5:(\d+)\+::([\s\S]*)$/.exec(said) ?? [];
    if (!room?.project || !rest) throw new Error(`no frame: ${said.slice(0, 80)}`);
    const { name, args } = JSON.parse(rest);
    const doc = room.project.nodes.get(args[0]) as Node;
    const say = (value: unknown): void => void room.waiting.push(`6:::${number}+${JSON.stringify(value)}`);
    if (name === "joinDoc") {
      const heard = (one: Json): Json => ({ ...one, op: Object.fromEntries(Object.entries(one.op).map(([key, value]) => [key, typeof value === "string" ? wire(value) : value])) });
      say([null, (doc.text as string).split("\n").map(wire), doc.version, [], { comments: doc.comments.map(heard), changes: doc.changes.map(heard) }, "sharejs-text-ot"]);
      return;
    }
    if (name !== "applyOtUpdate") throw new Error(`the channel knows no ${name}`);
    const { op, v } = args[1];
    // So many places in one change are taken, and then the history chokes on them for good.
    if (op.length > 20_000) room.project.broken = true;
    if (rest.length > 2_000_000) return void room.waiting.push("7:::1+0");
    if (v !== doc.version || room.project.level === "readOnly" || !this.apply(doc, op)) return void room.waiting.push("7:::1+0");
    if (!op.every((one: Json) => "c" in one)) this.commit(room.project);
    room.waiting.push(`6:::${number}`, `5:::${JSON.stringify({ name: "otUpdateApplied", args: [{ v, doc: doc.id }] })}`);
  }
  inside(project: Project): Json {
    const folder = (id: string, name: string): Json => {
      const mine = [...project.nodes.values()].filter((one) => one.parent === id);
      return { _id: id, name, folders: mine.filter((one) => one.kind === "folder").map((one) => folder(one.id, one.name)), docs: mine.filter((one) => one.kind === "doc").map((one) => ({ _id: one.id, name: one.name })), fileRefs: mine.filter((one) => one.kind === "file").map((one) => ({ _id: one.id, name: one.name, linkedFileData: one.linked ?? null, created: one.created, hash: hashOf(one.data as Buffer) })) };
    };
    return { _id: project.id, name: project.name, rootDoc_id: project.main, rootFolder: [folder(project.root, "rootFolder")], publicAccesLevel: project.link, compiler: project.compiler, spellCheckLanguage: project.spelling, imageName: project.image, trackChangesState: project.tracking, owner: { ...under(project.owner), privileges: "owner" }, members: project.members.map(({ who, may }) => ({ ...under(who), privileges: may })), invites: project.invites, features: { ...FEATURES, trackChanges: project.mayTrack } };
  }

  // Compiling.
  compile(project: Project, body: Json): Json {
    const main = project.nodes.get(body.rootDoc_id ?? project.main);
    const build = `1a2b3c4d5e6-${newId().slice(-16)}`;
    const answer = (status: string, files: Map<string, Buffer>): Json => {
      this.builds.set(build, { project, files });
      return { status, buildId: build, outputFiles: [...files].map(([path, data]) => ({ path, url: `/project/${project.id}/user/${ME.id}/build/${build}/output/${path}`, type: path.split(".").at(-1), build, ...(path === "output.pdf" ? { size: data.length } : {}) })), compileGroup: "standard", clsiServerId: "clsi-7", pdfDownloadDomain: "https://compiles.overleafusercontent.com/zone/b" };
    };
    if (!main?.text) return { status: "validation-problems", buildId: build, outputFiles: [], compileGroup: "standard", clsiServerId: "clsi-7", pdfDownloadDomain: "" };
    const said: string[] = ["This is pdfTeX, Version 3.141592653 (TeX Live 2026)", "(/compile/main.tex".replace("main.tex", this.path(project, main)), "(/usr/local/texlive/2026/texmf-dist/tex/latex/base/report.cls", "Document Class: report 2026/01/01", ")"];
    let broken = false;
    const read = (node: Node): void => {
      for (const [i, line] of (node.text as string).split("\n").entries()) {
        const inner = /\\(?:include|input)\{([^}]+)\}/.exec(line)?.[1];
        const file = inner && (this.find(project, `${inner}.tex`) ?? this.find(project, inner));
        if (file) {
          said.push(`(./${this.path(project, file)}`);
          read(file);
          said.push(")");
        }
        const wrong = /\\wrong\w*/.exec(line);
        if (wrong) {
          broken = true;
          said.push("! Undefined control sequence.", `l.${i + 1} ${line.slice(0, wrong.index + wrong[0].length)}`, " ".repeat(20), "The control sequence at the end of the top line", "");
        }
        const ref = /\\ref\{([^}]+)\}/.exec(line)?.[1];
        if (ref && !this.files(project).some(([, one]) => one.text?.includes(`\\label{${ref}}`))) said.push("", `LaTeX Warning: Reference \`${ref}' on page 1 undefined on input line ${i + 1}.`, "");
        if (line.length > 200) said.push(`Overfull \\hbox (12.5pt too wide) in paragraph at lines ${i + 1}--${i + 2}`, "[]\\OT1/cmr/m/n/10 a line that goes on", " []", "");
      }
    };
    read(main);
    said.push(")");
    // An error stops LaTeX only when it was told so.
    const stopped = broken && body.stopOnFirstError;
    if (!stopped) said.push("Output written on output.pdf (3 pages, 1234 bytes).");
    const files = new Map<string, Buffer>([["output.aux", Buffer.from("\\relax\n")], ["output.log", Buffer.from(`${said.join("\n")}\n`)]]);
    if (this.find(project, "refs.bib")) files.set("output.bbl", Buffer.from("\\begin{thebibliography}{1}\\end{thebibliography}\n")).set("output.blg", Buffer.from("This is BibTeX, Version 0.99e\nWarning--empty publisher in knuth84\n(There was 1 warning)\n"));
    if (!stopped) files.set("output.pdf", pdf([body.draft ? "Draft of the thesis" : "Title of the thesis", "Chapter one begins", "Chapter two ends"]));
    return answer(stopped ? "failure" : "success", files);
  }

  /** Entries that were written a moment ago: Overleaf's index does not have them yet. */
  readonly late = new Set<string>();
  /** The entries of the .bib files as Overleaf's index has them: a word without braces is lost there. */
  references(project: Project): Json[] {
    return this.files(project).filter(([path]) => path.endsWith(".bib")).flatMap(([pathname, node]) => [...(node.text as string).matchAll(/@(\w+)\{([^,\s]+),\n([\s\S]*?)\n\}/g)].map(([, type, key, body]) => ({ id: `${pathname}-${key}`, key, type, pathname, fields: (body as string).split("\n").map((line) => /^\s*(\w+)\s*=\s*(?:\{(.*)\}|(\w+)),?$/.exec(line)).filter((one) => one !== null).map(([, name, value, bare]) => ({ name, value: value ?? (/^\d+$/.test(bare ?? "") ? bare : "") })) }))).filter((one) => !this.late.has(one.key as string));
  }
}

/** What the search of the help and of the gallery knows. */
export const SEARCHED: Record<string, Json[]> = {
  "learn-wiki": [
    { pageName: "Tables", sectionName: "Multi-page tables", content: "Multi-page tables\nA table that is longer than a page &amp; how to break it", kb: false },
    { pageName: "Tables", sectionName: "Colours", content: "Colours\nRows of a table can have colours", kb: false },
    { pageName: "Sharing_a_project", sectionName: "", content: "Share a project, or a table of it, with others", kb: true },
  ],
  "gallery-production": [
    { title: "Conference Template", author: "The Society", description: "For papers &amp; posters of the conference", tags: [{ id: 1, name: "conference-paper", title: "Conference Paper" }, { id: 2, name: "society", title: "The Society" }], url: "https://www.overleaf.com/latex/templates/conference-template/abcdefghijkl", type: "template", official: true },
    { title: "Another Conference Poster", author: "Ada Example", description: "A poster", tags: [{ id: 1, name: "conference-paper", title: "Conference Paper" }], url: "/latex/examples/another-poster/mnopqrstuvwx", type: "example", official: false },
  ],
};

const worlds = new WeakMap<object, Overleaf>();
/** The one invented Overleaf of a test file's fake. */
export function overleafOf(fake: Fake): Overleaf {
  const known = worlds.get(fake.requests) ?? new Overleaf();
  worlds.set(fake.requests, known);
  return known;
}

export const NOT_FOUND: FakeResponse = { status: 404, headers: { "content-type": "text/html; charset=utf-8" }, body: "<!DOCTYPE html><title>Not found</title>", unchecked: true };
export const refuse = (status: number, body: Json): FakeResponse => ({ status, body, unchecked: true, ...(typeof body === "string" ? { headers: { "content-type": "text/plain; charset=utf-8" } } : {}) });
export const segment = (request: FakeRequest, n: number): string => decodeURIComponent(request.path.split("/")[n] ?? "");
/** The fields and files of a form with several parts. */
export async function partsOf(request: FakeRequest): Promise<{ fields: Record<string, string>; data: Buffer; name: string }> {
  const form = await new Response(request.raw as Uint8Array<ArrayBuffer>, { headers: { "content-type": request.headers["content-type"] as string } }).formData();
  const file = form.get("qqfile") as File;
  return { fields: Object.fromEntries([...form].filter((one): one is [string, string] => typeof one[1] === "string")), data: Buffer.from(await file.arrayBuffer()), name: file.name };
}

export interface Desk {
  site: Overleaf;
  /** Answer a request; one that is no GET has to carry the token of the page. */
  on: (id: string, answer: (request: FakeRequest) => unknown) => void;
  /** The same for a request on one project, which has to exist and, for a change, to be one the account may change. */
  of: (id: string, answer: (project: Project, request: FakeRequest) => unknown) => void;
}
const isResponse = (value: unknown): value is FakeResponse => typeof value === "object" && value !== null && ("status" in value || "unchecked" in value) && !("buildId" in value);
export function deskOf(fake: Fake): Desk {
  const site = overleafOf(fake);
  const on: Desk["on"] = (id, answer) =>
    fake.handle(id, async (request) => {
      if (request.method !== "GET" && request.headers["x-csrf-token"] !== site.token) return refuse(403, "Forbidden");
      const said = await answer(request);
      return said === undefined ? {} : isResponse(said) ? said : { body: said };
    });
  return { site, on, of: (id, answer) => on(id, (request) => {
    const project = site.projects.get(segment(request, 2));
    return project ? answer(project, request) : NOT_FOUND;
  }) };
}
/** Nothing but the owner's own may be changed in a project that can only be viewed. */
export const mayEdit = (project: Project): FakeResponse | undefined => (project.level === "readOnly" ? refuse(403, { message: "restricted" }) : undefined);

/** What several groups ask: the lists, the live channel, files, compiling, the pages. */
export function installShared(fake: Fake): void {
  const { site, on, of } = deskOf(fake);
  on("me", () => ({ id: ME.id, email: ME.email, first_name: ME.first_name, last_name: ME.last_name }));
  on("projects", () => {
    const all = [...site.projects.values()].sort((a, b) => b.changed - a.changed);
    return { totalSize: all.length, projects: all.map((one) => ({ id: one.id, name: one.name, archived: one.archived, trashed: one.trashed, accessLevel: one.level, source: one.level === "owner" ? "owner" : "invite", joined: true, lastUpdated: new Date(one.changed).toISOString(), lastUpdatedBy: camel(one.changedBy), owner: camel(one.owner) })) };
  });
  on("tags", () => site.tags);
  of("entities", (project) => ({ project_id: project.id, entities: site.files(project).map(([path, node]) => ({ path: `/${path}`, type: node.kind })) }));
  of("doc-text", (project, request) => project.nodes.get(segment(request, 4))?.text ?? NOT_FOUND);
  of("project-files", (project) => {
    if (project.broken) return refuse(500, "");
    const body = zip(site.files(project).map(([path, node]) => [path, site.content(node)]));
    site.meanwhile?.();
    return { status: 200, body };
  });
  of("upload", async (project, request) => {
    const no = mayEdit(project);
    if (no) return no;
    const { fields, data } = await partsOf(request);
    const folder = String(request.query.folder_id);
    if (folder !== project.root && !project.nodes.has(folder)) return refuse(422, { success: false, error: "folder_not_found" });
    const path = fields.relativePath && fields.relativePath !== "null" ? fields.relativePath : (fields.name as string);
    const node = site.put(project, path, data, undefined, folder);
    site.commit(project, ME, { kind: "upload" });
    return { success: true, entity_id: node.id, entity_type: node.kind, ...(node.data ? { hash: hashOf(node.data) } : {}) };
  });
  of("entity-delete", (project, request) => {
    const node = project.nodes.get(segment(request, 4));
    if (!node || node.kind !== segment(request, 3)) return NOT_FOUND;
    site.drop(project, node.id);
    site.commit(project);
    return undefined;
  });
  fake.handle("room-open", ({ query }) => ({ body: site.join(String(query.projectId)) }));
  fake.handle("room-hear", (request) => ({ body: site.hear(segment(request, 4)) }));
  fake.handle("room-frame", (request) => (site.frame(segment(request, 4), request.raw.toString("utf8")), { body: "1" }));
  of("compile", (project, request) => site.compile(project, request.body));
  on("lib-list", ({ query }) => {
    const all = (query.trashed ? site.trash : site.library).filter((one) => !query.search || JSON.stringify(one).toLowerCase().includes(String(query.search).toLowerCase()));
    // Two on a page, so that whoever wants all has to go on.
    const from = Number(query.cursor ?? 0);
    return { items: all.slice(from, from + 2), ...(all.length > from + 2 ? { nextCursor: String(from + 2) } : {}) };
  });
  of("page-editor", (project) => {
    const meta = (name: string, value: unknown): string => `<meta name="${name}" data-type="json" content="${JSON.stringify(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">`;
    return `<!DOCTYPE html><html><head><meta name="ol-project_id" content="${project.id}"><meta name="ol-projectName" content="${project.name.replaceAll("&", "&amp;")}">${meta("ol-userSettings", site.settings)}${meta("ol-learnedWords", site.words)}${meta("ol-editorThemes", [{ name: "cobalt", dark: true }, { name: "textmate", dark: false }])}${meta("ol-legacyEditorThemes", [{ name: "monokai", dark: true }])}${meta("ol-imageNames", [{ imageName: "texlive-full:2026.1", imageDesc: "TeX Live 2026", allowed: true }, { imageName: "texlive-full:2025.1", imageDesc: "TeX Live 2025", allowed: true }, { imageName: "texlive-full:nightly", imageDesc: "Labs", allowed: false }])}${meta("ol-languages", [{ code: "en_US", name: "English (American)" }, { code: "tr_TR", name: "Turkish" }])}</head></html>`;
  });
  fake.handle("page-templates", () => ({ body: `<!DOCTYPE html><meta name="ol-algolia" data-type="json" content="{&quot;appId&quot;:&quot;APP1&quot;,&quot;apiKey&quot;:&quot;${site.searchKey}&quot;}">${[["academic-journal", "Journal articles"], ["cv", "CVs &amp; résumés"]].map(([tag, title]) => `<div class="gallery-thumbnail col-12"><a href="/latex/templates/tagged/${tag}"><div class="thumbnail-tag"><img src="/img/${tag}.svg" alt="${title}"></div><span class="caption-title">${title}</span></a><p>Some of them.</p></div>`).join("")}` }));
  fake.handle("search", (request) => {
    if (request.query["x-algolia-api-key"] !== site.searchKey) return refuse(403, { message: "Invalid Application-ID or API key", status: 403 });
    const { query, offset, length } = request.body as Json;
    const all = (SEARCHED[segment(request, 3)] ?? []).filter((one) => String(query).toLowerCase().split(" ").every((part) => JSON.stringify(one).toLowerCase().includes(part)));
    return { body: { hits: all.slice(offset, offset + length), nbHits: all.length } };
  });
  fake.handle("page-projects", () => ({ body: `<!DOCTYPE html><meta name="ol-csrfToken" content="${site.token}"><script src="https://cdn.overleaf.com/js/runtime-0123456789abcdef0123.js"></script><script src="https://cdn.overleaf.com/js/pages/project-list-0123456789abcdef0123.js"></script>` }));
}
