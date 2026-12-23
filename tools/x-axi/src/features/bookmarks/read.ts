import { count, cursorView, dict, empty, flagBool, flagString, guessing, head, mapLimit, pageFlags, pagePaging, plural, usage, view, type Command, type Output, type Surroundings } from "axi-site-kit";
import { OPEN_POST, tabRow, X } from "../../around.ts";
import { when } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { postId } from "../../names.ts";
import { noPost } from "../../one-post.ts";
import { limitAgain } from "../../place.ts";
import { ALL, chosen as columnsOf, LINK_NOTE, postLine, shapeFlags, shapeOf } from "../../post-list.ts";
import { site } from "../../site.ts";
import { postsIn, savedAt, type Place } from "../../timeline.ts";
import { OPEN, reading, walk } from "../../walk.ts";
import { whole as wholeRows } from "../../whole.ts";
import { api } from "./api.ts";
import { createdAt, LIST, lookUp, names, pickFolder, readFolders, type Folder } from "./folders.ts";

/** Reading the bookmarks: all of them or one folder, from either end, and the search. */
const BIN = "x-axi";
const DEFAULT = 20;
/** X gives up to 100 bookmarks per request, but only 20 of a folder or of a search, whatever is asked. */
const BIG = 100;
const SMALL = 20;
/** One request per row, and X allows 50 of them in 15 minutes. */
const FOLDERS_MAX = 40;
/** The address of the page, and what stands beside a list of bookmarks. The page has no address for a folder: it is chosen there. */
const around = (here: string): Surroundings => ({ page: `${X}/i/history`, tabs: tabRow(here, [["All bookmarks", `${BIN} bookmarks`], ["Folders", LIST], ["Likes", `${BIN} react likes`]]) });
const SAVED_ORDER = "newest bookmark first (the order of saving, not of the posts' own dates)";
const FILED_ORDER = "the post put into the folder last first (not the order of the posts' own dates)";

/** A bookmark whose post X no longer shows keeps its place, with its id; it is bookmarked all the same. */
const output = (row: Place, withSaved: boolean, full: boolean): Output => {
  const { id, ...rest } = postLine(row, full) as Record<string, unknown>;
  return { id, ...(withSaved ? { saved: when(savedAt(row.entry)) } : {}), ...rest, ...(row.post ? {} : { you: "bookmarked" }) } as Output;
};

export const list: Command = {
  spec: {
    path: "bookmarks list",
    screen: "list",
    summary: "Read the bookmarks, all of them or one folder: the newest N, the oldest N, or every one",
    flags: [
      { name: "folder", type: "string", value: "<name>", desc: "Only this folder, by its name or id (emoji, case and accents do not matter)" },
      { name: "oldest", type: "boolean", desc: "The oldest --limit bookmarks (20 without it), the oldest first. X gives the newest first only, so this reads the whole list" },
      ALL,
      { name: "with-folders", type: "boolean", desc: `Add a column with the folders each bookmark is in: one request per row, so at most ${FOLDERS_MAX} rows` },
      ...shapeFlags(["saved", "folders"]),
      ...pageFlags("20 bookmarks"),
    ],
    notes: [
      "`saved` is when the bookmark was made, `at` is when the post was written. X tells the first one for the whole list only, not inside a folder or a search",
      "Times are UTC. X gives no total: --all and --oldest count the list by reading it to the end (100 bookmarks per request; 20 in a folder, and at most 50 such requests in 15 minutes)",
      LINK_NOTE,
      "--all prints much: name the columns with --fields, or send the output to a file",
    ],
    examples: [`${BIN} bookmarks --limit 10`, `${BIN} bookmarks --folder "To Read" --oldest --limit 5`, `${BIN} bookmarks --all --fields saved,by,text`],
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, 1000);
    const [oldest, all, withFolders] = [flagBool(parsed, "oldest"), flagBool(parsed, "all"), flagBool(parsed, "with-folders")];
    if (oldest && (all || after)) usage(`--oldest counts from the end of the list: it does not go with ${all ? "--all" : "--after"}`);
    if (withFolders && (all || (limit ?? DEFAULT) > FOLDERS_MAX)) usage(`--with-folders asks X once per row: at most ${FOLDERS_MAX} rows at a time`, [`Read a folder instead to see everything in it: \`${BIN} bookmarks --folder "<name>" --all\``]);
    const named = flagString(parsed, "folder");
    const readFolder = (id: string, cursor: string | null): Promise<unknown> => api.call("bookmarks-folder", { body: variables("bookmarkCollectionQuery", { bookmarkCollectionId: id, count: SMALL, cursor }) });
    const find = async (): Promise<Folder> => pickFolder(await readFolders(), named as string);
    // The top of the folder is asked for together with the names of the folders, under the id it had last time.
    const guessed = named === undefined || after ? undefined : await guessing(site, `folder ${named}`, find, (one) => readFolder(one.id, null).then((top) => ({ top }), () => undefined));
    const folder = named === undefined ? undefined : (guessed?.key ?? (await find()));
    let top = guessed?.answer?.top;
    const { full, fields: given, again: shape } = shapeOf(parsed);
    const read = await walk({
      list: `bookmarks ${folder?.id ?? "all"}`,
      limit,
      after,
      all: all || oldest,
      toTheEnd: oldest,
      items: postsIn,
      ask: async (cursor, missing) => {
        const first = cursor === null ? top : undefined;
        top = undefined;
        if (first !== undefined) return first;
        return folder
          ? readFolder(folder.id, cursor)
          : api.call("bookmarks-list", { body: variables("BookmarkTimeline", { count: Math.min(BIG, missing ?? DEFAULT), cursor }) });
      },
    });
    const picked = oldest ? read.rows.slice(-(limit ?? DEFAULT)).reverse() : read.rows;
    const chosen = full ? await wholeRows(picked) : picked;
    const holders = withFolders ? await mapLimit(chosen, 4, async (row) => names((await readFolders(row.id)).filter((f) => f.holds))) : [];
    const fields = withFolders && given.length && !given.includes("folders") ? ["folders", ...given] : given;
    if (fields.includes("folders") && !withFolders) usage("the column folders is there with --with-folders only");
    if (fields.includes("saved") && folder) usage("X does not say when a post was put into a folder: the column saved is there without --folder only");
    const rows = chosen.map((row, i): Output => {
      const { id, saved, ...rest } = output(row, !folder, full) as Record<string, unknown>;
      return { id, ...(folder ? {} : { saved }), ...(withFolders ? { folders: holders[i] } : {}), ...rest } as Output;
    });
    const place = folder ? `folder ${folder.name}` : "all bookmarks";
    const again = `${BIN} bookmarks${folder ? ` --folder ${JSON.stringify(folder.name)}` : ""}`;
    const whole = read.next === undefined && !read.open && !after;
    const out = cursorView({
      name: "bookmarks",
      noun: "bookmark",
      view: view(`bookmarks, ${place}`, oldest ? `the oldest, the one ${folder ? "put into the folder" : "saved"} first on top (not the order of the posts' own dates)` : folder ? FILED_ORDER : SAVED_ORDER),
      rows: columnsOf(rows, fields),
      ...(whole ? { total: read.rows.length } : {}),
      after,
      next: read.next,
      ...(folder ? { emptyScope: `in the folder ${folder.name}` } : {}),
      ...around(folder ? "" : "All bookmarks"),
      open: OPEN_POST,
      moreCommand: `${again}${limitAgain(limit, all)}${withFolders ? " --with-folders" : ""}${shape}`,
      extra: { ...reading(read, oldest || all), ...(await looked(parsed, picked)) },
      help: folder && !rows.length
        ? [`Run \`${BIN} bookmarks add <post> --folder ${JSON.stringify(folder.name)}\` to put a post into it`]
        : folder
        ? [`Run \`${BIN} bookmarks move <id> --from ${JSON.stringify(folder.name)} --to "<folder>"\` to move one, \`${BIN} bookmarks remove <id> --folder ${JSON.stringify(folder.name)}\` to take it out of this folder only`]
        : [withFolders ? `Run \`${BIN} bookmarks add <id> --folder "<name>"\` to put one into a folder` : `Run \`${BIN} bookmarks --with-folders\` to see the folders of each, \`${BIN} bookmarks --folder "<name>"\` for one folder`],
    });
    // `showing` speaks of a list read from its top; the oldest are its other end.
    if (oldest && rows.length) out.showing = `the last ${plural(rows.length, "row")} of the list, in reverse: ${read.open ? OPEN : "the end was reached"}${read.rows.length > rows.length ? `, ${read.rows.length - rows.length} newer above` : read.open ? "" : ", this is the whole list"}`;
    return out;
  },
};

export const search: Command = {
  spec: {
    path: "bookmarks search",
    screen: "list",
    summary: "Search all bookmarks for words, as the search box of the Bookmarks page does",
    positionals: [{ name: "words", desc: "What to look for; quote several words", required: true }],
    flags: [ALL, ...shapeFlags(), ...pageFlags("20 bookmarks")],
    notes: [LINK_NOTE, "X searches all bookmarks at once: it cannot search inside one folder", "The order is the posts' own date, newest first, not the order of saving; X does not say here when a bookmark was made"],
    examples: [`${BIN} bookmarks search "design system"`, `${BIN} bookmarks search agent --limit 40`],
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, 200);
    const words = (parsed.positionals[0] ?? "").trim();
    if (!words) usage("say what to look for");
    const { full, fields, again } = shapeOf(parsed);
    const all = flagBool(parsed, "all");
    const read = await walk({ list: `bookmarks search ${words}`, limit, after, all, items: postsIn, ask: (cursor) => api.call("bookmarks-search", { body: variables("bookmarkSearchQuery", { rawQuery: words, count: SMALL, cursor }) }) });
    return cursorView({
      name: "bookmarks",
      noun: "bookmark",
      view: view(`bookmarks that match '${words}'`, "newest post first (the posts' own dates, not the order of saving)"),
      rows: columnsOf((full ? await wholeRows(read.rows) : read.rows).map((row) => output(row, false, full)), fields),
      after,
      next: read.next,
      emptyScope: `match '${words}'`,
      ...around(""),
      open: OPEN_POST,
      moreCommand: `${BIN} bookmarks search ${JSON.stringify(words)}${again}${limitAgain(limit, all)}`,
      extra: { ...reading(read, all), ...(await looked(parsed, read.rows)) },
      help: read.rows.length ? [`Run \`${LIST} --post <id>\` to see which folders one of them is in`] : [`Run \`${BIN} bookmarks --all --fields by,text\` to look through all of them yourself`],
    });
  },
};

export const folders: Command = {
  spec: {
    path: "bookmarks folders",
    screen: "list",
    summary: "List the bookmark folders; with --post, say which of them hold that post",
    flags: [{ name: "post", type: "string", value: "<id or link>", desc: "Also say for each folder whether this post is in it, and whether the post is bookmarked" }],
    notes: ["X says a folder's name and id only. `created` is read out of the id. How many posts a folder holds is known only after reading it"],
    examples: [LIST, `${LIST} --post 1000000000000000001`],
  },
  run: async (parsed) => {
    const given = flagString(parsed, "post");
    const id = given === undefined ? undefined : postId(given);
    const [found, shown] = await Promise.all([readFolders(id), id ? lookUp(id) : undefined]);
    const post = shown?.post;
    if (id && !post && !found.some((folder) => folder.holds)) noPost(id, shown?.why);
    const holding = found.filter((folder) => folder.holds);
    return {
      ...head(view(id ? `bookmark folders, and which hold post ${id}` : "bookmark folders", "in the order of the page"), around("Folders")),
      ...(id ? { bookmarked: post ? (dict(post.perspective).bookmarked === true ? "yes" : "no") : "unknown: X does not show this post any more", in_folders: names(holding) } : {}),
      ...(found.length ? { count: count(found.length, found.length, "folder") } : {}),
      ...(found.length ? { open: `\`${BIN} bookmarks --folder "<name>"\`` } : {}),
      folders: found.length ? found.map((folder) => ({ name: folder.name, id: folder.id, created: createdAt(folder.id), ...(id ? { holds_post: folder.holds ? "yes" : "no" } : {}) })) : empty("folder"),
      help: id
        ? [`Run \`${BIN} bookmarks add ${id} --folder "<name>"\` to put it into a folder${holding.length ? `, \`${BIN} bookmarks move ${id} --to "<name>"\` to move it` : ""}`]
        : [`Run \`${BIN} bookmarks create-folder "<name>"\` for a new one`],
    };
  },
};
