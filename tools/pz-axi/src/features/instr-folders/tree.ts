/**
 * The folder list of a class as Manage Folders reads and writes it (the configure_classes_react
 * bundle), and the page's words.
 *
 * The site keeps one flat list of names, in order: a subfolder is the entry `parent∕child` (U+2215
 * DIVISION SLASH) and a subfolder of a subfolder `parent∕child∕grandchild`. The page builds a tree of
 * it: entry number i gets the order i; a parent that has no entry of its own is made with order -1,
 * so it comes first among its siblings. Siblings are shown by order, and a save sends the tree
 * flattened, each folder before its subfolders. This tool shows a subfolder as `parent/child` and
 * takes both `/` and `∕` (a name that holds a `/` itself is matched whole first).
 */

import { cleanName, findFolder, flatten, parseFolders, SEP, shown, type Folder } from "../../folders.ts";

export { cleanName, findFolder, flatten, parseFolders, SEP, shown, type Folder };

export const SECTION = "Manage Folders";
export const HEADING = "Configure Class Folders";
export const ABOUT =
  "Folders are a way of keeping your class content organized. They can only be created by instructors and by default, are mandatory at the time of asking a new question. You, as an instructor, can create, edit or delete folders, as well as disable folders altogether.";
export const SWITCH = "Folders";
export const DELETE_TITLE = (count: number): string => `Delete ${count} folder(s)?`;
export const DELETE_BODY =
  "These folders will no longer be visible in the top folders bar or selectable when creating a new post. Posts already associated with these folders will still be tagged with these folders. All subfolders of these folders will also be deleted.";
export const DISABLE_TITLE = "Disable folders?";
export const DISABLE_BODY = "Without folders, your students might not be able to find relevant questions, thereby asking the same questions again.";
/** The page's alerts, word for word. */
export const NO_NAME = "Please enter folder name";
export const BAD_NUMBERS = "Please enter correct from and to numbers";
export const EXISTS = (name: string): string => `Folder name '${name}' already exists`;
export const LAST_FOLDER = "Class must have at least one folder";
/** The page offers "Create subfolders" on folders of level 0 and 1 only. */
export const MAX_LEVEL = 2;

/** The list a save sends: each folder's full name, joined with U+2215. */
export const toList = (tree: readonly Folder[]): string[] => flatten(tree).map((one) => one.path.join(SEP));

/**
 * The names the page's Add (or Add subfolder(s)) makes of a name and its numbered option, or the
 * page's alert: the name cleaned; with numbered, `<name><n>` for every n from `from` to `to`
 * (parseInt of each, as the page does).
 */
export function newNames(text: string, numbered: { from: string; to: string } | undefined): { names: string[] } | { alert: string } {
  const name = cleanName(text);
  if (!name) return { alert: NO_NAME };
  if (!numbered) return { names: [name] };
  const from = Number.parseInt(numbered.from, 10);
  const to = Number.parseInt(numbered.to, 10);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return { alert: BAD_NUMBERS };
  const names: string[] = [];
  for (let n = from; n <= to; n++) names.push(`${name}${n}`);
  return { names };
}

/** A copy of the tree with `change` applied to the children of `parent` (undefined: the top folders). */
export function withChildren(tree: readonly Folder[], parent: Folder | undefined, change: (children: Folder[]) => Folder[]): Folder[] {
  if (!parent) return change([...tree]);
  return tree.map((one) => {
    if (one.path.join(SEP) === parent.path.join(SEP)) return { ...one, children: change([...one.children]) };
    if (parent.path.join(SEP).startsWith(one.path.join(SEP) + SEP)) return { ...one, children: withChildren(one.children, parent, change) };
    return one;
  });
}

export function parentOf(tree: readonly Folder[], folder: Folder): Folder | undefined {
  if (folder.level === 0) return undefined;
  const path = folder.path.slice(0, -1).join(SEP);
  return flatten(tree).find((one) => one.path.join(SEP) === path);
}

export const siblingsOf = (tree: readonly Folder[], folder: Folder): Folder[] => parentOf(tree, folder)?.children ?? [...tree];

/** Where a folder stands, in words: `folder 3`, `subfolder 1 of hw1`. */
export function place(tree: readonly Folder[], folder: Folder): string {
  const index = siblingsOf(tree, folder).findIndex((one) => one.name === folder.name) + 1;
  return folder.level === 0 ? `folder ${index}` : `subfolder ${index} of ${folder.path.slice(0, -1).join("/")}`;
}

/** Every folder and where it stands: the state a folder save is compared by. */
export function places(tree: readonly Folder[]): Record<string, string> {
  return Object.fromEntries(flatten(tree).map((one) => [shown(one), place(tree, one)]));
}
