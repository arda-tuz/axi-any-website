import { execFile } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { cachePath, dict, dicts, download, fail, flagBool, flagString, formatBytes, head, isAxiError, lookDir, moves, num, plural, readJson, safeFilename, sheets, str, usage, view, writeJsonAtomic, type Command, type Dict, type FlagSpec, type Group, type Output, type Parsed } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { BIN, pageOf, word } from "../../format.ts";
import { partOf, plain } from "../../plain.ts";
import { idIn, loadProject, ofProject, PROJECT } from "../../refs.ts";
import { defineRows } from "../../rows.ts";
import { near, Room } from "../../room.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import { readBib, readLog, type Entry } from "./log.ts";

const run = promisify(execFile);
/** One finished compile. Its files stay on Overleaf's servers for a while, so `--last` can use them again. */
interface Build { project: string; at: string; status: string; editor: string; build: string; server: string; group: string; domain: string; user: string; files: Array<{ path: string; url: string; size?: number }> }

const DRAFT: FlagSpec = { name: "draft", type: "boolean", desc: "Fast, with empty boxes for the pictures" };
const LAST: FlagSpec = { name: "last", type: "boolean", desc: "Use the last compile of this tool, do not compile again" };
const FIRST: FlagSpec = { name: "stop-on-error", type: "boolean", desc: "Stop at the first error" };
const MAIN: FlagSpec = { name: "file", type: "string", value: "<path>", desc: "Compile this file, not the main file (it needs a \\documentclass of its own)" };
const buildFile = (id: string): string => join(cachePath(site, "builds"), `${id}.json`);
const SAID: Record<string, string> = {
  failure: "LaTeX made no PDF",
  timedout: "it took longer than the plan of the project's owner allows, and was stopped",
  terminated: "it was stopped",
  "validation-problems": "the project cannot be compiled as it is: no main file, a file with two names, or too large",
  "project-too-large": "the project's text is too large to be compiled",
  "too-recently-compiled": "it was compiled a moment ago",
  "compile-in-progress": "another compile of this project is running",
  "autocompile-backoff": "Overleaf's servers are busy",
  "clsi-maintenance": "Overleaf's compile servers are being worked on",
  unavailable: "Overleaf's compile servers are busy",
  "rate-limited": "too many compiles in a short time",
};
/** What passes when one waits. */
const WAIT = ["too-recently-compiled", "compile-in-progress", "conflict", "unavailable", "autocompile-backoff"];

async function compile(id: string, parsed: Parsed): Promise<Build> {
  const file = flagString(parsed, "file");
  const root = file ? (await Room.open(id)).find(file, ["doc"]) : undefined;
  const editor = crypto.randomUUID();
  const ask = async (): Promise<Dict> => dict(await api.call("compile", { path: { project: id }, body: { rootDoc_id: root?.id ?? null, ...(root ? { rootResourcePath: root.path } : {}), draft: flagBool(parsed, "draft"), check: "silent", incrementalCompilesEnabled: true, stopOnFirstError: flagBool(parsed, "stop-on-error"), editorId: editor } }));
  let made = await ask();
  for (const pause of [1_500, 3_000, 5_000]) {
    if (!WAIT.includes(str(made.status))) break;
    await new Promise((done) => setTimeout(done, pause));
    made = await ask();
  }
  const files = dicts(made.outputFiles);
  const [, user = "", build = ""] = /\/user\/([^/]+)\/build\/([^/]+)\//.exec(str(files[0]?.url)) ?? [];
  const built: Build = { project: id, at: new Date().toISOString(), status: str(made.status), editor, build: build || str(made.buildId), server: str(made.clsiServerId), group: str(made.compileGroup), domain: str(made.pdfDownloadDomain) || site.origin, user, files: files.map((one) => ({ path: str(one.path), url: str(one.url), ...(typeof one.size === "number" ? { size: one.size } : {}) })) };
  if (files.length) writeJsonAtomic(buildFile(id), built, 0o600);
  return built;
}
const buildOf = async (id: string, parsed: Parsed): Promise<Build> => {
  if (!flagBool(parsed, "last")) return compile(id, parsed);
  return readJson<Build>(buildFile(id)) ?? usage(`this tool has not compiled project ${id} yet`, ["Leave --last away"]);
};
const age = (built: Build, parsed: Parsed): Output => (flagBool(parsed, "last") ? { compiled: `${built.at.slice(0, 16).replace("T", " ")} UTC; the project may have changed since` } : {});
const query = (built: Build): Record<string, string> => ({ ...(built.server ? { clsiserverid: built.server } : {}), ...(built.group ? { compileGroup: built.group } : {}) });
const address = (built: Build, url: string): string => `${built.domain}${url}?${new URLSearchParams(query(built))}`;
async function textOf(built: Build, name: string): Promise<string> {
  const one = built.files.find((file) => file.path === name);
  if (!one) return "";
  const zone = /\/zone\/([^/]+)$/.exec(built.domain)?.[1] ?? "b";
  try {
    return String(await api.call("output-text", { path: { zone, project: built.project, user: built.user, build: built.build, file: name }, query: query(built) }));
  } catch (error) {
    if (isAxiError(error) && error.code === "NOT_FOUND") fail("NOT_FOUND", "Overleaf has thrown away the files of that compile", ["Run it again without --last"]);
    throw error;
  }
}
/** The PDF on this computer, or why there is none. */
async function pdfOf(built: Build, to: string): Promise<{ file: string; bytes: number }> {
  const pdf = built.files.find((one) => /^output\.pdf$/.test(one.path));
  if (!pdf) {
    const errors = readLog(await textOf(built, "output.log")).errors;
    fail("OVERLEAF_ERROR", `there is no PDF: ${SAID[built.status] ?? built.status}`, [...errors.slice(0, 5).map((one) => `${one.place}: ${one.what}${one.near === "-" ? "" : ` near ${one.near}`}`), `All of it: \`${BIN} compile run ${built.project}\``]);
  }
  const saved = await download(api.client(), address(built, (pdf as { url: string }).url), to, { overwrite: true });
  return { file: saved.path, bytes: saved.bytes };
}

const build: Command = {
  spec: { path: "compile run", screen: "item", summary: "Compile a project: errors and warnings with their file and line, number of pages", positionals: [PROJECT], flags: [DRAFT, FIRST, MAIN, LAST, { name: "full", type: "boolean", desc: "All warnings and every line that is too wide or too loose" }], notes: ["The project itself stays as it is"], examples: [`${BIN} compile run "My paper"`, `${BIN} compile run "My paper" --draft`] },
  run: async (parsed) => {
    const { id, answer: { built, log, bib } } = await ofProject(parsed.positionals[0] ?? "", async (key) => {
      const one = await buildOf(key, parsed);
      const [text, ...rest] = await Promise.all(["output.log", ...one.files.map((file) => file.path).filter((path) => path.endsWith(".blg"))].map((name) => textOf(one, name)));
      return { built: one, log: readLog(text ?? ""), bib: rest.flatMap(readBib) };
    });
    const full = flagBool(parsed, "full");
    const pdf = built.files.find((one) => one.path === "output.pdf");
    const warnings = [...log.warnings, ...bib];
    const shown = full ? warnings : warnings.slice(0, 25);
    const rows = (entries: Entry[], none: string): unknown => (entries.length ? entries : none);
    return {
      ...head(view(`the compile of project ${id}`), { page: pageOf(id) }),
      ...age(built, parsed),
      result: pdf ? (log.errors.length ? `there is a PDF, but LaTeX met ${plural(log.errors.length, "error")}` : "compiled") : `no PDF: ${SAID[built.status] ?? built.status}`,
      pages: log.pages ?? "-",
      errors: rows(log.errors, "0 errors"),
      warnings: rows(shown.map(({ place, what }) => ({ place, what })) as Entry[], "0 warnings"),
      ...(shown.length < warnings.length ? { more_warnings: `${warnings.length - shown.length} more with --full` } : {}),
      boxes: full && log.boxes.length ? log.boxes : `${plural(log.boxes.length, "line")} too wide or too loose${log.boxes.length ? ", listed with --full" : ""}`,
      ...moves([
        ...(pdf ? [{ action: "save the PDF", command: `${BIN} compile pdf ${id} --last` }, { action: "see the pages", command: `${BIN} compile look ${id} --last` }] : []),
        { action: "read a place", command: `${BIN} files read ${id} <file> --lines <around the line> --numbers` },
        { action: "read the whole log", command: `${BIN} compile log ${id} --last` },
        { action: "see everything it made", command: `${BIN} compile outputs ${id} --last` },
        ...(built.status === "failure" ? [{ action: "start without leftovers of earlier compiles", command: `${BIN} compile clear ${id}` }] : []),
      ]),
    } as Output;
  },
};

const pdf: Command = {
  spec: { path: "compile pdf", screen: { none: "it saves a file" }, summary: "Compile a project and save its PDF", positionals: [PROJECT], flags: [{ name: "out", type: "string", value: "<file>", desc: "Where to save it (default: the project's name, here)" }, DRAFT, MAIN, LAST], examples: [`${BIN} compile pdf "My paper"`, `${BIN} compile pdf "My paper" --out paper.pdf`] },
  run: async (parsed) => {
    const given = parsed.positionals[0] ?? "";
    const out = flagString(parsed, "out");
    // The name of the project is needed for the file only, so it is looked up beside the compile.
    const [{ id, answer: built }, name] = await Promise.all([ofProject(given, (key) => buildOf(key, parsed)), out ? "" : loadProject(given).then((one) => one.name)]);
    const [saved, log] = await Promise.all([pdfOf(built, resolve(out ?? `${safeFilename(name, "project")}.pdf`)), textOf(built, "output.log").then(readLog)]);
    return { result: `saved the PDF of project ${id}`, ...age(built, parsed), file: saved.file, size: formatBytes(saved.bytes), pages: log.pages ?? "-", errors: log.errors.length ? log.errors : "0 errors", warnings: log.warnings.length, help: [`See the pages: \`${BIN} compile look ${id} --last\``, ...(log.errors.length || log.warnings.length ? [`Errors and warnings with their places: \`${BIN} compile run ${id} --last\``] : [])] };
  },
};

function pagesOf(given: string | undefined): [number, number] | undefined {
  if (!given) return undefined;
  const [, a, dash, b] = /^(\d+)(-)?(\d+)?$/.exec(given.trim()) ?? usage(`'${given}' names no pages`, ["Give --pages 2, --pages 2-5 or --pages 2-"]);
  return [Number(a), b ? Number(b) : dash ? 9_999 : Number(a)];
}
const PAGES: FlagSpec = { name: "pages", type: "string", value: "<from-to>", desc: "Only these pages, `2` or `2-5`" };
const tool = async (name: string, args: string[]): Promise<string> => {
  try {
    return (await run(name, args, { maxBuffer: 128 * 1024 * 1024 })).stdout;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") usage(`${name} is not installed on this computer`, ["It comes with poppler: `apt install poppler-utils`, `brew install poppler`"]);
    if (/Wrong page range|first page/i.test(String((error as { stderr?: string }).stderr))) usage("the PDF has no such page");
    throw error;
  }
};
const look: Command = {
  spec: { path: "compile look", screen: { none: "pictures of the pages" }, summary: "Compile and see the pages of the PDF as pictures, several on one sheet", positionals: [PROJECT], flags: [PAGES, DRAFT, MAIN, LAST], notes: ["The more pages, the smaller each is: ask for one or two to read them"], examples: [`${BIN} compile look "My paper"`, `${BIN} compile look "My paper" --pages 3 --last`] },
  run: async (parsed) => {
    const range = pagesOf(flagString(parsed, "pages"));
    const { id, answer: built } = await ofProject(parsed.positionals[0] ?? "", (key) => buildOf(key, parsed));
    const dir = join(lookDir(site), `${id}-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const { file } = await pdfOf(built, join(dir, "output.pdf"));
    const [first, last] = range ?? [1, 24];
    const about = await tool("pdfinfo", [file]);
    const count = Number(/^Pages:\s+(\d+)/m.exec(about)?.[1]);
    if (first > count) usage(`the PDF has no page ${first}: it has ${plural(count, "page")}`);
    await tool("pdftoppm", ["-r", last - first < 2 ? "110" : "80", "-f", String(first), "-l", String(last), "-png", file, join(dir, "page")]);
    const pages = readdirSync(dir).filter((name) => name.endsWith(".png")).sort();
    if (!pages.length) usage("the PDF has no such page");
    const size = /^Page size:\s+([\d.]+) x ([\d.]+)/m.exec(about);
    const drawn = await sheets(pages.map((name) => ({ label: `page ${Number(/(\d+)\.png$/.exec(name)?.[1])}`, file: join(dir, name), width: Number(size?.[1]), height: Number(size?.[2]) })), dir, "sheet");
    return { result: `${plural(pages.length, "page")} of ${count} of project ${id}`, ...age(built, parsed), sheets: drawn.sheets.length ? drawn.sheets.map((one) => one.path) : pages.map((name) => join(dir, name)), pdf: file, ...(!range && count > 24 ? { not_shown: `pages 25-${count}: \`${BIN} compile look ${id} --pages 25-${Math.min(count, 48)} --last\`` } : {}), help: ["Open the sheets as pictures"] };
  },
};
const text: Command = {
  spec: { path: "compile text", screen: { none: "the text of the PDF" }, summary: "Compile and read the text of the PDF as a reader sees it, with numbers and references in place", positionals: [PROJECT], flags: [PAGES, { name: "full", type: "boolean", desc: "All of a long text" }, MAIN, LAST], examples: [`${BIN} compile text "My paper" --pages 1-2`] },
  run: async (parsed) => {
    const range = pagesOf(flagString(parsed, "pages"));
    const { id, answer: built } = await ofProject(parsed.positionals[0] ?? "", (key) => buildOf(key, parsed));
    const { file } = await pdfOf(built, join(lookDir(site), `${id}.pdf`));
    const said = (await tool("pdftotext", ["-layout", ...(range ? ["-f", String(range[0]), "-l", String(range[1])] : []), file, "-"])).trimEnd().split("\f").map((page, i) => `--- page ${(range?.[0] ?? 1) + i}\n${page.trimEnd()}`).join("\n");
    const part = partOf(said, undefined, flagBool(parsed, "full") ? Number.MAX_SAFE_INTEGER : 40_000);
    return plain(parsed, { project: id, ...(age(built, parsed) as Record<string, string>), ...(part.last < part.of ? { help: "this is the beginning: --full gives all, --pages a part" } : {}) }, part.text);
  },
};
const log: Command = {
  spec: { path: "compile log", screen: { none: "the log itself" }, summary: "The whole log of a compile, as LaTeX wrote it", positionals: [PROJECT], flags: [LAST, MAIN, { name: "full", type: "boolean", desc: "All of a long log, not its last part" }], notes: ["`compile run` gives the errors and warnings out of it"], examples: [`${BIN} compile log "My paper" --last`] },
  run: async (parsed) => {
    const { id, answer: built } = await ofProject(parsed.positionals[0] ?? "", (key) => buildOf(key, parsed));
    const all = (await textOf(built, "output.log")) || (await textOf(built, "output.stdout"));
    const cut = !flagBool(parsed, "full") && all.length > 30_000;
    return plain(parsed, { project: id, ...(age(built, parsed) as Record<string, string>), ...(cut ? { help: `the last 30000 of ${all.length} characters: --full gives all` } : {}) }, cut ? all.slice(all.indexOf("\n", all.length - 30_000) + 1) : all);
  },
};

const outputs = defineRows(
  { path: "compile outputs", summary: "All files that a compile makes: PDF, log, .bbl, .aux and the like", name: "files", noun: "file", key: "file", columns: ["size"], positionals: [PROJECT], flags: [LAST, DRAFT, MAIN], examples: [`${BIN} compile outputs "My paper"`] },
  async (parsed) => {
    const { id, answer: built } = await ofProject(parsed.positionals[0] ?? "", (key) => buildOf(key, parsed));
    return { view: view(`what the compile of project ${id} made`, "by name"), rows: built.files.map((one) => ({ file: one.path, size: one.size ? formatBytes(one.size) : "-" })), page: pageOf(id), open: `${BIN} compile output ${id} <file> --last`, command: `${BIN} compile outputs ${id} --last`, emptyScope: `, because ${SAID[built.status] ?? built.status}`, extra: { status: SAID[built.status] ?? built.status } };
  },
);
const output: Command = {
  spec: { path: "compile output", screen: { none: "it saves a file" }, summary: "Compile and save files that it makes, for arXiv the .bbl (it wants the name of the main file: `--out main.bbl`)", positionals: [PROJECT, { name: "file", desc: "Its name or only its ending, `bbl`; `all`: a zip of everything", required: true }], flags: [{ name: "out", type: "string", value: "<file>", desc: "Where to save it (default: its name, here)" }, LAST, MAIN], examples: [`${BIN} compile output "My paper" bbl --out main.bbl`] },
  run: async (parsed) => {
    const [given = "", wanted = ""] = parsed.positionals;
    const { id, answer: built } = await ofProject(given, (key) => buildOf(key, parsed));
    const name = wanted.replace(/^\./, "");
    const all = name === "all";
    const one = all ? built.files[0] : (built.files.find((file) => file.path === name) ?? built.files.find((file) => file.path === `output.${name}`) ?? built.files.find((file) => file.path.endsWith(`.${name}`)));
    if (!one) fail("NOT_FOUND", `the compile makes no '${wanted}'`, near(name, built.files.map((file) => file.path), "It makes"));
    const { path, url } = one as { path: string; url: string };
    const target = resolve(flagString(parsed, "out") ?? (all ? "output.zip" : path.split("/").at(-1) as string));
    const saved = await download(api.client(), all ? address({ ...built, domain: "" }, url.replace(/\/output\/.*$/, "/output/output.zip")) : address(built, url), target, { overwrite: true, allowHtml: true });
    return { result: `saved ${all ? "everything the compile made" : path} of project ${id}`, ...age(built, parsed), file: saved.path, size: formatBytes(saved.bytes) };
  },
};

const lastOr = async (id: string, parsed: Parsed): Promise<Build> => readJson<Build>(buildFile(id)) ?? compile(id, parsed);
const where: Command = {
  spec: { path: "compile where", screen: { none: "a place on a page" }, summary: "On which page of the PDF a line of the source stands", positionals: [PROJECT, { name: "path", desc: "The file", required: true }, { name: "line", desc: "The line", required: true }], notes: ["It uses the last compile of this tool; after a change compile again first"], examples: [`${BIN} compile where "My paper" main.tex 48`] },
  run: async (parsed) => {
    const [given = "", path = "", line = ""] = parsed.positionals;
    if (!/^\d+$/.test(line)) usage(`'${line}' is no line`);
    const { id, answer } = await ofProject(given, async (key) => {
      const built = await lastOr(key, parsed);
      return { built, found: dicts(dict(await api.call("sync-code", { path: { project: key }, query: { file: path.replace(/^\.?\//, ""), line, column: 0, clsiserverid: built.server, editorId: built.editor, buildId: built.build } })).pdf) };
    });
    const places = answer.found.map((one) => ({ page: num(one.page), from_left: Math.round(num(one.h)), from_top: Math.round(num(one.v)), width: Math.round(num(one.width)), height: Math.round(num(one.height)) }));
    const once = places.filter((one, i) => places.findIndex((other) => JSON.stringify(other) === JSON.stringify(one)) === i);
    return { project: id, source: `${path}:${line}`, compiled: `${answer.built.at.slice(0, 16).replace("T", " ")} UTC`, places: once.length ? once : `0 places: this line prints nothing itself, or the compile read no file ${path}`, ...(places[0] ? { unit: "points, 72 to an inch", help: [`See it: \`${BIN} compile look ${id} --pages ${places[0].page} --last\``] } : {}) };
  },
};
const source: Command = {
  spec: { path: "compile source", screen: { none: "a line of the source" }, summary: "Which line of the source made a place on a page of the PDF", positionals: [PROJECT, { name: "page", desc: "The page", required: true }, { name: "from-left", desc: "Points from the left edge (default: 200)" }, { name: "from-top", desc: "Points from the top edge (default: 300)" }], notes: ["It uses the last compile of this tool; after a change compile again first"], examples: [`${BIN} compile source "My paper" 2 150 400`] },
  run: async (parsed) => {
    const [given = "", page = "", h = "200", v = "300"] = parsed.positionals;
    if (![page, h, v].every((one) => /^\d+(\.\d+)?$/.test(one))) usage("page and places are numbers");
    const { id, answer } = await ofProject(given, async (key) => {
      const built = await lastOr(key, parsed);
      return dicts(dict(await api.call("sync-pdf", { path: { project: key }, query: { page, h, v, clsiserverid: built.server, editorId: built.editor, buildId: built.build } })).code);
    });
    return { project: id, place: `page ${page}, ${h} from the left, ${v} from the top`, source: answer.length ? answer.map((one) => ({ file: str(one.file), line: num(one.line) })) : "0 lines: nothing of the source stands there", ...(answer[0] ? { help: [`Read it: \`${BIN} files read ${id} ${word(str(answer[0].file))} --lines ${Math.max(1, num(answer[0].line) - 5)}-${num(answer[0].line) + 10} --numbers\``] } : {}) };
  },
};

const projectId = async (given = ""): Promise<string> => idIn(given) ?? (await loadProject(given)).id;
const ending = (id: string): Record<string, string> => {
  const server = readJson<Build>(buildFile(id))?.server;
  return server ? { clsiserverid: server } : {};
};
const stop = defineChange(api, {
  noDiff: "a compile that was stopped leaves nothing to compare",
  spec: { path: "compile stop", summary: "Stop the compile that runs now", positionals: [PROJECT], examples: [`${BIN} compile stop "My paper"`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    return { target: `project ${id}`, effect: "stop its compile", operation: "compile-stop", input: { path: { project: id }, query: ending(id) }, done: "asked Overleaf to stop the compile", check: `${BIN} compile run ${id}` };
  },
});
const clear = defineChange(api, {
  noDiff: "the leftovers are on Overleaf's compile server, no page shows them",
  spec: { path: "compile clear", summary: "Throw away what earlier compiles left (.aux and the like), so that the next one starts from nothing", positionals: [PROJECT], examples: [`${BIN} compile clear "My paper"`] },
  plan: async (parsed) => {
    const id = await projectId(parsed.positionals[0]);
    return { target: `project ${id}`, effect: "throw away the leftovers of its compiles; its own files stay", operation: "output-clear", input: { path: { project: id }, query: ending(id) }, done: "threw away the leftovers", check: `${BIN} compile run ${id}` };
  },
});
const FORMATS = { docx: "output.docx", markdown: "output.zip", html: "output.zip" } as const;
const convert: Command = {
  spec: { path: "compile export", screen: { none: "it saves a file" }, summary: "Turn a project into Word, Markdown or HTML and save it", positionals: [PROJECT, { name: "format", desc: "docx, markdown or html", required: true }], flags: [{ name: "out", type: "string", value: "<file>", desc: "Where to save it" }, MAIN], notes: ["Markdown and HTML come as a zip with their pictures"], examples: [`${BIN} compile export "My paper" docx`] },
  run: async (parsed) => {
    const [given = "", format = ""] = parsed.positionals;
    if (!(format in FORMATS)) usage(`'${format}' is no format`, [`Give ${Object.keys(FORMATS).join(", ")}`]);
    const { id, answer: room } = await ofProject(given, Room.open);
    const main = flagString(parsed, "file") ?? room.entities.find((one) => one.id === room.project.rootDoc_id)?.path;
    if (!main) usage("the project has no main file", ["Name one with --file"]);
    const answer = dict(await api.call("convert", { path: { project: id, format }, query: { responseFormat: "json", rootResourcePath: main } }));
    const to = resolve(flagString(parsed, "out") ?? `${safeFilename(str(room.project.name), "project")}.${format === "docx" ? "docx" : `${format}.zip`}`);
    const saved = await download(api.client(), str(answer.downloadUrl), to, { overwrite: true, allowHtml: true });
    return { result: `saved ${room.name} as ${format}`, file: saved.path, size: formatBytes(saved.bytes) };
  },
};

const group: Group = { name: "compile", summary: "Compile: errors with their lines, the PDF as a file, as pictures and as text, the log, other files and formats", subcommands: { run: build, pdf, look, text, log, outputs, output, where, source, export: convert, stop, clear }, fallback: "run" };
export default group;
