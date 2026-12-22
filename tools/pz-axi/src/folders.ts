import { fail, strings, usage } from "axi-site-kit";
import { readClassPage, type ClassPage } from "./class-page.ts";
import { BIN } from "./piazza.ts";

/**
 * The folders of a class: how the site writes them, how output shows them, and the one way every
 * command finds the folder a user names.
 *
 * The site keeps one flat list of names; a subfolder is the entry `parent∕child` (U+2215 DIVISION
 * SLASH). Output shows `parent/child`, and a command takes that, the site's own spelling, or a
 * subfolder's name alone when only one folder has it. The site drops a folder it does not know
 * without a word (seen live: a post goes to its other folders, an edit leaves the post where it
 * was), and answers a filter on one with an empty feed, so an unknown name stops here.
 */

export const SEP = "\u2215";

export interface Folder {
  name: string;
  /** The names from the top folder down to this one. */
  path: string[];
  /** 0 a folder, 1 a subfolder, 2 a subfolder of a subfolder. */
  level: number;
  children: Folder[];
}

interface Node {
  name: string;
  order: number;
  /** Where the node was made: ties of order keep this order (the page's object keys). */
  made: number;
  children: Node[];
}

/** The page's tree of the site's flat list. */
export function parseFolders(list: readonly string[]): Folder[] {
  const root: Node[] = [];
  list.forEach((entry, index) => {
    const parts = entry.split(SEP);
    let level = root;
    parts.forEach((name, depth) => {
      let node = level.find((one) => one.name === name);
      if (!node) {
        node = { name, order: -1, made: index, children: [] };
        level.push(node);
      }
      if (depth === parts.length - 1) node.order = index;
      level = node.children;
    });
  });
  const build = (nodes: Node[], path: string[]): Folder[] =>
    [...nodes]
      .sort((a, b) => a.order - b.order || a.made - b.made)
      .map((node) => ({ name: node.name, path: [...path, node.name], level: path.length, children: build(node.children, [...path, node.name]) }));
  return build(root, []);
}

/** Every folder, each before its subfolders: the order of the page's list and of a save. */
export function flatten(tree: readonly Folder[]): Folder[] {
  return tree.flatMap((one) => [one, ...flatten(one.children)]);
}

/** How output names a folder: `parent/child`. */
export const shown = (folder: Folder): string => folder.path.join("/");

/** The page's clean-up of a typed name: no U+2215 or U+2214, trimmed, every space made `_`, lower case. */
export const cleanName = (text: string): string => text.replace(/(\u2215|\u2214)/g, "").trim().replace(/\s/g, "_").toLowerCase();

/** The folders a name stands for: the shown path, the site's path, or a top folder's own name. */
export function findFolder(tree: readonly Folder[], text: string): Folder[] {
  const all = flatten(tree);
  const whole = all.filter((one) => one.path.join(SEP) === text || (one.level === 0 && one.name === text));
  if (whole.length) return whole;
  return all.filter((one) => shown(one) === text);
}

/** Folder names of a post, a draft or a class, for output. */
export const folderWords = (folders: unknown): string => strings(folders).map((name) => name.replaceAll(SEP, "/")).join(", ");

/** What a write asked for as the state after it should read: the folders as the site lists them, when all asked for are there and nothing else is but what the site adds itself: the parents of a subfolder, and a group's folder on a group's post (`own`). */
export function foldersAsked(asked: readonly string[], now: unknown, own?: string): string {
  const has = strings(now);
  return asked.every((name) => has.includes(name)) && has.every((name) => name === own || asked.includes(name) || asked.some((one) => one.startsWith(name + SEP))) ? folderWords(has) : folderWords(asked);
}

/** The folder of this list a user names, as the site writes it; undefined when there is none, a usage error when it could be several. */
function named(list: readonly string[], text: string, nid: string): string | undefined {
  const wanted = text.trim();
  if (list.includes(wanted)) return wanted;
  // A parent the list holds only as part of its subfolders' names is no folder of its own.
  const tree = parseFolders(list);
  const listed = (found: Folder[]): Folder[] => found.filter((one) => list.includes(one.path.join(SEP)));
  const same = (a: string, b: string): boolean => a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();
  const spelled = wanted.replace(/\s*[/\u2215]\s*/g, "/");
  let found = listed(findFolder(tree, spelled));
  if (!found.length) found = listed(flatten(tree).filter((one) => same(shown(one), spelled) || same(shown(one), spelled.split("/").map(cleanName).join("/"))));
  if (!found.length) found = listed(flatten(tree).filter((one) => same(one.name, wanted) || same(one.name, cleanName(wanted))));
  if (found.length > 1) usage(`'${text}' names ${found.length} folders of class ${nid}: ${found.map(shown).join(", ")}`, ["Name the one you mean as parent/child"]);
  return found[0]?.path.join(SEP);
}

/** The folders a user names, as the site writes them; one the class does not have is an error that lists those it has. */
export function foldersIn(list: readonly string[], asked: readonly string[], nid: string): string[] {
  const found = asked.map((text) => ({ text, name: named(list, text, nid) }));
  const unknown = found.filter((one) => one.name === undefined).map((one) => `'${one.text}'`);
  if (unknown.length) fail("NOT_FOUND", `class ${nid} has no folder ${unknown.join(", ")}`, [list.length ? `Its folders: ${folderWords(list)}` : "It has no folders", `Run \`${BIN} feed folders --class ${nid}\` for them with their unread counts`]);
  return [...new Set(found.map((one) => one.name as string))];
}

/**
 * `foldersIn` with the class's own list: the kept class page will do, unless it lacks one of them
 * (a folder made on the page since); then the site is asked before the name is refused. `also`: other
 * names the site files posts under (a class group's own folder).
 */
export async function classFolders(nid: string, asked: readonly string[], given?: ClassPage, also: (page: ClassPage) => string[] = () => []): Promise<string[]> {
  if (!asked.length) return [];
  const list = (page: ClassPage): string[] => [...new Set([...page.folders, ...also(page)])];
  const page = given ?? (await readClassPage(nid));
  if (asked.every((text) => list(page).includes(text.trim()))) return foldersIn(list(page), asked, nid);
  try {
    return foldersIn(list(page), asked, nid);
  } catch (error) {
    if (given) throw error;
    return foldersIn(list(await readClassPage(nid, true)), asked, nid);
  }
}
