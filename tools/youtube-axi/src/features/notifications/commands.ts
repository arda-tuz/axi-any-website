import { asOf, dict, head, str, view, type Command, type Dict, type Group } from "axi-site-kit";
import { BIN, type Row } from "../../format.ts";
import { all, first, messagesIn, said } from "../../items.ts";
import { defineList } from "../../listing.ts";
import { bar } from "../../screens.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

const rows = (answer: Dict): Row[] =>
  [...all(answer, "notificationRenderer")].map((one) => {
    const to = dict(one.navigationEndpoint);
    const watch = first(to, "watchEndpoint") ?? first(to, "reelWatchEndpoint");
    const comment = first(to, "getCommentsFromInboxCommand");
    return {
      id: str(one.notificationId) || str(watch?.videoId) || "-",
      text: said(one.shortMessage),
      when: said(one.sentTimeText) || "-",
      read: one.read === true ? "yes" : "no",
      about: str(watch?.videoId) || (comment ? [str(comment.videoId), str(comment.linkedCommentId)].filter(Boolean).join(" ") : "") || str(first(to, "browseEndpoint")?.browseId) || str(first(to, "urlEndpoint")?.url) || "-",
    };
  });
const list = defineList(
  {
    path: "notifications list",
    summary: "What the bell says: new videos, answers to your comments, and so on",
    name: "notifications",
    noun: "notification",
    per: "about 20",
    columns: ["text", "when", "read", "about"],
    notes: ["As on the page, opening this list sets the number on the bell to 0; `notifications count` leaves it alone"],
    examples: [`${BIN} notifications`],
  },
  async () => ({
    list: "notifications",
    view: view("your notifications", "newest first"),
    ask: async (cursor) => (await api.call("notifications", { body: cursor ? { ctoken: cursor } : { notificationsMenuRequestType: "NOTIFICATIONS_MENU_REQUEST_TYPE_INBOX" } })) as Dict,
    rows,
    next: (answer) => str(first(first(answer, "continuationItemRenderer"), "getNotificationMenuEndpoint")?.ctoken) || undefined,
    page: `${site.origin}/`,
    tabs: bar("Notifications"),
    open: `\`about\` is a video (\`${BIN} video view <about>\`), a video and a comment (\`${BIN} comments view <about>\`), or a channel (\`${BIN} channel view <about>\`)`,
    command: `${BIN} notifications list`,
    extra: (answer, shown) => ({ ...(shown.length ? {} : { youtube_says: messagesIn(answer).says }), bell: "its number is 0 now: YouTube counts this as a look" }),
  }),
);
export const count = async (): Promise<number> => Number(first((await api.call("unseen")) as Dict, "updateNotificationsUnseenCountAction")?.unseenCount ?? 0);
const number: Command = {
  spec: { path: "notifications count", screen: "item", summary: "The number on the bell, without opening it", examples: [`${BIN} notifications count`] },
  run: async () => ({ ...head(view("the number on the bell"), { page: `${site.origin}/`, tabs: bar("") }), unseen: await count(), as_of: asOf(), actions: [{ action: "read them (this sets the number to 0)", command: `${BIN} notifications list` }] }),
};
const notifications: Group = { name: "notifications", summary: "The bell: its number, and what it says", subcommands: { list, count: number }, fallback: "list" };
export default notifications;
