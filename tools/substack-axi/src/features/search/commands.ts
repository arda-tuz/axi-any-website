import { dict, dicts, flagString, str, usage, view, type Command, type Dict, type FlagSpec, type Group, type Parsed } from "axi-site-kit";
import { BIN, feedRow, HOME, OPEN_ITEM, personRow, postRow, pubKey, pubRow, short, when, type Row } from "../../format.ts";
import { defineList, repeat, tabRow, word } from "../../listing.ts";
import { api } from "./api.ts";

/** The search page (`/search/<words>`) and its tabs. */
const WORDS = { name: "words", desc: "What to look for", required: true, variadic: true };
const TABS: Array<[string, string]> = [["Top", "search top"], ["Recent", "search recent"], ["Posts", "search posts"], ["People", "search people"], ["Publications", "search pubs"], ["Podcasts", "search podcasts"]];
const wordsOf = (parsed: Parsed): string => parsed.positionals.join(" ").trim() || usage("the search words are missing");

interface Tab {
  sub: string;
  tab: string;
  /** What the page's address calls it. */
  searching: string;
  summary: string;
  name: string;
  noun: string;
  nouns?: string;
  per: string;
  columns: string[];
  more?: string[];
  order: string;
  open: string;
  flags?: FlagSpec[];
  ask: (query: Record<string, string>, cursor: string | null) => Promise<unknown>;
  rows: (page: Dict, full: boolean) => Array<Row | undefined>;
  /** The cursor below; pages by number count on from the one just read. */
  next: (page: Dict) => string | undefined;
  notes?: string[];
}
const mixed = ["by", "at", "text", "has", "likes", "replies", "restacks", "you", "why"];
const byCursor = (page: Dict): string => str(page.nextCursor);
/** Pages by number: the answer does not say which it is, so the number goes along with it. */
const numbered = async (page: string | null, ask: (page: string) => Promise<unknown>): Promise<unknown> => ({ ...dict(await ask(page ?? "0")), at: Number(page ?? 0) });
const byNumber = (page: Dict): string | undefined => (page.more ? String(Number(page.at) + 1) : undefined);

const searchList = (about: Tab): Command =>
  defineList(
    { path: `search ${about.sub}`, summary: about.summary, name: about.name, noun: about.noun, ...(about.nouns ? { nouns: about.nouns } : {}), per: about.per, columns: about.columns, ...(about.more ? { more: about.more } : {}), positionals: [WORDS], ...(about.flags ? { flags: about.flags } : {}), ...(about.notes ? { notes: about.notes } : {}), examples: [`${BIN} search ${about.sub} "language models"${about.sub === "posts" ? " --since week" : ""}`] },
    async (parsed, full) => {
      const words = wordsOf(parsed);
      const query: Record<string, string> = { query: words };
      for (const flag of about.flags ?? []) if (flagString(parsed, flag.name)) query[flag.name] = flagString(parsed, flag.name) as string;
      return {
        list: `search ${about.sub} ${JSON.stringify(query)}`,
        view: view(`${about.nouns ?? `${about.noun}s`} for "${words}"`, about.order),
        ask: (cursor) => about.ask(query, cursor),
        rows: (page) => about.rows(page, full),
        next: about.next,
        page: `${HOME}/search/${encodeURIComponent(words)}?searching=${about.searching}`,
        tabs: tabRow(about.tab, TABS.map(([name, command]) => [name, `${command} ${word(words)}`])),
        open: about.open,
        command: `${BIN} search ${about.sub} ${word(words)}${repeat(parsed, (about.flags ?? []).map((flag) => flag.name))}`,
        emptyScope: `for "${words}"`,
      };
    },
  );

/** The tab Top mixes everything: people and publications stand among the posts and notes. */
function topRow(item: Dict, full: boolean): Row | undefined {
  const row = feedRow(item, full);
  if (row) return row;
  const person = dict(item.user ?? item.profile);
  if (person.id) return { id: personRow(person).id, by: str(person.name), at: "-", text: short(person.bio, full), has: "person", likes: "-", replies: "-", restacks: "-", you: personRow(person).you, why: "-" };
  const publication = dict(item.publication);
  if (publication.id) return { id: pubKey(publication), by: pubRow(publication).by, at: "-", text: `${str(publication.name)}: ${short(publication.hero_text, full)}`, has: "publication", likes: "-", replies: "-", restacks: "-", you: "-", why: "-" };
  return undefined;
}

const SINCE = ["day", "week", "month", "year"];
const top = searchList({ sub: "top", tab: "Top", searching: "top", summary: "The best hits of every kind", name: "items", noun: "hit", per: "about 20 hits", columns: mixed, order: "best first", open: `${OPEN_ITEM}, \`${BIN} people view <id>\` for @..., \`${BIN} pub view <id>\` for a publication`, ask: (query, cursor) => api.call("search-top", { query: { ...query, ...(cursor ? { cursor } : {}) } }), rows: (page, full) => dicts(page.items).flatMap((item) => (Array.isArray(item.results) ? dicts(item.results) : [item])).map((item) => topRow(item, full)), next: byCursor });
const recent = searchList({ sub: "recent", tab: "Recent", searching: "recent", summary: "The newest notes and posts with these words", name: "items", noun: "hit", per: "about 20 hits", columns: mixed, order: "newest first", open: OPEN_ITEM, ask: (query, cursor) => api.call("search-recent", { query: { ...query, ...(cursor ? { cursor } : {}) } }), rows: (page, full) => dicts(page.items).map((item) => feedRow(item, full)), next: byCursor });
const posts = searchList({
  sub: "posts",
  tab: "Posts",
  searching: "all_posts",
  summary: "Posts with these words, in all publications or in yours",
  name: "posts",
  noun: "post",
  per: "20 posts",
  columns: ["in", "by", "at", "title", "subtitle", "for", "words", "likes", "comments", "you"],
  more: ["kind", "restacks"],
  order: "best first",
  open: `${BIN} post view <id>`,
  flags: [
    { name: "in", type: "string", value: "<where>", desc: "all (default), or subscribed: only publications you subscribe to", choices: ["all", "subscribed"] },
    { name: "since", type: "string", value: "<time>", desc: "Not older than a day, week, month or year", choices: SINCE },
    { name: "language", type: "string", value: "<code>", desc: "Only posts in this language: en, tr, de, ..." },
  ],
  ask: ({ in: where, since, ...query }, page) => numbered(page, (at) => api.call("search-posts", { query: { ...query, page: at, filter: where ?? "all", ...(since ? { dateRange: since } : {}) } })),
  rows: (page, full) => dicts(page.results).map((post) => postRow(post, dicts(page.publications).find((one) => one.id === post.publication_id), full)),
  next: byNumber,
});
const people = searchList({ sub: "people", tab: "People", searching: "profile", summary: "People by name, handle or bio", name: "people", noun: "person", nouns: "people", per: "20 people", columns: ["name", "writes", "bio", "subscribers", "you"], order: "best first", open: `${BIN} people view <id>`, ask: (query, page) => numbered(page, (at) => api.call("search-people", { query: { ...query, page: at } })), rows: (page) => dicts(page.results).map(personRow), next: byNumber });
const pubs = searchList({ sub: "pubs", tab: "Publications", searching: "publication", summary: "Publications by name or subject", name: "publications", noun: "publication", per: "20 publications", columns: ["name", "by", "about", "subscribers", "address"], more: ["number"], order: "best first", open: `${BIN} pub view <id>`, ask: (query, page) => numbered(page, (at) => api.call("search-pubs", { query: { ...query, page: at } })), rows: (page, full) => dicts(page.results).map((one) => ({ ...pubRow(one, full), number: str(one.id) })), next: byNumber });
const podcasts = searchList({
  sub: "podcasts",
  tab: "Podcasts",
  searching: "podcast",
  summary: "Podcasts and their episodes",
  name: "podcasts",
  noun: "podcast hit",
  per: "about 20 hits",
  columns: ["kind", "title", "by", "about", "newest"],
  order: "best first",
  open: `${BIN} pub view <id> for a show, \`${BIN} post view <id>\` for an episode (p-...)`,
  ask: (query, cursor) => api.call("search-podcasts", { query: { ...query, ...(cursor ? { cursor } : {}) } }),
  rows: (page, full) =>
    dicts(page.results).map((hit) => {
      const show = dict(hit.podcast);
      const post = dict(hit.post ?? hit.episode);
      if (post.id) return { id: `p-${str(post.id)}`, kind: "episode", title: str(post.title), by: pubKey(dict(hit.publication)), about: short(post.subtitle ?? post.description, full), newest: when(post.post_date) };
      const last = dicts(hit.latest_episodes)[0];
      return { id: pubKey(dict(hit.publication)), kind: str(hit.type, "show"), title: str(show.title), by: str(show.byline) || str(show.publicationName), about: short(show.description, full), newest: last ? `p-${str(last.id)} "${str(last.title)}" ${when(last.post_date)}` : "-" };
    }),
  next: byCursor,
});

const trending = defineList(
  { path: "search trending", summary: "What people look for right now, and what it is about", name: "searches", noun: "search", nouns: "searches", per: "all of them", columns: ["title", "about", "topic", "since"], flags: [{ name: "words", type: "string", value: "<beginning>", desc: "Suggestions for words that begin like this" }], examples: [`${BIN} search trending`, `${BIN} search trending --words robo`] },
  async (parsed, full) => ({
    list: `search trending ${flagString(parsed, "words") ?? ""}`,
    view: view("what is being looked for on Substack", "as the search page orders it"),
    ask: () => api.call("search-trending", { query: { query: flagString(parsed, "words") ?? "" } }),
    rows: (page) => dicts(page.suggestedSearches).map((one) => ({ id: str(one.query), title: str(one.title, "-"), about: short(one.long_description ?? one.description, full, 300), topic: str(one.category, "-"), since: when(one.firstTrendingAt) })),
    page: `${HOME}/search`,
    open: `${BIN} search recent "<id>"`,
    command: `${BIN} search trending${repeat(parsed, ["words"])}`,
  }),
);

const search: Group = { name: "search", summary: "Search notes, posts, people, publications and podcasts", subcommands: { top, recent, posts, people, pubs, podcasts, trending }, fallback: "top" };
export default search;
