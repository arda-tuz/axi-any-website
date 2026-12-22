import { asOf, cursorView, dict, dicts, fail, flagBool, noteRows, num, pageFlags, pagePaging, str, view, type Command, type Dict, type Group, type Output, type Parsed, type State, type Surroundings } from "axi-site-kit";
import { OPEN_POST, tabRow, X } from "../../around.ts";
import { defineChange, noWayBack } from "../../change.ts";
import { authorOf, decode, handle, userOf, when } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { limitAgain } from "../../place.ts";
import { ALL, chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { brief } from "../../post.ts";
import { site } from "../../site.ts";
import { postIn, postsIn, timeline, unwrapPost, type Entry, type Timeline } from "../../timeline.ts";
import { reading, walk } from "../../walk.ts";
import { api } from "./api.ts";

/** Notifications. No reading command marks anything as seen: X's page does that with a request of its own. */
const BIN = "x-axi";
const PAGE = 20;
type Tab = "All" | "Mentions";

const ofViewer = (answer: unknown): Dict => dict(dict(dict(dict(answer).viewer_v2).user_results).result);
const ask = (tab: Tab, cursor: string | null): Promise<unknown> => api.call("notifications-list", { body: variables("NotificationsTimeline", { timelineType: tab, count: PAGE, cursor }) });

interface Badge {
  notifications: number;
  chat: number;
  grok: number;
}
export async function badge(): Promise<Badge> {
  const counts = dict(ofViewer(await api.call("notifications-badge", { body: variables("fetchNotificationBadgeCountsQuery") })).badge_counts);
  return { notifications: num(counts.ntab_unread_count), chat: num(counts.xchat_unread_count), grok: num(counts.grok_bot_primary_unread_count) };
}

interface Notice {
  id: string;
  /** Its place in the list, which is its time in milliseconds. */
  at: number;
  /** X's own name for what happened: `users_liked_your_tweet`. */
  kind: string;
  entry: Entry;
}
/** X says which are new by a line: everything above this place. Absent when X did not send the line: then nobody knows. */
function newAbove(page: Timeline | undefined): number | undefined {
  const place = str(page?.other.find((i) => i.__typename === "TimelineMarkEntriesUnreadGreaterThanSortIndex")?.sort_index);
  return place ? Number(place) : undefined;
}
/** X's name in words: `users_liked_your_tweet` is "users liked your post". */
const worded = (kind: string): string => (kind.startsWith("generic_magic_rec") ? "recommended post" : kind === BELL_ON ? "new posts of a bell" : kind.replace(/^generic_/, "").replaceAll("_", " ").replace(/\btweet/g, "post").replace(/\bretweet/g, "repost") || "-");
const isNew = (at: number, line: number | undefined): string => (line === undefined ? "-" : at > line ? "yes" : "no");

const link = (content: Dict): string => {
  const url = dict(content.url);
  if (str(url.url).endsWith("/device_follow.json")) return "https://x.com/notifications/device_follow";
  return url.url_type === "ExternalUrl" ? str(url.url).replace(/^https:\/\/twitter\.com\//, "https://x.com/") : "-";
};

const WHOLE = Number.POSITIVE_INFINITY;
/** "New post notifications for ...": the row names the accounts only; the posts are a list of their own. */
const BELL_ON = "device_follow_tweet_notification_entry";

/** What happened, who did it, and which posts it is about. */
function noticeRow({ at, kind, entry }: Notice, line: number | undefined): Output {
  const start = { at: when(at), new: isNew(at, line), kind: worded(kind) };
  const post = postIn(entry);
  if (post) return { ...start, text: brief(post, WHOLE), by: handle(authorOf(post)), posts: str(post.rest_id), link: `https://x.com/i/status/${str(post.rest_id)}` };
  const template = dict(entry.content.template);
  const about = dicts(template.target_objects).map((target) => dict(target.id_results));
  const told = about.map((target) => unwrapPost(target.result)).filter((found) => found !== undefined);
  const quoted = told.length ? `: ${told.map((found) => brief(found, WHOLE)).join(" | ")}` : "";
  return {
    ...start,
    text: `${decode(str(dict(entry.content.rich_message).text))}${quoted}`,
    by: dicts(template.from_users).map((user) => handle(userOf(user.id_results))).join(", ") || "-",
    posts: about.map((target) => str(target.rest_id)).filter(Boolean).join(", ") || "-",
    link: link(entry.content),
  };
}

const around = (here: string): Surroundings => ({ page: `${X}/notifications${here === "Mentions" ? "/mentions" : ""}`, tabs: tabRow(here, [["All", `${BIN} notifications`], ["Mentions", `${BIN} notifications mentions`], ["New posts", `${BIN} notifications posts`]]) });
const LEFT = "Reading here marks nothing as seen: the number on the bell stays as it is";

interface Tabled {
  tab: Tab;
  command: string;
  /** The flags of this command again, for the one that goes on below. */
  again?: string;
  rows: (notices: Notice[], line: number | undefined) => Output[] | Promise<Output[]>;
}
async function read(parsed: Parsed, { tab, command, again: shape = "", rows: printed }: Tabled): Promise<Output> {
  const { limit, after } = pagePaging(parsed, 200);
  const [onlyNew, all] = [flagBool(parsed, "new"), flagBool(parsed, "all")];
  const [read, counts] = await Promise.all([
    walk({
      list: `notifications ${tab}`,
      limit,
      after,
      all,
      ask: (cursor) => ask(tab, cursor),
      items: (page) => page.entries.filter((entry) => !entry.promoted).map((entry): Notice => ({ id: entry.id, entry, at: Number(entry.sort), kind: entry.kind })),
    }),
    badge(),
  ]);
  // Nothing on the bell: nothing is new, whether X draws the line or not.
  const line = newAbove(read.first) ?? (counts.notifications === 0 ? Number.POSITIVE_INFINITY : undefined);
  if (onlyNew && line === undefined) fail(site.changedCode, "X did not say which notifications are new", [`Run \`${BIN} notifications ${command}\` for all of them; ${counts.notifications} are unread`]);
  const fresh = read.rows.filter((notice) => line !== undefined && notice.at > line);
  // The new ones stand on top: below the first seen one there are no more.
  const complete = fresh.length < read.rows.length;
  const again = `${BIN} notifications ${command}`;
  const rows = await printed(onlyNew ? fresh : read.rows, line);
  const seen = view(`notifications, tab ${tab}${onlyNew ? ", only the new ones" : ""}`, "newest first");
  const out = cursorView({
    name: "notifications",
    noun: onlyNew ? "new notification" : "notification",
    view: seen,
    rows,
    after,
    next: onlyNew && complete ? undefined : read.next,
    emptyScope: `in the tab ${tab}`,
    ...around(tab),
    open: tab === "Mentions" ? OPEN_POST : `a post \`${BIN} post <posts>\`, a person \`${BIN} people <by>\``,
    moreCommand: `${again}${shape}${limitAgain(limit, all)}${onlyNew ? " --new" : ""}`,
    extra: { unread_on_the_bell: counts.notifications, new_in_these_rows: line === undefined ? "X did not say" : fresh.length, ...reading(read, all) },
    help: [...(read.rows.some((notice) => notice.kind === BELL_ON) ? [`Run \`${BIN} notifications posts\` for the posts behind 'New post notifications'`] : []), `${LEFT}. \`${BIN} notifications seen\` clears it, when the user asks for that`],
  });
  // A row here is an event; what is opened from it is a post, which then can say where it was found.
  if (tab === "All") noteRows(seen, rows.flatMap((row) => String(row.posts).split(", ").filter((id) => id !== "-").map((id) => ({ id, text: row.text }))), undefined);
  return out;
}

const NEW = { name: "new", type: "boolean" as const, desc: "Only those X marks as new" };
const NOTES = [LEFT, "Times are UTC. One row can stand for several events ('A and 7 others followed you'), so the number on the bell can be higher than the number of new rows"];

const list: Command = {
  spec: { path: "notifications list", screen: "list", summary: "Read the notifications, newest first, with who did what and which are new", flags: [NEW, ALL, ...pageFlags("about 20 rows")], notes: NOTES, examples: [`${BIN} notifications`, `${BIN} notifications --new`, `${BIN} notifications --limit 60`] },
  run: (parsed) => read(parsed, { tab: "All", command: "list", rows: (notices, line) => notices.map((notice) => noticeRow(notice, line)) }),
};

const mentions: Command = {
  spec: { path: "notifications mentions", screen: "list", summary: "Read the posts that mention, answer or quote the account, newest first", flags: [NEW, ALL, ...shapeFlags(["new", "kind"]), ...pageFlags("about 20 rows")], notes: [...NOTES, LINK_NOTE], examples: [`${BIN} notifications mentions`, `${BIN} notifications mentions --new`] },
  run: (parsed) => {
    const { full, fields, again } = shapeOf(parsed);
    return read(parsed, {
      tab: "Mentions",
      command: "mentions",
      again,
      rows: async (notices, line) => {
        const lines = await postLines(notices.map(({ entry }) => {
          const post = postIn(entry);
          return { id: post ? str(post.rest_id) : str(dict(entry.content.tweet_results).rest_id) || "-", post };
        }), full);
        return chosen(notices.map(({ at, kind }, i): Output => ({ ...lines[i], new: isNew(at, line), kind: worded(kind) })), fields);
      },
    });
  },
};

const posts: Command = {
  spec: {
    path: "notifications posts",
    screen: "list",
    summary: "Read the new posts of the accounts whose bell is on: what 'New post notifications for ...' stands for",
    flags: [ALL, ...shapeFlags(), ...pageFlags("20 posts")],
    notes: [LEFT, "The bell is a button on a person's profile page", "Times are UTC", LINK_NOTE],
    examples: [`${BIN} notifications posts`, `${BIN} notifications posts --limit 5 --full`],
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, 200);
    const { full, fields, again } = shapeOf(parsed);
    const all = flagBool(parsed, "all");
    const read = await walk({ list: "notifications posts", limit, after, all, items: postsIn, ask: (cursor) => api.call("notifications-posts", { body: variables("tweetNotificationsQuery", { count: PAGE, cursor }) }) });
    return postsView({
      name: "posts",
      noun: "post",
      view: view("new posts of the accounts whose bell is on", "newest first"),
      rows: chosen(await postLines(read.rows, full), fields),
      after,
      next: read.next,
      emptyScope: "of accounts whose bell is on",
      ...around("New posts"),
      open: OPEN_POST,
      moreCommand: `${BIN} notifications posts${again}${limitAgain(limit, all)}`,
      extra: { ...reading(read, all), ...(await looked(parsed, read.rows)) },
      help: read.rows.length ? [] : [`Run \`${BIN} notifications\` for the other notifications`],
    });
  },
};

const count: Command = {
  spec: { path: "notifications count", screen: { none: "three numbers of the side bar, no page of its own" }, summary: "Say how many notifications and chats are unread", notes: ["One small request; it changes nothing"], examples: [`${BIN} notifications count`] },
  run: async () => {
    const counts = await badge();
    return { view: view("unread, as the numbers in the side bar show them"), as_of: asOf(), unread_notifications: counts.notifications, unread_chats: counts.chat, unread_grok: counts.grok, about_chats: `X's own number for the Chat button. \`${BIN} messages\` compares each conversation with the place up to which it was read, so it can name more`, help: counts.notifications ? [`Run \`${BIN} notifications --new\` to read the new ones; that leaves the number as it is`] : [`Run \`${BIN} notifications\` for the earlier ones`] };
  },
};

const seen = defineChange(api, {
  spec: {
    path: "notifications seen",
    summary: "Mark all notifications as seen, as opening the page does: the number on the bell goes to 0",
    notes: ["There is no undo. Read them first with `notifications --new`: afterwards X no longer says which were new"],
    examples: [`${BIN} notifications seen`],
  },
  plan: async () => {
    // X marks everything up to a place in the list: the top of what it shows now.
    const cursor = timeline(await ask("All", null)).top;
    if (!cursor) fail(site.changedCode, "X gave no top cursor with the notifications, so nothing can be marked as seen");
    return {
      target: "the notifications of the signed-in account",
      effect: "mark all of them as seen",
      undo: noWayBack("X no longer says which notifications were new"),
      operation: "notifications-seen",
      input: { body: variables("useReportNotificationsSeenMutation", { cursor, timelineType: "All" }) },
      done: "marked all notifications as seen",
      first: { unread: String((await badge()).notifications) },
      sets: { unread: "0" },
      read: async (): Promise<State> => ({ unread: String((await badge()).notifications) }),
      settle: true,
      noop: (before) => (before.unread === "0" ? "nothing is unread" : undefined),
      check: `${BIN} notifications count`,
    };
  },
});

const notifications: Group = { name: "notifications", summary: "Read the notifications and mentions, and how many are unread", subcommands: { list, mentions, posts, count, seen }, fallback: "list" };
export default notifications;
