import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { dicts, dict, download, fail, flagBool, flagInt, flagList, flagString, formatBytes, isDict, mapLimit, oneLine, plural, str, usage, view, type Command, type Dict, type Group, type Output, type Parsed, type ResponseView, type State, type UploadFile, type WritePlan } from "axi-site-kit";
import { api as shared } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { BIN, linkedFrom, pageOf, when, word } from "../../format.ts";
import { numbered, partOf, plain } from "../../plain.ts";
import { idIn, keepTree, keptTree, loadProject, ofProject, openRoom, PATH, PROJECT, rootOf, textOf } from "../../refs.ts";
import { beyond, cuts, inParts, near, Room, type Cut, type Entity } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { filesOf, isText } from "../../zip.ts";
import { api, both } from "./api.ts";

const clean = (path: string): string => path.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "");
const KIND: Record<Entity["kind"], string> = { doc: "text", file: "file", folder: "folder" };
const enter = async (given: string): Promise<Room> => {
  const room = await openRoom(given);
  keepTree(str(room.project._id), room);
  return room;
};
const idOf = (room: Room): string => str(room.project._id);

const tree = defineRows(
  { path: "files tree", summary: "The files and folders of a project", name: "files", noun: "entry", nouns: "entries", key: "path", columns: ["kind", "from"], more: ["id", "added"], limit: 500, positionals: [PROJECT, { name: "folder", desc: "Only what is in this folder" }], flags: [{ name: "kind", type: "string", choices: ["text", "file", "folder"], desc: "Only these: text that can be edited, other files, folders" }], examples: [`${BIN} files tree "My paper"`, `${BIN} files tree "My paper" figures`] },
  async (parsed) => {
    const [given = "", folder] = parsed.positionals;
    const room = (await ofProject(given, Room.open)).answer;
    const id = idOf(room);
    keepTree(id, room);
    const inside = folder && clean(folder) ? room.find(folder, ["folder"]).path : "";
    const kind = flagString(parsed, "kind");
    const main = room.entities.find((one) => one.id === room.project.rootDoc_id)?.path;
    const rows = room.entities.filter((one) => one.path.startsWith(inside) && one.path !== inside && (!kind || KIND[one.kind] === kind)).map((one) => ({ path: one.path, kind: `${KIND[one.kind]}${one.path === main ? ", the main file" : ""}`, from: one.linked ? linkedFrom(one.linked) : "-", id: one.id, added: when(one.created) }));
    return { view: view(`the files of ${room.name}${inside ? `, folder ${inside}` : ""}`, "by path"), rows, page: pageOf(id), tabs: `the project: \`${BIN} projects view ${id}\`, outline of the text: \`${BIN} files outline ${id}\`, search: \`${BIN} files find ${id} "<words>"\``, open: `${BIN} files read ${id} <path>`, command: `${BIN} files tree ${id}${inside ? ` ${word(inside)}` : ""}${kind ? ` --kind ${kind}` : ""}`, ...(inside || kind ? { emptyScope: `${kind ? `of the kind ${kind} ` : ""}${inside ? `in ${inside}` : "in the project"}` } : {}), help: [`A file that is not text: \`${BIN} files download ${id} <path>\``] };
  },
);

const ROOM = 40_000;
function rangeOf(given: string | undefined): [number, number] | undefined {
  if (!given) return undefined;
  const [, a, dash, b] = /^(\d+)(-)?(\d+)?$/.exec(given.trim()) ?? usage(`'${given}' names no lines`, ["Give --lines 10-40, --lines 10- or --lines 10"]);
  const first = Number(a);
  const last = b ? Number(b) : dash ? Number.MAX_SAFE_INTEGER : first;
  if (first < 1 || last < first) usage(`'${given}' names no lines`, ["Lines count from 1, the smaller number first"]);
  return [first, last];
}
const read: Command = {
  spec: {
    path: "files read",
    screen: { none: "the text itself" },
    summary: "The text of one file or of several, as it is now, untouched",
    positionals: [PROJECT, { ...PATH, variadic: true }],
    flags: [{ name: "lines", type: "string", value: "<from-to>", desc: "Only these lines, `120-180`" }, { name: "numbers", type: "boolean", desc: "Each line with its number" }, { name: "full", type: "boolean", desc: `The whole text, also beyond ${ROOM} characters` }],
    notes: ["The text follows a line `---` exactly as Overleaf has it, so it can be copied into `files edit`; --json gives it as one string"],
    examples: [`${BIN} files read "My paper" main.tex`, `${BIN} files read "My paper" chapters/intro.tex --lines 40-80 --numbers`],
  },
  run: async (parsed) => {
    const [given = "", ...wanted] = parsed.positionals;
    const range = rangeOf(flagString(parsed, "lines"));
    const { id, answer: texts } = await ofProject(given, (key) => (wanted.length === 1 ? textOf(key, wanted[0] as string).then((one) => [one]) : textOf(key, wanted[0] as string).then(async (first) => [first, ...(await mapLimit(wanted.slice(1), 6, (path) => textOf(key, path)))])));
    const parts = texts.map(({ path, text }) => ({ path, text, part: partOf(text, range, flagBool(parsed, "full") ? Number.MAX_SAFE_INTEGER : ROOM) }));
    const line = ({ path, text, part }: (typeof parts)[number]): string => `${path}, ${part.first === 1 && part.last === part.of ? `all ${plural(part.of, "line")}` : `lines ${part.first}-${part.last} of ${part.of}`}, ${text.length} characters`;
    const rest = parts.find(({ part }) => !range && part.last < part.of);
    const show = ({ part }: (typeof parts)[number]): string => (flagBool(parsed, "numbers") ? numbered(part) : part.text);
    return plain(parsed, { project: id, file: parts.length === 1 ? line(parts[0] as (typeof parts)[number]) : `${parts.length} files, each below its name`, page: pageOf(id), help: rest ? `\`${BIN} files read ${id} ${word(rest.path)} --lines ${rest.part.last + 1}-\` goes on, --full gives all` : undefined }, parts.length === 1 ? show(parts[0] as (typeof parts)[number]) : parts.map((one) => `=== ${line(one)}\n${show(one)}`).join("\n"));
  },
};

/** What a search looks for: the words as they are, or a pattern. */
function pattern(text: string, regex: boolean, exact: boolean): RegExp {
  try {
    return new RegExp(regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), exact ? "gu" : "giu");
  } catch (error) {
    return usage(`'${text}' is no pattern: ${(error as Error).message}`);
  }
}
const find = defineRows(
  { path: "files find", summary: "Search the text of all files of a project", name: "lines", noun: "line", key: "place", columns: ["text"], limit: 100, positionals: [PROJECT, { name: "words", desc: "What to look for", required: true }], flags: [{ name: "regex", type: "boolean", desc: "The words are a pattern (JavaScript)" }, { name: "case", type: "boolean", desc: "Capitals count" }, { name: "in", type: "string", value: "<path>", desc: "Only in this file or folder" }], notes: ["One request, however many files the project has"], examples: [`${BIN} files find "My paper" "related work"`, `${BIN} files find "My paper" "\\\\\\\\cite\\\\{[^}]*knuth" --regex`] },
  async (parsed, full) => {
    const [given = "", words = ""] = parsed.positionals;
    const [regex, exact, where] = [flagBool(parsed, "regex"), flagBool(parsed, "case"), flagString(parsed, "in")];
    const wanted = pattern(words, regex, exact);
    const { id, answer } = await ofProject(given, filesOf);
    const scope = where ? clean(where) : "";
    const files = answer.filter((one) => isText(one) && (!scope || one.path === scope || one.path.startsWith(`${scope}/`)));
    if (scope && !files.length) fail("NOT_FOUND", `there is no text in '${where}' of project ${id}`, near(scope, answer.map((one) => one.path)));
    const rows = files.flatMap(({ path, data }) => data.toString("utf8").split("\n").flatMap((line, i) => {
      const found = [...line.matchAll(wanted)];
      if (!found.length) return [];
      const at = Math.max(0, (found[0]?.index ?? 0) - 80);
      return [{ place: `${path}:${i + 1}`, text: full ? line.trim() : `${at ? "..." : ""}${oneLine(line.slice(at), 220)}` }];
    }));
    return { view: view(`lines with ${regex ? "the pattern" : ""} '${words}' in project ${id}${scope ? `, ${scope}` : ""}`.replace("  ", " "), "by file and line"), rows, page: pageOf(id), open: `${BIN} files read ${id} <the file> --lines <around the line>`, command: `${BIN} files find ${id} ${word(words)}${regex ? " --regex" : ""}${exact ? " --case" : ""}${scope ? ` --in ${word(scope)}` : ""}`, emptyScope: `in ${plural(files.length, "text file")}${regex ? "" : "; a phrase that goes over a line end is not found"}`, help: [`Change one: \`${BIN} files edit ${id} <path> --old '<text>' --new '<text>'\``] };
  },
);

const LEVELS = ["part", "chapter", "section", "subsection", "subsubsection", "paragraph", "subparagraph"];
/** The text in the braces that open at `from`, with braces inside it. */
function braced(text: string, from: number): string {
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === "\\") at += 1;
    else if (text[at] === "{") depth += 1;
    else if (text[at] === "}" && (depth -= 1) === 0) return text.slice(from + 1, at);
  }
  return text.slice(from + 1);
}
const titled = (text: string, full: boolean): string => oneLine(text.replace(/\\label\{[^}]*\}/g, ""), full ? 10_000 : 160) || "-";
const outline = defineRows(
  { path: "files outline", summary: "The structure of the document in reading order: headings, figures, tables, labels, across all included files", name: "parts", noun: "part", key: "place", columns: ["what", "title", "label"], limit: 300, positionals: [PROJECT, { name: "path", desc: "Begin with this file (default: the main file)" }], examples: [`${BIN} files outline "My paper"`] },
  async (parsed, full) => {
    const [given = "", from] = parsed.positionals;
    const { id, answer: [room, files] } = await ofProject(given, (key) => Promise.all([Room.open(key), filesOf(key)]));
    keepTree(id, room);
    const texts = new Map(files.filter(isText).map((one) => [one.path, one.data.toString("utf8")]));
    const main = from ? room.find(from, ["doc"]).path : room.entities.find((one) => one.id === room.project.rootDoc_id)?.path;
    const rows: Array<{ place: string; what: string; title: string; label: string }> = [];
    const missing: string[] = [];
    const seen = new Set<string>();
    const walk = (path: string): void => {
      if (seen.has(path)) return;
      seen.add(path);
      // A comment stays as blanks, so that places and line numbers hold.
      const text = (texts.get(path) ?? "").replace(/(^|[^\\])(%.*)/gm, (_, before: string, comment: string) => before + " ".repeat(comment.length));
      let line = 1;
      let last = 0;
      for (const match of text.matchAll(/\\(?:(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*(?:\[[^\]]*\]\s*)?(?=\{)|begin\{(figure|table|algorithm|lstlisting|theorem|lemma|definition|abstract|equation|align)\*?\}|(?:input|include|subfile)\s*\{([^}]*)\}|label\{([^}]*)\})/g)) {
        line += text.slice(last, match.index).split("\n").length - 1;
        last = match.index;
        const [whole, heading, floating, included, label] = match;
        const place = `${path}:${line}`;
        if (included !== undefined) {
          const name = clean(included.trim());
          const target = [name, `${name}.tex`, join(dirname(path), name), join(dirname(path), `${name}.tex`)].find((one) => texts.has(one));
          if (target) walk(target);
          else missing.push(`${place} includes ${name}`);
        } else if (label !== undefined) {
          const before = rows.at(-1);
          if (before && before.label === "-" && before.place.startsWith(`${path}:`)) before.label = label;
        } else if (heading) rows.push({ place, what: heading, title: titled(braced(text, match.index + whole.length), full), label: "-" });
        else {
          const body = text.slice(match.index, text.indexOf(`\\end{${floating}`, match.index) >>> 0);
          const caption = /\\caption(?:\[[^\]]*\])?\s*(?=\{)/.exec(body);
          if (floating !== "equation" && floating !== "align" ? true : /\\label\{/.test(body)) rows.push({ place, what: floating as string, title: caption ? titled(braced(body, caption.index + caption[0].length), full) : "-", label: "-" });
        }
      }
    };
    if (main) walk(main);
    // How deep a heading is, seen from the highest one of this document.
    const top = Math.min(...rows.map((row) => LEVELS.indexOf(row.what)).filter((depth) => depth >= 0));
    for (const row of rows) if (LEVELS.includes(row.what)) row.what = "  ".repeat(LEVELS.indexOf(row.what) - top) + row.what;
    return { view: view(`the outline of project ${id}, from ${main ?? "no main file"}`, "in reading order"), rows, page: pageOf(id), open: `${BIN} files read ${id} <the file> --lines <from the line>`, command: `${BIN} files outline ${id}${from ? ` ${word(from)}` : ""}`, emptyScope: main ? `in ${main} and what it includes` : "because the project has no main file", ...(missing.length ? { extra: { not_there: missing } } : {}) };
  },
);

/** The text to write: given in the call, in a file here, or on the standard input. */
const TEXT = [{ name: "text", type: "string" as const, value: "<text>", desc: "The text itself" }, { name: "text-file", type: "string" as const, value: "<file>", desc: "A file on this computer that holds the text; `-`: the standard input" }];
function given(parsed: Parsed): string {
  const [text, file] = [flagString(parsed, "text"), flagString(parsed, "text-file")];
  if ((text === undefined) === (file === undefined)) usage("give the text once", ["With --text, or with --text-file <file> (`-` reads the standard input)"]);
  if (text !== undefined) return text;
  if (file !== "-" && !existsSync(resolve(file as string))) usage(`there is no file ${file}`);
  return readFileSync(file === "-" ? 0 : resolve(file as string), "utf8");
}
const EMOJI = "a character outside Unicode's first 65,536, such as an emoji";
const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".pdf": "application/pdf", ".svg": "image/svg+xml", ".eps": "application/postscript", ".zip": "application/zip" };
export const asUpload = (name: string, data: Uint8Array): UploadFile => ({ name, data, type: TYPES[extname(name).toLowerCase()] ?? "text/plain" });
/** The request that puts a file at a path: the folders on the way are made, and a file that is there is changed in place, with its comments. */
export const uploadInput = (id: string, root: string, path: string, data: Uint8Array): NonNullable<WritePlan["input"]> => {
  const file = asUpload(basename(path), data);
  return { path: { project: id }, query: { folder_id: root }, body: { relativePath: path.includes("/") ? path : "null", name: file.name, type: file.type as string }, files: { qqfile: file } };
};
/**
 * Whether an upload took the place of something. A text keeps its id then, whose first eight signs are the second it was made:
 * older than this command by Overleaf's own clock. A file gets a new id; of files the tree read last knows.
 */
function replaced(id: string, path: string, answer: unknown, since: number, { headers }: ResponseView): boolean {
  const { entity_type: type, entity_id: entity } = dict(answer);
  if (type !== "doc") return keptTree(id).some((one) => one.path === path && one.kind !== "folder");
  const begun = (Date.parse(headers.date ?? "") || Date.now()) - (Date.now() - since);
  return Number.parseInt(str(entity).slice(0, 8), 16) * 1000 < begun - 2_000;
}
const LOOK = "the text itself can be read before and after with `overleaf-axi files read`";

const write = defineChange(both, {
  noDiff: LOOK,
  spec: { path: "files write", summary: "Write a whole text file: a new one, or everything in the one that is there", positionals: [PROJECT, PATH], flags: TEXT, notes: ["Folders on the way are made. Comments on text that stays keep their place", `For a change inside a file: \`${BIN} files edit\``], needs: ["text-file"], examples: [`${BIN} files write "My paper" chapters/intro.tex --text-file intro.tex`, `${BIN} files write "My paper" notes.txt --text "to do"`] },
  plan: async (parsed) => {
    const path = clean(parsed.positionals[1] as string);
    const text = given(parsed);
    const odd = beyond(text);
    const id = idIn(parsed.positionals[0] ?? "") ?? (await loadProject(parsed.positionals[0])).id;
    const root = await rootOf(id);
    const since = Date.now();
    return { target: `${path} in project ${id}`, effect: `make its text these ${plural(text.split("\n").length, "line")}, ${text.length} characters`, ...(odd ? { unchecked: `the text holds '${odd}', ${EMOJI}: Overleaf then keeps the file as one that cannot be edited there` } : {}), operation: "upload", input: uploadInput(id, root, path, Buffer.from(text)), done: `wrote ${path}`, whole: true, after: (answer, response) => ({ path, kind: str(dict(answer).entity_type) === "doc" ? "text" : `file, not editable in Overleaf${odd ? `: the text holds '${odd}', ${EMOJI}` : ""}`, characters: String(text.length), ...(replaced(id, path, answer, since, response) ? { replaced: "the file that was there" } : {}) }), check: `${BIN} files read ${id} ${word(path)}`, help: [`Compile: \`${BIN} compile run ${id}\``] };
  },
});

const edit = defineChange(both, {
  spec: {
    path: "files edit",
    summary: "Change text inside a file, live, as somebody typing in the editor",
    positionals: [PROJECT, PATH],
    flags: [
      { name: "old", type: "repeat", value: "<text>", desc: "The text to replace, exactly as in the file; it must be there once. Repeat --old and --new for several places" },
      { name: "new", type: "repeat", value: "<text>", desc: "What comes in its place; empty takes it out" },
      { name: "every", type: "boolean", desc: "Replace every place where the old text stands" },
      { name: "line", type: "int", desc: "With one --old: the place that stands in this line. Without: put the new text in as lines of its own before this line; one beyond the last appends" },
    ],
    needs: ["old", "new"],
    notes: ["Everything around the change keeps its comments, and people who type at the same time lose nothing"],
    examples: [`${BIN} files edit "My paper" main.tex --old 'We show' --new 'We prove'`, `${BIN} files edit "My paper" main.tex --line 12 --new '\\usepackage{booktabs}'`],
  },
  plan: async (parsed) => {
    const [given = "", path = ""] = parsed.positionals;
    // Overleaf keeps every line end as \n.
    const texts = (name: string): string[] => flagList(parsed, name).map((text) => text.replaceAll("\r\n", "\n"));
    const [old, now, line] = [texts("old"), texts("new"), flagInt(parsed, "line")];
    if (line === undefined ? !old.length || old.length !== now.length : old.length > 1 || now.length !== 1) usage(line === undefined ? "give an --old and a --new for each place" : "--line takes one --new and at most one --old");
    const odd = beyond(now.join(""));
    if (odd) usage(`the new text holds '${odd}', ${EMOJI}: Overleaf's editor turns it into two broken signs`, ["Write it with a LaTeX command instead"]);
    const room = await enter(given);
    const id = idOf(room);
    const doc = await room.doc(path);
    const places: Array<{ at: number; old: string; now: string }> = [];
    if (line !== undefined && !old.length) {
      const lines = doc.text.split("\n");
      if (line < 1 || line > lines.length + 1) usage(`${doc.path} has ${plural(lines.length, "line")}`, [`Give --line 1 to ${lines.length + 1}`]);
      const text = (now[0] as string).replace(/\n$/, "");
      places.push(line > lines.length ? { at: doc.text.length, old: "", now: doc.text.endsWith("\n") || !doc.text ? `${text}\n` : `\n${text}` } : { at: lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0), old: "", now: `${text}\n` });
    }
    for (const [i, wanted] of old.entries()) {
      if (!wanted) usage("--old is empty", ["To put text in: --line <n>"]);
      const found: number[] = [];
      for (let at = doc.text.indexOf(wanted); at >= 0; at = doc.text.indexOf(wanted, at + wanted.length)) if (line === undefined || doc.text.slice(0, at).split("\n").length === line) found.push(at);
      const said = `'${oneLine(wanted, 80)}'`;
      if (!found.length) {
        const first = wanted.split("\n").find((one) => one.trim())?.trim() ?? "";
        const close = doc.text.split("\n").flatMap((one, n) => (first && one.includes(first) ? [n + 1] : []));
        fail("NOT_FOUND", `${said} is not in ${line === undefined ? "" : `line ${line} of `}${doc.path}`, [close.length ? `Its first line stands in line ${close.slice(0, 5).join(", ")}, but not with what follows it: compare line ends and blanks` : `Search all files: \`${BIN} files find ${id} "<a few words>"\``, `Read it: \`${BIN} files read ${id} ${word(doc.path)}\``]);
      }
      if (found.length > 1 && !flagBool(parsed, "every")) usage(`${said} stands ${found.length} times in ${doc.path}: lines ${found.slice(0, 12).map((at) => doc.text.slice(0, at).split("\n").length).join(", ")}`, ["Give more of the text around the place you mean, --line <n>, or --every for all of them"]);
      for (const at of found) places.push({ at, old: wanted, now: now[i] as string });
    }
    places.sort((a, b) => a.at - b.at);
    for (const [i, place] of places.entries()) if (i && (places[i - 1] as typeof place).at + (places[i - 1] as typeof place).old.length > place.at) usage("two of the places overlap", ["Make one --old of them"]);
    let after = "";
    let from = 0;
    for (const place of places) {
      after += doc.text.slice(from, place.at) + place.now;
      from = place.at + place.old.length;
    }
    after += doc.text.slice(from);
    // Inside of a place only the words that differ; every pair of texts is compared once.
    const inside = new Map<string, Cut[]>();
    for (const one of places) if (!inside.has(`${one.old}\0${one.now}`)) inside.set(`${one.old}\0${one.now}`, cuts(one.old, one.now));
    const parts = inParts(places.flatMap((one) => (inside.get(`${one.old}\0${one.now}`) as Cut[]).map((cut) => ({ ...cut, at: one.at + cut.at }))));
    const shown = (text: string): string => oneLine(text, 200) || "(nothing)";
    const says: State = Object.fromEntries(places.slice(0, 20).map((place) => [`line ${doc.text.slice(0, place.at).split("\n").length}`, shown(place.now)]));
    const before: State = Object.fromEntries(places.slice(0, 20).map((place) => [`line ${doc.text.slice(0, place.at).split("\n").length}`, shown(place.old)]));
    return { target: `${doc.path} in ${room.name}`, effect: `change ${plural(places.length, "place")}: ${Object.keys(says).slice(0, 5).map((key) => `${key}, ${JSON.stringify(before[key])} becomes ${JSON.stringify(says[key])}`).join("; ")}${places.length > 5 ? " and more" : ""}${parts.length > 1 ? `; in ${parts.length} parts, of which the first is shown` : ""}`, operation: "room-change", input: parts[0] ? room.change(doc, parts[0]) : { path: { sid: "-" } }, done: `changed ${plural(places.length, "place")} in ${doc.path}`, first: before, read: async () => (await room.finish(doc, parts), says), noop: () => (parts.length ? undefined : "the text is so already"), check: `${BIN} files read ${id} ${word(doc.path)}`, help: [`Compile: \`${BIN} compile run ${id}\``, ...(after.length > 2_000_000 ? ["Overleaf edits no text of more than 2 MB"] : [])] };
  },
});

/** The files behind what the caller names here: a file, or everything in a folder. */
function local(given: string): Array<{ name: string; file: string }> {
  const start = resolve(given);
  if (!existsSync(start)) usage(`there is no file ${given}`);
  if (statSync(start).isFile()) return [{ name: basename(start), file: start }];
  return (readdirSync(start, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[]).filter((one) => one.isFile() && !one.name.startsWith(".")).map((one) => join(one.parentPath, one.name)).map((file) => ({ name: join(basename(start), file.slice(start.length + 1)), file }));
}
const upload = defineChange(both, {
  noDiff: "`overleaf-axi files tree` shows the files before and after",
  spec: { path: "files upload", summary: "Put files or whole folders of this computer into a project", positionals: [PROJECT, { name: "file", desc: "Files or folders here", required: true, variadic: true }], flags: [{ name: "to", type: "string", value: "<folder>", desc: "The folder of the project (default: the top); it is made when it is missing" }, { name: "as", type: "string", value: "<path>", desc: "For one file: its path in the project" }], notes: ["A file of the same name is replaced; a text file is changed in place, with its comments"], examples: [`${BIN} files upload "My paper" plot.pdf --to figures`, `${BIN} files upload "My paper" results/`] },
  plan: async (parsed) => {
    const [project = "", ...names] = parsed.positionals;
    const as = flagString(parsed, "as");
    const files = names.flatMap(local);
    if (as && files.length !== 1) usage("--as names one file", ["Use --to <folder> for several"]);
    if (!files.length) usage("there are no files in it");
    const to = clean(flagString(parsed, "to") ?? "");
    const id = idIn(project) ?? (await loadProject(project)).id;
    const root = await rootOf(id);
    const since = Date.now();
    const before: unknown[] = [];
    const steps = files.map(({ name, file }) => {
      const path = as ? clean(as) : to ? `${to}/${name}` : name;
      const data = readFileSync(file);
      return { path, says: `${path}, ${formatBytes(data.length)}`, operation: "upload", input: uploadInput(id, root, path, data) };
    });
    return { target: `project ${id}`, effect: `put ${steps.length === 1 ? steps[0]?.path : plural(steps.length, "file")} into it`, steps: steps.map((step, i) => ({ says: step.says, operation: step.operation, input: step.input, ...(i ? { from: (answers: unknown[]) => (before.push(answers.at(-1)), step.input) } : {}) })), resumes: true, done: `put in ${steps.length === 1 ? steps[0]?.path : plural(steps.length, "file")}`, whole: true, after: (answer, response) => Object.fromEntries([...before, answer].map((one, i) => {
      const path = steps[i]?.path as string;
      return [path, `${str(dict(one).entity_type) === "doc" ? "text, can be edited" : "file"}${replaced(id, path, one, since, response) ? "; replaced the one that was there" : ""}`];
    })), check: `${BIN} files tree ${id}`, help: [`Compile: \`${BIN} compile run ${id}\``] };
  },
});

const mkdir = defineChange(api, {
  spec: { path: "files mkdir", summary: "Make a folder, with the folders above it", positionals: [PROJECT, { name: "folder", desc: "Its path, `chapters/drafts`", required: true }], examples: [`${BIN} files mkdir "My paper" figures`] },
  plan: async (parsed) => {
    const room = await enter(parsed.positionals[0] ?? "");
    const id = idOf(room);
    const parts = clean(parsed.positionals[1] as string).split("/");
    const have = (count: number): Entity | undefined => room.entities.find((one) => one.path === `${parts.slice(0, count).join("/")}/`);
    let there = parts.length;
    while (there > 0 && !have(there)) there -= 1;
    const start = have(there)?.id ?? room.root;
    const path = `${parts.join("/")}/`;
    const missing = parts.slice(there);
    const state = (on: boolean): State => ({ [path]: on ? "there" : "not there" });
    const input = (name: string, parent: string): NonNullable<WritePlan["input"]> => ({ path: { project: id }, body: { name, parent_folder_id: parent } });
    return { target: room.name, effect: `make the folder ${path}`, steps: (missing.length ? missing : [parts.at(-1) as string]).map((name, i) => ({ says: `make ${name}`, operation: "folder-new", input: input(name, i ? "<the folder made before>" : start), ...(i ? { from: (answers: unknown[]) => input(name, str(dict(answers.at(-1))._id)) } : {}) })), done: `made the folder ${path}`, sets: state(true), first: state(missing.length === 0), read: async () => state((await Room.open(id)).entities.some((one) => one.path === path)), noop: () => (missing.length ? undefined : "it is there already"), check: `${BIN} files tree ${id}` };
  },
});

const segment = (one: Entity): string => one.kind;
/** A move, a new name, or both, as the path that is wanted. */
const move = defineChange(api, {
  spec: { path: "files move", summary: "Move or rename a file or folder: give its new path", positionals: [PROJECT, PATH, { name: "to", desc: "The new path; one that ends with `/` or is a folder: into that folder, `/` alone: to the top", required: true }], notes: ["\\input, \\includegraphics and \\bibliography lines that name it stay as they are: change them too"], examples: [`${BIN} files move "My paper" intro.tex chapters/intro.tex`, `${BIN} files move "My paper" plot.pdf figures/`] },
  plan: async (parsed) => {
    const [project = "", from = "", to = ""] = parsed.positionals;
    const room = await enter(project);
    const id = idOf(room);
    const what = room.find(from);
    const old = clean(what.path);
    const into = to.trim().endsWith("/") || room.entities.some((one) => one.kind === "folder" && clean(one.path) === clean(to));
    const wanted = into ? [clean(to), basename(old)].filter(Boolean).join("/") : clean(to);
    const folder = dirname(wanted) === "." ? "" : dirname(wanted);
    const parent = folder ? room.find(folder, ["folder"]).id : room.root;
    const name = basename(wanted);
    const taken = room.entities.find((one) => clean(one.path) === wanted && one.id !== what.id);
    if (taken) usage(`${taken.path} is there already in ${room.name}`, ["Give another path, or delete that one first", `The files: \`${BIN} files tree ${id}\``]);
    const target = { project: id, kind: segment(what), entity: what.id };
    const steps = [
      ...(parent === what.parent ? [] : [{ says: `move it to ${folder || "the top"}`, operation: "entity-move", input: { path: target, body: { folder_id: parent } } }]),
      ...(name === basename(old) ? [] : [{ says: `name it ${name}`, operation: "entity-rename", input: { path: target, body: { name } } }]),
    ];
    const state = (path: string): State => ({ path });
    const mentions = what.kind === "folder" ? [] : [`Lines that name it: \`${BIN} files find ${id} ${word(basename(old, extname(old)).length > 2 ? basename(old, extname(old)) : basename(old))}\``];
    return { target: `${what.path} in ${room.name}`, effect: `make its path ${wanted}`, steps: steps.length ? steps : [{ says: "nothing", operation: "entity-rename", input: { path: target, body: { name } } }], done: `moved ${what.path}`, sets: state(wanted), first: state(old), read: async () => state(clean((await Room.open(id)).entities.find((one) => one.id === what.id)?.path ?? "gone")), noop: () => (steps.length ? undefined : "it is there already"), check: `${BIN} files tree ${id}`, help: mentions };
  },
});

const remove = defineChange(api, {
  spec: { path: "files delete", summary: "Delete files or folders from a project", positionals: [PROJECT, { ...PATH, variadic: true }], notes: [`The history keeps them: \`${BIN} history restore-file\``], examples: [`${BIN} files delete "My paper" old.tex`] },
  plan: async (parsed) => {
    const [project = "", ...names] = parsed.positionals;
    const room = await enter(project);
    const id = idOf(room);
    const all = names.map((name) => room.find(name));
    // What lies in a folder that goes anyway needs no request of its own.
    const chosen = all.filter((one, i) => all.indexOf(one) === i && !all.some((other) => other !== one && other.kind === "folder" && one.path.startsWith(other.path)));
    const state = (there: Set<string>): State => Object.fromEntries(chosen.map((one) => [one.path, there.has(one.id) ? "there" : "gone"]));
    const inside = chosen.filter((one) => one.kind === "folder").map((one) => `${one.path} with ${plural(room.entities.filter((other) => other.path.startsWith(one.path) && other.kind !== "folder").length, "file")}`);
    return { target: `${chosen.map((one) => one.path).join(", ")} in ${room.name}`, effect: `delete ${inside.length ? inside.join(", ") : chosen.length === 1 ? "it" : "them"}`, steps: chosen.map((one) => ({ says: `delete ${one.path}`, operation: "entity-delete", input: { path: { project: id, kind: segment(one), entity: one.id } } })), done: `deleted ${chosen.map((one) => one.path).join(", ")}`, sets: state(new Set()), first: state(new Set(chosen.map((one) => one.id))), read: async () => state(new Set((await Room.open(id)).entities.map((one) => one.id))), check: `${BIN} files tree ${id}`, help: [`Bring one back: \`${BIN} history deleted ${id}\``] };
  },
});

const fetchFile: Command = {
  spec: { path: "files download", screen: { none: "it saves files" }, summary: "Save files or folders of a project here, pictures and PDFs too", positionals: [PROJECT, { ...PATH, variadic: true }], flags: [{ name: "out", type: "string", value: "<path>", desc: "For one file: where to save it; else the folder to save into (default: here)" }], notes: [`All of a project: \`${BIN} sync pull\` or \`${BIN} projects download\``], examples: [`${BIN} files download "My paper" figures/plot.png`, `${BIN} files download "My paper" chapters --out ./paper`] },
  run: async (parsed) => {
    const [project = "", ...names] = parsed.positionals;
    const { id, answer: room } = await ofProject(project, Room.open);
    keepTree(id, room);
    const found = names.map((name) => room.find(name));
    const [only] = found;
    const out = flagString(parsed, "out");
    const single = found.length === 1 && only?.kind !== "folder";
    const files = [...new Set(found.flatMap((one) => (one.kind === "folder" ? room.entities.filter((other) => other.path.startsWith(one.path) && other.kind !== "folder") : [one])))];
    const saved = await mapLimit(files, 6, async (one) => {
      const to = single && out && !out.endsWith("/") && !(existsSync(out) && statSync(out).isDirectory()) ? resolve(out) : join(resolve(out ?? "."), single ? basename(one.path) : one.path);
      const from = one.kind === "doc" ? `/project/${id}/doc/${one.id}/download` : `/project/${id}/blob/${one.hash}`;
      const got = await download(shared.client(), from, to, { overwrite: true, allowHtml: true });
      return { path: one.path, file: got.path, size: formatBytes(got.bytes) };
    });
    return { result: `saved ${plural(saved.length, "file")} of ${room.name}`, files: saved };
  },
};

const link = defineChange(both, {
  noDiff: "`overleaf-axi files tree` shows the files before and after",
  spec: {
    path: "files link",
    summary: "Add a file that comes from elsewhere and can be fetched again: an address, a file of another project, or what another project compiles to",
    positionals: [PROJECT, PATH],
    flags: [{ name: "url", type: "string", value: "<address>", desc: "An address on the web" }, { name: "from", type: "string", value: "<project>", desc: "Another project of yours" }, { name: "file", type: "string", value: "<path>", desc: "The file in that project" }, { name: "output", type: "string", value: "<file>", desc: "Or a file that its compile makes, `output.pdf`" }],
    notes: [`Fetch it again when it has changed there: \`${BIN} files refresh\``],
    examples: [`${BIN} files link "My paper" data.csv --url https://example.org/data.csv`, `${BIN} files link "My paper" refs.bib --from "Shared bibliography" --file refs.bib`],
  },
  plan: async (parsed) => {
    const [project = "", given = ""] = parsed.positionals;
    const [url, from, file, output] = ["url", "from", "file", "output"].map((name) => flagString(parsed, name));
    if (url ? from || file || output : !from || !file === !output) usage("where does the file come from?", ["Give --url <address>, or --from <project> with --file <path> or --output <file>"]);
    const [room, other] = await Promise.all([enter(project), from ? loadProject(from) : undefined]);
    const id = idOf(room);
    const path = clean(given);
    const folder = dirname(path) === "." ? "" : dirname(path);
    const body = (data: Dict, provider: string): NonNullable<WritePlan["input"]> => ({ path: { project: id }, body: { name: basename(path), parent_folder_id: folder ? room.find(folder, ["folder"]).id : room.root, provider, data } });
    const compiled = (answer: unknown): NonNullable<WritePlan["input"]> => {
      const made = dict(answer);
      const files = dicts(made.outputFiles);
      const one = files.find((each) => each.path === output);
      if (!one) fail("NOT_FOUND", `the compile of project ${other?.id} makes no '${output}' (${str(made.status)})`, [`It makes: ${files.map((each) => str(each.path)).join(", ") || "nothing"}`]);
      return body({ source_project_id: other?.id, source_output_file_path: output, build_id: str(one?.build), clsiServerId: str(made.clsiServerId) }, "project_output_file");
    };
    const input = url ? body({ url }, "url") : file ? body({ source_project_id: other?.id, source_entity_path: `/${clean(file)}` }, "project_file") : compiled(await api.call("compile-for-link", { path: { project: other?.id as string }, body: { rootDoc_id: null, draft: false, check: "silent", incrementalCompilesEnabled: true, stopOnFirstError: false } }));
    const source = url ?? `${file ?? output} of ${other?.label}`;
    return { target: `${path} in ${room.name}`, effect: `take it from ${source}`, operation: "file-link", input, done: `added ${path} from ${source}`, whole: true, after: () => ({ path, from: source }), check: `${BIN} files tree ${id}`, help: [`Fetch it again later: \`${BIN} files refresh ${id} ${word(path)}\``] };
  },
});
const refresh = defineChange(api, {
  noDiff: "the file's date is all that shows it: `overleaf-axi files tree <project> --fields added,from`",
  spec: { path: "files refresh", summary: "Fetch a linked file again from where it comes from", positionals: [PROJECT, PATH], examples: [`${BIN} files refresh "My paper" data.csv`] },
  plan: async (parsed) => {
    const room = await enter(parsed.positionals[0] ?? "");
    const what = room.find(parsed.positionals[1] ?? "", ["file", "doc"]);
    if (!isDict(what.linked)) usage(`${what.path} is no linked file`, [`Linked ones: ${room.entities.filter((one) => one.linked).map((one) => one.path).join(", ") || "none"}`]);
    return { target: `${what.path} in ${room.name}`, effect: `fetch it again from ${linkedFrom(what.linked)}`, operation: "file-refresh", input: { path: { project: idOf(room), entity: what.id }, body: { shouldReindexReferences: /\.bib$/i.test(what.path) } }, done: `fetched ${what.path} again`, whole: true, after: (answer) => ({ path: what.path, id: str(dict(answer).new_file_id) || what.id, from: linkedFrom(what.linked) }), check: `${BIN} files tree ${idOf(room)}` };
  },
});

const files: Group = { name: "files", summary: "The files of a project: tree, text, search, outline, writing and editing, folders, uploads, linked files", subcommands: { tree, read, find, outline, write, edit, upload, mkdir, move, delete: remove, download: fetchFile, link, refresh }, fallback: "tree" };
export default files;
