import { dict, dicts, head, moves, num, str, strings, view, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { BIN, handleOf, HOME, short, when, type Row } from "../../format.ts";
import { defineList, tabRow } from "../../listing.ts";
import { bodyText } from "../../rich.ts";
import { api } from "./api.ts";

/** The page Activity (`/activity`): who answered, liked, restacked, followed. */
const SAYS: Record<string, string> = { note_like: "liked your note", comment_like: "liked your comment", post_like: "liked your post", note_reply: "answered your note", comment_reply: "answered your comment", post_reply: "commented on your post", comment_mention: "mentioned you", restack: "restacked", restack_quote: "restacked with words", naked_restack_reaction: "liked your restack", follow: "follows you", free_subscription: "subscribed for free", paid_subscription: "subscribed and pays" };

/** An item names what it is about by number only; the things themselves stand in lists beside it. */
function row(item: Dict, page: Dict, full: boolean): Row {
  const by = strings(item.recent_sender_display_names).length ? strings(item.recent_sender_display_names) : (Array.isArray(item.recent_sender_ids) ? item.recent_sender_ids : []).map((id) => dicts(page.users).find((user) => user.id === id)).map((user) => (user ? handleOf(user) || str(user.name) : "")).filter(Boolean);
  const people = (Array.isArray(item.recent_sender_ids) ? item.recent_sender_ids : []).map((id) => dicts(page.users).find((user) => user.id === id)).map((user) => (user ? handleOf(user) : "")).filter(Boolean);
  const more = num(item.sender_count) - by.length;
  const comment = [...dicts(page.comments), ...dicts(page.feedItemComments).map((one) => dict(one.comment ?? one))].find((one) => one.id === item.comment_id);
  const target = [...dicts(page.comments), ...dicts(page.feedItemComments).map((one) => dict(one.comment ?? one))].find((one) => one.id === item.target_comment_id);
  const post = dicts(page.posts).find((one) => one.id === item.target_post_id);
  const about = [target ? `c-${str(target.id)} "${short(bodyText(target), full, 80)}"` : item.target_comment_id ? `c-${str(item.target_comment_id)}` : "", post ? `p-${str(post.id)} "${short(post.title, full, 80)}"` : item.target_post_id ? `p-${str(item.target_post_id)}` : ""].filter(Boolean).join(", ");
  return { id: str(item.item_key ?? item.id), at: when(item.updated_at ?? item.created_at), who: `${(people.length ? people : by).join(", ") || "-"}${more > 0 ? ` and ${more} more` : ""}`, what: SAYS[str(item.type)] ?? str(item.type).replace(/_/g, " "), said: comment ? `c-${str(comment.id)} "${short(bodyText(comment), full)}"` : item.comment_id ? `c-${str(item.comment_id)}` : "-", about: about || "-" };
}

const list = defineList(
  { path: "activity list", summary: "What happened around you: answers, likes, restacks, followers", name: "events", noun: "event", per: "about 20 events", columns: ["at", "who", "what", "said", "about"], notes: ["Reading marks nothing as seen: `activity seen` does"], examples: [`${BIN} activity`] },
  async (_parsed, full) => ({
    list: "activity",
    view: view("what happened around you", "newest first"),
    ask: (cursor) => api.call("activity", { query: { limit: "20", ...(cursor ? { cursor } : {}) } }),
    rows: (page) => dicts(page.activityItems).map((item) => row(item, page, full)),
    next: (page) => (page.more ? str(page.nextCursor) || str(dicts(page.activityItems).at(-1)?.updated_at) : undefined),
    page: `${HOME}/activity`,
    tabs: tabRow("Activity", [["Activity", "activity"], ["Messages", "messages"], ["Unread numbers", "activity unread"]]),
    open: `\`${BIN} note view <c-id>\`, \`${BIN} post view <p-id>\`, \`${BIN} people view <@handle>\``,
    command: `${BIN} activity list`,
  }),
);

export async function unreadNumbers(): Promise<{ activity: number; messages: Dict; since: string }> {
  const [activity, messages] = await Promise.all([api.call("activity-unread").then(dict), api.call("messages-unread").then(dict)]);
  return { activity: num(activity.count), messages, since: when(activity.lastViewedAt) };
}
const unread: Command = {
  spec: { path: "activity unread", screen: "item", kind: "read", summary: "How much is new: activity, messages, chats, requests", examples: [`${BIN} activity unread`] },
  run: async () => {
    const { activity, messages, since } = await unreadNumbers();
    return {
      ...head(view("what is new"), { page: `${HOME}/activity` }),
      unread: { activity, activity_last_seen: since, messages: num(messages.unreadCount), chats: num(messages.pubChatUnreadCount), requests: num(messages.pendingInviteCount) },
      ...moves([{ action: "see the activity", command: `${BIN} activity` }, { action: "see the unread messages", command: `${BIN} messages list --tab unread` }, { action: "mark the activity as seen", command: `${BIN} activity seen` }]),
    } as Output;
  },
};
const seen = defineChange(api, {
  spec: { path: "activity seen", summary: "Mark all activity as seen, as opening the page does", examples: [`${BIN} activity seen`] },
  plan: async () => {
    const state = async (): Promise<Record<string, string>> => ({ new_events: str(dict(await api.call("activity-unread")).count) });
    return { target: "your page Activity", effect: "mark everything as seen", operation: "activity-seen", input: { body: { after: new Date().toISOString() } }, done: "marked everything as seen", sets: { new_events: "0" }, first: await state(), read: state, after: (answer) => ({ new_events: str(dict(answer).count) }), noop: (before) => (before.new_events === "0" ? "nothing is new" : undefined), check: `${BIN} activity unread` };
  },
});

const activity: Group = { name: "activity", summary: "Answers, likes, restacks and followers, and how much is new", subcommands: { list, unread, seen }, fallback: "list" };
export default activity;
