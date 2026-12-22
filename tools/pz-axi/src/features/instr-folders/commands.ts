import { defineWrite, flagBool, flagString, listView, str, strings, usage, view, type Command, type Group, type Parsed, type State, type WritePlan } from "axi-site-kit";
import { manageTabs, manageUrl } from "../../around.ts";
import { readClass, settingSave, type ClassView } from "../../manage-class.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { api } from "./api.ts";
import * as t from "./tree.ts";

/**
 * Manage Folders of Manage Class: the class's folders and subfolders in the page's order, and the
 * page's changes to them.
 *
 * - `show` is one request (the Manage Class page) and changes nothing.
 * - `add`, `subfolder`, `move` and `delete` send the WHOLE folder list, as the page does: read just
 *   before (the plan's own read), changed in one place, sent with `network.update {id, folders}`,
 *   read again. `rename` is `network.rename_folder`, whose answer is the list after it (2 requests).
 *   `disable` and `enable` are the Folders switch (`disable_folders`).
 * - The page's rules are kept: its clean-up of a typed name, its alerts (an empty name, wrong
 *   numbers, a name a sibling has, deleting every top folder), two levels of subfolders at most;
 *   while Folders is off the page shows no folder editing, and the commands refuse it.
 */

const IF = `${BIN} instr-folders`;
const inClass = (parsed: Parsed): string => (flagString(parsed, "class") ? ` --class ${classOf(parsed).value}` : "");
const positional = (parsed: Parsed, index: number): string | undefined => {
  const value = parsed.positionals[index];
  return value === undefined ? undefined : String(value);
};

const foldersOn = (v: ClassView): boolean => v.config.disable_folders !== true;
const treeOf = (v: ClassView): t.Folder[] => t.parseFolders(strings(v.network.folders));
const quote = (text: string): string => (/^[\w./@-]+$/.test(text) ? text : `"${text.replace(/"/g, '\\"')}"`);

/** The folder a command names, or a usage error that lists what there is. */
function folderNamed(tree: readonly t.Folder[], text: string | undefined, nid: string, here: string): t.Folder {
  if (!text) usage("name the folder", [`Run \`${IF} show${here}\` to see the folders of class ${nid}`]);
  const found = t.findFolder(tree, text);
  if (found.length === 1) return found[0] as t.Folder;
  if (found.length > 1) usage(`'${text}' names ${found.length} folders: ${found.map(t.shown).join(", ")}`, ["Name the one you mean as the site writes it, with U+2215 (\u2215) between a folder and its subfolder"]);
  return usage(`class ${nid} has no folder '${text}'`, [`Run \`${IF} show${here}\` to see its folders (a subfolder is parent/child)`]);
}

function editable(v: ClassView, nid: string, here: string): void {
  if (!foldersOn(v)) usage(`Folders is Disabled in class ${nid}: the page shows no folder editing while it is`, [`Run \`${IF} enable${here}\` first`]);
}

const NUMBERED_FLAGS = [
  { name: "numbered", type: "boolean" as const, desc: "The page's \"numbered; suffix #s\": make <name><from> to <name><to> at once" },
  { name: "from", type: "string" as const, value: "<n>", desc: "With --numbered: the first suffix (the page's default 1)" },
  { name: "to", type: "string" as const, value: "<n>", desc: "With --numbered: the last suffix (the page's default 4)" },
];
function numbered(parsed: Parsed): { from: string; to: string } | undefined {
  const from = flagString(parsed, "from");
  const to = flagString(parsed, "to");
  if (!flagBool(parsed, "numbered")) {
    if (from !== undefined || to !== undefined) usage("--from and --to go with --numbered");
    return undefined;
  }
  return { from: from ?? "1", to: to ?? "4" };
}

/** A save of the whole list: the plan's read is the state before; after it, the class is read again. */
function listSave(nid: string, v: ClassView, tree: t.Folder[], what: { target: string; effect: string; done: string; help: string[]; here: string }): WritePlan {
  return settingSave({
    nid,
    view: v,
    params: { folders: t.toList(tree) },
    target: what.target,
    effect: what.effect,
    done: what.done,
    state: (now) => t.places(treeOf(now)),
    sets: t.places(tree),
    check: `${IF} show${what.here}`,
    help: what.help,
  });
}

// ---------------------------------------------------------------------------------------------
// Manage Folders (read)

const show: Command = {
  spec: {
    path: "instr-folders show",
    screen: "list",
    summary: "Manage Folders of a class (for its instructors): the Folders switch, and every folder and subfolder in the page's order with where it stands and the commands that change it",
    flags: [CLASS_FLAG],
    examples: [`${IF}`, `${IF} show --class <id>`],
    notes: ["One request (the Manage Class page); it changes nothing", "A subfolder is shown as parent/child (the site writes parent\u2215child, with U+2215); the commands take both"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const v = await readClass(nid, "Manage Folders");
    const tree = treeOf(v);
    const all = t.flatten(tree);
    const on = foldersOn(v);
    const does = (action: string, command: string): string => `Run \`${IF} ${command}${here}\` to ${action}`;
    return listView({
      name: "folders",
      noun: "folder",
      view: view(`${t.SECTION} of class ${nid}`, "the folders in the page's order, each before its subfolders"),
      page: manageUrl(nid),
      tabs: manageTabs(parsed, "Manage Folders"),
      open: `${BIN} feed --folder "<folder>"${here}`,
      rows: all.map((one) => ({ folder: t.shown(one), level: one.level, place: t.place(tree, one), subfolders: one.children.length })),
      total: all.length,
      offset: 0,
      emptyScope: "in this class",
      extra: {
        class: `${str(v.network.course_number)}: ${str(v.network.name)}`,
        about: t.ABOUT,
        folders_switch: on ? "Enabled" : "Disabled",
        ...(on ? {} : { note: "Folders is Disabled: the page shows no folder editing and students post without folders until it is Enabled again" }),
      },
      help: on
        ? [
            does("add a folder after the last one (`--numbered --from 1 --to 4` makes <name>1 to <name>4)", "add <name>"),
            does("add a subfolder (two levels at most; a subfolder is named parent/child)", "subfolder <folder> <name>"),
            `Run \`${IF} rename <folder> <new name>${here}\`, \`${IF} move <folder> <position>${here}\` or \`${IF} delete <folder>...${here}\` to change folders`,
            does("turn folders off for the class", "disable"),
          ]
        : [does("turn folders on again", "enable")],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// Create new folders, Create subfolders (write)

const add = defineWrite(api, {
  spec: {
    path: "instr-folders add",
    summary: "Create new folders (Manage Folders): one folder, or numbered folders at once (hw1 to hw4), added after the last folder",
    positionals: [{ name: "name", desc: "The folder's name: it is trimmed, spaces become `_` and it is written in lower case, as the class then lists it", required: true }],
    flags: [CLASS_FLAG, ...NUMBERED_FLAGS],
    examples: [`${IF} add deneme-x --dry-run`, `${IF} add hw --numbered --from 1 --to 4`],
    notes: ["Three requests: the class, the save (network.update {id, folders: <the whole list with the new folders at the end>}), the class again. --dry-run reads the class too and prints the whole list that would be sent", `The page's alerts are refusals here: "${t.NO_NAME}", "${t.BAD_NUMBERS}", "${t.EXISTS("<name>")}"`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const made = t.newNames(positional(parsed, 0) ?? "", numbered(parsed));
    if ("alert" in made) usage(made.alert);
    const v = await readClass(nid, "Manage Folders");
    editable(v, nid, here);
    const tree = treeOf(v);
    // The page names the first folder beside it, in its order, that has one of the new names.
    const taken = tree.find((one) => made.names.includes(one.name));
    if (taken) usage(t.EXISTS(taken.name), [`Run \`${IF} show${here}\` to see the folders`]);
    const next = t.withChildren(tree, undefined, (children) => [...children, ...made.names.map((name) => ({ name, path: [name], level: 0, children: [] }))]);
    const names = made.names.join(", ");
    return listSave(nid, v, next, {
      target: `class ${nid}: ${t.SECTION}, the folders`,
      effect: `add ${made.names.length === 1 ? "the folder" : `${made.names.length} folders:`} ${names} after the last folder`,
      done: `added ${names} to class ${nid}`,
      help: [`Run \`${IF} delete ${made.names.map(quote).join(" ")}${here}\` to delete ${made.names.length === 1 ? "it" : "them"} again`, ...(names.includes("/") ? [`The "/" is part of the name: this is one top-level folder. \`${IF} subfolder <folder> <name>${here}\` makes a subfolder`] : [])],
      here,
    });
  },
});

const subfolder = defineWrite(api, {
  spec: {
    path: "instr-folders subfolder",
    summary: "Create subfolders under a folder (a folder's \"Create subfolders\"): one, or numbered ones at once; two levels at most",
    positionals: [
      { name: "folder", desc: "The parent: a folder, or a subfolder as parent/child", required: true },
      { name: "name", desc: "The subfolder's name, cleaned as the page does", required: true },
    ],
    flags: [CLASS_FLAG, ...NUMBERED_FLAGS],
    examples: [`${IF} subfolder deneme-x deneme-alt --dry-run`, `${IF} subfolder hw1 part --numbered --from 1 --to 3`],
    notes: ["Three requests: the class, the save (network.update {id, folders}: the new entries parent\u2215name right after the parent's last subfolder), the class again. --dry-run reads the class too", "The page offers Create subfolders on folders and on their subfolders, not deeper"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const made = t.newNames(positional(parsed, 1) ?? "", numbered(parsed));
    if ("alert" in made) usage(made.alert);
    const v = await readClass(nid, "Manage Folders");
    editable(v, nid, here);
    const tree = treeOf(v);
    const parent = folderNamed(tree, positional(parsed, 0), nid, here);
    if (parent.level >= t.MAX_LEVEL) usage(`${t.shown(parent)} is a subfolder of a subfolder: the page creates subfolders two levels deep at most`);
    const taken = parent.children.find((one) => made.names.includes(one.name));
    if (taken) usage(t.EXISTS(taken.name), [`Run \`${IF} show${here}\` to see the subfolders of ${t.shown(parent)}`]);
    const next = t.withChildren(tree, parent, (children) => [...children, ...made.names.map((name) => ({ name, path: [...parent.path, name], level: parent.level + 1, children: [] }))]);
    const names = made.names.map((name) => `${t.shown(parent)}/${name}`);
    return listSave(nid, v, next, {
      target: `class ${nid}: ${t.SECTION}, the subfolders of ${t.shown(parent)}`,
      effect: `add the subfolder${names.length === 1 ? "" : "s"} ${names.join(", ")}`,
      done: `added ${names.join(", ")} to class ${nid}`,
      help: [`Run \`${IF} delete ${names.map(quote).join(" ")}${here}\` to delete ${names.length === 1 ? "it" : "them"} again`],
      here,
    });
  },
});

// ---------------------------------------------------------------------------------------------
// A folder's Edit, the grip icon, Delete selected folders (write)

const rename = defineWrite(api, {
  spec: {
    path: "instr-folders rename",
    summary: "Rename a folder or a subfolder (its Edit, Save): posts keep it under the new name",
    positionals: [
      { name: "folder", desc: "The folder, or a subfolder as parent/child", required: true },
      { name: "name", desc: "The new name, cleaned as the page does", required: true },
    ],
    flags: [CLASS_FLAG],
    examples: [`${IF} rename deneme-x deneme-y --dry-run`, `${IF} rename hw1/part1 part-a`],
    notes: [
      "Two requests: the class, the rename (network.rename_folder {id, old_name, new_name}, full names joined with U+2215); its answer is the folder list after it. The same name is a no-op after the first. --dry-run reads the class too",
      "A name another folder beside it already has is refused (the page sends it)",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const name = t.cleanName(positional(parsed, 1) ?? "");
    if (!name) usage(t.NO_NAME);
    const v = await readClass(nid, "Manage Folders");
    editable(v, nid, here);
    const tree = treeOf(v);
    const folder = folderNamed(tree, positional(parsed, 0), nid, here);
    const base = folder.path.slice(0, -1);
    const newPath = [...base, name];
    if (name !== folder.name && t.siblingsOf(tree, folder).some((one) => one.name === name)) usage(t.EXISTS(name), [`Run \`${IF} show${here}\` to see the folders`]);
    let first: t.Folder[] | undefined = tree;
    const state = (folders: t.Folder[]): State => t.places(folders);
    return {
      target: `class ${nid}: ${t.SECTION}, the folder ${t.shown(folder)}`,
      effect: `rename ${t.shown(folder)} to ${newPath.join("/")}`,
      operation: "instr-folders-rename",
      input: { body: { id: nid, new_name: newPath.join(t.SEP), old_name: folder.path.join(t.SEP) } },
      done: `renamed ${t.shown(folder)} to ${newPath.join("/")} in class ${nid}`,
      read: async () => {
        if (first) {
          const before = state(first);
          first = undefined;
          return before;
        }
        return state(treeOf(await readClass(nid, "Manage Folders")));
      },
      after: (answer) => (Array.isArray(answer) ? state(t.parseFolders(answer.map(String))) : undefined),
      sets: { [newPath.join("/")]: t.places(tree)[t.shown(folder)] as string },
      noop: () => (name === folder.name ? `the folder ${t.shown(folder)} is already called ${name}` : undefined),
      check: `${IF} show${here}`,
      help: [`Run \`${IF} rename ${quote(newPath.join("/"))} ${quote(folder.name)}${here}\` to put the old name back`],
    };
  },
});

const move = defineWrite(api, {
  spec: {
    path: "instr-folders move",
    summary: "Move a folder or a subfolder to another place among the folders beside it (the grip icon)",
    positionals: [
      { name: "folder", desc: "The folder, or a subfolder as parent/child", required: true },
      { name: "position", desc: "Its new place among the folders beside it: 1 is the first", required: true },
    ],
    flags: [CLASS_FLAG],
    examples: [`${IF} move deneme-x 1 --dry-run`, `${IF} move hw1/part2 1`],
    notes: ["Three requests: the class, the save (network.update {id, folders}: the whole list in the new order), the class again; its place now is a no-op after the first. --dry-run reads the class too", "As on the page, a folder moves among its siblings only: its subfolders move with it"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const text = positional(parsed, 1) ?? "";
    const position = /^\d+$/.test(text) ? Number(text) : Number.NaN;
    const v = await readClass(nid, "Manage Folders");
    editable(v, nid, here);
    const tree = treeOf(v);
    const folder = folderNamed(tree, positional(parsed, 0), nid, here);
    const siblings = t.siblingsOf(tree, folder);
    if (!(position >= 1 && position <= siblings.length)) usage(`the position is a number from 1 to ${siblings.length} (the folders beside ${t.shown(folder)}), not '${text}'`);
    const old = siblings.findIndex((one) => one.name === folder.name) + 1;
    const next = t.withChildren(tree, t.parentOf(tree, folder), (children) => {
      const rest = children.filter((one) => one.name !== folder.name);
      rest.splice(position - 1, 0, children[old - 1] as t.Folder);
      return rest;
    });
    const where = folder.level === 0 ? `folder ${position}` : `subfolder ${position} of ${folder.path.slice(0, -1).join("/")}`;
    const plan = listSave(nid, v, next, {
      target: `class ${nid}: ${t.SECTION}, the folder ${t.shown(folder)}`,
      effect: `move ${t.shown(folder)} to be ${where}`,
      done: `moved ${t.shown(folder)} to be ${where} in class ${nid}`,
      help: [`Run \`${IF} move ${quote(t.shown(folder))} ${old}${here}\` to put it back`],
      here,
    });
    return { ...plan, noop: (before) => (before[t.shown(folder)] === where ? `${t.shown(folder)} is already ${where}` : undefined) };
  },
});

const remove = defineWrite(api, {
  spec: {
    path: "instr-folders delete",
    summary: "Delete folders or subfolders (Delete selected folders, Delete Folders): their subfolders go too; posts keep them as tags",
    positionals: [{ name: "folder", desc: "A folder, or a subfolder as parent/child; several may be named", required: true, variadic: true }],
    flags: [CLASS_FLAG],
    examples: [`${IF} delete deneme-x --dry-run`, `${IF} delete deneme-x deneme-y/deneme-alt`],
    notes: [
      "Three requests: the class, the save (network.update {id, folders}: the whole list without them), the class again. --dry-run reads the class too",
      `The page's confirm: "${t.DELETE_TITLE(1).replace("1", "N")}" ${t.DELETE_BODY}`,
      `Deleting every top folder is refused, as on the page: "${t.LAST_FOLDER}"`,
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const v = await readClass(nid, "Manage Folders");
    editable(v, nid, here);
    const tree = treeOf(v);
    const named = parsed.positionals.map((text) => folderNamed(tree, String(text), nid, here));
    const gone = new Set(named.map((one) => one.path.join(t.SEP)));
    if (tree.every((one) => gone.has(one.path.join(t.SEP)))) usage(t.LAST_FOLDER);
    const keep = (folders: t.Folder[]): t.Folder[] => folders.filter((one) => !gone.has(one.path.join(t.SEP))).map((one) => ({ ...one, children: keep(one.children) }));
    const next = keep(tree);
    const lost = t.flatten(tree).filter((one) => !t.flatten(next).some((left) => left.path.join(t.SEP) === one.path.join(t.SEP)));
    const extra = lost.length - gone.size;
    return listSave(nid, v, next, {
      target: `class ${nid}: ${t.SECTION}, ${named.map(t.shown).join(", ")}`,
      effect: `${t.DELETE_TITLE(gone.size)} ${named.map(t.shown).join(", ")}${extra > 0 ? ` (with ${extra === 1 ? "1 subfolder" : `${extra} subfolders`})` : ""}. ${t.DELETE_BODY}`,
      done: `deleted ${lost.map(t.shown).join(", ")} from class ${nid}`,
      help: [`Run \`${IF} add <name>${here}\` to make a deleted folder again (it comes after the last folder; posts still carry the old name as a tag)`],
      here,
    });
  },
});

// ---------------------------------------------------------------------------------------------
// The Folders switch (write)

function switchCommand(on: boolean): Command {
  const name = on ? "enable" : "disable";
  return defineWrite(api, {
    spec: {
      path: `instr-folders ${name}`,
      summary: on ? "Turn folders on again for the class (the Folders switch)" : `Turn folders off for the class (the Folders switch, then "Disable Folders"): ${t.DISABLE_BODY}`,
      flags: [CLASS_FLAG],
      examples: [`${IF} ${name} --dry-run`, `${IF} ${name} --class <id>`],
      notes: [`Three requests: the class, the save (network.update {id, disable_folders: ${!on}}, read back as config.disable_folders), the class again; the same state is a no-op after the first. --dry-run reads the class too`, ...(on ? [] : [`The page asks first: "${t.DISABLE_TITLE}" ${t.DISABLE_BODY}`])],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const here = inClass(parsed);
      const v = await readClass(nid, "Manage Folders");
      const word = on ? "Enabled" : "Disabled";
      return settingSave({
        nid,
        view: v,
        params: { disable_folders: !on },
        target: `class ${nid}: ${t.SECTION}, the ${t.SWITCH} switch`,
        effect: on ? "Folders is Enabled for the whole class" : `Folders is Disabled for the whole class. ${t.DISABLE_BODY}`,
        done: `turned folders ${on ? "on" : "off"} in class ${nid}`,
        state: (now) => ({ folders_switch: foldersOn(now) ? "Enabled" : "Disabled" }),
        sets: { folders_switch: word },
        noop: (before) => (before.folders_switch === word ? `Folders is already ${word} in class ${nid}` : undefined),
        check: `${IF} show${here}`,
        help: [`Run \`${IF} ${on ? "disable" : "enable"}${here}\` to switch it back`],
      });
    },
  });
}

const group: Group = {
  name: "instr-folders",
  summary: "Manage Folders of Manage Class (instructors): the class's folders and subfolders, and adding, renaming, moving, deleting them or turning folders off",
  subcommands: { show, add, subfolder, rename, move, delete: remove, disable: switchCommand(false), enable: switchCommand(true) },
  fallback: "show",
};

export default group;
