import { asOf, dict, flagString, head, moves, num, place, str, view, type Command, type FlagSpec, type Group } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, idOf, nextOf, nodes, short, when } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { site } from "../../site.ts";
import { api, ask, input } from "./api.ts";

/** The page Activity. */
const KINDS: Record<string, [filter: string, tab: string]> = { all: ["", "All"], requests: ["text_post_app_private_follow_requests", "Follow requests"], replies: ["text_post_app_replies", "Replies"], mentions: ["text_post_app_mentions", "Mentions"], quotes: ["text_post_app_quote_posts", "Quotes"], reposts: ["text_post_app_reposts", "Reposts"] };
const ONLY: FlagSpec = { name: "only", type: "string", value: "<kind>", desc: `One tab of the page: ${Object.keys(KINDS).join(", ")}`, choices: Object.keys(KINDS) };
export const count = async (): Promise<number> => num(dict((await ask("notifications-count", { deviceID: "" })).xdt_text_app_notification_badge).total_count);

const list = defineList(
  { path: "notifications list", summary: "What happened: likes, replies, mentions, follows, suggestions", name: "notifications", noun: "notification", per: "20 of them", columns: ["at", "who", "what", "text", "post"], flags: [ONLY], notes: ["Reading them here leaves the number beside the sign as it is"], examples: [`${BIN} notifications`, `${BIN} notifications list --only replies --limit 40`] },
  async (parsed, full) => {
    const kind = flagString(parsed, "only") ?? "all";
    const [filter, tab] = KINDS[kind] as [string, string];
    // The page's headings (New, Earlier) stand between the rows, and one holds for the next part of the list too.
    let heading = "";
    return {
      list: `notifications ${kind}`,
      view: `${kind === "all" ? "everything that happened" : `notifications of the tab ${tab}`}, newest first (times in UTC)`,
      ask: (after) => ask("notifications-list", { after, first: 20, selected_filters: filter || null }),
      rows: (answer) =>
        nodes(answer.notifications).flatMap((row) => {
          if (str(row.__typename) === "XTHNotifFeedBucketHeader") {
            heading = str(row.bucket_type).toLowerCase();
            return [];
          }
          const post = dict(row.ufi_media);
          const people = nodes(row.sender_users).map((one) => `@${str(one.username)}`);
          return [{ id: str(row.pk) || str(row.edge_id), at: when(row.timestamp), who: str(dict(row.title).text) || people.join(", ") || "-", what: `${str(dict(row.subtitle).text) || str(row.notif_name).replace(/^text_post_app_/, "").replace(/_/g, " ") || "-"}${heading ? ` (${heading})` : ""}`, text: short(dict(row.body).text, full), post: post.pk || post.code ? idOf(post) : "-" }];
        }),
      next: (answer) => nextOf(answer.notifications),
      page: `${HOME}/activity${kind === "all" ? "" : `/${kind}`}`,
      tabs: `${tabRow(tab, Object.entries(KINDS).map(([name, [, title]]) => [title, `notifications list${name === "all" ? "" : ` --only ${name}`}`]))}; ${homeTabs("Activity")}`,
      open: `${BIN} post view <post>`,
      command: `${BIN} notifications list${repeat(parsed, ["only"])}`,
      help: [`Everything seen, as on the page: \`${BIN} notifications seen\``],
    };
  },
);
const counted: Command = {
  spec: { path: "notifications count", screen: "item", summary: "How many notifications are new", examples: [`${BIN} notifications count`] },
  run: async () => ({
    ...head(view("the number beside the sign of Activity"), { page: `${HOME}/activity`, tabs: homeTabs("") }),
    new_notifications: await count(),
    as_of: asOf(),
    ...place(site, "count"),
    ...moves([{ action: "read them", command: `${BIN} notifications list` }]),
  }),
};
const seen = defineChange(api, {
  spec: { path: "notifications seen", summary: "Mark everything as seen, as opening the page does", examples: [`${BIN} notifications seen`] },
  plan: async () => {
    const state = (n: number): Record<string, string> => ({ new: String(n) });
    const first = state(await count());
    return { target: "all notifications of your account", effect: "new: 0", operation: "notifications-seen", input: input("notifications-seen", {}), done: "all seen", sets: { new: "0" }, first, read: async () => state(await count()), settle: true, noop: () => (first.new === "0" ? "nothing is new" : undefined), check: `${BIN} notifications count` };
  },
});
const notifications: Group = { name: "notifications", summary: "What happened around your account", subcommands: { list, count: counted, seen }, fallback: "list" };
export default notifications;
