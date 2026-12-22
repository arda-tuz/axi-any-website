import { cursorView, dict, dicts, empty, flagBool, head, num, pageFlags, pagePaging, plural, str, usage, view, type Command, type Dict, type Group, type Output, type Surroundings } from "axi-site-kit";
import { OPEN_PERSON, OPEN_POST, tabRow, X } from "../../around.ts";
import { called, shell } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { peopleIn, personLines } from "../../people-list.ts";
import { readUser, whyNothing } from "../../person.ts";
import { limitAgain } from "../../place.ts";
import { chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { searchInput, SEARCH_LIMIT, type Product } from "../../search.ts";
import { postsIn } from "../../timeline.ts";
import { reading, walk } from "../../walk.ts";
import { api } from "./api.ts";
import { askedFor, FOLLOWED, WORD_FLAGS, type Asked } from "./words.ts";

/** The search page of X: its tabs Top, Latest, Media and People, and the suggestions of the box. */
const BIN = "x-axi";
const MAX = 1000;

const results = (text: string, product: Product) => (cursor: string | null): Promise<unknown> => api.call("search-results", searchInput(text, product, cursor));
/** The tabs of the search page for one text. X's own tab Lists is `lists find`. */
const place = (text: string, tab: "Top" | "Latest" | "Media" | "People"): Surroundings => {
  const query = shell(text);
  return {
    page: `${X}/search?${new URLSearchParams({ q: text, ...{ Top: {}, Latest: { f: "live" }, Media: { f: "media" }, People: { f: "user" } }[tab] }).toString().replaceAll("+", "%20")}`,
    tabs: tabRow(tab, [["Top", `${BIN} search posts ${query}`], ["Latest", `${BIN} search posts ${query} --latest`], ["People", `${BIN} search people ${query}`], ["Media", `${BIN} search posts ${query} --media-tab`], ["Lists", `${BIN} lists find ${query}`]]),
    open: tab === "People" ? OPEN_PERSON : OPEN_POST,
  };
};
/** X finds nothing for an account that does not exist, too, and does not say so. */
const checkNames = async ({ names }: Asked): Promise<string[]> => (await Promise.all(names.map(readUser))).flatMap(whyNothing);

const TABS: Record<"Top" | "Latest" | "Media", { order: string; flag: string }> = {
  Top: { order: "tab Top: X's own choice and order", flag: "" },
  Latest: { order: "tab Latest: newest first", flag: " --latest" },
  Media: { order: "tab Media: X's own choice of posts with pictures or videos", flag: " --media-tab" },
};

const posts: Command = {
  spec: {
    path: "search posts",
    screen: "list",
    summary: "Search posts by words, phrases, people, days, language, media and likes; X's best matches, or with --latest the newest first",
    positionals: [{ name: "words", desc: "All of these words. X's own search words may stand among them", variadic: true }],
    flags: [
      { name: "latest", type: "boolean", desc: "The tab Latest: everything that fits, newest first (without it: the tab Top, X's own choice)" },
      { name: "media-tab", type: "boolean", desc: "The tab Media: X's own choice of posts with pictures or videos. For all of them in order: --with media --latest" },
      ...WORD_FLAGS,
      FOLLOWED,
      ...shapeFlags(),
      ...pageFlags("about 20 posts, 50 of the tab Media"),
    ],
    notes: [
      "`searched_for` is the text that X got. The same text can be given as the words: 'mars (from:nasa OR from:esa) min_faves:100 -filter:replies'",
      "The shell takes quotes away: for words in exactly this order use --exact, or '\"full moon\"'. A #tag or a $name wants quotes too, and a word to leave out goes into --without",
      "Top ends early. Latest goes back year by year, so it has no --all: name the days with --since and --until, or a --limit",
      `One request for 20 posts. ${SEARCH_LIMIT}`,
      "Reposts are never found. Times are UTC",
      LINK_NOTE,
    ],
    examples: [`${BIN} search posts mars rover --latest --limit 40`, `${BIN} search posts --exact "full moon" --from @sample_agency --since 2026-01-01 --with photos`, `${BIN} search posts --any "ai,machine learning" --lang tr --min-likes 100 --replies none`, `${BIN} search posts 'mars (from:sample_agency OR from:sample_writer) -filter:links'`],
  },
  run: async (parsed) => {
    const [latest, media] = [flagBool(parsed, "latest"), flagBool(parsed, "media-tab")];
    if (latest && media) usage("--latest and --media-tab are two tabs: for posts with media, newest first, use --with media --latest");
    const { limit, after } = pagePaging(parsed, MAX);
    const { full, fields, again: shape } = shapeOf(parsed);
    const asked = await askedFor(parsed);
    const tab = latest ? "Latest" : media ? "Media" : "Top";
    const read = await walk({ list: `search ${tab} ${asked.text}`, limit, after, items: postsIn, ask: results(asked.text, tab) });
    const blocks = !read.rows.length && after === undefined ? await checkNames(asked) : [];
    const query = shell(asked.text);
    return postsView({
      name: "posts",
      noun: "post",
      view: view("posts found by X's search", TABS[tab].order),
      rows: chosen(await postLines(read.rows, full), fields),
      after,
      next: read.next,
      emptyScope: `for this text on the tab ${tab}`,
      ...place(asked.text, tab),
      moreCommand: `${BIN} search posts ${query}${TABS[tab].flag}${shape}${limitAgain(limit)}`,
      extra: { searched_for: asked.text, ...(blocks.length ? { why_nothing: blocks.join("; ") } : {}), ...reading(read), ...(await looked(parsed, read.rows)) },
      help: [
        ...(tab === "Latest" ? [] : ["The tab Latest has everything that fits, newest first"]),
        ...(read.rows.length ? [] : ["Fewer words or days find more; X searches for every word that is given"]),
      ],
    });
  },
};

const people: Command = {
  spec: {
    path: "search people",
    screen: "list",
    summary: "Search people by name, handle and the words about themselves",
    positionals: [{ name: "words", desc: "A name, a part of it, or words of the bio", required: true, variadic: true }],
    flags: [FOLLOWED, ...pageFlags("20 people")],
    notes: ["When you know the handle, `x-axi people @name` opens the profile at once", `One request for 20 people. ${SEARCH_LIMIT}`, "This list of X has no numbers of followers"],
    examples: [`${BIN} search people space agency`, `${BIN} search people 'sample writer' --followed`],
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, MAX);
    const asked = await askedFor(parsed);
    const read = await walk({ list: `search People ${asked.text}`, limit, after, items: peopleIn, ask: results(asked.text, "People") });
    const query = shell(asked.text);
    return cursorView({
      name: "accounts",
      noun: "account",
      view: view("people found by X's search", "tab People: X's own order"),
      rows: personLines(read.rows),
      after,
      next: read.next,
      emptyScope: "for this text",
      ...place(asked.text, "People"),
      moreCommand: `${BIN} search people ${query}${limitAgain(limit)}`,
      extra: { searched_for: asked.text, ...reading(read) },
      help: read.rows.length ? [] : [`Run \`${BIN} search posts ${query}\` for posts with these words`],
    });
  },
};

const money = (value: unknown): string => {
  const { units, nanos, currency_code } = dict(value);
  return str(units) ? `${(Number(units) + num(nanos) / 1e9).toFixed(2)} ${str(currency_code)}` : "";
};
interface Offer {
  kind: string;
  what: string;
  detail: string;
}
const offer = (kind: string, what: string, ...detail: string[]): Offer => ({ kind, what, detail: detail.filter(Boolean).join(", ") || "-" });
function personOffer(user: Dict): Offer {
  const mark = dict(user.verification);
  const relation = dict(user.relationship_perspectives);
  return offer("person", called(user), str(mark.verified_type).toLowerCase() || (mark.is_blue_verified === true ? "verified" : ""), dict(user.privacy).protected === true ? "protected" : "", user.is_following === true ? "you follow it" : "", relation.followed_by === true ? "follows you" : "");
}
function suggestion(item: Dict): Offer {
  if (item.__typename === "TypeaheadQuerySuggestionItem") return offer("search", str(item.query));
  if (item.__typename === "TypeaheadUserItem") return personOffer(dict(dict(item.user_results).result));
  if (item.__typename === "TypeaheadEventItem") {
    const event = dict(item.live_event);
    return offer("event", str(dict(event.basic_data).name), str(dict(event.basic_data).category), str(event.rest_id) && `https://x.com/i/events/${str(event.rest_id)}`);
  }
  if (item.__typename === "TypeaheadSportsItem") return offer("sports", str(item.title), str(item.supporting_text), str(item.url));
  // A kind that nobody described yet: its name is better than silence.
  return offer(str(item.__typename) || "unknown", str(item.title) || str(item.name) || "-");
}
function asset(given: Dict): Offer {
  const found = dict(given.asset);
  const quote = dict(found.quote);
  const change = quote.change_24h_percent;
  return offer("asset", str(found.smart_tag) || str(found.ticker), str(found.name), str(dict(found.stock).exchange_short_name), money(quote.price), typeof change === "number" ? `${change > 0 ? "+" : ""}${change.toFixed(2)} % in 24 h` : "");
}

const suggest: Command = {
  spec: {
    path: "search suggest",
    screen: "list",
    summary: "What the search box offers for the beginning of a word: searches, people, and for $abc stocks and coins",
    positionals: [{ name: "beginning", desc: "What a person would have typed so far", required: true, variadic: true }],
    notes: ["The quickest way to a handle that you know in part", "Your own recent searches are kept in the browser, not at X: they are not here"],
    examples: [`${BIN} search suggest samp`, `${BIN} search suggest '$SAM'`],
  },
  run: async (parsed) => {
    const query = parsed.positionals.join(" ").trim();
    if (!query) usage("give the beginning of a word");
    const tag = /^\$([a-zA-Z][a-zA-Z0-9._]*)$/.exec(query)?.[1];
    const answer = dict(await api.call("search-suggestions", { body: variables("globalSearchTypeaheadQuery", { query, cashtagQuery: tag ?? query, withCashtag: tag !== undefined }) }));
    const items = dicts(dict(dict(dict(answer.viewer).search_search_by_raw_query).global_search_typeahead).items);
    const rows = [...dicts(dict(answer.finance_search_tags).suggestions).map(asset), ...items.map(suggestion)];
    return {
      ...head(view(`what X's search box offers for '${query}'`, "in the order of X"), { page: `${X}/explore` }),
      ...(rows.length ? { count: plural(rows.length, "suggestion") } : {}),
      ...(rows.length ? { open: `a person \`${BIN} people <@name>\`, a search or an asset \`${BIN} search posts "<what>"\`` } : {}),
      suggestions: rows.length ? (rows as unknown as Output[]) : empty("suggestion", `for '${query}'`),
      help: [`Run \`${BIN} search posts ${shell(query)}\` for posts, \`${BIN} search people ${shell(query)}\` for more people`],
    };
  },
};

const search: Group = { name: "search", summary: "Search X: posts by words, people, days, language, media and likes; people by name; suggestions while typing", subcommands: { posts, people, suggest }, fallback: "posts" };
export default search;
