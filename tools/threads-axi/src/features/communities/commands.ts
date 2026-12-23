import { dict, dicts, flagString, head, moves, num, place, str, view, type Command, type Dict, type Group } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { COMMUNITY, communityPage, found, loadCommunity, ownIn, row } from "../../community.ts";
import { BIN, communityName, HOME, nextOf, nodes, OPEN_PERSON, PERSON_COLUMNS, personRow, who } from "../../format.ts";
import { defineList, repeat, tabRow, word } from "../../listing.ts";
import { definePosts } from "../../posts.ts";
import { site } from "../../site.ts";
import { ORDER } from "../../talk.ts";
import { searchFor } from "../search/commands.ts";
import { api, ask, input } from "./api.ts";

/** Communities: the own ones, finding, reading, members, joining and leaving. */
const OPEN = `${BIN} communities read <id>`;
const COLUMNS = ["title", "members", "new_posts", "you"];
const idsOf = (own: Dict[]): Set<string> => new Set(own.map((one) => str(one.id)));
const tabs = (current: string): string => tabRow(current, [["Yours", "communities mine"], ["Explore", "communities explore"], ["Find", 'communities find "<words>"']]);
const nameOf = (one: Dict): string => str(one.display_name) || str(one.name);
const oneTabs = (one: Dict, current: string): string => tabRow(current, [["Top", `communities read ${word(nameOf(one))}`], ["Recent", `communities read ${word(nameOf(one))} --order recent`], ["About", `communities view ${word(nameOf(one))}`], ["Members", `communities members ${word(nameOf(one))}`]]);

const list = (path: "mine" | "explore", summary: string): Command =>
  defineList({ path: `communities ${path}`, summary, name: "communities", noun: "community", nouns: "communities", per: "all of them", columns: COLUMNS, examples: [`${BIN} communities ${path}`] }, async () => ({
    list: `communities ${path}`,
    view: path === "mine" ? "communities you are a member of" : "communities Threads suggests",
    ask: () => ask("communities-page"),
    rows: (answer) => (path === "mine" ? ownIn(answer) : nodes(answer.xdt_community_discovery_connection)).map((one) => row(one, idsOf(ownIn(answer)))),
    page: `${HOME}/communities/`,
    tabs: `${tabs(path === "mine" ? "Yours" : "Explore")}; ${homeTabs("")}`,
    open: OPEN,
    command: `${BIN} communities ${path}`,
    ...(path === "mine" ? { emptyScope: "joined yet" } : {}),
  }));

const find = defineList(
  { path: "communities find", summary: "Communities by words", name: "communities", noun: "community", nouns: "communities", per: "all of them", columns: COLUMNS, positionals: [{ name: "words", desc: "What it is about", required: true, variadic: true }], examples: [`${BIN} communities find claude`] },
  async (parsed) => {
    const words = parsed.positionals.join(" ");
    const own = idsOf(ownIn(await ask("communities-page")));
    return { list: `communities find ${words}`, view: `communities for "${words}", best first`, ask: () => ask("communities-find", { query: words }), rows: (answer) => found(answer).map((one) => row(one, own)), page: `${HOME}/communities/`, tabs: tabs("Find"), open: OPEN, command: `${BIN} communities find ${word(words)}` };
  },
);

const read = definePosts({ path: "communities read", summary: "The posts of a community", per: "about 10 posts", positionals: [COMMUNITY], flags: [ORDER], examples: [`${BIN} communities read aithreads`, `${BIN} communities read aithreads --order recent --limit 40`] }, async (parsed) => {
  const { one } = await loadCommunity(parsed.positionals);
  const recent = flagString(parsed, "order") === "recent";
  return {
    list: `community ${str(one.id)} ${recent}`,
    view: `posts in ${communityName(one)}, ${recent ? "newest first" : "as Threads ranks them"}`,
    ask: (cursor) => ask("communities-posts", searchFor(nameOf(one), { recent, topic: str(one.id), cursor })),
    from: (answer) => answer.searchResults,
    page: communityPage(one),
    tabs: oneTabs(one, recent ? "Recent" : "Top"),
    command: `${BIN} communities read ${word(nameOf(one))}${repeat(parsed, ["order"])}`,
    help: [`Write there: \`${BIN} write post --topic ${word(nameOf(one))} --text "<text>"\``],
  };
});

const about: Command = {
  spec: { path: "communities view", screen: "item", summary: "What a community is, and whether you are in it", positionals: [COMMUNITY], examples: [`${BIN} communities view aithreads`] },
  run: async (parsed) => {
    const { one, own } = await loadCommunity(parsed.positionals);
    const inside = own.some((other) => other.id === one.id);
    const name = word(nameOf(one));
    return {
      ...head(view(`the community ${communityName(one)}`), { page: communityPage(one), tabs: oneTabs(one, "About") }),
      community: { id: nameOf(one), title: str(one.tag_cluster_name) || "-", members: num(one.users_with_tag_count), ...(dicts(one.community_notable_users).length ? { known_members: dicts(one.community_notable_users).map(who) } : {}), you: inside ? "member" : "not a member" },
      ...place(site, nameOf(one)),
      ...moves([
        { action: "read its posts", command: `${BIN} communities read ${name}` },
        { action: "see its members", command: `${BIN} communities members ${name}` },
        { action: "write a post there", command: `${BIN} write post --topic ${name} --text "<text>"` },
        inside ? { action: "leave", command: `${BIN} communities leave ${name}` } : { action: "join", command: `${BIN} communities join ${name}` },
      ]),
    };
  },
};
const members = defineList({ path: "communities members", summary: "Who is in a community", name: "people", noun: "person", nouns: "people", per: "20 people", columns: PERSON_COLUMNS, positionals: [COMMUNITY], examples: [`${BIN} communities members aithreads --limit 40`] }, async (parsed, full) => {
  const { one } = await loadCommunity(parsed.positionals);
  return {
    list: `community members ${str(one.id)}`,
    view: `members of ${communityName(one)}, as Threads orders them`,
    ask: (after) => ask("communities-members", { tagName: nameOf(one), first: 20, after, championsAfter: null, championsFirst: 0 }),
    rows: (answer) => nodes(dict(answer.tagData).community_members_connection).map((person) => personRow(person, full)),
    next: (answer) => nextOf(dict(answer.tagData).community_members_connection),
    total: () => num(one.users_with_tag_count),
    page: communityPage(one),
    tabs: oneTabs(one, "Members"),
    open: OPEN_PERSON,
    command: `${BIN} communities members ${word(nameOf(one))}`,
  };
});

/** Joining adds one; leaving sends the list of those that stay. */
const change = (path: "join" | "leave", summary: string): Command =>
  defineChange(api, {
    spec: { path: `communities ${path}`, summary, positionals: [COMMUNITY], notes: ["Your communities stand on your profile"], examples: [`${BIN} communities ${path} aithreads`] },
    plan: async (parsed) => {
      const { one, own } = await loadCommunity(parsed.positionals);
      const state = (all: Dict[]): Record<string, string> => ({ member: all.some((other) => other.id === one.id) ? "yes" : "no" });
      const wanted = path === "join" ? "yes" : "no";
      const first = state(own);
      return {
        target: `the community ${communityName(one)}`,
        effect: `member: ${wanted}`,
        operation: path === "join" ? "communities-join" : "communities-set",
        input: path === "join" ? input("communities-join", { tag_name: nameOf(one) }) : input("communities-set", { profile_tags: own.filter((other) => other.id !== one.id).map((other) => str(other.display_name) || str(other.name)) }),
        done: `member: ${wanted}`,
        sets: { member: wanted },
        first,
        read: async () => state(ownIn(await ask("communities-page"))),
        settle: true,
        noop: () => (first.member === wanted ? `member already: ${wanted}` : undefined),
        check: `${BIN} communities mine`,
        help: [`Undo: \`${BIN} communities ${path === "join" ? "leave" : "join"} ${word(nameOf(one))}\``],
      };
    },
  });

const communities: Group = {
  name: "communities",
  summary: "Communities: yours, finding, reading, members, joining",
  subcommands: { mine: list("mine", "The communities you are in"), explore: list("explore", "Communities Threads suggests to you"), find, view: about, read, members, join: change("join", "Join a community"), leave: change("leave", "Leave a community") },
  fallback: "read",
};
export default communities;
