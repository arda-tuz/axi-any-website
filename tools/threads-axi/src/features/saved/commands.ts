import { dict, dicts, fail, flagString, num, str, usage, type Dict, type FlagSpec, type Group, type PositionalSpec } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, postName, some } from "../../format.ts";
import { defineList, repeat, word } from "../../listing.ts";
import { definePosts } from "../../posts.ts";
import { loadPost, POST } from "../../refs.ts";
import { api, ask, input } from "./api.ts";

/** Saved posts and the folders they can lie in. */
const FOLDER: PositionalSpec = { name: "folder", desc: "A folder: its name or number from `saved folders`", required: true };
const COLORS = ["blue", "gray", "green", "orange", "pink", "purple", "red", "yellow"];
const ICONS = ["none", "book", "bookmark", "camera", "film", "food", "heart", "idea", "location", "music", "star", "travel"];

const allFolders = async (): Promise<Dict[]> => dicts((await ask("saved-folders")).xth_save_folders);
const nameOf = (folder: Dict): string => `folder "${str(folder.name)}" (${some(num(folder.media_count), "post")})`;
async function findFolder(given = ""): Promise<Dict> {
  const text = given.trim();
  if (!text) usage("the folder is missing", [`\`${BIN} saved folders\` lists them`]);
  const folders = await allFolders();
  const same = folders.filter((one) => str(one.id) === text || str(one.name).toLowerCase() === text.toLowerCase());
  if (same.length > 1) usage(`${same.length} folders are called "${text}"`, same.map((one) => `${str(one.id)}: ${nameOf(one)}`));
  return same[0] ?? fail("NOT_FOUND", `no folder "${text}"`, [folders.length ? `Folders: ${folders.map((one) => `${str(one.name)} (${str(one.id)})`).join(", ")}` : "There is no folder yet"]);
}
const folderPage = (folder: Dict): string => `${HOME}/saved/folder/${str(folder.id)}/`;
const partOf = (after: string | null, folder?: Dict): Promise<Dict> => (folder ? ask("saved-folder", { after, first: 25, folder_id: str(folder.id) }) : ask("saved-all", { after, first: 25 }));
const postsIn = (answer: Dict): unknown => (answer.folder ? dict(answer.folder).media : dict(answer.xdt_text_app_viewer).saved_media);

const FROM: FlagSpec = { name: "folder", type: "string", value: "<folder>", desc: "Only this folder: its name or number" };
const list = definePosts({ path: "saved list", summary: "The posts you saved, or those of one folder", per: "about 25 posts", flags: [FROM], examples: [`${BIN} saved`, `${BIN} saved list --folder recipes --all`] }, async (parsed) => {
  const folder = flagString(parsed, "folder") ? await findFolder(flagString(parsed, "folder")) : undefined;
  return {
    list: `saved ${folder ? str(folder.id) : ""}`,
    view: folder ? `saved posts in ${nameOf(folder)}` : "posts you saved, newest first",
    ask: (after) => partOf(after, folder),
    from: postsIn,
    page: folder ? folderPage(folder) : `${HOME}/saved/`,
    tabs: homeTabs(folder ? "" : "Saved"),
    command: `${BIN} saved list${folder ? ` --folder ${str(folder.id)}` : ""}`,
    help: [`The folders: \`${BIN} saved folders\``],
  };
});
const search = definePosts(
  { path: "saved search", summary: "Saved posts with certain words, in the text or the author's name", per: "25 posts", positionals: [{ name: "words", desc: "All of them have to stand in the post", required: true, variadic: true }], flags: [FROM], notes: ["Threads has no such search: this reads your saved posts from the newest on and picks"], examples: [`${BIN} saved search claude code --all`] },
  async (parsed) => {
    const words = parsed.positionals.join(" ").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) usage("the search words are missing");
    const folder = flagString(parsed, "folder") ? await findFolder(flagString(parsed, "folder")) : undefined;
    return {
      list: `saved search ${folder ? str(folder.id) : ""} ${words.join(" ")}`,
      view: `saved posts with "${words.join(" ")}"${folder ? ` in ${nameOf(folder)}` : ""}, newest first`,
      ask: (after) => partOf(after, folder),
      from: postsIn,
      only: (post) => words.every((one) => post.toLowerCase().includes(one)),
      page: folder ? folderPage(folder) : `${HOME}/saved/`,
      command: `${BIN} saved search ${word(words.join(" "))}${repeat(parsed, ["folder"])}`,
      emptyScope: `with "${words.join(" ")}" in what was read`,
    };
  },
);

const folders = defineList({ path: "saved folders", summary: "The folders of your saved posts", name: "folders", noun: "folder", per: "all of them", columns: ["name", "posts", "color", "icon"], examples: [`${BIN} saved folders`] }, async () => ({
  list: "saved folders",
  view: "your folders of saved posts",
  ask: () => ask("saved-folders"),
  rows: (answer) => dicts(answer.xth_save_folders).map((one) => ({ id: str(one.id), name: str(one.name), posts: num(one.media_count), color: str(one.color, "-").toLowerCase(), icon: str(one.icon, "-").toLowerCase() })),
  page: `${HOME}/saved/`,
  tabs: homeTabs(""),
  open: `${BIN} saved list --folder <id>`,
  command: `${BIN} saved folders`,
}));

const holds = async (folder: Dict, id: string): Promise<boolean> => {
  for (let after: string | null = null; ; ) {
    const part = dict(postsIn(await partOf(after, folder)));
    if (dicts(part.edges).some((edge) => str(dict(edge.node).id) === id)) return true;
    const info = dict(part.page_info);
    if (!info.has_next_page || !info.end_cursor) return false;
    after = str(info.end_cursor);
  }
};
const stateOf = async (id: string, folder?: Dict): Promise<Record<string, string>> => {
  const [{ post }, inside] = await Promise.all([loadPost(id), folder ? holds(folder, id) : undefined]);
  return { saved: post.has_viewer_saved ? "yes" : "no", ...(folder ? { [`in "${str(folder.name)}"`]: inside ? "yes" : "no" } : {}) };
};

const INTO: FlagSpec = { name: "folder", type: "string", value: "<folder>", desc: "Also put it into this folder: its name or number" };
const add = defineChange(api, {
  spec: { path: "saved add", summary: "Save a post, into a folder too when you name one", positionals: [POST], flags: [INTO], notes: ["Only you see what you saved"], examples: [`${BIN} saved add DhOS5QrG8t5`, `${BIN} saved add DhOS5QrG8t5 --folder recipes`] },
  plan: async (parsed) => {
    const [{ id, code, post }, folder] = await Promise.all([loadPost(parsed.positionals[0]), flagString(parsed, "folder") ? findFolder(flagString(parsed, "folder")) : undefined]);
    const first = await stateOf(id, folder);
    const sets = Object.fromEntries(Object.keys(first).map((key) => [key, "yes"]));
    const filed = folder && Object.values(first)[1] === "yes";
    const save = { says: "save it", operation: "saved-add" as const, input: input("saved-add", { media_id: id, entry_point: null, module: "ig_text_feed_permalink", nav_chain: null, ranking_info_token: null }) };
    const file = folder && !filed ? [{ says: "put it into the folder", operation: "saved-file" as const, input: input("saved-file", { folder_id: str(folder.id), media_id: id }) }] : [];
    return {
      target: postName(post),
      effect: `saved${folder ? ` in ${nameOf(folder)}` : ""}`,
      // With nothing missing `noop` answers, and nothing is sent.
      steps: first.saved === "yes" && file.length ? file : [save, ...file],
      done: `saved${folder ? ` in "${str(folder.name)}"` : ""}`,
      sets,
      first,
      read: () => stateOf(id, folder),
      settle: true,
      noop: () => (Object.values(first).every((one) => one === "yes") ? `saved already${folder ? `, in "${str(folder.name)}" too` : ""}` : undefined),
      check: `${BIN} saved list${folder ? ` --folder ${str(folder.id)}` : ""}`,
      help: [`Undo: \`${BIN} saved remove ${code}\``],
    };
  },
});
const remove = defineChange(api, {
  spec: { path: "saved remove", summary: "Take a post out of your saved ones, or out of one folder only", positionals: [POST], flags: [{ ...INTO, desc: "Only out of this folder; the post stays saved" }], notes: ["Without `--folder` it leaves every folder too"], examples: [`${BIN} saved remove DhOS5QrG8t5`, `${BIN} saved remove DhOS5QrG8t5 --folder recipes`] },
  plan: async (parsed) => {
    const [{ id, code, post }, folder] = await Promise.all([loadPost(parsed.positionals[0]), flagString(parsed, "folder") ? findFolder(flagString(parsed, "folder")) : undefined]);
    const first = await stateOf(id, folder);
    const key = folder ? `in "${str(folder.name)}"` : "saved";
    return {
      target: postName(post),
      effect: folder ? `out of ${nameOf(folder)}; it stays saved` : "no longer saved",
      operation: folder ? "saved-unfile" : "saved-remove",
      input: folder ? input("saved-unfile", { folder_id: str(folder.id), media_id: id }) : input("saved-remove", { media_id: id, module: "ig_text_feed_permalink" }),
      done: folder ? `out of "${str(folder.name)}"` : "no longer saved",
      sets: { [key]: "no" },
      first,
      read: () => stateOf(id, folder),
      settle: true,
      noop: () => (first[key] === "no" ? (folder ? `it is not in "${str(folder.name)}"` : "it is not saved") : undefined),
      check: `${BIN} saved list${folder ? ` --folder ${str(folder.id)}` : ""}`,
      help: [`Undo: \`${BIN} saved add ${code}${folder ? ` --folder ${str(folder.id)}` : ""}\``],
    };
  },
});
const move = defineChange(api, {
  spec: { path: "saved move", summary: "Move a saved post from one folder to another", positionals: [POST], flags: [{ name: "from", type: "string", value: "<folder>", desc: "The folder it is in: name or number" }, { name: "to", type: "string", value: "<folder>", desc: "The folder it goes to: name or number" }], needs: ["from", "to"], examples: [`${BIN} saved move DhOS5QrG8t5 --from recipes --to "to cook"`] },
  plan: async (parsed) => {
    if (!flagString(parsed, "from") || !flagString(parsed, "to")) usage("--from and --to name the two folders");
    const [{ id, post }, from, to] = await Promise.all([loadPost(parsed.positionals[0]), findFolder(flagString(parsed, "from")), findFolder(flagString(parsed, "to"))]);
    if (from.id === to.id) usage("both are the same folder");
    const read = async (): Promise<Record<string, string>> => {
      const [a, b] = await Promise.all([holds(from, id), holds(to, id)]);
      return { [`in "${str(from.name)}"`]: a ? "yes" : "no", [`in "${str(to.name)}"`]: b ? "yes" : "no" };
    };
    const first = await read();
    const [a, b] = Object.keys(first) as [string, string];
    if (first[a] === "no") usage(`the post is not in ${nameOf(from)}`);
    return {
      target: postName(post),
      effect: `from ${nameOf(from)} to ${nameOf(to)}`,
      steps: [
        { says: "put it into the new folder", operation: "saved-file", input: input("saved-file", { folder_id: str(to.id), media_id: id }) },
        { says: "take it out of the old one", operation: "saved-unfile", input: input("saved-unfile", { folder_id: str(from.id), media_id: id }) },
      ],
      done: `moved to "${str(to.name)}"`,
      sets: { [a]: "no", [b]: "yes" },
      first,
      read,
      settle: true,
      check: `${BIN} saved list --folder ${str(to.id)}`,
    };
  },
});

const LOOKS: FlagSpec[] = [
  { name: "color", type: "string", value: "<color>", desc: `Its color: ${COLORS.join(", ")}`, choices: COLORS },
  { name: "icon", type: "string", value: "<icon>", desc: `Its sign: ${ICONS.join(", ")}`, choices: ICONS },
];
const folderState = (folder?: Dict): Record<string, string> => ({ name: folder ? str(folder.name) : "(none)", color: folder ? str(folder.color).toLowerCase() : "-", icon: folder ? str(folder.icon).toLowerCase() : "-" });
const folderById = async (id: string): Promise<Record<string, string>> => folderState((await allFolders()).find((one) => str(one.id) === id));

const createFolder = defineChange(api, {
  spec: {
    path: "saved create-folder",
    summary: "Make a folder for saved posts, with a first post in it",
    positionals: [{ name: "name", desc: "Its name", required: true, variadic: true }],
    flags: [{ name: "post", type: "string", value: "<post>", desc: "The first post in it; it is saved when it is not yet" }, ...LOOKS],
    needs: ["post"],
    notes: ["Threads makes no empty folder: it wants a first post"],
    examples: [`${BIN} saved create-folder recipes --post DhOS5QrG8t5`],
  },
  plan: async (parsed) => {
    const name = parsed.positionals.join(" ").trim();
    if (!name) usage("the name is missing");
    if (!flagString(parsed, "post")) usage("Threads makes no empty folder", ["Give --post <id>: the first post in it"]);
    const [{ id, post }, all] = await Promise.all([loadPost(flagString(parsed, "post")), allFolders()]);
    if (all.some((one) => str(one.name).toLowerCase() === name.toLowerCase())) usage(`there is a folder "${name}" already`);
    const [color, icon] = [flagString(parsed, "color") ?? "gray", flagString(parsed, "icon") ?? "none"];
    const read = async (): Promise<Record<string, string>> => folderState((await allFolders()).find((one) => str(one.name) === name));
    return {
      target: `a new folder "${name}"`,
      effect: `made, with ${postName(post)}`,
      steps: [
        ...(post.has_viewer_saved ? [] : [{ says: "save the post", operation: "saved-add" as const, input: input("saved-add", { media_id: id, entry_point: null, module: "ig_text_feed_permalink", nav_chain: null, ranking_info_token: null }) }]),
        { says: "make the folder", operation: "saved-create", input: input("saved-create", { color: color.toUpperCase(), icon: icon.toUpperCase(), media_id: id, name }) },
      ],
      done: `folder "${name}" made`,
      sets: { name, color, icon },
      first: folderState(),
      read,
      settle: true,
      check: `${BIN} saved folders`,
      help: [`Undo: \`${BIN} saved delete-folder ${word(name)}\``],
    };
  },
});
const editFolder = defineChange(api, {
  spec: { path: "saved edit-folder", summary: "Rename a folder, or change its color and sign", positionals: [FOLDER], flags: [{ name: "name", type: "string", value: "<name>", desc: "Its new name" }, ...LOOKS], notes: ["What you do not name stays as it is"], examples: [`${BIN} saved edit-folder recipes --name "to cook" --color green`] },
  plan: async (parsed) => {
    const folder = await findFolder(parsed.positionals[0]);
    const first = folderState(folder);
    const next = { name: flagString(parsed, "name")?.trim() ?? first.name ?? "", color: flagString(parsed, "color") ?? first.color ?? "gray", icon: flagString(parsed, "icon") ?? first.icon ?? "none" };
    if (!["name", "color", "icon"].some((name) => flagString(parsed, name) !== undefined)) usage("nothing to change", ["Give --name, --color or --icon"]);
    const id = str(folder.id);
    return { target: nameOf(folder), effect: `name "${next.name}", ${next.color}, sign ${next.icon}`, operation: "saved-update", input: input("saved-update", { color: next.color.toUpperCase(), folder_id: id, icon: next.icon.toUpperCase(), name: next.name }), done: `name "${next.name}", ${next.color}, sign ${next.icon}`, sets: next, first, read: () => folderById(id), settle: true, check: `${BIN} saved folders` };
  },
});
const deleteFolder = defineChange(api, {
  spec: { path: "saved delete-folder", summary: "Delete a folder; its posts stay saved", positionals: [FOLDER], examples: [`${BIN} saved delete-folder recipes`] },
  plan: async (parsed) => {
    const folder = await findFolder(parsed.positionals[0]);
    const id = str(folder.id);
    return { target: nameOf(folder), effect: "deleted; its posts stay saved", operation: "saved-delete", input: input("saved-delete", { folder_id: id }), done: `folder "${str(folder.name)}" deleted`, sets: { name: "(none)" }, first: folderState(folder), read: () => folderById(id), settle: true, check: `${BIN} saved folders` };
  },
});

const saved: Group = {
  name: "saved",
  summary: "Saved posts and their folders",
  subcommands: { list, search, folders, add, remove, move, "create-folder": createFolder, "edit-folder": editFolder, "delete-folder": deleteFolder },
  fallback: "list",
};
export default saved;
