import { dict, dicts, flagString, num, str, strings, usage, view, type Dict, type Group } from "axi-site-kit";
import { defineSwitch } from "../../change.ts";
import { access, BIN, bylines, feedRow, HOME, OPEN_ITEM, pubKey, short, when, type Row } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { loadPost, POST, postName } from "../../refs.ts";
import { api } from "./api.ts";

/** The inbox (`/inbox`), the page Saved and the history. */
const TABS = {
  inbox: { name: "Inbox", what: "posts of your publications that arrived", page: `${HOME}/inbox` },
  media: { name: "Listen and watch", what: "posts of your publications with sound or video", page: `${HOME}/inbox/podcasts` },
  paid: { name: "Paid", what: "posts of publications you pay for", page: `${HOME}/inbox` },
  archived: { name: "Archived", what: "posts you put out of the inbox", page: `${HOME}/inbox` },
  seen: { name: "History", what: "posts you opened", page: `${HOME}/history` },
} as const;
type Tab = keyof typeof TABS;
/** The two orders of the tab Inbox, as the page names them. The page opens with Priority. */
const SORTS = { priority: "the ones Substack takes for important first, not by time", recent: "newest first" } as const;
const row = (tabs: string): string => tabRow(tabs, [["Inbox", "inbox"], ["Listen and watch", "inbox list --tab media"], ["Paid", "inbox list --tab paid"], ["Archived", "inbox list --tab archived"], ["History", "inbox list --tab seen"], ["Saved", "inbox saved"]]);

function inboxRow(item: Dict, answer: Dict, full: boolean): Row {
  const post = dicts(answer.posts).find((one) => one.id === item.post_id) ?? {};
  const publication = dicts(answer.publications).find((one) => one.id === (post.publication_id ?? item.publication_id)) ?? {};
  const progress = Math.max(num(item.max_read_progress), num(item.max_audio_progress), num(item.max_video_progress));
  const state = [item.seen_at ? "" : "new", item.is_saved || item.saved_at ? "saved" : "", item.archived_at ? "archived" : "", progress > 0 ? `${Math.round(progress * 100)}% read` : ""].filter(Boolean);
  return {
    id: item.post_id ? `p-${str(item.post_id)}` : str(item.content_key),
    in: pubKey(publication) === "-" ? str(item.publisher_name, "-") : pubKey(publication),
    by: bylines(post) === "-" ? strings(item.authors).join(", ") || "-" : bylines(post),
    at: when(item.content_date ?? item.inbox_date),
    title: short(item.title ?? post.title, full),
    subtitle: short(item.subtitle ?? post.subtitle, full, 140),
    kind: str(item.postType ?? post.type, "-"),
    for: access(item.audience ? item : post),
    words: num(dict(item.duration_metadata).word_count) || (num(post.wordcount) || "-"),
    you: state.join(", ") || "seen",
  };
}

const list = defineList(
  {
    path: "inbox list",
    summary: "The inbox: posts of the publications you read, by priority or by time; also the history, the archived and the paid ones",
    name: "posts",
    noun: "post",
    per: "20 posts",
    columns: ["in", "by", "at", "title", "kind", "for", "words", "you"],
    more: ["subtitle"],
    flags: [{ name: "tab", type: "string", value: "<name>", desc: `${Object.keys(TABS).join(", ")} (default inbox)`, choices: Object.keys(TABS) }, { name: "sort", type: "string", value: "<order>", desc: "Order of the inbox: priority (default, as the page opens it) or recent: newest first", choices: Object.keys(SORTS) }],
    notes: ["`--sort recent` can be empty while `priority` is not: the page then says 'You're all caught up'.", "`you` says `new` for a post you have not opened; reading here leaves that mark as it is"],
    examples: [`${BIN} inbox`, `${BIN} inbox list --sort recent`, `${BIN} inbox list --tab seen --limit 5`, `${BIN} inbox list --fields in,title,you`],
  },
  async (parsed, full) => {
    const tab = (flagString(parsed, "tab") ?? "inbox") as Tab;
    const about = TABS[tab] ?? usage(`the inbox has no tab '${tab}'`, [`Tabs: ${Object.keys(TABS).join(", ")}`]);
    const sort = flagString(parsed, "sort") as keyof typeof SORTS | undefined;
    if (sort && tab !== "inbox") usage("--sort is for the inbox itself, not for its other tabs", [`Run \`${BIN} inbox list --sort ${sort}\``]);
    const top = (tab === "inbox" && sort !== "recent") || tab === "media";
    const order = tab === "seen" ? "the last opened first" : tab === "archived" || tab === "paid" ? "as Substack orders them" : SORTS[top ? "priority" : "recent"];
    return {
      list: `inbox ${tab}${top || tab !== "inbox" ? "" : " recent"}`,
      view: view(about.what, order),
      ask: (cursor, missing) => api.call(top ? "inbox-top" : "inbox-posts", { query: { inboxType: tab, ...(top ? { surface: tab === "media" ? "inbox_media" : "inbox_all" } : {}), limit: String(Math.min(missing ?? 20, 20)), ...(cursor ? { cursor } : {}) } }),
      rows: (answer) => dicts(answer.inboxItems).map((item) => inboxRow(item, answer, full)),
      next: (answer) => (answer.more ? str(answer.cursor) : undefined),
      page: about.page,
      tabs: row(about.name),
      open: `${BIN} post view <id>`,
      command: `${BIN} inbox list${repeat(parsed, ["tab", "sort"])}`,
      ...(tab === "inbox" ? { extra: () => ({ other_order: `\`${BIN} inbox list --sort ${top ? "recent" : "priority"}\`` }) } : {}),
    };
  },
);

const FILTERS = ["all", "posts", "notes", "links", "lists"];
const saved = defineList(
  {
    path: "inbox saved",
    summary: "Everything you saved: posts, notes, links and lists, the last saved first",
    name: "items",
    noun: "saved item",
    per: "about 12 items",
    columns: ["by", "at", "text", "has", "likes", "replies", "restacks", "you"],
    flags: [{ name: "only", type: "string", value: "<kind>", desc: `${FILTERS.join(", ")} (default all)`, choices: FILTERS }],
    examples: [`${BIN} inbox saved`, `${BIN} inbox saved --only notes`],
  },
  async (parsed, full) => {
    const only = flagString(parsed, "only") ?? "all";
    return {
      list: `saved ${only}`,
      view: view(only === "all" ? "what you saved" : `${only} you saved`, "the last saved first"),
      ask: (cursor) => api.call("inbox-saved", { query: { filter: only, ...(cursor ? { cursor } : {}) } }),
      rows: (answer) => dicts(answer.items).map((item) => feedRow(item, full) ?? { id: str(item.entity_key), by: "-", at: "-", text: short(dict(item.link).url ?? dict(item.list).name ?? item.url, full), has: str(item.type), likes: "-", replies: "-", restacks: "-", you: "saved" }),
      next: (answer) => str(answer.nextCursor),
      page: `${HOME}/saved`,
      tabs: row("Saved"),
      open: OPEN_ITEM,
      command: `${BIN} inbox saved${repeat(parsed, ["only"])}`,
      help: [`Run \`${BIN} post unsave <id>\` (p-...) or \`${BIN} note unsave <id>\` (c-...) to take one out`],
    };
  },
);

/** The page keeps this state per post; the list of the archived ones shows it. */
const archivedNow = async (id: string): Promise<boolean> => {
  for (let cursor = ""; ; ) {
    const answer = dict(await api.call("inbox-posts", { query: { inboxType: "archived", limit: "20", ...(cursor ? { cursor } : {}) } }));
    if (dicts(answer.inboxItems).some((item) => str(item.post_id) === id)) return true;
    cursor = answer.more ? str(answer.cursor) : "";
    if (!cursor) return false;
  }
};
const [archive, unarchive] = defineSwitch(api, {
  on: "inbox archive",
  off: "inbox unarchive",
  state: "archived",
  summaries: ["Put a post out of the inbox", "Put an archived post back into the inbox"],
  positional: POST,
  example: "p-218875501",
  operations: ["inbox-archive", "inbox-unarchive"],
  read: async (given) => {
    const { id, post, publication } = await loadPost(given);
    return { target: postName(post, publication), now: await archivedNow(id), ref: `p-${id}`, check: `${BIN} inbox list --tab archived`, input: { body: { contentKey: `post:${id}` } }, again: () => archivedNow(id) };
  },
});

const inbox: Group = { name: "inbox", summary: "Posts that arrived from your publications: new, seen, saved, archived", subcommands: { list, saved, archive, unarchive }, fallback: "list" };
export default inbox;
