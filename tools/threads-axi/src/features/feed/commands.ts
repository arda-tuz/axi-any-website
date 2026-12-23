import { dict, dicts, flagList, str, usage, type Dict, type Group, type State } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, nodes, pk, postName, who } from "../../format.ts";
import { defineList } from "../../listing.ts";
import { definePosts } from "../../posts.ts";
import { loadPost, POST } from "../../refs.ts";
import { api, ask, input } from "./api.ts";

/** Home: its two timelines, the tabs beside them, and "Not interested" of a post there. */
const LINES: Record<string, { name: string; source: string; variant: string; page: string }> = {
  "for-you": { name: "For you", source: "text_post_feed_threads", variant: "for_you", page: `${HOME}/for_you` },
  following: { name: "Following", source: "text_post_feed_following", variant: "following", page: `${HOME}/following` },
};
export const timeline = (key: string, cursor: string | null): ReturnType<typeof ask> => {
  const line = LINES[key] as (typeof LINES)[string];
  return ask("feed", { after: cursor, before: null, first: 10, last: null, data: { pagination_source: line.source, reason: cursor ? "pagination" : "cold_start_fetch" }, variant: line.variant });
};

const list = definePosts(
  {
    path: "feed list",
    summary: "Your home page: For you, or Following",
    per: "about 10 posts",
    positionals: [{ name: "tab", desc: "for-you (default) or following", required: false }],
    notes: ["Every call without `--after` reads the timeline anew, as a reload of the page does. Your own feeds are read with `feeds read <name>`", "Reading marks nothing as seen"],
    examples: [`${BIN} feed`, `${BIN} feed list following --limit 30`, `${BIN} feed list --look`],
  },
  async (parsed) => {
    const key = (parsed.positionals[0] ?? "for-you").toLowerCase().replace(/^(for[_ ]?you)$/, "for-you");
    const line = LINES[key] ?? usage(`Home has no tab '${parsed.positionals[0]}'`, [`Tabs: ${Object.keys(LINES).join(", ")}. A feed of your own: \`${BIN} feeds read <name>\``]);
    return {
      list: `feed ${key}`,
      view: `Home, tab ${line.name}, ${key === "following" ? "newest first" : "as Threads picks them"}`,
      ask: (cursor) => timeline(key, cursor),
      from: (answer) => answer.feedData,
      page: line.page,
      tabs: homeTabs(line.name),
      command: `${BIN} feed list${key === "for-you" ? "" : ` ${key}`}`,
      extra: (answer) => {
        // A box of people stands between the posts now and then.
        const people = nodes(answer.feedData).flatMap((node) => dicts(dict(node.suggested_users).suggestion_cards)).map((card) => who(dict(dict(card.user_card).user)));
        return people.length ? { people_suggested_between_the_posts: people } : {};
      },
    };
  },
);

/** The tabs of Home as the window "Edit feeds" has them: in their order, the first one opens by itself. */
interface Tab {
  id: string;
  feed: string;
  name: string;
  kind: string;
  open: string;
}
const tabsIn = (answer: Dict): Tab[] =>
  dicts(dict(answer.xdt_text_app_all_followed_interest_feeds).interest_feeds).map((one) => {
    const [kind, feed] = [str(one.feed_type), str(one.id)];
    const line = Object.keys(LINES).find((key) => (LINES[key] as (typeof LINES)[string]).variant === kind);
    return { id: line ?? (kind === "composite_list" ? feed : kind.replace(/_/g, "-")), feed, name: str(one.feed_name), kind: line ? "timeline" : kind === "composite_list" ? "feed" : kind.replace(/_/g, " "), open: line ? `${BIN} feed list ${line}` : kind === "composite_list" ? `${BIN} feeds read ${feed}` : "in the page only" };
  });
const askTabs = (): Promise<Dict> => ask("feed-tabs", { feed_types: ["composite_list", "following", "for_you", "ghost_posts"], has_favicons: false });
const tabs = defineList(
  { path: "feed tabs", summary: "The tabs of Home in their order, your own feeds among them", name: "tabs", noun: "tab", per: "all of them", columns: ["name", "kind", "open"], notes: ["The first tab is the one that Home opens with"], examples: [`${BIN} feed tabs`] },
  async () => ({
    list: "feed tabs",
    view: "the tabs of Home, in the order of the page; Home opens with the first one",
    ask: askTabs,
    rows: (answer) => tabsIn(answer).map(({ feed: _feed, ...row }) => row),
    page: HOME,
    tabs: homeTabs(""),
    open: "the command in `open`",
    command: `${BIN} feed tabs`,
    help: [`Put one first: \`${BIN} feed arrange <id>\``],
  }),
);
const arrange = defineChange(api, {
  spec: {
    path: "feed arrange",
    summary: "Put the tabs of Home into another order; Home opens with the first one",
    positionals: [{ name: "tab", desc: "The tabs that come first, in their order: `id` or name from `feed tabs`", required: true, variadic: true }],
    notes: ["The tabs you do not name keep their order behind those you name"],
    examples: [`${BIN} feed arrange following`, `${BIN} feed arrange following for-you`],
  },
  plan: async (parsed) => {
    const now = tabsIn(await askTabs());
    const key = (text: string): string => text.toLowerCase().replace(/[\s_-]+/g, "");
    const front = parsed.positionals.map((given) => {
      const same = now.filter((one) => one.id === given || one.feed === given);
      const found = same.length ? same : now.filter((one) => key(one.name) === key(given));
      if (found.length !== 1) usage(found.length ? `${found.length} tabs are called '${given}'` : `Home has no tab '${given}'`, [`Tabs: ${now.map((one) => `${one.id} (${one.name})`).join(", ")}`]);
      return found[0] as Tab;
    });
    if (new Set(front).size < front.length) usage("one tab is named twice");
    const next = [...front, ...now.filter((one) => !front.includes(one))];
    const words = (all: Tab[]): string => all.map((one) => one.name).join(", ");
    const state = (all: Tab[]): State => ({ "Home opens with": all[0]?.name ?? "-", order: words(all) });
    return {
      target: "the tabs of Home",
      effect: `in this order: ${words(next)}`,
      operation: "feed-arrange",
      input: input("feed-arrange", { interest_feed_ids: next.map((one) => one.feed) }),
      done: `Home opens with ${next[0]?.name}`,
      sets: state(next),
      first: state(now),
      read: async () => state(tabsIn(await askTabs())),
      settle: true,
      noop: () => (next.every((one, i) => one === now[i]) ? `already in this order: ${words(now)}` : undefined),
      check: `${BIN} feed tabs`,
      help: [`Undo: \`${BIN} feed arrange ${now.map((one) => one.id).join(" ")}\``],
    };
  },
});

const REASONS: Record<string, string> = { topic: "DONT_LIKE_THIS_TOPIC", author: "DONT_LIKE_THIS_AUTHOR", repetitive: "REPETITIVE", uncomfortable: "MADE_ME_UNCOMFORTABLE", ai: "AI_GENERATED" };
const context = { barcelona_source_quote_post_id: null, barcelona_source_reply_post_id: null, container_module: "ig_text_feed_timeline", ranking_info_token: null };
const NO_READ = "Threads says nowhere whether a post is hidden from your feed; it stays away from `feed list`";

const notInterested = defineChange(api, {
  noDiff: NO_READ,
  spec: {
    path: "feed not-interested",
    summary: "Tell Threads to show less like this post: it leaves your feed",
    positionals: [POST],
    flags: [{ name: "reason", type: "list", value: "<why>", desc: `Why, one or more: ${Object.keys(REASONS).join(", ")}` }],
    examples: [`${BIN} feed not-interested DhOS5QrG8t5`, `${BIN} feed not-interested DhOS5QrG8t5 --reason topic`],
  },
  plan: async (parsed) => {
    const reasons = flagList(parsed, "reason");
    const wrong = reasons.filter((one) => !REASONS[one]);
    if (wrong.length) usage(`no reason '${wrong.join(", ")}'`, [`Reasons: ${Object.keys(REASONS).join(", ")}`]);
    const { id, code, post } = await loadPost(parsed.positionals[0]);
    const author = pk(dict(post.user));
    return {
      target: postName(post),
      effect: `it leaves your feed${reasons.length ? `, because: ${reasons.join(", ")}` : ""}`,
      steps: [
        { says: "hide the post", operation: "feed-hide", input: input("feed-hide", { a_pk: author, m_pk: id, event_source: null, ...context }) },
        ...(reasons.length ? [{ says: "say why", operation: "feed-reason" as const, input: input("feed-reason", { input: { action: "SUBMIT", ...context, entry_point: null, m_ix: null, m_pk: id, reasons: reasons.map((one) => REASONS[one]), reasons_seen: Object.values(REASONS) } }) }] : []),
      ],
      done: "Threads shows less like it",
      help: [`Undo: \`${BIN} feed show-again ${code}\``],
    };
  },
});
const showAgain = defineChange(api, {
  noDiff: NO_READ,
  spec: { path: "feed show-again", summary: "Take \"Not interested\" back", positionals: [POST], examples: [`${BIN} feed show-again DhOS5QrG8t5`] },
  plan: async (parsed) => {
    const { id, code, post } = await loadPost(parsed.positionals[0]);
    return { target: postName(post), effect: "it can stand in your feed again", operation: "feed-unhide", input: input("feed-unhide", { a_pk: pk(dict(post.user)), m_pk: id, ...context }), done: "it can stand in your feed again", help: [`The post: \`${BIN} post view ${code}\``] };
  },
});

const feed: Group = { name: "feed", summary: "Your home page: For you, Following, the order of its tabs, and what it should show less of", subcommands: { list, tabs, arrange, "not-interested": notInterested, "show-again": showAgain }, fallback: "list" };
export default feed;
