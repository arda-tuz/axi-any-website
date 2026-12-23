import { fail, readJson, usage, writeJsonAtomic } from "axi-site-kit";
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { inFiles, run } from "../../diff.ts";
import { BIN } from "../../format.ts";
import { isText, type Packed } from "../../zip.ts";

/**
 * A folder of this computer that belongs to a project. `.overleaf-axi/` in it remembers which project it is and how every
 * file was when both sides were last the same (`base`): from the three versions of a file, here, there and then, follows
 * on which side it was changed, and two changes of one text can be put together.
 */
const NOTE = ".overleaf-axi";
const IGNORE = ".overleafignore";
interface Note { project: string; name: string; at: string; files: Record<string, string> }
export interface Folder { dir: string; note: Note }

export const sum = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex").slice(0, 32);
/** A text as Overleaf keeps it: every line end is `\n`. Byte by byte, so that a text in an old encoding stays whole. */
export const asKept = (path: string, data: Buffer): Buffer => (data.includes("\r\n") && isText({ path, data }) ? Buffer.from(data.toString("latin1").replaceAll("\r\n", "\n"), "latin1") : data);
const notePath = (dir: string): string => join(dir, NOTE, "note.json");
const basePath = (dir: string, path: string): string => join(dir, NOTE, "base", path);

/** The folder that holds `from`: itself or one above it. */
export function findFolder(from: string): Folder | undefined {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const note = readJson<Note>(notePath(dir));
    if (note) return { dir, note };
    if (dirname(dir) === dir) return undefined;
  }
}
export const theFolder = (given: string | undefined): Folder => findFolder(given ?? ".") ?? usage(`${resolve(given ?? ".")} belongs to no project`, [`Get a project into a folder: \`${BIN} sync pull <project> <folder>\``]);

/** What LaTeX leaves behind, and what is no part of a paper. Lines of `.overleafignore` come on top, `!` takes one back. */
const LEFT = ["*.aux", "*.bbl-SAVE-ERROR", "*.blg", "*.bcf", "*.fdb_latexmk", "*.fls", "*.log", "*.lof", "*.lot", "*.nav", "*.out", "*.run.xml", "*.snm", "*.synctex.gz", "*.toc", "*.vrb", "*.xdv", "*.swp", "*~", ".DS_Store", "Thumbs.db", "node_modules/", "__pycache__/", ".git/", `${NOTE}/`, IGNORE];
const glob = (line: string): RegExp => {
  const inFolder = line.endsWith("/");
  const body = line.replace(/^\/|\/$/g, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?|\*|\?/g, (sign) => (sign.startsWith("**") ? "(?:.*/)?" : sign === "*" ? "[^/]*" : "[^/]"));
  return new RegExp(`${line.replace(/\/$/, "").includes("/") ? "^" : "(?:^|/)"}${body}${inFolder ? "/" : "(?:/|$)"}`);
};
export function ignored(dir: string): { test: (path: string) => boolean; lines: string[] } {
  const own = existsSync(join(dir, IGNORE)) ? readFileSync(join(dir, IGNORE), "utf8").split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#")) : [];
  const rules = [...LEFT, ...own].map((line) => ({ no: !line.startsWith("!"), rule: glob(line.replace(/^!/, "")) }));
  return { lines: own, test: (path) => rules.reduce((out, { no, rule }) => (rule.test(path) ? no : out), false) };
}

export function filesHere(dir: string): Map<string, Buffer> {
  const skip = ignored(dir);
  const found = new Map<string, Buffer>();
  const walk = (at: string): void => {
    for (const one of readdirSync(at, { withFileTypes: true })) {
      const path = relative(dir, join(at, one.name)).split(sep).join("/");
      if (one.isDirectory()) {
        if (!skip.test(`${path}/`)) walk(join(at, one.name));
      } else if (one.isFile() && !skip.test(path)) found.set(path, asKept(path, readFileSync(join(at, one.name))));
    }
  };
  if (existsSync(dir)) walk(dir);
  return found;
}

export type State = "same" | "changed here" | "changed there" | "changed on both sides" | "new here" | "new there" | "deleted here" | "deleted there" | "deleted here, changed there" | "changed here, deleted there";
export interface Entry { path: string; state: State; here?: Buffer; there?: Buffer }

export function compare(folder: Folder, there: Packed[]): Entry[] {
  const here = filesHere(folder.dir);
  const skip = ignored(folder.dir);
  const site = new Map(there.map((one) => [one.path, one.data]));
  const paths = [...new Set([...here.keys(), ...site.keys(), ...Object.keys(folder.note.files)])].sort();
  return paths.flatMap((path): Entry[] => {
    const [mine, theirs, base] = [here.get(path), site.get(path), folder.note.files[path]];
    if (!mine && skip.test(path)) return [];
    const [a, b] = [mine && sum(mine), theirs && sum(asKept(path, theirs))];
    const state = ((): State | undefined => {
      if (a === b) return a === undefined ? undefined : "same";
      if (base === undefined) return a && b ? "changed on both sides" : a ? "new here" : "new there";
      if (a === undefined) return b === base ? "deleted here" : "deleted here, changed there";
      if (b === undefined) return a === base ? "deleted there" : "changed here, deleted there";
      return a === base ? "changed there" : b === base ? "changed here" : "changed on both sides";
    })();
    return state ? [{ path, state, ...(mine ? { here: mine } : {}), ...(theirs ? { there: theirs } : {}) }] : [];
  });
}

const put = (file: string, data: Uint8Array): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
};
export const saveHere = (folder: Folder, path: string, data: Buffer): void => {
  const file = resolve(folder.dir, path);
  // A path from the site never leaves the folder.
  if (!file.startsWith(folder.dir + sep)) fail("OVERLEAF_ERROR", `the project holds a file with the path '${path}', which lies outside of the folder`);
  // A file with the line ends of Windows keeps them.
  const windows = isText({ path, data }) && existsSync(file) && readFileSync(file).includes("\r\n");
  put(file, windows ? Buffer.from(data.toString("latin1").replaceAll("\n", "\r\n"), "latin1") : data);
};
export const dropHere = (folder: Folder, path: string): void => rmSync(join(folder.dir, path), { force: true });
/** Both sides have this now. */
export function remember(folder: Folder, path: string, given: Buffer | undefined): void {
  if (given) {
    const data = asKept(path, given);
    folder.note.files[path] = sum(data);
    if (isText({ path, data })) put(basePath(folder.dir, path), data);
  } else {
    delete folder.note.files[path];
    rmSync(basePath(folder.dir, path), { force: true });
  }
}
export const saveNote = (folder: Folder): void => writeJsonAtomic(notePath(folder.dir), { ...folder.note, at: new Date().toISOString() }, 0o644);

/** Three versions of a text put together; `lines` are those that both changed (or that touch each other), counted in `mine`: `side` decides them, without it there is no text. */
export function together(mine: Buffer, base: Buffer, theirs: Buffer, side?: "ours" | "theirs"): { text?: Buffer; lines: string } {
  return inFiles([mine, base, theirs], ([a = "", b = "", c = ""]) => {
    const merge = (...how: string[]) => run("git", ["merge-file", "-p", "--quiet", ...how, a, b, c]);
    const { status, stdout } = merge();
    if (status === 0) return { text: Buffer.from(stdout), lines: "" };
    const places: string[] = [];
    let [line, from, inside] = [0, 0, ""];
    for (const one of stdout.split("\n")) {
      if (one.startsWith("<<<<<<< ")) [inside, from] = ["mine", line];
      else if (inside === "mine" && one === "=======") {
        places.push(line === from ? `after ${line}` : line === from + 1 ? `${line}` : `${from + 1}-${line}`);
        inside = "theirs";
      } else if (inside === "theirs" && one.startsWith(">>>>>>> ")) inside = "";
      else if (inside !== "theirs") line += 1;
    }
    return { lines: places.join(", "), ...(side ? { text: Buffer.from(merge(`--${side}`).stdout) } : {}) };
  });
}
/** The same for a file of the folder; undefined when it is no text, or when no version is known that both sides had. */
export function merged(folder: Folder, { here, there, path }: Entry, side?: "ours" | "theirs"): ReturnType<typeof together> | undefined {
  const base = basePath(folder.dir, path);
  if (!here || !there || !folder.note.files[path] || !existsSync(base) || ![here, there].every((data) => isText({ path, data }) && isUtf8(data))) return undefined;
  return together(here, readFileSync(base), asKept(path, there), side);
}
