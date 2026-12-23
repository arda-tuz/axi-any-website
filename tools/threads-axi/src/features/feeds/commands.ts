import { dict, dicts, fail, flagBool, flagList, flagString, head, mapLimit, moves, num, place, str, usage, view, type Command, type Dict, type FlagSpec, type Group, type PositionalSpec, type State } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { ask as askShared } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { squeezed, topicWord } from "../../community.ts";
import { at, BIN, communityName, HOME, nodes, some } from "../../format.ts";
import { defineList, tabRow, word } from "../../listing.ts";
import { definePosts } from "../../posts.ts";
import { loadPerson } from "../../refs.ts";
import { site } from "../../site.ts";
import { api, ask, input } from "./api.ts";

/** Feeds of one's own: people and topics under one name. */
const FEED: PositionalSpec = { name: "feed", desc: "A feed: its name or number from `feeds mine`, or its address", required: true };
const mineNow = async (): Promise<Dict[]> => dicts(dict((await askShared("my-feeds", { feed_types: ["composite_list"], has_top_contributors: false })).custom_feeds).interest_feeds);
const nameOf = (feed: Dict): string => `feed "${str(feed.feed_name)}"`;
const pageOf = (id: string): string => `${HOME}/custom_feed/${id}/`;

/** The number of a feed. Only a name costs a request. */
async function feedId(given = ""): Promise<string> {
  const text = given.trim();
  const number = /(?:custom_feed\/)?(\d{10,20})\/?$/.exec(text)?.[1];
  if (number) return number;
  if (!text) usage("the feed is missing", [`\`${BIN} feeds mine\` lists them`]);
  const feeds = await mineNow();
  const same = feeds.filter((one) => str(one.feed_name).toLowerCase() === text.toLowerCase());
  if (same.length > 1) usage(`${same.length} feeds are called "${text}"`, same.map((one) => `${str(one.id)}: ${nameOf(one)}`));
  return str(same[0]?.id) || fail("NOT_FOUND", `no feed "${text}" among yours`, [feeds.length ? `Yours: ${feeds.map((one) => `${str(one.feed_name)} (${str(one.id)})`).join(", ")}` : "You have no feed yet"]);
}
async function loadFeed(id: string): Promise<Dict> {
  const feed = dict((await ask("feeds-one", { custom_feed_id: id })).feed);
  return feed.id ? feed : fail("NOT_FOUND", `there is no feed ${id} that you can see`, [`Yours: \`${BIN} feeds mine\``]);
}
const peopleIn = (feed: Dict): Dict[] => nodes(feed.entireListOfAddedUsers_FIXME);
/** Threads names the people of a feed by number only; their names cost one request each, all at once. */
async function namedPeople(feed: Dict): Promise<Dict[]> {
  const people = peopleIn(feed);
  return mapLimit(people, 6, async (person) => (str(person.username) ? person : dict((await askShared("person-id", { showLinkedIGStats: false, userID: str(person.pk) })).user)));
}
const topics = (feed: Dict): number => num(dict(feed.added_topics).total_topics_count);
/** The feed itself says only how many topics it has; the window "Edit feed" of an own one names them. */
const topicsOf = async (id: string): Promise<Array<{ shown: string; id: string }>> => nodes(dict((await ask("feeds-parts", { id })).xdt_text_app_get_interest_feed).added_topics).map((one) => ({ shown: str(one.display_name), id: str(one.id) }));
const listed = (all: Array<{ shown: string }>): string => all.map((one) => one.shown).join(", ") || "-";
const tabs = (id: string, current: string): string => tabRow(current, [["Posts", `feeds read ${id}`], ["About", `feeds view ${id}`]]);

const mine = defineList({ path: "feeds mine", summary: "The feeds you made or follow", name: "feeds", noun: "feed", per: "all of them", columns: ["name", "community"], examples: [`${BIN} feeds mine`] }, async () => ({
  list: "feeds mine",
  view: "feeds you made or follow, in the order of the page",
  ask: () => askShared("my-feeds", { feed_types: ["composite_list"], has_top_contributors: false }),
  rows: (answer) => dicts(dict(answer.custom_feeds).interest_feeds).map((feed) => ({ id: str(feed.id), name: str(feed.feed_name), community: communityName(dict(feed.tag_community_info)) || "-" })),
  page: HOME,
  tabs: homeTabs("Your own feeds"),
  open: `${BIN} feeds read <id>`,
  command: `${BIN} feeds mine`,
  help: [`Who is in one: \`${BIN} feeds view <id>\``, `Make one: \`${BIN} feeds create "<name>" --person @<name> --topic "<topic>"\``],
}));
const read = definePosts({ path: "feeds read", summary: "The posts of a feed", per: "about 10 posts", positionals: [{ ...FEED, variadic: true }], examples: [`${BIN} feeds read robots`, `${BIN} feeds read 17943625692123993 --limit 30`] }, async (parsed) => {
  const id = await feedId(parsed.positionals.join(" "));
  return {
    list: `feed ${id}`,
    view: `posts of the feed ${parsed.positionals.join(" ")}, as Threads orders them`,
    ask: (after) => ask("feeds-posts", { interest_feed_id: id, after, before: null, first: 10, last: null, is_from_pull_to_refresh: false }),
    from: (answer) => answer.results,
    page: pageOf(id),
    tabs: tabs(id, "Posts"),
    command: `${BIN} feeds read ${id}`,
  };
});
const about: Command = {
  spec: { path: "feeds view", screen: "item", summary: "What a feed is and who is in it", positionals: [{ ...FEED, variadic: true }], notes: ["Threads names the topics of your own feeds; of others it says how many there are"], examples: [`${BIN} feeds view robots`] },
  run: async (parsed) => {
    const feed = await loadFeed(await feedId(parsed.positionals.join(" ")));
    const id = str(feed.id);
    const own = Boolean(feed.is_viewer_owner);
    const [people, named] = await Promise.all([namedPeople(feed), own && topics(feed) ? topicsOf(id) : []]);
    return {
      ...head(view(`the ${nameOf(feed)}`), { page: pageOf(id), tabs: tabs(id, "About") }),
      feed: { id, name: str(feed.feed_name), about: str(feed.description) || "-", by: own ? "you" : at(dict(feed.feed_owner)), public: feed.is_public ? "yes" : "no", followers: num(dict(feed.feed_followers).total_followers_count), topics: named.length ? listed(named) : topics(feed), you: own ? "it is yours" : feed.is_following ? "you follow it" : "you do not follow it" },
      people: people.length ? people.map((person) => ({ id: at(person), name: str(person.full_name) || "-" })) : "0 people in this feed",
      ...place(site, id),
      ...moves([
        { action: "read its posts", command: `${BIN} feeds read ${id}` },
        ...(own
          ? [{ action: "add somebody or a topic", command: `${BIN} feeds add ${id} --person @<name>` }, { action: "take somebody or a topic out", command: `${BIN} feeds take-out ${id} --person @<name>` }, { action: "rename it or change it", command: `${BIN} feeds edit ${id} --name "<name>"` }, { action: "delete it", command: `${BIN} feeds delete ${id}` }]
          : [feed.is_following ? { action: "stop following it", command: `${BIN} feeds unfollow ${id}` } : { action: "follow it", command: `${BIN} feeds follow ${id}` }]),
      ]),
    };
  },
};

const state = (feed?: Dict): Record<string, string> => (feed ? { name: str(feed.feed_name), about: str(feed.description) || "-", public: feed.is_public ? "yes" : "no", people: String(num(dict(feed.added_users).total_user_count)), topics: String(topics(feed)) } : { name: "(none)" });
const ABOUT: FlagSpec = { name: "about", type: "string", value: "<text>", desc: "What it is for" };
const PEOPLE: FlagSpec = { name: "person", type: "repeat", value: "<@name>", desc: "Somebody in it; repeat the flag for more" };
const TOPICS: FlagSpec = { name: "topic", type: "repeat", value: "<topic>", desc: "A topic in it; repeat the flag for more" };
const PUBLIC: FlagSpec = { name: "public", type: "boolean", desc: "Everybody can see and follow it" };
const idsOf = (names: string[]): Promise<string[]> => Promise.all(names.map(async (name) => str((await loadPerson(name)).pk)));

const create = defineChange(api, {
  spec: { path: "feeds create", summary: "Make a feed of people and topics", positionals: [{ name: "name", desc: "Its name", required: true, variadic: true }], flags: [PEOPLE, TOPICS, ABOUT, PUBLIC], notes: ["At least one person or topic. Without `--public` only you see it", "While a feed has one topic, and that a community, Threads shows it under the community's name; `feeds mine` says the name"], examples: [`${BIN} feeds create robots --person @openai --person @sample_reader --topic robotics`] },
  noDiff: `a new feed has no state before it: \`${BIN} feeds view <id>\` shows it`,
  plan: async (parsed) => {
    const name = parsed.positionals.join(" ").trim();
    const [people, about_] = [flagList(parsed, "person"), flagString(parsed, "about") ?? ""];
    const asked = flagList(parsed, "topic").map((one) => one.replace(/^#/, ""));
    if (!name) usage("the name is missing");
    if (!people.length && !asked.length) usage("a feed needs somebody or something in it", ["Give --person @<name> or --topic <topic>; repeat them for more"]);
    const [user_ids, before] = await Promise.all([idsOf(people), mineNow().then((all) => new Set(all.map((one) => str(one.id))))]);
    const made = (feed: Dict): State => {
      const [id, shown] = [str(feed.id), str(feed.feed_name)];
      return { id, name: shown, ...(shown === name ? {} : { why_this_name: `Threads shows a feed whose one topic is a community under the name of that community; with a second topic or a person it is "${name}" again` }), page: pageOf(id) };
    };
    return {
      target: `a new feed "${name}"`,
      effect: `made with ${some(people.length, "person", "people")} and ${some(asked.length, "topic")}, ${flagBool(parsed, "public") ? "public" : "only for you"}`,
      operation: "feeds-create",
      input: input("feeds-create", { description: about_, feed_name: name, feed_type: "composite_list", has_communities: asked.length > 0, is_public: flagBool(parsed, "public"), topic_names: asked, user_ids }),
      done: `feed "${name}" made`,
      sets: {},
      whole: true,
      check: `${BIN} feeds mine`,
      after: (answer) => made(dict(dict(answer).xdt_text_app_add_interest_feed)),
      next: ({ id }) => [`Read it: \`${BIN} feeds read ${id}\``, `Undo: \`${BIN} feeds delete ${id}\``],
      find: async () => {
        const feed = (await mineNow()).find((one) => !before.has(str(one.id)));
        return feed && { now: made(feed), done: true };
      },
    };
  },
});
const edit = defineChange(api, {
  spec: { path: "feeds edit", summary: "Rename a feed, change what it says, who sees it", positionals: [{ ...FEED, variadic: true }], flags: [{ name: "name", type: "string", value: "<name>", desc: "Its new name" }, ABOUT, { ...PUBLIC, desc: "Everybody can see it" }, { name: "private", type: "boolean", desc: "Only you see it" }, { ...TOPICS, desc: "Its topics from now on, in place of those it has; repeat the flag for more" }], notes: ["What you do not name stays as it is. One person or topic more or less: `feeds add`, `feeds take-out`"], examples: [`${BIN} feeds edit robots --name "robots and drones"`] },
  plan: async (parsed) => {
    const id = await feedId(parsed.positionals.join(" "));
    const feed = await loadFeed(id);
    const [name, says, open, closed] = [flagString(parsed, "name"), flagString(parsed, "about"), flagBool(parsed, "public"), flagBool(parsed, "private")];
    if (open && closed) usage("--public or --private, not both");
    const asked = flagList(parsed, "topic").map((one) => one.replace(/^#/, ""));
    if (name === undefined && says === undefined && !open && !closed && !asked.length) usage("nothing to change", ["Give --name, --about, --topic, --public or --private"]);
    // Threads replaces the whole feed: what is not sent again is gone.
    const had = topics(feed) ? await topicsOf(id) : [];
    const kept = asked.length ? asked : await Promise.all(had.map(topicWord));
    const lost = asked.length ? [] : [...had.filter((_, i) => kept[i] === undefined).map((one) => one.shown), ...(had.length < topics(feed) ? [`${topics(feed) - had.length} that Threads does not name`] : [])];
    if (lost.length) fail("THREADS_ERROR", `nothing was changed: Threads replaces the whole feed, and these topics of ${nameOf(feed)} would be lost: ${lost.join(", ")}`, ["Name all its topics: --topic <topic> once for each"]);
    const now = async (one: Dict): Promise<State> => ({ ...state(one), topics: listed(topics(one) ? await topicsOf(id) : []) });
    const first: State = { ...state(feed), topics: listed(had) };
    const next = { name: name ?? str(feed.feed_name), about: says ?? str(feed.description), public: open || (!closed && Boolean(feed.is_public)) };
    const words = `name "${next.name}", ${next.public ? "public" : "only for you"}${next.about ? `, "${next.about}"` : ""}${asked.length ? `, topics: ${asked.join(", ")}` : ""}`;
    return {
      target: nameOf(feed),
      effect: words,
      operation: "feeds-edit",
      input: input("feeds-edit", { id, description: next.about, feed_name: next.name, is_public: next.public, topic_names: kept, user_ids: peopleIn(feed).map((person) => str(person.pk)) }),
      done: words,
      sets: { name: next.name, about: next.about || "-", public: next.public ? "yes" : "no", people: first.people ?? "0", ...(asked.length ? {} : { topics: listed(had) }) },
      first,
      read: async () => now(await loadFeed(id)),
      settle: true,
      check: `${BIN} feeds view ${id}`,
    };
  },
});
const remove = defineChange(api, {
  spec: { path: "feeds delete", summary: "Delete a feed of yours", positionals: [{ ...FEED, variadic: true }], examples: [`${BIN} feeds delete robots`] },
  plan: async (parsed) => {
    const id = await feedId(parsed.positionals.join(" "));
    const feed = await loadFeed(id);
    return { target: nameOf(feed), effect: "deleted", operation: "feeds-delete", input: input("feeds-delete", { id }), done: `${nameOf(feed)} deleted`, sets: { name: "(none)" }, first: state(feed), read: async () => state((await mineNow()).find((one) => str(one.id) === id)), settle: true, check: `${BIN} feeds mine` };
  },
});

/** One person or one topic into a feed or out of it. */
const member = (path: "add" | "take-out", summary: string): Command =>
  defineChange(api, {
    spec: { path: `feeds ${path}`, summary, positionals: [{ ...FEED, variadic: true }], flags: [{ name: "person", type: "string", value: "<@name>", desc: "Somebody" }, { name: "topic", type: "string", value: "<topic>", desc: "A topic" }], examples: [`${BIN} feeds ${path} robots --person @openai`, `${BIN} feeds ${path} robots --topic robotics`] },
    plan: async (parsed) => {
      const [given, topic] = [flagString(parsed, "person"), flagString(parsed, "topic")?.replace(/^#/, "")];
      if (Boolean(given) === Boolean(topic)) usage("name one person or one topic", ["Give --person @<name> or --topic <topic>"]);
      const id = await feedId(parsed.positionals.join(" "));
      const [feed, person] = await Promise.all([loadFeed(id), given ? loadPerson(given) : undefined]);
      const what = person ? at(person) : `the topic "${topic}"`;
      const adds = path === "add";
      const same = (one: { shown: string }): boolean => squeezed(one.shown) === squeezed(topic ?? "");
      const had = topic && !adds && topics(feed) ? (await topicsOf(id)).find(same) : undefined;
      // With one topic left, and that a community, Threads takes the name of the community for the feed.
      const now = async (one: Dict): Promise<State> => ({ name: str(one.feed_name), [what]: (person ? peopleIn(one).some((other) => str(other.pk) === str(person.pk)) : topics(one) > 0 && (await topicsOf(id)).some(same)) ? "in" : "out" });
      const first = await now(feed);
      const wanted = adds ? "in" : "out";
      const operation = adds ? "feeds-add" : "feeds-take-out";
      return {
        target: nameOf(feed),
        effect: `${what} ${adds ? "added" : "taken out"}`,
        operation,
        input: input(operation, { feed_id: id, keyword: (had && (await topicWord(had))) ?? topic ?? "", user_id: person ? str(person.pk) : "" }),
        done: `${what} ${adds ? "added" : "taken out"}`,
        sets: { [what]: wanted },
        first,
        read: async () => now(await loadFeed(id)),
        settle: true,
        noop: () => (first[what] === wanted ? `${what} is ${adds ? "in it already" : "not in it"}` : undefined),
        check: `${BIN} feeds view ${id}`,
        help: [`Undo: \`${BIN} feeds ${adds ? "take-out" : "add"} ${id} ${person ? `--person ${at(person)}` : `--topic ${word(topic ?? "")}`}\``],
      };
    },
  });
const following = (path: "follow" | "unfollow", summary: string): Command =>
  defineChange(api, {
    spec: { path: `feeds ${path}`, summary, positionals: [FEED], examples: [`${BIN} feeds ${path} https://www.threads.com/custom_feed/17943625692123993/`] },
    plan: async (parsed) => {
      const id = await feedId(parsed.positionals[0]);
      const feed = await loadFeed(id);
      if (feed.is_viewer_owner) usage(`${nameOf(feed)} is yours`, [`Delete it: \`${BIN} feeds delete ${id}\``]);
      const now = (one: Dict): Record<string, string> => ({ following: one.is_following ? "yes" : "no" });
      const [first, wanted] = [now(feed), path === "follow" ? "yes" : "no"];
      return { target: `${nameOf(feed)} by ${at(dict(feed.feed_owner))}`, effect: `following: ${wanted}`, operation: `feeds-${path}` as const, input: input(`feeds-${path}`, { interestFeedID: id }), done: `following: ${wanted}`, sets: { following: wanted }, first, read: async () => now(await loadFeed(id)), settle: true, noop: () => (first.following === wanted ? `following already: ${wanted}` : undefined), check: `${BIN} feeds view ${id}` };
    },
  });

const feeds: Group = {
  name: "feeds",
  summary: "Feeds of your own: people and topics under a name",
  subcommands: { mine, read, view: about, create, edit, delete: remove, add: member("add", "Add a person or a topic to a feed"), "take-out": member("take-out", "Take a person or a topic out of a feed"), follow: following("follow", "Follow a public feed of somebody"), unfollow: following("unfollow", "Stop following somebody's feed") },
  fallback: "read",
};
export default feeds;
