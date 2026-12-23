import { dict, str, type Group } from "axi-site-kit";
import { BIN, HOME, nextOf, nodes, OPEN_PERSON, PERSON_COLUMNS, personRow, short } from "../../format.ts";
import { defineList, tabRow } from "../../listing.ts";
import { ask } from "./api.ts";

/** What the search page shows before anything is typed. */
const tabs = (current: string): string => tabRow(current, [["Trending now", "explore trends"], ["Follow suggestions", "explore people"], ["Communities", "communities explore"], ["Search", 'search posts "<words>"']]);

const trends = defineList({ path: "explore trends", summary: "What many talk about now, as Threads sums it up", name: "trends", noun: "trend", per: "all of them", columns: ["title", "about", "posts"], notes: ["Threads has trends only in some countries; elsewhere the list is empty"], examples: [`${BIN} explore trends`] }, async (_parsed, full) => ({
  list: "explore trends",
  view: "trending now, in the order of the page",
  ask: () => ask("explore-trends"),
  rows: (answer) =>
    nodes(answer.trends).map((node) => {
      const one = { ...node, ...dict(node.trend) };
      return { id: str(one.query) || str(one.title) || str(one.name) || str(one.id), title: str(one.title) || str(one.name) || "-", about: short(one.summary ?? one.description ?? one.subtitle, full), posts: str(one.post_count) || str(one.media_count) || "-" };
    }),
  page: `${HOME}/search`,
  tabs: tabs("Trending now"),
  open: `${BIN} search posts "<id>"`,
  command: `${BIN} explore trends`,
  emptyScope: "for this account and country",
}));
const people = defineList({ path: "explore people", summary: "People Threads suggests to follow", name: "people", noun: "person", nouns: "people", per: "about 10 people", columns: [...PERSON_COLUMNS, "bio"], examples: [`${BIN} explore people --limit 30`] }, async (_parsed, full) => ({
  list: "explore people",
  view: "people Threads suggests to follow",
  ask: (after) => ask("explore-people", { first: 10, after, before: null, last: null, forced_user_ids: null }),
  rows: (answer) => nodes(answer.recommendedUsers).map((person) => personRow(person, full)),
  next: (answer) => nextOf(answer.recommendedUsers),
  page: `${HOME}/search`,
  tabs: tabs("Follow suggestions"),
  open: OPEN_PERSON,
  command: `${BIN} explore people`,
}));
const explore: Group = { name: "explore", summary: "Trends, and people Threads suggests", subcommands: { trends, people }, fallback: "trends" };
export default explore;
