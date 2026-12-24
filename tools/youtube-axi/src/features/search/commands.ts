import { flagList, flagString, num, usage, view, type Dict, type Group } from "axi-site-kit";
import { BIN, OPEN_ANY, type Row } from "../../format.ts";
import { first, said } from "../../items.ts";
import { defineList, repeat, word } from "../../listing.ts";
import { packed, type Field } from "../../packed.ts";
import { bar, defineScreen } from "../../screens.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

/** The numbers behind the page's window "Filters". */
const TYPE = { video: 1, channel: 2, playlist: 3, movie: 4, short: 9 };
const WHEN = { today: 2, week: 3, month: 4, year: 5 };
const LENGTH = { "under-3": 4, "3-20": 5, "over-20": 2 };
/** Each is a field of its own: any number of them go together. */
const FEATURES = { live: 8, "4k": 14, hd: 4, subtitles: 5, "creative-commons": 6, "360": 15, vr180: 26, "3d": 7, hdr: 25, location: 23, purchased: 9 };
const pick = (name: string, given: string | undefined, values: Record<string, number>): number | undefined =>
  given === undefined ? undefined : (values[given] ?? usage(`--${name} is ${Object.keys(values).join(", ")}, not '${given}'`));

const all = defineScreen(
  {
    path: "search all",
    summary: "Search YouTube: videos, Shorts, channels and playlists, with every filter of the page",
    name: "results",
    noun: "result",
    per: "about 20 results",
    positionals: [{ name: "words", desc: 'What to search for; `"exact words"`, `-without` and `intitle:` work as on the page', required: true }],
    flags: [
      { name: "type", type: "string", value: Object.keys(TYPE).join("|"), desc: "Only these" },
      { name: "when", type: "string", value: Object.keys(WHEN).join("|"), desc: "Uploaded today, this week, this month, this year" },
      { name: "length", type: "string", value: Object.keys(LENGTH).join("|"), desc: "In minutes" },
      { name: "features", type: "list", value: "<names>", desc: `All of these: ${Object.keys(FEATURES).join(", ")}` },
      { name: "sort", type: "string", value: "relevance|popularity", desc: "Popularity goes by views (default: relevance)" },
    ],
    columns: ["kind", "title", "by", "channel", "length", "views", "when", "watched", "note"],
    more: ["section", "text"],
    notes: ["`--fields title,text` shows the piece of the description that YouTube found the words in", "YouTube has no order by date any more; `--when` is what is left of it"],
    examples: [`${BIN} search "rust async"`, `${BIN} search all "rust async" --type video --when month --length over-20 --sort popularity`],
  },
  async (parsed) => {
    const words = parsed.positionals[0] as string;
    const features = flagList(parsed, "features").map((one) => pick("features", one, FEATURES) as number);
    const sort = pick("sort", flagString(parsed, "sort"), { relevance: 0, popularity: 3 });
    const filter = ([[1, pick("when", flagString(parsed, "when"), WHEN)], [2, pick("type", flagString(parsed, "type"), TYPE)], [3, pick("length", flagString(parsed, "length"), LENGTH)], ...features.sort((a, b) => a - b).map((one) => [one, 1])] as Array<[number, number | undefined]>).flatMap(([field, value]): Field[] => (value === undefined ? [] : [[field, value]]));
    const params = packed([...(sort ? ([[1, sort]] as Field[]) : []), ...(filter.length ? ([[2, filter]] as Field[]) : [])]);
    const chosen = repeat(parsed, ["type", "when", "length", "sort"]) + (features.length ? ` --features ${flagList(parsed, "features").join(",")}` : "");
    return {
      list: `search ${words} ${params}`,
      view: view(`search for '${words}'${chosen ? `,${chosen.replace(/ --/g, " ").replace(/^ /, " ")}` : ""}`, sort ? "most viewed first" : "most fitting first"),
      ask: (cursor) => api.call("search", { body: cursor ? { continuation: cursor } : { query: words, ...(params ? { params } : {}) } }) as Promise<Dict>,
      page: `${site.origin}/results?search_query=${encodeURIComponent(words)}${params ? `&sp=${params}` : ""}`,
      tabs: bar("Search"),
      open: OPEN_ANY,
      command: `${BIN} search all ${word(words)}${chosen}`,
      emptyScope: `for '${words}'${chosen}`,
      extra: (answer) => {
        const other = first(answer, "showingResultsForRenderer") ?? first(answer, "didYouMeanRenderer");
        return { ...(num(Number(answer.estimatedResults)) ? { youtube_estimates: `${num(Number(answer.estimatedResults))} results` } : {}), ...(other ? { spelling: `${said(other.showingResultsFor) || said(other.didYouMean)} ${said(other.correctedQuery)}`.trim() } : {}) };
      },
    };
  },
);
const suggest = defineList(
  { path: "search suggest", summary: "What YouTube's search box offers for the beginning of a search", name: "suggestions", noun: "suggestion", per: "all of them", columns: [], positionals: [{ name: "words", desc: "The beginning", required: true }], examples: [`${BIN} search suggest "rust as"`] },
  async (parsed) => {
    const words = parsed.positionals[0] as string;
    return {
      list: `suggest ${words}`,
      view: view(`what the search box offers for '${words}'`, "as YouTube orders them"),
      ask: async () => ({ found: await api.call("suggest", { query: { q: words } }) }),
      rows: (answer): Row[] => (((answer.found as unknown[])[1] ?? []) as unknown[][]).map((one) => ({ id: String(one[0]) })),
      page: `${site.origin}/results?search_query=${encodeURIComponent(words)}`,
      open: `\`${BIN} search all "<id>"\``,
      command: `${BIN} search suggest ${word(words)}`,
      emptyScope: `for '${words}'`,
    };
  },
);

const search: Group = { name: "search", summary: "Find videos, Shorts, channels and playlists", subcommands: { all, suggest }, fallback: "all" };
export default search;
