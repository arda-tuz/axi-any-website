import { cursorView, dict, dicts, flagBool, flagString, head, moves, pageFlags, pagePaging, place, str, usage, view, type Command, type Dict, type Output, type Surroundings } from "axi-site-kit";
import { OPEN_PERSON, OPEN_POST, tabRow, X } from "../../around.ts";
import { decode, shell } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { pick } from "../../names.ts";
import { notShown, peopleIn, personLines } from "../../people-list.ts";
import { limitAgain } from "../../place.ts";
import { ALL, chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { postsIn, type Place } from "../../timeline.ts";
import { reading, walk } from "../../walk.ts";
import { api } from "./api.ts";
import { site } from "../../site.ts";
import { communitiesIn, communityUrl, itemOf, noCommunity } from "../../community.ts";
import { COMMUNITY, communityId, communityRow, described, findCommunity, mine, readCommunity, whole } from "./one.ts";

/** Reading: which communities there are, what is written in them, what one is and who is in it. */
const BIN = "x-axi";
const MAX = 1000;
const OPEN = `\`${BIN} communities read <id>\` for its posts, \`${BIN} communities view <id>\` for its rules`;
/** The pages about all communities. */
const beside = (here: string): Surroundings => ({ page: `${X}/i/communities/${here === "Explore" ? "explore" : ""}`.replace(/\/$/, ""), tabs: tabRow(here, [["Home", `${BIN} communities feed`], ["Yours", `${BIN} communities`], ["Explore", `${BIN} communities explore`], ["Topics", `${BIN} communities topics`]]) });
/** What stands around one community. */
const PATHS: Record<string, string> = { Media: "/media", About: "/about", Members: "/members", Moderators: "/moderators" };
const around = (id: string, here: string): Surroundings => ({
  page: `${communityUrl(id)}${PATHS[here] ?? ""}`,
  tabs: tabRow(here, [["Top", `${BIN} communities read ${id}`], ["Latest", `${BIN} communities read ${id} --sort latest`], ["Media", `${BIN} communities read ${id} --media`], ["About", `${BIN} communities view ${id}`], ["Members", `${BIN} communities members ${id}`], ["Moderators", `${BIN} communities members ${id} --moderators`]]),
});

export const own: Command = {
  spec: { path: "communities mine", screen: "list", summary: "List the communities you are a member of", flags: [ALL, ...pageFlags("20 communities")], examples: [`${BIN} communities`] },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, MAX);
    const all = flagBool(parsed, "all");
    const read = await walk({ list: "communities", limit, after, all, items: communitiesIn, ask: mine });
    return cursorView({ ...beside("Yours"), open: OPEN, name: "communities", noun: "community group", view: view("communities you are a member of", "in the order of the page"), rows: read.rows.map(communityRow), after, next: read.next, emptyScope: "that you are a member of", moreCommand: `${BIN} communities${limitAgain(limit, all)}`, extra: reading(read, all), help: read.rows.length ? [`Run \`${BIN} communities feed\` for the new posts in them`] : [`Run \`${BIN} communities find <words>\` to look for one`] });
  },
};

export const find: Command = {
  spec: { path: "communities find", screen: "list", summary: "Find communities by words of their name", positionals: [{ name: "words", desc: "Words of the name", required: true, variadic: true }], notes: ["X gives 20 at most and nothing below them: use more words"], examples: [`${BIN} communities find space`] },
  run: async (parsed) => {
    const query = parsed.positionals.join(" ").trim();
    if (!query) usage("give the words to look for");
    const answer = dict(await api.call("communities-search", { body: variables("communitiesSearchResultsQuery", { query }) }));
    const rows = dicts(dict(answer.communities_search_slice).items_results).flatMap(itemOf);
    return cursorView({ ...beside(""), open: OPEN, name: "communities", noun: "community group", view: view(`communities found for '${query}'`, "in X's own order"), rows: rows.map(communityRow), total: rows.length, emptyScope: `for '${query}'`, moreCommand: "", help: rows.length ? [] : [`Run \`${BIN} communities explore\` for posts from communities X picks`] });
  },
};

interface Topic {
  id: string;
  name: string;
  within: string;
}
async function topicsOf(): Promise<Topic[]> {
  const answer = dict(await api.call("communities-topics", { body: variables("communitiesExploreTopicsQuery") }));
  const one = (topic: Dict, within: string): Topic => ({ id: str(topic.topic_id), name: str(topic.topic_name), within });
  return dicts(dict(answer.fetch_user_community_topics).community_topics).flatMap((topic) => [one(topic, "-"), ...dicts(topic.subtopics).map((inner) => one(inner, str(topic.topic_name)))]);
}
export const topics: Command = {
  spec: { path: "communities topics", screen: "list", summary: "List the topics X sorts communities by", examples: [`${BIN} communities topics`] },
  run: async () => {
    const rows = await topicsOf();
    return { ...head(view("topics of communities", "in the order of the page"), beside("Topics")), count: `${rows.length} topics`, open: `\`${BIN} communities explore --topic <id>\``, topics: rows as unknown as Output[] };
  },
};

/** X writes the community above each post of a list that mixes them. */
function communityOf(place: Place): string {
  const context = dict(place.entry.content.social_context);
  const id = /\/communities\/(\d+)/.exec(str(dict(context.landing_url).url))?.[1] ?? "";
  return [decode(str(context.text)), id ? `(${id})` : ""].filter(Boolean).join(" ") || "-";
}
const MIXED = { name: "community", note: "`community` is the name and the id of the community a post stands in" };
async function printMixed(parsed: Parameters<Command["run"]>[0], { list, here, title, order, scope, command, ask, help }: { here: string; list: string; title: string; order: string; scope: string; command: string; ask: (cursor: string | null) => Promise<unknown>; help: string[] }) {
  const { limit, after } = pagePaging(parsed, MAX);
  const { full, fields, again } = shapeOf(parsed);
  const read = await walk({ list, limit, after, items: postsIn, ask });
  const lines = (await postLines(read.rows, full)).map((line, i) => ({ ...dict(line), id: dict(line).id, community: communityOf(read.rows[i] as Place) }) as Output);
  return postsView({ ...beside(here), open: OPEN_POST, name: "posts", noun: "post", view: view(title, order), rows: chosen(lines, fields), after, next: read.next, emptyScope: scope, moreCommand: `${command}${again}${limitAgain(limit)}`, extra: { ...reading(read), ...(await looked(parsed, read.rows)) }, help: read.rows.length ? help : [`Run \`${BIN} communities find <words>\` to look for a community`] });
}

export const feed: Command = {
  spec: { path: "communities feed", screen: "list", summary: "Read what is new in your communities, all of them together", flags: [{ name: "ranked", type: "boolean", desc: "X's own ranking instead of newest first" }, ...shapeFlags([MIXED.name]), ...pageFlags("20 posts")], notes: [MIXED.note, LINK_NOTE], examples: [`${BIN} communities feed --limit 20`] },
  run: (parsed) => {
    const ranked = flagBool(parsed, "ranked");
    return printMixed(parsed, { here: "Home", list: `communities-feed${ranked ? " ranked" : ""}`, title: "posts in your communities", order: ranked ? "in X's own ranking" : "newest first", scope: "in your communities", command: `${BIN} communities feed${ranked ? " --ranked" : ""}`, ask: (cursor) => (ranked ? api.call("communities-ranked", { body: variables("communitiesHomeRankedQuery", { count: 20, cursor }) }) : api.call("communities-new", { body: variables("communitiesHomeQuery", { count: 20, cursor }) })), help: [] });
  },
};
export const explore: Command = {
  spec: { path: "communities explore", screen: "list", summary: "Read posts from communities that X picks for you, or from those of one topic", flags: [{ name: "topic", type: "string", value: "<name>", desc: "The name or id of a topic, as `communities topics` lists them" }, ...shapeFlags([MIXED.name]), ...pageFlags("20 posts")], notes: [MIXED.note, LINK_NOTE], examples: [`${BIN} communities explore`, `${BIN} communities explore --topic Science --limit 40`] },
  run: async (parsed) => {
    const given = flagString(parsed, "topic");
    const topic = given === undefined ? undefined : pick(await topicsOf(), given, "topic", `${BIN} communities topics`);
    return printMixed(parsed, { here: "Explore", list: `communities-explore ${topic?.id ?? ""}`, title: topic ? `posts from communities on ${topic.name}` : "posts from communities X picks for you", order: "in X's own order", scope: topic ? `on ${topic.name}` : "picked", command: `${BIN} communities explore${topic ? ` --topic ${topic.id}` : ""}`, ask: (cursor) => api.call("communities-explore", { body: variables("communitiesExploreQuery", { count: 20, cursor, topicId: topic?.id ?? null }) }), help: [`Run \`${BIN} communities view <community id>\` to see what a community is`] });
  },
};

/** The three orders of the page. When searching, the page's tab Top asks for `Likes`. */
const SORTS = { top: { mode: "Relevance", words: "in X's own ranking" }, latest: { mode: "Recency", words: "newest first" }, likes: { mode: "Likes", words: "the most liked first" } } as const;
type Sort = keyof typeof SORTS;

export const read: Command = {
  spec: {
    path: "communities read",
    screen: "list",
    summary: "Read the posts of a community: X's ranking, newest first, most liked, only those with media, or by words",
    positionals: [COMMUNITY],
    flags: [
      { name: "sort", type: "string", value: "<order>", desc: "top (default, as on the page), latest or likes", choices: Object.keys(SORTS) },
      { name: "media", type: "boolean", desc: "Only posts with pictures or videos, newest first" },
      { name: "query", type: "string", value: "<words>", desc: "Only posts with these words" },
      ...shapeFlags(),
      ...pageFlags("20 posts, 30 with --media"),
    ],
    notes: ["Everybody can read a community; only its members can post in it", LINK_NOTE],
    examples: [`${BIN} communities read 1000000000000000301 --sort latest --limit 40`, `${BIN} communities read "Space people" --query launch`],
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, MAX);
    const { full, fields, again } = shapeOf(parsed);
    const [given, media, words] = [flagString(parsed, "sort") as Sort | undefined, flagBool(parsed, "media"), flagString(parsed, "query")?.trim()];
    if (words === "") usage("--query needs words");
    if (media && (given || words)) usage("--media has one order of its own, newest first, and takes no words");
    const id = await communityId(parsed.positionals[0] ?? "");
    const sort = given ?? "top";
    const { mode } = SORTS[sort];
    const order = media ? "newest first" : words && sort === "top" ? "the most liked first, as the page's tab Top" : SORTS[sort].words;
    const ask = (cursor: string | null): Promise<unknown> =>
      media
        ? api.call("communities-media", { body: variables("communityTimelineMediaQuery", { communityId: id, count: 20, cursor }) })
        : words
          ? api.call("communities-words", { body: variables("searchCommunityPostsQuery", { communityId: id, count: 20, cursor, query: words, rankingMode: mode === "Relevance" ? "Likes" : mode }) })
          : api.call("communities-posts", { body: variables("communityTimelineRankedQuery", { communityId: id, count: 20, cursor, rankingMode: mode, displayLocation: "Community" }) });
    const which = `${media ? " --media" : ""}${words ? ` --query ${shell(words)}` : ""}${given ? ` --sort ${given}` : ""}`;
    const [one, posts] = await Promise.all([findCommunity(id), walk({ list: `community ${id}${which}`, limit, after, items: postsIn, ask })]);
    if (!one) return noCommunity(id);
    return postsView({
      name: "posts",
      noun: "post",
      view: view(`${media ? "posts with media" : "posts"} of the community ${one.name}${words ? ` with '${words}'` : ""}`, order),
      rows: chosen(await postLines(posts.rows, full), fields),
      after,
      next: posts.next,
      ...around(id, media ? "Media" : words ? "" : sort === "latest" ? "Latest" : sort === "top" ? "Top" : ""),
      open: OPEN_POST,
      emptyScope: words ? `with '${words}' in it` : "in it",
      moreCommand: `${BIN} communities read ${id}${which}${again}${limitAgain(limit)}`,
      extra: { community: described(one), ...reading(posts), ...(await looked(parsed, posts.rows)) },
      help: one.role === "NonMember" ? [`Run \`${BIN} communities join ${id}\` to join it`] : [],
    });
  },
};

export const about: Command = {
  spec: { path: "communities view", screen: "item", summary: "Show what a community is: its text, rules, creator, how to join, and where you stand in it", positionals: [COMMUNITY], examples: [`${BIN} communities view 1000000000000000301`] },
  run: async (parsed) => {
    const one = await readCommunity(parsed.positionals[0] ?? "");
    return {
      ...head(view(`the community ${one.name}`), around(one.id, "About")),
      community: whole(one),
      ...place(site, one.id),
      ...moves([
        { action: "read its posts", command: `${BIN} communities read ${one.id}` },
        ...(one.role === "NonMember" ? (one.noJoin && one.noJoin !== "ViewerRequestRequired" ? [] : [{ action: one.noJoin ? "ask to join" : "join", command: `${BIN} communities join ${one.id}` }]) : [{ action: "post in it", command: `${BIN} write post --text '<text>' --community ${one.id}` }, { action: "leave", command: `${BIN} communities leave ${one.id}` }]),
        { action: "pin it to Home", command: `${BIN} lists pin ${one.id}` },
      ]),
    };
  },
};

export const members: Command = {
  spec: { path: "communities members", screen: "list", summary: "List who is in a community, or only its moderators", positionals: [COMMUNITY], flags: [{ name: "moderators", type: "boolean", desc: "Only the admin and the moderators" }, ALL, ...pageFlags("20 people")], notes: ["50 requests in 15 minutes: name a --limit for a large community"], examples: [`${BIN} communities members 1000000000000000301 --limit 40`, `${BIN} communities members 1000000000000000301 --moderators`] },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, MAX);
    const [all, moderators] = [flagBool(parsed, "all"), flagBool(parsed, "moderators")];
    const id = await communityId(parsed.positionals[0] ?? "");
    const asked = (cursor: string | null) => ({ communityId: id, count: 20, cursor });
    const ask = (cursor: string | null): Promise<unknown> => (moderators ? api.call("communities-moderators", { body: variables("communityModeratorsQuery", asked(cursor)) }) : api.call("communities-members", { body: variables("communityMembersQuery", asked(cursor)) }));
    const [one, found] = await Promise.all([findCommunity(id), walk({ list: `community-${moderators ? "moderators" : "members"} ${id}`, limit, after, all, items: peopleIn, ask })]);
    if (!one) return noCommunity(id);
    return cursorView({
      name: "accounts",
      noun: "account",
      view: view(`${moderators ? "who moderates" : "members of"} the community ${one.name}`, "in the order of the page"),
      rows: personLines(found.rows),
      after,
      next: found.next,
      ...around(id, moderators ? "Moderators" : "Members"),
      open: OPEN_PERSON,
      emptyScope: moderators ? "moderate it" : "are in it",
      moreCommand: `${BIN} communities members ${id}${moderators ? " --moderators" : ""}${limitAgain(limit, all)}`,
      extra: { ...(moderators ? {} : { x_counts: dict(described(one)).members as number }), ...notShown(found.rows), ...reading(found, all) },
    });
  },
};
