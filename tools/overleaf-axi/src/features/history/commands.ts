import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { dict, dicts, download, fail, flagBool, flagInt, flagString, formatBytes, isAxiError, list as items, mapLimit, num, plural, str, usage, view, type Command, type Dict, type Group, type Parsed } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { marked, unified } from "../../diff.ts";
import { BIN, pageOf, short, when, who, word } from "../../format.ts";
import { partOf, plain } from "../../plain.ts";
import { idIn, loadProject, ofProject, PROJECT } from "../../refs.ts";
import { near } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { filesAt } from "../../zip.ts";
import { api } from "./api.ts";

const VERSION = { name: "version", desc: "The number of a version, as `history list` prints it", required: true };
const PATH = { name: "path", desc: "The file, as it was called in that version", required: true };
const number = (given = ""): number => (/^v?\d+$/.test(given.trim()) ? Number(given.trim().replace("v", "")) : usage(`'${given}' is no version`, [`The versions: \`${BIN} history list <project>\``]));
const clean = (path = ""): string => path.trim().replace(/^\.?\/+/, "");
const projectId = async (given = ""): Promise<string> => idIn(given) ?? (await loadProject(given)).id;

const updates = async (project: string, count: number, before?: number): Promise<{ rows: Dict[]; before: number | undefined }> => {
  const answer = dict(await api.call("updates", { path: { project }, query: { min_count: count, ...(before ? { before } : {}) } }));
  return { rows: dicts(answer.updates), before: num(answer.nextBeforeTimestamp) || undefined };
};
const latest = async (project: string): Promise<number> => num((await updates(project, 1)).rows[0]?.toV);
/** How a change came about, where it was not typing. */
const ORIGIN: Record<string, string> = { upload: "upload", "file-restore": "a file set back", "project-restore": "the project set back", dropbox: "Dropbox", "git-bridge": "git", github: "GitHub", "history-resync": "Overleaf's own repair" };
function does(update: Dict): string {
  const ops = dicts(update.project_ops).map((op) => (op.add ? `added ${str(dict(op.add).pathname)}` : op.remove ? `deleted ${str(dict(op.remove).pathname)}` : op.rename ? `${str(dict(op.rename).pathname)} became ${str(dict(op.rename).newPathname)}` : "")).filter(Boolean);
  const edited = items(update.pathnames).map((path) => str(path));
  return [...ops, ...(edited.length ? [`changed ${edited.join(", ")}`] : [])].join("; ") || "-";
}

const list = defineRows(
  { path: "history list", summary: "The versions of a project, newest first: when, by whom, which files", name: "versions", noun: "version", key: "version", columns: ["at", "by", "what", "label"], more: ["from", "how"], limit: 25, positionals: [PROJECT], examples: [`${BIN} history list "My paper"`], notes: ["On the free plan Overleaf shows the versions of the last 24 hours and those with a label"] },
  async (parsed, full) => {
    const want = flagBool(parsed, "all") ? Number.MAX_SAFE_INTEGER : (flagInt(parsed, "limit") ?? 25) + (flagInt(parsed, "offset") ?? 0);
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", async (key) => {
      const rows: Dict[] = [];
      let before: number | undefined;
      do {
        const page = await updates(key, Math.min(want, 200), before);
        rows.push(...page.rows);
        before = page.before;
      } while (before && rows.length < want);
      return { rows, before };
    });
    return {
      view: view(`the versions of project ${id}`, "newest first"),
      rows: answer.rows.map((one) => {
        const meta = dict(one.meta);
        const kind = str(dict(meta.origin).kind);
        return { version: num(one.toV), from: num(one.fromV), at: when(meta.end_ts), by: items(meta.users).map(who).join(", ") || "-", what: short(does(one), full, 200), how: ORIGIN[kind] ?? (kind || "editor"), label: dicts(one.labels).map((label) => str(label.comment)).join(", ") || "-" };
      }),
      more: answer.before !== undefined,
      page: pageOf(id),
      tabs: `labels: \`${BIN} history labels ${id}\`, deleted files: \`${BIN} history deleted ${id}\``,
      open: `${BIN} history diff ${id} <version>`,
      command: `${BIN} history list ${id}`,
    };
  },
);

/** One file in two versions, out of the pieces Overleaf gives: kept, put in, taken out. */
async function texts(project: string, path: string, from: number, to: number): Promise<[Buffer, Buffer] | undefined> {
  const { diff } = dict(await api.call("text-diff", { path: { project }, query: { from, to, pathname: path } }));
  if (!Array.isArray(diff)) return undefined;
  const pieces = dicts(diff);
  return [Buffer.from(pieces.map((one) => str(one.u) + str(one.d)).join("")), Buffer.from(pieces.map((one) => str(one.u) + str(one.i)).join(""))];
}
async function treeDiff(project: string, from: number, to: number): Promise<Dict[]> {
  try {
    return dicts(dict(await api.call("tree-diff", { path: { project }, query: { from, to } })).diff);
  } catch (error) {
    // Overleaf answers a version that does not exist with a fault of its own server.
    const newest = isAxiError(error) && error.code !== "AUTH_REQUIRED" ? await latest(project) : undefined;
    if (newest !== undefined && Math.max(from, to) > newest) fail("NOT_FOUND", `project ${project} has no version ${Math.max(from, to)}: the newest is ${newest}`, [`The versions: \`${BIN} history list ${project}\``]);
    throw error;
  }
}
const diff: Command = {
  spec: {
    path: "history diff",
    screen: { none: "the difference itself" },
    summary: "What a version changed, or what differs between two versions, line by line",
    positionals: [PROJECT, { name: "version", desc: "The version (default: the newest)" }],
    flags: [{ name: "from", type: "int", desc: "Compare with this version (default: the one before)" }, { name: "file", type: "string", value: "<path>", desc: "Only this file" }, { name: "words", type: "boolean", desc: "Mark words, not lines: [-old-]{+new+}" }, { name: "names", type: "boolean", desc: "Only which files differ" }, { name: "full", type: "boolean", desc: "All of a long difference" }, { name: "latexdiff", type: "string", value: "<file>", desc: "Save one LaTeX file with the changes marked (needs --file and the program latexdiff)" }],
    examples: [`${BIN} history diff "My paper"`, `${BIN} history diff "My paper" 77 --from 40 --file main.tex --words`],
  },
  run: async (parsed) => {
    const given = parsed.positionals[1];
    const file = flagString(parsed, "file");
    const save = flagString(parsed, "latexdiff");
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", async (key) => {
      const newest = given ? undefined : (await updates(key, 1)).rows[0];
      const to = given ? number(given) : num(newest?.toV);
      const from = flagInt(parsed, "from") ?? (newest ? num(newest.fromV) : Math.max(0, to - 1));
      const [low, high] = [Math.min(from, to), Math.max(from, to)];
      const all = await treeDiff(key, low, high);
      const files = all.filter((one) => (file ? str(one.pathname) === clean(file) || str(one.newPathname) === clean(file) : one.operation));
      if (file && !files.length) fail("NOT_FOUND", `neither version has a file ${file}`, near(file, all.map((one) => str(one.pathname))));
      const text = flagBool(parsed, "names") ? [] : await mapLimit(files, 6, async (one) => {
        const [path, now] = [str(one.pathname), str(one.newPathname)];
        if (one.editable === false) return { one, both: undefined };
        // A file that was renamed is found under its new name in the later version only.
        return { one, both: one.operation === "renamed" ? undefined : await texts(key, now || path, low, high) };
      });
      return { low, high, files, text };
    });
    const names = answer.files.map((one) => `${str(one.pathname)}${one.newPathname ? ` -> ${str(one.newPathname)}` : ""} (${str(one.operation, "the same")})`).join(", ") || "nothing";
    if (save) {
      const both = answer.text[0]?.both;
      if (!file || !both) usage("--latexdiff needs --file with a text");
      const [a, b] = both as [Buffer, Buffer];
      writeFileSync(resolve(save), marked(a, b));
      return { result: `saved ${file} with the changes from version ${answer.low} to ${answer.high} marked`, file: resolve(save) };
    }
    const said = answer.text.filter(({ one }) => one.operation !== "renamed").map(({ one, both }) => (both ? unified(str(one.pathname), one.operation === "added" ? undefined : both[0], one.operation === "removed" ? undefined : both[1], [`version ${answer.low}`, `version ${answer.high}`], flagBool(parsed, "words")) : `${str(one.pathname)}: no text, ${str(one.operation)}\n`)).join("");
    const part = partOf(said, undefined, flagBool(parsed, "full") ? Number.MAX_SAFE_INTEGER : 40_000);
    return plain(parsed, { project: id, versions: `${answer.low} to ${answer.high}`, differs: names, page: pageOf(id), help: part.last < part.of ? "this is the beginning: --full gives all, --file one file" : undefined }, part.text);
  },
};

const read: Command = {
  spec: { path: "history read", screen: { none: "the text itself" }, summary: "A file as it was in a version", positionals: [PROJECT, PATH, VERSION], flags: [{ name: "out", type: "string", value: "<file>", desc: "Save it here instead; needed for pictures and other files without text" }, { name: "full", type: "boolean", desc: "All of a long text" }], examples: [`${BIN} history read "My paper" main.tex 40`] },
  run: async (parsed) => {
    const [given = "", file, version] = parsed.positionals;
    const [path, at, out] = [clean(file), number(version), flagString(parsed, "out")];
    const { id, answer } = await ofProject(given, async (key) => {
      const there = await treeDiff(key, at, at);
      const one = there.find((each) => each.pathname === path);
      if (!one) fail("NOT_FOUND", `version ${at} has no file ${path}`, near(path, there.map((each) => str(each.pathname))));
      const text = (one as Dict).editable === false ? undefined : (await texts(key, path, at, at))?.[1];
      return text ?? (out ? (await filesAt(`/project/${key}/version/${at}/zip`)).find((each) => each.path === path)?.data : undefined);
    });
    if (!answer) usage(`${path} has no text to print`, ["Save it with --out <file>"]);
    const data = answer as Buffer;
    if (out) {
      writeFileSync(resolve(out), data);
      return { result: `saved ${path} as it was in version ${at}`, file: resolve(out), size: formatBytes(data.length) };
    }
    const part = partOf(data.toString("utf8"), undefined, flagBool(parsed, "full") ? Number.MAX_SAFE_INTEGER : 40_000);
    return plain(parsed, { project: id, file: `${path}, version ${at}, ${part.last < part.of ? `lines 1-${part.last} of ${part.of}, --full gives all` : `all ${plural(part.of, "line")}`}` }, part.text);
  },
};
const zip: Command = {
  spec: { path: "history download", screen: { none: "it saves a file" }, summary: "Save the whole project as it was in a version, as a zip", positionals: [PROJECT, VERSION], flags: [{ name: "out", type: "string", value: "<file>", desc: "Where to save it" }], examples: [`${BIN} history download "My paper" 40`] },
  run: async (parsed) => {
    const [given = "", version] = parsed.positionals;
    const at = number(version);
    const { id, answer } = await ofProject(given, (key) => download(api.client(), `/project/${key}/version/${at}/zip`, resolve(flagString(parsed, "out") ?? `project-version-${at}.zip`), { overwrite: true }));
    return { result: `saved project ${id} as it was in version ${at}`, file: answer.path, size: formatBytes(answer.bytes) };
  },
};

const deleted = defineRows(
  { path: "history deleted", summary: "The files that were deleted from a project and can be brought back", name: "files", noun: "file", key: "path", columns: ["last_version", "kind"], positionals: [PROJECT], examples: [`${BIN} history deleted "My paper"`] },
  async (parsed) => {
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", async (key) => treeDiff(key, 0, await latest(key)));
    return { view: view(`the deleted files of project ${id}`, "as Overleaf lists them"), rows: answer.filter((one) => one.operation === "removed").map((one) => ({ path: str(one.pathname), last_version: num(one.deletedAtV), kind: one.editable === false ? "file" : "text" })), page: pageOf(id), tabs: `versions: \`${BIN} history list ${id}\`, labels: \`${BIN} history labels ${id}\``, open: `${BIN} history read ${id} <path> <last_version>`, command: `${BIN} history deleted ${id}`, help: [`Bring one back: \`${BIN} history restore-file ${id} <path>\``] };
  },
);

const loadLabels = async (project: string): Promise<Dict[]> => dicts(await api.call("labels", { path: { project } }));
const labels = defineRows(
  { path: "history labels", summary: "The versions that have a name", name: "labels", noun: "label", columns: ["name", "version", "at", "by"], positionals: [PROJECT], examples: [`${BIN} history labels "My paper"`] },
  async (parsed) => {
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", loadLabels);
    return { view: view(`the labels of project ${id}`, "newest first"), rows: answer.map((one) => ({ id: str(one.id), name: str(one.comment), version: num(one.version), at: when(one.created_at), by: str(one.user_display_name) || who(one.user) })).sort((a, b) => (a.at < b.at ? 1 : -1)), page: pageOf(id), tabs: `versions: \`${BIN} history list ${id}\`, deleted files: \`${BIN} history deleted ${id}\``, open: `${BIN} history diff ${id} <version>`, command: `${BIN} history labels ${id}`, help: [`Name the present version: \`${BIN} history label ${id} "<name>"\``] };
  },
);
const stateOf = async (project: string, label: string): Promise<Record<string, string>> => ({ label: (await loadLabels(project)).some((one) => one.id === label) ? "there" : "gone" });
const label = defineChange(api, {
  noDiff: "a new label has no state before it: `overleaf-axi history labels <project>` shows it",
  spec: { path: "history label", summary: "Give a version a name; versions with a name are kept visible on every plan", positionals: [PROJECT, { name: "name", desc: "The name", required: true }], flags: [{ name: "version", type: "int", desc: "The version (default: the newest)" }], examples: [`${BIN} history label "My paper" "sent to the journal"`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    const name = parsed.positionals[1] as string;
    const version = flagInt(parsed, "version") ?? (await latest(id));
    return { target: `version ${version} of project ${id}`, effect: `name it "${name}"`, operation: "label-new", input: { path: { project: id }, body: { comment: name, version } }, done: `named version ${version} "${name}"`, whole: true, after: (answer) => ({ id: str(dict(answer).id), name: str(dict(answer).comment), version: String(num(dict(answer).version)) }), check: `${BIN} history labels ${id}` };
  },
});
const unlabel = defineChange(api, {
  spec: { path: "history unlabel", summary: "Take a name off a version; the version stays", positionals: [PROJECT, { name: "label", desc: "The name or the id of the label", required: true }], examples: [`${BIN} history unlabel "My paper" "sent to the journal"`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    const given = parsed.positionals[1] as string;
    const all = await loadLabels(id);
    const found = all.filter((one) => one.id === given || str(one.comment).toLowerCase() === given.toLowerCase());
    if (found.length > 1) usage(`${found.length} labels are called '${given}'`, found.map((one) => `${str(one.id)}: version ${num(one.version)}`));
    const one = found[0] ?? fail("NOT_FOUND", `there is no label '${given}'`, near(given, all.map((each) => str(each.comment)), "The labels"));
    return { target: `label "${str(one.comment)}" on version ${num(one.version)} of project ${id}`, effect: "delete the label", operation: "label-delete", input: { path: { project: id, label: str(one.id) } }, done: "deleted the label", sets: { label: "gone" }, first: { label: "there" }, read: () => stateOf(id, str(one.id)), check: `${BIN} history labels ${id}` };
  },
});

const back = defineChange(api, {
  noDiff: "`overleaf-axi history diff <project>` shows afterwards what it changed",
  spec: { path: "history restore-file", summary: "Bring a deleted file back, or set a file back to how it was in a version", positionals: [PROJECT, PATH], flags: [{ name: "version", type: "int", desc: "The version to take it from (for a deleted file: the last one that had it)" }], examples: [`${BIN} history restore-file "My paper" old.tex`, `${BIN} history restore-file "My paper" main.tex --version 40`] },
  plan: async (parsed: Parsed) => {
    const id = await projectId(parsed.positionals[0]);
    const path = clean(parsed.positionals[1]);
    const newest = await latest(id);
    const all = await treeDiff(id, 0, newest);
    const lives = all.find((one) => (str(one.newPathname) || str(one.pathname)) === path && one.operation !== "removed");
    const lost = all.findLast((one) => one.pathname === path && one.operation === "removed");
    const given = flagInt(parsed, "version");
    if (!lives && !lost && given === undefined) fail("NOT_FOUND", `project ${id} never had a file ${path}`, near(path, all.map((one) => str(one.pathname))));
    if (lives && given === undefined) usage(`${path} is there: to which version shall it go back?`, [`The versions: \`${BIN} history list ${id}\``, "Then give --version <n>"]);
    const version = given ?? num(lost?.deletedAtV);
    return { target: `${path} in project ${id}`, effect: lives ? `set it back to version ${version}` : `bring it back as it was in version ${version}`, operation: lives ? "file-revert" : "file-restore", input: { path: { project: id }, body: { version, pathname: path } }, done: lives ? `set ${path} back to version ${version}` : `brought ${path} back`, whole: true, after: (answer) => ({ path, kind: str(dict(answer).type) === "doc" ? "text" : "file", id: str(dict(answer).id) }), check: `${BIN} files read ${id} ${word(path)}`, ...(lives ? { help: [`Undo: \`${BIN} history restore-file ${id} ${word(path)} --version ${newest}\``] } : {}) };
  },
});
const revert = defineChange(api, {
  noDiff: "`overleaf-axi history diff <project>` shows afterwards what it changed",
  spec: { path: "history restore-project", summary: "Set the whole project back to how it was in a version", positionals: [PROJECT, VERSION], notes: ["It becomes a new version: the ones between stay, so this can be undone the same way"], examples: [`${BIN} history restore-project "My paper" 40`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    const version = number(parsed.positionals[1]);
    const newest = await latest(id);
    return { target: `project ${id}, now at version ${newest}`, effect: `set every file back to version ${version}`, operation: "project-revert", input: { path: { project: id }, body: { version } }, done: `set the project back to version ${version}`, check: `${BIN} history diff ${id}`, help: [`Undo: \`${BIN} history restore-project ${id} ${newest}\``] };
  },
});

const history: Group = { name: "history", summary: "The history of a project: versions, differences, old files, labels, bringing back", subcommands: { list, diff, read, download: zip, deleted, labels, label, unlabel, "restore-file": back, "restore-project": revert }, fallback: "list" };
export default history;
