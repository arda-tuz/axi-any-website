import { dict, flagString, usage, type Command, type CommandSpec, type Dict, type Parsed, type State, type WriteStep } from "axi-site-kit";
import { defineChange, noWayBack } from "../../change.ts";
import { variables } from "../../graphql.ts";
import { postId } from "../../names.ts";
import { noPost } from "../../one-post.ts";
import { naming } from "../../post.ts";
import { api } from "./api.ts";
import { LIST, lookUp, names, pickFolder, readFolders, type Folder } from "./folders.ts";

/** Changing bookmarks and folders. Every change is read back before the command says that it is done. */
const BIN = "x-axi";
const q = JSON.stringify;

/** Where a post stands: bookmarked or not, and its folders. The two are separate things at X. */
interface Filed {
  bookmarked: boolean;
  folders: Folder[];
  post?: Dict | undefined;
  /** X's reason for not showing the post. */
  why: string;
}
async function look(id: string): Promise<Filed> {
  const [folders, { post, why }] = await Promise.all([readFolders(id), lookUp(id)]);
  return { folders, post, why, bookmarked: dict(post?.perspective).bookmarked === true };
}
const holding = (filed: Filed): Folder[] => filed.folders.filter((folder) => folder.holds);
const holds = (filed: Filed, folder: Folder): boolean => holding(filed).some((f) => f.id === folder.id);
/** The same post after the change: what the read afterwards is compared with. */
const filed = (before: Filed, bookmarked: boolean, inside: (folder: Folder) => boolean): Filed => ({ ...before, bookmarked, folders: before.folders.map((folder) => ({ ...folder, holds: inside(folder) })) });

const steps = {
  bookmark: (tweetId: string): WriteStep => ({ says: "bookmark the post", operation: "bookmarks-add", input: { body: variables("BookmarkAdd", { tweetId }) } }),
  unbookmark: (tweetId: string): WriteStep => ({ says: "remove the bookmark", operation: "bookmarks-remove", input: { body: variables("BookmarkDelete", { tweetId }) } }),
  put: (tweetId: string, folder: Folder): WriteStep => ({ says: `put it into ${folder.name}`, operation: "bookmarks-put", input: { body: variables("bookmarksAddToFolderPutMutation", { folderId: folder.id, tweetId }) } }),
  take: (tweetId: string, folder: Folder): WriteStep => ({ says: `take it out of ${folder.name}`, operation: "bookmarks-take", input: { body: variables("shareButtonRemoveFromFolderMutation", { folderId: folder.id, tweetId }) } }),
};

interface Wish {
  /** Only what is missing; empty when it is so already. */
  steps: WriteStep[];
  /** Past tense, for the result line; when there is nothing to do: what is so already. */
  done: string;
  wanted: Filed;
  help: string[];
}

/** One post, one wish: read where it stands, send only the steps that are missing, read it back. */
function filing(spec: CommandSpec, wish: (id: string, before: Filed, parsed: Parsed) => Wish): Command {
  return defineChange(api, {
    spec: {
      ...spec,
      positionals: [{ name: "post", desc: "The post's id or link", required: true }],
      notes: [...(spec.notes ?? []), "Always reads the post before and after, so `changed` shows what X itself says, with or without --diff"],
    },
    plan: async (parsed) => {
      const id = postId(parsed.positionals[0] ?? "");
      const before = await look(id);
      const { steps: todo, done, wanted, help } = wish(id, before, parsed);
      // The folders always in the order of the first read, so that two states can be compared.
      const place = new Map(before.folders.map((folder, at) => [folder.id, at]));
      const state = (now: Filed): State => ({
        bookmarked: now.post ? (now.bookmarked ? "yes" : "no") : "unknown (X does not show this post any more)",
        folders: names(holding(now).sort((a, b) => (place.get(a.id) ?? place.size) - (place.get(b.id) ?? place.size))),
      });
      const now = state(before);
      const target = before.post ? naming(id, before.post) : `post ${id} (X does not show this post any more, so nothing tells whether its bookmark changed)`;
      const already = todo.length ? undefined : `${done}; bookmarked: ${now.bookmarked}, folders: ${now.folders}`;
      return {
        target,
        effect: todo.map((step) => step.says).join(", then ") || done,
        steps: todo.length ? todo : [steps.bookmark(id)],
        resumes: true,
        done,
        first: now,
        sets: state(wanted),
        noop: () => already,
        read: async () => state(await look(id)),
        settle: true,
        check: `${LIST} --post ${id}`,
        help,
      };
    },
  });
}

const inWords = (folder: Folder): string => `the folder ${folder.name}`;

export const add = filing(
  {
    path: "bookmarks add",
    summary: "Bookmark a post; with --folder, also put it straight into that folder",
    flags: [{ name: "folder", type: "string", value: "<name>", desc: "Put it into this folder too (name or id). It stays in the folders it is in already" }],
    notes: ["A post can be in several folders. To change the folder use `bookmarks move`"],
    examples: [`${BIN} bookmarks add 1000000000000000001`, `${BIN} bookmarks add https://x.com/sample_writer/status/1000000000000000001 --folder "To Read"`],
  },
  (id, before, parsed) => {
    if (!before.post) noPost(id, before.why);
    const named = flagString(parsed, "folder");
    const folder = named === undefined ? undefined : pickFolder(before.folders, named);
    const todo = [...(before.bookmarked ? [] : [steps.bookmark(id)]), ...(folder && !holds(before, folder) ? [steps.put(id, folder)] : [])];
    return {
      steps: todo,
      done: todo.length ? `bookmarked${folder ? ` in ${inWords(folder)}` : ""}` : `it is bookmarked${folder ? ` and in ${inWords(folder)}` : ""} already`,
      wanted: filed(before, true, (one) => one.holds === true || one.id === folder?.id),
      help: [folder ? `Run \`${BIN} bookmarks --folder ${q(folder.name)}\` to see the folder` : `Run \`${BIN} bookmarks add ${id} --folder "<name>"\` to put it into a folder`, `Undo: \`${BIN} bookmarks remove ${id}${folder && before.bookmarked ? ` --folder ${q(folder.name)}` : ""}\``],
    };
  },
);

export const remove = filing(
  {
    path: "bookmarks remove",
    summary: "Remove a bookmark; with --folder, only take the post out of that folder and keep the bookmark",
    flags: [{ name: "folder", type: "string", value: "<name>", desc: "Take it out of this folder only (name or id); it stays bookmarked" }],
    notes: ["Without --folder X takes the post out of all its folders too; `changed` names them. Bookmarked again, it comes to the top of the list, not to its old place"],
    examples: [`${BIN} bookmarks remove 1000000000000000001`, `${BIN} bookmarks remove 1000000000000000001 --folder "To Read"`],
  },
  (id, before, parsed) => {
    const named = flagString(parsed, "folder");
    if (named !== undefined) {
      const folder = pickFolder(before.folders, named);
      const inside = holds(before, folder);
      return {
        steps: inside ? [steps.take(id, folder)] : [],
        done: inside ? `taken out of ${inWords(folder)}` : `it is not in ${inWords(folder)}`,
        wanted: filed(before, before.bookmarked, (one) => one.holds === true && one.id !== folder.id),
        help: [`Undo: \`${BIN} bookmarks add ${id} --folder ${q(folder.name)}\``],
      };
    }
    // The bookmark of a post that X no longer shows can still be removed: then nothing tells whether it is there.
    const there = before.bookmarked || !before.post || holding(before).length > 0;
    const folders = holding(before);
    return {
      steps: there ? [steps.unbookmark(id)] : [],
      done: there ? "removed the bookmark" : "it is not bookmarked",
      wanted: filed(before, false, () => false),
      help: [`Undo: ${folders.length ? folders.map((folder) => `\`${BIN} bookmarks add ${id} --folder ${q(folder.name)}\``).join(", then ") : `\`${BIN} bookmarks add ${id}\``}`],
    };
  },
);

export const move = filing(
  {
    path: "bookmarks move",
    needs: ["to"],
    summary: "Move a bookmarked post to another folder",
    flags: [
      { name: "to", type: "string", value: "<name>", desc: "The folder it goes to (name or id)" },
      { name: "from", type: "string", value: "<name>", desc: "The folder it leaves. Not needed when it is in one folder only; in no folder: it is just put in" },
    ],
    notes: ["It is put into the new folder first and taken out of the old one then, so a failure in between loses nothing"],
    examples: [`${BIN} bookmarks move 1000000000000000001 --to "To Read"`, `${BIN} bookmarks move 1000000000000000001 --from Recipes --to "To Read"`],
  },
  (id, before, parsed) => {
    const [to, from] = [flagString(parsed, "to"), flagString(parsed, "from")];
    if (to === undefined) usage("say where it goes: --to <folder>", [`Run \`${LIST}\` to see the folders`]);
    if (!before.post && !holding(before).length) noPost(id, before.why);
    const goal = pickFolder(before.folders, to as string);
    const others = holding(before).filter((folder) => folder.id !== goal.id);
    let source: Folder | undefined;
    if (from !== undefined) {
      source = pickFolder(before.folders, from);
      if (source.id === goal.id) usage("--from and --to name the same folder");
      // Already moved is a fact, not a mistake; anything else is.
      if (!holds(before, source) && !holds(before, goal)) usage(`the post is not in ${inWords(source)}; it is in: ${names(holding(before))}`);
    } else {
      if (others.length > 1 || (others.length === 1 && holds(before, goal))) usage(`the post is in several folders (${names(holding(before))}): say with --from which one it leaves`);
      source = others[0];
    }
    const leaves = source && holds(before, source) ? source : undefined;
    return {
      steps: [...(before.bookmarked || !before.post ? [] : [steps.bookmark(id)]), ...(holds(before, goal) ? [] : [steps.put(id, goal)]), ...(leaves ? [steps.take(id, leaves)] : [])],
      done: leaves ? `moved from ${inWords(leaves)} to ${inWords(goal)}` : holds(before, goal) ? `it is in ${inWords(goal)} already` : `put into ${inWords(goal)}; it was in no other folder`,
      wanted: filed(before, before.bookmarked || before.post !== undefined, (one) => (one.holds === true && one.id !== leaves?.id) || one.id === goal.id),
      help: [`Run \`${BIN} bookmarks --folder ${q(goal.name)}\` to see the folder`, leaves ? `Undo: \`${BIN} bookmarks move ${id} --from ${q(goal.name)} --to ${q(leaves.name)}\`` : `Undo: \`${BIN} bookmarks remove ${id} --folder ${q(goal.name)}\``],
    };
  },
);

// Folders

/** X's page takes no longer name. */
const NAME_MAX = 25;
function newName(given: string | undefined): string {
  const name = (given ?? "").trim();
  if (!name) usage("a folder needs a name");
  if (name.length > NAME_MAX) usage(`'${name}' has ${name.length} characters: X's page takes at most ${NAME_MAX}`);
  return name;
}
const COUNTED = "How many posts it holds is not known without reading it";

export const createFolder = defineChange(api, {
  spec: {
    path: "bookmarks create-folder",
    summary: "Create a bookmark folder",
    positionals: [{ name: "name", desc: `Its name, at most ${NAME_MAX} characters`, required: true }],
    examples: [`${BIN} bookmarks create-folder "To Read"`],
  },
  plan: async (parsed) => {
    const name = newName(parsed.positionals[0]);
    const state = (folders: Folder[]): State => {
      const folder = folders.find((one) => one.name === name);
      return folder ? { folder: folder.name, id: folder.id } : {};
    };
    return {
      target: `the bookmark folders`,
      effect: `create the folder ${name}`,
      operation: "bookmarks-folder-create",
      input: { body: variables("bookmarksCreateFolderModalMutation", { name }) },
      done: `created the folder ${name}`,
      first: state(await readFolders()),
      read: async () => state(await readFolders()),
      settle: true,
      noop: (before) => (before.id ? `there is a folder ${name} already, id ${before.id}` : undefined),
      check: LIST,
      help: [`Run \`${BIN} bookmarks add <post> --folder ${q(name)}\` to put a post into it`, `Undo: \`${BIN} bookmarks delete-folder ${q(name)}\``],
    };
  },
});

export const renameFolder = defineChange(api, {
  spec: {
    path: "bookmarks rename-folder",
    summary: "Rename a bookmark folder",
    positionals: [
      { name: "folder", desc: "Its name now, or its id", required: true },
      { name: "new-name", desc: `The new name, at most ${NAME_MAX} characters`, required: true },
    ],
    examples: [`${BIN} bookmarks rename-folder "To Read" "Read next"`],
  },
  plan: async (parsed) => {
    const name = newName(parsed.positionals[1]);
    const folders = await readFolders();
    const folder = pickFolder(folders, parsed.positionals[0] ?? "");
    const taken = folders.find((one) => one.name === name && one.id !== folder.id);
    if (taken) usage(`another folder is named ${name} already (id ${taken.id}): two of one name cannot be told apart by it`);
    return {
      target: `folder ${folder.name} (id ${folder.id})`,
      effect: `rename it to ${name}`,
      operation: "bookmarks-folder-rename",
      input: { body: variables("bookmarksFolderModalsEditMutation", { bookmarkCollectionId: folder.id, name }) },
      done: `renamed the folder ${folder.name} to ${name}`,
      // The list was read a moment ago to find the folder: that is the state before.
      first: { name: folder.name },
      sets: { name },
      read: async () => ({ name: (await readFolders()).find((one) => one.id === folder.id)?.name ?? "(gone)" }),
      settle: true,
      noop: (before) => (before.name === name ? `the folder is named ${name} already` : undefined),
      check: LIST,
      help: [`Undo: \`${BIN} bookmarks rename-folder ${q(name)} ${q(folder.name)}\``],
    };
  },
});

export const deleteFolder = defineChange(api, {
  spec: {
    path: "bookmarks delete-folder",
    summary: "Delete a bookmark folder; its posts stay bookmarked",
    positionals: [{ name: "folder", desc: "Its name exactly as it is, or its id", required: true }],
    notes: ["There is no undo: X forgets which posts were in it. To be able to fill it again, first keep the output of `bookmarks --folder <name> --all --fields by`"],
    examples: [`${BIN} bookmarks delete-folder "To Read" --dry-run`, `${BIN} bookmarks delete-folder "To Read"`],
  },
  plan: async (parsed) => {
    const folder = pickFolder(await readFolders(), parsed.positionals[0] ?? "", { exact: true });
    return {
      target: `folder ${folder.name} (id ${folder.id})`,
      effect: `delete the folder; its posts stay in All Bookmarks. ${COUNTED}`,
      operation: "bookmarks-folder-delete",
      input: { body: variables("bookmarksFolderModalsDeleteMutation", { bookmarkCollectionId: folder.id }) },
      done: `deleted the folder ${folder.name}`,
      first: { folder: folder.name },
      read: async (): Promise<State> => {
        const left = (await readFolders()).find((one) => one.id === folder.id);
        return left ? { folder: left.name } : {};
      },
      settle: true,
      undo: noWayBack("X forgets which posts were in the folder"),
      check: LIST,
      help: ["Its posts are still in all bookmarks: `x-axi bookmarks`"],
    };
  },
});
