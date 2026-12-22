import { cursorView, flagBool, pageFlags, pagePaging, view, type Command, type Surroundings } from "axi-site-kit";
import { OPEN_PERSON, OPEN_POST, tabRow, X } from "../../around.ts";
import { shell } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { notShown, peopleIn, personLines } from "../../people-list.ts";
import { handleOf, myself, PERSON, readUser } from "../../person.ts";
import { limitAgain } from "../../place.ts";
import { ALL, chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { postsIn } from "../../timeline.ts";
import { reading, walk } from "../../walk.ts";
import { api } from "./api.ts";
import { described, LIST, listId, listRow, listsIn, listUrl, findList, mine, noList } from "./one.ts";

/** Reading: which lists there are, what is in one, who is in it. */
const BIN = "x-axi";
const MAX = 1000;
const PEOPLE = "50 requests in 15 minutes";

interface Rows {
  list: string;
  title: string;
  order: string;
  ask: (cursor: string | null) => Promise<unknown>;
  scope: string;
  command: string;
  page: string;
  help: string[];
  /** Asked when nothing was found: it fails when the person does not exist. */
  check?: () => Promise<unknown>;
}
/** A list of lists. */
async function printLists(parsed: Parameters<Command["run"]>[0], { list, title, order, ask, scope, command, page, help, check }: Rows) {
  const { limit, after } = pagePaging(parsed, MAX);
  const all = flagBool(parsed, "all");
  const read = await walk({ list, limit, after, all, items: listsIn, ask });
  if (!read.rows.length && after === undefined) await check?.();
  const me = (await myself()).name;
  return cursorView({ page, open: `${BIN} lists read <id>`, name: "lists", noun: "list", view: view(title, order), rows: read.rows.map((row) => listRow(row, me)), after, next: read.next, emptyScope: scope, moreCommand: `${command}${limitAgain(limit, all)}`, extra: reading(read, all), help });
}
/** What stands around one list. */
const around = (id: string, here: string): Surroundings => ({ page: `${listUrl(id)}${here === "Posts" ? "" : `/${here.toLowerCase()}`}`, tabs: tabRow(here, [["Posts", `${BIN} lists read ${id}`], ["Members", `${BIN} lists members ${id}`], ["Followers", `${BIN} lists followers ${id}`]]) });
const ROUNDED = "`members` and `followers` are X's own rounded numbers here; `lists read` has the exact ones";

export const own: Command = {
  spec: { path: "lists mine", screen: "list", summary: "List the lists you made or follow, with the ones pinned to Home", flags: [ALL, ...pageFlags("40 lists")], notes: [ROUNDED, "X's suggestions on the same page are left out: see `lists find` without words"], examples: [`${BIN} lists`] },
  run: (parsed) => printLists(parsed, { list: "lists", title: "lists you made or follow", order: "in the order of the page", ask: mine, scope: "of your own, and none followed", command: `${BIN} lists`, page: `${X}/i/lists`, help: [`Run \`${BIN} lists create "<name>"\` to make one`] }),
};

export const find: Command = {
  spec: { path: "lists find", screen: "list", summary: "Find lists of other people by words; without words, the ones X suggests to you", positionals: [{ name: "words", desc: "Words of a list's name", variadic: true }], flags: [ALL, ...pageFlags("20 lists")], notes: [ROUNDED, "X finds public lists only"], examples: [`${BIN} lists find space`, `${BIN} lists find`] },
  run: (parsed) => {
    const query = parsed.positionals.join(" ").trim();
    return query
      ? printLists(parsed, { list: `lists-search ${query}`, title: `lists found for '${query}'`, order: "in X's own order", ask: (cursor) => api.call("lists-search", { body: variables("listsSearchQuery", { query, count: 20, cursor }) }), scope: `for '${query}'`, command: `${BIN} lists find ${shell(query)}`, page: `${X}/search?q=${encodeURIComponent(query)}&f=list`, help: [] })
      : printLists(parsed, { list: "lists-suggested", title: "lists X suggests to you", order: "in X's own order", ask: (cursor) => api.call("lists-suggested", { body: variables("ListsDiscovery", { count: 20, cursor }) }), scope: "suggested", command: `${BIN} lists find`, page: `${X}/i/lists`, help: [] });
  },
};

export const of: Command = {
  spec: { path: "lists of", screen: "list", summary: "List the public lists a person made or follows, or with --with those the person stands in", positionals: [PERSON], flags: [{ name: "with", type: "boolean", desc: "The lists that somebody put this person into" }, ALL, ...pageFlags("20 lists")], notes: [ROUNDED], examples: [`${BIN} lists of @sample_agency`, `${BIN} lists of @sample_agency --with --limit 40`] },
  run: async (parsed) => {
    const name = await handleOf(parsed.positionals[0] ?? "");
    const standing = flagBool(parsed, "with");
    return printLists(parsed, {
      list: `${standing ? "lists-with" : "lists-of"} ${name.toLowerCase()}`,
      title: standing ? `lists that @${name} stands in` : `lists that @${name} made or follows`,
      order: "in the order of the page",
      ask: (cursor) => (standing ? api.call("lists-with", { body: variables("listsMembershipsQuery", { screenName: name, count: 20, cursor }) }) : api.call("lists-of", { body: variables("userListsQuery", { screenName: name, count: 20, cursor }) })),
      scope: standing ? `with @${name} in it` : `by @${name}`,
      command: `${BIN} lists of @${name}${standing ? " --with" : ""}`,
      page: `${X}/${name}/lists${standing ? "/memberships" : ""}`,
      help: [],
      check: () => readUser(name),
    });
  },
};

export const read: Command = {
  spec: { path: "lists read", screen: "list", summary: "Read a list: what it is, and the posts of its members", positionals: [LIST], flags: [...shapeFlags(), ...pageFlags("up to 80 posts")], notes: ["Reading a list tells nobody", "The posts go far back: name a --limit", LINK_NOTE], examples: [`${BIN} lists read 1000000000000000001 --limit 20`, `${BIN} lists read https://x.com/i/lists/1000000000000000001`, `${BIN} lists read "Space people" --limit 40`] },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, MAX);
    const { full, fields, again } = shapeOf(parsed);
    const id = await listId(parsed.positionals[0] ?? "");
    const [list, posts] = await Promise.all([findList(id), walk({ list: `list ${id}`, limit, after, items: postsIn, ask: (cursor) => api.call("lists-posts", { body: variables("ListTimeline", { listId: id, count: 20, cursor }) }) })]);
    if (!list) return noList(id);
    return postsView({
      name: "posts",
      noun: "post",
      view: view(`posts of the list ${list.name}`, "newest first, a reply below the post it answers"),
      rows: chosen(await postLines(posts.rows, full), fields),
      after,
      next: posts.next,
      ...around(id, "Posts"),
      open: OPEN_POST,
      emptyScope: list.members ? "of its members" : "in it: the list has no members",
      moreCommand: `${BIN} lists read ${id}${again}${limitAgain(limit)}`,
      extra: { list: described(list), ...reading(posts), ...(await looked(parsed, posts.rows)) },
      help: [list.own ? `Run \`${BIN} lists add ${id} <@name>\` to put somebody into it, \`${BIN} lists edit ${id}\` to change it` : list.following ? `Run \`${BIN} lists unfollow ${id}\` to stop following it` : `Run \`${BIN} lists follow ${id}\` to follow it`],
    });
  },
};

const PLACES = { members: { operation: "lists-members", query: "listMembersQuery", what: "accounts in" }, followers: { operation: "lists-followers", query: "listSubscribersQuery", what: "accounts that follow" } } as const;
const people = (path: keyof typeof PLACES, summary: string): Command => ({
  spec: { path: `lists ${path}`, screen: "list", summary, positionals: [LIST], flags: [ALL, ...pageFlags("20 people")], notes: [`${PEOPLE}; this list of X has no numbers of followers`], examples: [`${BIN} lists ${path} 1000000000000000001`, `${BIN} lists ${path} "Space people" --all`] },
  run: async (parsed) => {
    const { operation, query, what } = PLACES[path];
    const { limit, after } = pagePaging(parsed, MAX);
    const all = flagBool(parsed, "all");
    const id = await listId(parsed.positionals[0] ?? "");
    const [list, found] = await Promise.all([findList(id), walk({ list: `${operation} ${id}`, limit, after, all, items: peopleIn, ask: (cursor) => api.call(operation, { body: variables(query, { listId: id, count: 20, cursor }) }) })]);
    if (!list) return noList(id);
    const rows = path === "members" && list.own ? [`Run \`${BIN} lists add ${id} <@name>\` or \`${BIN} lists take-out ${id} <@name>\` to change it`] : [];
    return cursorView({ ...around(id, path === "members" ? "Members" : "Followers"), open: OPEN_PERSON, name: "accounts", noun: "account", view: view(`${what} the list ${list.name}`, "in the order of the page"), rows: personLines(found.rows), after, next: found.next, emptyScope: path === "members" ? "are in it" : "follow it", moreCommand: `${BIN} lists ${path} ${id}${limitAgain(limit, all)}`, extra: { x_counts: list[path], ...notShown(found.rows), ...reading(found, all) }, help: rows });
  },
});
export const members = people("members", "List who is in a list");
export const followers = people("followers", "List who follows a list");
