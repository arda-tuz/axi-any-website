import { dict, dicts, fail, flagString, head, list as listOf, moves, place, plural, str, truncate, usage, view, type Command, type Dict, type Group, type Parsed, type PositionalSpec } from "axi-site-kit";
import { browse, screen } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { BIN, channelPage, OPEN_ANY, OPEN_CHANNEL, OPEN_VIDEO } from "../../format.ts";
import { all, first, messagesIn, said } from "../../items.ts";
import { did, lately } from "../../kept.ts";
import { defineList, tabRow, word } from "../../listing.ts";
import { aboutOf } from "../../packed.ts";
import { CHANNEL, channelRef, notThere } from "../../refs.ts";
import { bar, defineScreen, readItems } from "../../screens.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

/** The tabs of a channel: what the page sends for each. */
const TABS = {
  videos: ["Videos", "EgZ2aWRlb3PyBgQKAjoA"],
  shorts: ["Shorts", "EgZzaG9ydHPyBgUKA5oBAA%3D%3D"],
  live: ["Live", "EgdzdHJlYW1z8gYECgJ6AA%3D%3D"],
  courses: ["Courses", "Egdjb3Vyc2Vz8gYFCgPCAQA%3D"],
  podcasts: ["Podcasts", "Eghwb2RjYXN0c_IGBQoDugEA"],
  releases: ["Releases", "EghyZWxlYXNlc_IGBQoDsgEA"],
  playlists: ["Playlists", "EglwbGF5bGlzdHPyBgoKCEIGCgIQaCIA"],
  posts: ["Posts", "EgVwb3N0c_IGBAoCSgA%3D"],
} as const;
type Tab = keyof typeof TABS;
const SEARCH = "EgZzZWFyY2jyBgQKAloA";
const STORE = "EgVzdG9yZfIGBAoCGgA%3D";
/** Tabs of lists of videos: the page has no order for them. */
const OF_LISTS = ["courses", "podcasts", "releases", "playlists"];
const tabsOf = (channel: string, current: string): string => tabRow(current, [["Channel", `channel view ${word(channel)}`], ...Object.entries(TABS).map(([tab, [name]]): [string, string] => [name, `channel ${tab} ${word(channel)}`]), ["Store", `channel store ${word(channel)}`], ["Search", `channel search ${word(channel)} "<words>"`]]);
/** What the caller called it, when that is a name one can go on with. */
const nameFor = (given: string, id: string): string => (/^@/.test(given) ? given : id);

const BELL: Record<string, string> = { ALL: "all", OCCASIONAL: "personalized", OFF: "none", NONE: "none" };
const bellWord = (answer: Dict): string => {
  const state = str(first(answer, "subscriptionNotificationStateEntity")?.state).replace("SUBSCRIPTION_NOTIFICATION_STATE_", "");
  return BELL[state] ?? state.toLowerCase();
};
/** The page holds the state of other channels too, those that it recommends: the key of each names its channel. */
const subscribed = (answer: Dict, id: string): boolean =>
  [...all(answer.frameworkUpdates, "subscriptionStateEntity")].some((one) => one.subscribed === true && Buffer.from(decodeURIComponent(str(one.key)), "base64").toString("latin1").includes(id));

/** YouTube's page shows a subscription some seconds late: until then it stands here. */
const FOLLOWED = "followed";
const LATE = [700, 1500, 2500, 3500];

const read: Command = {
  spec: { path: "channel view", screen: "item", summary: "A channel: who it is, its numbers, its links, your subscription, and what its page begins with", positionals: [CHANNEL], flags: [{ name: "full", type: "boolean", desc: "The whole description" }], notes: ["`me` is your own channel"], examples: [`${BIN} channel @nasa`, `${BIN} channel view https://www.youtube.com/@nasa`] },
  run: async (parsed) => {
    const given = parsed.positionals[0] as string;
    const id = await channelRef(given);
    const none = (): never => fail("NOT_FOUND", `YouTube shows no channel ${given}`, [`Look for it: \`${BIN} search all "<words>" --type channel\``]);
    const [answer, window] = await Promise.all([browse({ browseId: id }).catch(notThere(none)), browse({ continuation: aboutOf(id) })]);
    const meta = dict(dict(answer.metadata).channelMetadataRenderer);
    if (!meta.externalId) fail("NOT_FOUND", messagesIn(answer).error || `YouTube shows no channel ${given}`, [`Look for it: \`${BIN} search all "<words>" --type channel\``]);
    const about = first(window, "aboutChannelViewModel") ?? {};
    const name = decodeURIComponent(str(meta.vanityChannelUrl).split("/").at(-1) ?? "");
    const at = name.startsWith("@") ? name : id;
    const text = truncate(str(about.description) || str(meta.description), parsed.flags.full === true ? Number.POSITIVE_INFINITY : 1000);
    const shown = subscribed(answer, id);
    const just = lately(FOLLOWED)[id];
    const mine = just ? just === "yes" : shown;
    const own = first(answer.header, "subscribeButtonViewModel") === undefined && !mine && first(answer.header, "subscribeButtonRenderer") === undefined;
    const tabs = [...all(answer.contents, "tabRenderer")].map((tab) => str(tab.title)).filter(Boolean);
    return {
      ...head(view(`channel ${at}`), { page: channelPage(at), tabs: tabsOf(at, "Channel") }),
      channel: {
        id,
        name: str(meta.title),
        address: at,
        subscribers: str(about.subscriberCountText).replace(/ subscribers?$/, "") || "-",
        videos: str(about.videoCountText).replace(/ videos?$/, "") || "-",
        views: str(about.viewCountText).replace(/ views?$/, "") || "-",
        since: said(about.joinedDateText).replace(/^Joined /, "") || "-",
        country: str(about.country) || "-",
        ...(own ? {} : { you: mine !== shown ? `${mine ? "subscribed" : "not subscribed"} since a moment ago; YouTube's page does not show it yet` : mine ? `subscribed, bell: ${bellWord(answer) || "-"}` : "not subscribed" }),
        has: tabs.filter((tab) => tab !== "Home").join(", ") || "no tab of its own",
        ...(listOf(about.links).length ? { links: dicts(about.links).map((link) => dict(link.channelExternalLinkViewModel)).map((link) => `${said(link.title)}: ${said(link.link)}`) } : {}),
        ...(str(meta.keywords) ? { keywords: str(meta.keywords) } : {}),
        description: text.text.trim() || "(none)",
      },
      ...place(site, id),
      ...moves([
        { action: "see its newest videos", command: `${BIN} channel videos ${word(at)}` },
        { action: "search in it", command: `${BIN} channel search ${word(at)} "<words>"` },
        ...(own ? [] : mine ? [{ action: "leave it", command: `${BIN} channel unsubscribe ${word(at)}` }, { action: "set its bell", command: `${BIN} channel bell ${word(at)} all|personalized|none` }] : [{ action: "subscribe", command: `${BIN} channel subscribe ${word(at)}` }]),
      ]),
      ...(text.truncated ? { help: [`Run \`${BIN} channel view ${word(at)} --full\` for the complete description (${text.total} chars)`] } : {}),
    };
  },
};

const SORTS = { latest: "Latest", popular: "Popular", oldest: "Oldest" };
/** Whether the answer is the tab that was asked for: a channel without it answers with its start page. */
const isTab = (answer: Dict, title: string): boolean => [...all(answer.contents, "tabRenderer")].some((tab) => tab.selected === true && tab.title === title) || [...all(answer.contents, "expandableTabRenderer")].some((tab) => tab.selected === true && tab.title === title);
const tab = (name: Tab, summary: string, noun: string, columns: string[], more: string[]): Command => {
  const [title, params] = TABS[name];
  const sorts = name === "videos" || name === "shorts" || name === "live";
  return defineScreen(
    {
      path: `channel ${name}`,
      summary,
      name: OF_LISTS.includes(name) ? "playlists" : name === "posts" ? "posts" : "videos",
      noun,
      per: name === "shorts" ? "about 48 Shorts" : name === "posts" ? "about 10 posts" : "about 30",
      positionals: [CHANNEL],
      columns,
      more,
      ...(sorts ? { flags: [{ name: "order", type: "string" as const, value: Object.keys(SORTS).join("|"), desc: "Newest, most viewed or oldest first (default: latest)" }] } : {}),
      ...(name === "posts" ? { notes: ["`--full` prints the posts whole; `note` holds likes, comments, pictures and polls"] } : {}),
      examples: [`${BIN} channel ${name} @nasa${sorts ? " --order popular" : ""}`],
    },
    async (parsed) => {
      const given = parsed.positionals[0] as string;
      const order = flagString(parsed, "order");
      const chip = order === undefined ? undefined : (SORTS[order as keyof typeof SORTS] ?? usage(`--order is ${Object.keys(SORTS).join(", ")}, not '${order}'`));
      const id = await channelRef(given);
      const at = nameFor(given, id);
      return {
        list: `channel ${name} ${id} ${order ?? ""}`,
        view: view(`${name === "live" ? "streams" : name === "shorts" ? "Shorts" : name} of channel ${at}`, OF_LISTS.includes(name) ? "as the page orders them" : `${order ?? "latest"} first`),
        ask: async (cursor) => {
          const answer = await screen({ browseId: id, params }, cursor);
          if (cursor) return answer;
          const error = messagesIn(answer).error;
          if (error) fail("NOT_FOUND", `YouTube says: ${error}`);
          if (!isTab(answer, title)) return { contents: { messageRenderer: { text: { simpleText: `This channel has no tab '${title}'` } } } };
          if (!chip || chip === "Latest") return answer;
          const token = [...all(answer.contents, "chipViewModel")].find((one) => said(one.text) === chip);
          return browse({ continuation: str(first(token, "continuationCommand")?.token) || fail("NOT_FOUND", `the page of this channel does not offer '${chip}' here`) });
        },
        page: channelPage(at, name === "live" ? "streams" : name),
        tabs: tabsOf(at, title),
        open: OF_LISTS.includes(name) ? `\`${BIN} playlist view <id>\`` : name === "posts" ? `\`${BIN} post view <id>\`` : OPEN_VIDEO,
        command: `${BIN} channel ${name} ${word(at)}${order ? ` --order ${order}` : ""}`,
        emptyScope: `of channel ${at}`,
      };
    },
  );
};
/** What a channel sells. The shop is another site: a product is its address there. */
const store = defineList(
  { path: "channel store", summary: "The products in the tab Store of a channel", name: "products", noun: "product", per: "all that the page shows at once", positionals: [CHANNEL], columns: ["title", "price", "shop"], examples: [`${BIN} channel store @3blue1brown`] },
  async (parsed) => {
    const given = parsed.positionals[0] as string;
    const id = await channelRef(given);
    const at = nameFor(given, id);
    return {
      list: `channel store ${id}`,
      view: view(`products of channel ${at}`, "as the page orders them; the prices are for the country of the account"),
      ask: async () => {
        const answer = await browse({ browseId: id, params: STORE });
        return isTab(answer, "Store") ? answer : {};
      },
      rows: (answer) => [...all(answer.contents, "verticalProductCardRenderer")].map((one) => ({ id: str(first(one.navigationEndpoint, "urlEndpoint")?.url), title: said(one.title), price: said(one.price) || "-", shop: said(one.merchantName) || "-" })),
      page: channelPage(at, "store"),
      tabs: tabsOf(at, "Store"),
      open: "`id` is the address of the product in its shop",
      command: `${BIN} channel store ${word(at)}`,
      emptyScope: `of channel ${at}`,
      extra: (answer) => (answer.contents ? {} : { youtube_says: "This channel has no tab 'Store'" }),
    };
  },
);
const VIDEO_COLUMNS = ["title", "length", "views", "when", "watched"];
const WORDS: PositionalSpec = { name: "words", desc: "What to search for", required: true };
const search = defineScreen(
  { path: "channel search", summary: "Search the videos, playlists and posts of one channel", name: "results", noun: "result", per: "about 30 results", positionals: [CHANNEL, WORDS], columns: ["kind", "title", "length", "views", "when", "watched", "note"], more: ["text"], examples: [`${BIN} channel search @nasa "postgres"`] },
  async (parsed) => {
    const [given = "", words = ""] = parsed.positionals;
    const id = await channelRef(given);
    const at = nameFor(given, id);
    return { list: `channel search ${id} ${words}`, view: view(`search for '${words}' in channel ${at}`, "most fitting first"), ask: (cursor) => screen({ browseId: id, params: SEARCH, query: words }, cursor), page: `${channelPage(at, "search")}?query=${encodeURIComponent(words)}`, tabs: tabsOf(at, "Search"), open: OPEN_ANY, command: `${BIN} channel search ${word(at)} ${word(words)}`, emptyScope: `for '${words}' in channel ${at}` };
  },
);
/** YouTube's page of the subscribed channels names no more than this. */
const CEILING = 1000;
const mine = defineScreen(
  {
    path: "channel subscribed",
    summary: "The channels you subscribe to",
    name: "channels",
    noun: "channel",
    per: "all of them",
    columns: ["title", "channel", "note"],
    more: ["text"],
    flags: [{ name: "search", type: "string", value: "<words>", desc: "Only those with these words in name, address or description" }],
    notes: ["YouTube gives all of them at once, so `--all` costs nothing more", "`note` has the subscribers and the bell"],
    examples: [`${BIN} channel subscribed --search rust`],
  },
  async (parsed) => {
    const words = flagString(parsed, "search")?.toLocaleLowerCase();
    return {
      list: `subscribed ${words ?? ""}`,
      view: view(words ? `channels you subscribe to, with '${words}'` : "channels you subscribe to", "as YouTube orders them"),
      ask: (cursor) => screen({ browseId: "FEchannels" }, cursor),
      // The page ends at exactly so many, with no cursor and no word about the rest.
      extra: (answer) => (readItems(answer, "channel subscribed").items.length < CEILING ? {} : { showing: `what matches among the first ${CEILING}: YouTube names no more than ${CEILING}, so there may be others. \`${BIN} channel view <channel>\` says of any channel whether you subscribe` }),
      ...(words ? { only: (item) => `${item.title} ${item.by_id} ${item.text}`.toLocaleLowerCase().includes(words) } : {}),
      page: `${site.origin}/feed/channels`,
      tabs: bar("Channels you follow"),
      open: OPEN_CHANNEL,
      command: `${BIN} channel subscribed${words ? ` --search ${word(words)}` : ""}`,
      ...(words ? { emptyScope: `with '${words}'` } : {}),
    };
  },
);

/** What the page's button Subscribe sends beside the channel. Without it YouTube subscribes with the bell switched off, and the page then offers no way to ring it. */
const WITH_BELL = "EgIIAhgA";
const change = (path: "subscribe" | "unsubscribe", state: "yes" | "no"): Command =>
  defineChange(api, {
    spec: { path: `channel ${path}`, summary: state === "yes" ? "Subscribe to channels" : "Leave channels you subscribe to", positionals: [{ ...CHANNEL, variadic: true }], examples: [`${BIN} channel ${path} @nasa`] },
    noDiff: "YouTube's answer names the new state; its page shows it some seconds later",
    plan: async (parsed) => {
      const yes = state === "yes";
      const ids = await Promise.all(parsed.positionals.map((one) => channelRef(one)));
      const names = parsed.positionals.map((one, i) => (one === ids[i] ? one : `${one} (${ids[i]})`)).join(", ");
      return {
        target: `${ids.length > 1 ? `${plural(ids.length, "channel")}: ` : "channel "}${names}`,
        effect: yes ? "you subscribe, with the bell at personalized, as the page's button does" : "you subscribe no longer",
        operation: path,
        input: { body: { channelIds: ids, ...(yes ? { params: WITH_BELL } : {}) } },
        sets: { subscribed: state },
        whole: true,
        after: (answer) => {
          const told = [...all(answer, "updateSubscribeButtonAction"), ...all(answer, "subscriptionStateEntity")];
          const taken = told.length > 0 && told.every((one) => one.subscribed === yes);
          if (taken) for (const id of ids) did(FOLLOWED, id, state);
          return { subscribed: taken ? state : "YouTube does not say", ...(yes && bellWord(dict(answer)) ? { bell: bellWord(dict(answer)) } : {}) };
        },
        done: state === "yes" ? "subscribed" : "subscribed no longer",
        check: `${BIN} channel view ${word(parsed.positionals[0] as string)}`,
        help: [`Undo: \`${BIN} channel ${state === "yes" ? "unsubscribe" : "subscribe"} ${parsed.positionals.map(word).join(" ")}\``],
      };
    },
  });
const LEVEL = { all: 2, personalized: 1, none: 3 } as const;
/** What the page's own menu of the bell sends for a level. */
const bellParams = (answer: Dict, level: number): string =>
  [...all(answer, "modifyChannelNotificationPreferenceEndpoint")].map((one) => str(one.params)).find((params) => Buffer.from(decodeURIComponent(params), "base64").includes(Buffer.from([0x12, 2, 8, level]))) ??
  fail("FORBIDDEN", "the bell of this channel is switched off as a whole, and its page then offers no choice for it", ["Leave the channel and subscribe again, then the bell rings personalized: `youtube-axi channel unsubscribe <channel>`, `youtube-axi channel subscribe <channel>`"]);
const bell = defineChange(api, {
  spec: { path: "channel bell", summary: "Set how often the bell of a subscribed channel rings", positionals: [CHANNEL, { name: "level", desc: "`all`, `personalized` or `none`", required: true }], examples: [`${BIN} channel bell @nasa all`] },
  plan: async (parsed: Parsed) => {
    const [given = "", level = ""] = parsed.positionals;
    const number = LEVEL[level as keyof typeof LEVEL] ?? usage(`the bell rings for all, personalized or none, not '${level}'`);
    const id = await channelRef(given);
    const stateOf = (answer: Dict): Record<string, string> => ({ bell: subscribed(answer, id) ? bellWord(answer) || "-" : "not subscribed" });
    let page = await browse({ browseId: id });
    // Right after `channel subscribe` the page still says "not subscribed": it is asked again, not believed.
    for (const pause of lately(FOLLOWED)[id] === "yes" ? LATE : []) {
      if (subscribed(page, id)) break;
      await new Promise((go) => setTimeout(go, pause));
      page = await browse({ browseId: id });
    }
    const now = stateOf(page);
    if (now.bell === "not subscribed" && lately(FOLLOWED)[id] === "yes") fail("YOUTUBE_ERROR", `you subscribed to ${given} a moment ago and YouTube's page does not show it yet`, ["Run this again in half a minute"]);
    if (now.bell === "not subscribed") fail("FORBIDDEN", `you do not subscribe to ${given}: only a subscribed channel has a bell`, [`Subscribe: \`${BIN} channel subscribe ${word(given)}\``]);
    return { target: `the bell of channel ${given === id ? id : `${given} (${id})`}`, effect: `it rings: ${level}`, operation: "bell", input: { body: { params: now.bell === level ? "" : bellParams(page, number) } }, sets: { bell: level }, first: now, noop: (state) => (state.bell === level ? `the bell rings ${level} already` : undefined), read: async () => stateOf(await browse({ browseId: id })), settle: true, done: `the bell rings: ${level}`, check: `${BIN} channel view ${word(given)}`, help: [`Undo: \`${BIN} channel bell ${word(given)} ${now.bell}\``] };
  },
});

const channel: Group = {
  name: "channel",
  summary: "Channels: who they are, their videos, Shorts, playlists and posts, your subscriptions and bells",
  subcommands: {
    view: read,
    videos: tab("videos", "The videos of a channel", "video", VIDEO_COLUMNS, ["note"]),
    shorts: tab("shorts", "The Shorts of a channel", "Short", ["title", "views"], ["note", "when"]),
    live: tab("live", "The streams of a channel, running, coming and past", "video", ["kind", ...VIDEO_COLUMNS], ["note"]),
    courses: tab("courses", "The courses of a channel", "playlist", ["title", "note"], ["by", "text"]),
    podcasts: tab("podcasts", "The podcasts of a channel", "playlist", ["title", "when", "note"], ["by"]),
    releases: tab("releases", "The albums and singles of a channel", "playlist", ["title", "when", "note"], ["by"]),
    store,
    playlists: tab("playlists", "The playlists of a channel", "playlist", ["title", "when", "note"], []),
    posts: tab("posts", "The posts of a channel", "post", ["title", "when", "note"], ["by"]),
    search,
    subscribed: mine,
    subscribe: change("subscribe", "yes"),
    unsubscribe: change("unsubscribe", "no"),
    bell,
  },
  fallback: "view",
};
export default channel;
