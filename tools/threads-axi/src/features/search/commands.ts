import { dict, dicts, flagString, isDict, num, str, usage, type Command, type Dict, type Group } from "axi-site-kit";
import { at, BIN, communityName, HOME, OPEN_PERSON, PERSON_COLUMNS, personRow, nodes } from "../../format.ts";
import { defineList, repeat, tabRow, word } from "../../listing.ts";
import { definePosts } from "../../posts.ts";
import { ORDER } from "../../talk.ts";
import { ask } from "./api.ts";

/** The search page: posts in two orders, people, and what the search box suggests. */
const WORDS = { name: "words", desc: "What to look for", required: true, variadic: true };
const wordsOf = (given: string[]): string => given.join(" ").trim() || usage("the search words are missing");
const pageOf = (words: string, tail = ""): string => `${HOME}/search?q=${encodeURIComponent(words)}&serp_type=default${tail}`;
const tabs = (words: string, current: string): string => tabRow(current, [["Top", `search posts ${word(words)}`], ["Recent", `search posts ${word(words)} --order recent`], ["Profiles", `search people ${word(words)}`], ["Suggestions", `search suggest ${word(words)}`], ["Communities", `communities find ${word(words)}`]]);

/** The variables of the search page; a community is the same page about one topic. */
export const searchFor = (query: string, { recent = false, topic = "", cursor }: { recent?: boolean; topic?: string; cursor?: string | null }): Dict => ({
  query,
  recent: recent ? 1 : 0,
  first: 10,
  last: null,
  after: cursor ?? null,
  before: null,
  meta_place_id: null,
  pinned_ids: null,
  power_search_info: null,
  requested_subtab: null,
  search_surface: topic ? "tags" : "default",
  serp_session_id: null,
  tagID: topic || null,
  trend_fbid: null,
});

const posts = definePosts(
  {
    path: "search posts",
    summary: "Posts by their words",
    per: "about 10 posts",
    positionals: [WORDS],
    flags: [ORDER],
    notes: ["Both orders are those of the page; for many words Threads gives the same posts in both", "Threads offers no search by person, date or media to this account. The newest posts of one person: `people posts @<name> --full`"],
    examples: [`${BIN} search posts "agent tools"`, `${BIN} search posts "agent tools" --order recent --limit 50`],
  },
  async (parsed) => {
    const words = wordsOf(parsed.positionals);
    const recent = flagString(parsed, "order") === "recent";
    return {
      list: `search ${recent ? "recent" : "top"} ${words}`,
      view: `posts about "${words}", ${recent ? "the tab Recent" : "the tab Top"}`,
      ask: (cursor) => ask("search-posts", searchFor(words, { recent, cursor })),
      from: (answer) => answer.searchResults,
      page: pageOf(words, recent ? "&filter=recent" : ""),
      tabs: tabs(words, recent ? "Recent" : "Top"),
      command: `${BIN} search posts ${word(words)}${repeat(parsed, ["order"])}`,
      extra: (answer): Dict => {
        const topic = dict(dict(answer.searchResults).tag_info);
        return topic.is_community ? { community_of_this_name: `${communityName(topic)}: \`${BIN} communities read ${word(str(topic.display_name))}\`` } : {};
      },
    };
  },
);

const peopleFor = (query: string, first: number): Promise<Dict> => ask("search-people", { first, query, hide_unconnected_private: false, is_internal_user: false, should_fetch_fediverse_profiles: true, should_fetch_friendship_status: true, should_fetch_ig_inactive_on_text_app: false, should_fetch_location_badge: false, should_fetch_mention_restriction: false });
const peopleIn = (answer: Dict): Dict[] => nodes(answer.xdt_api__v1__users__search_connection);
const people = defineList(
  { path: "search people", summary: "People by name", name: "people", noun: "person", nouns: "people", per: "up to 50 people", columns: PERSON_COLUMNS, positionals: [WORDS], examples: [`${BIN} search people anthropic`] },
  async (parsed, full) => {
    const words = wordsOf(parsed.positionals);
    return {
      list: `search people ${words}`,
      view: `people for "${words}", best first`,
      ask: () => peopleFor(words, 50),
      rows: (answer) => peopleIn(answer).map((person) => personRow(person, full)),
      page: `${HOME}/search?q=${encodeURIComponent(words)}&serp_type=profiles`,
      tabs: tabs(words, "Profiles"),
      open: OPEN_PERSON,
      command: `${BIN} search people ${word(words)}`,
    };
  },
);

const suggest = defineList(
  { path: "search suggest", summary: "What the search box suggests while one types", name: "suggestions", noun: "suggestion", per: "all of them", columns: ["kind", "name", "posts", "open"], positionals: [WORDS], examples: [`${BIN} search suggest clau`] },
  async (parsed) => {
    const words = wordsOf(parsed.positionals);
    return {
      list: `search suggest ${words}`,
      view: `suggestions for "${words}"`,
      // The box asks both at once, and shows the words above the people.
      ask: async () => {
        const [found, who] = await Promise.all([ask("search-words", { has_communities: true, has_favicons: false, query: words }), peopleFor(words, 10)]);
        return { ...found, ...who };
      },
      rows: (answer) => [
        ...dicts(dict(answer.xdt_api__v1__text_feed__keyword_search).keywords).map((one) => {
          const community = isDict(one.tag_community_info);
          return { id: str(one.name), kind: community ? "community" : "words", name: "-", posts: num(one.post_count_recent) || "-", open: `${BIN} ${community ? "communities read" : "search posts"} ${word(str(one.name))}` };
        }),
        ...peopleIn(answer).map((one) => ({ id: at(one), kind: "person", name: str(one.full_name) || "-", posts: "-", open: `${BIN} people view ${at(one)}` })),
      ],
      page: HOME,
      tabs: tabs(words, "Suggestions"),
      open: "the command in `open`",
      command: `${BIN} search suggest ${word(words)}`,
    };
  },
);

const search: Group = { name: "search", summary: "Posts by words, people by name", subcommands: { posts, people, suggest } satisfies Record<string, Command>, fallback: "posts" };
export default search;
