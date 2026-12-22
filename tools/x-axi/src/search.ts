import { flagString, usage, type Dict, type FlagSpec, type Parsed } from "axi-site-kit";
import { variables } from "./graphql.ts";

/**
 * X's search (SearchByRawQuery) as several groups use it: one text with X's own search words in it. Each group declares
 * the operation for itself; what they send is made here. All of them share X's limit of 50 requests in 15 minutes.
 */
export type Product = "Top" | "Latest" | "People" | "Media";
export const SEARCH_LIMIT = "X allows 50 requests of its search in 15 minutes, for all commands together that search";

/** `querySource` is what the page says about where the words came from. */
export const searchInput = (rawQuery: string, product: Product, cursor: string | null, querySource = "typed_query"): { body: Dict } => ({
  body: variables("SearchByRawQuery", { rawQuery, product, querySource, count: 20, cursor, withMediaGridTweet: product === "Media" }),
});

export const DAYS: FlagSpec[] = [
  { name: "since", type: "string", value: "<YYYY-MM-DD>", desc: "Only from this day on (UTC)" },
  { name: "until", type: "string", value: "<YYYY-MM-DD>", desc: "Only up to this day, the day included (UTC)" },
];

/** The first second of `--since`, the last one of `--until`. */
function dayFlag(parsed: Parsed, name: "since" | "until"): number | undefined {
  const given = flagString(parsed, name);
  if (given === undefined) return undefined;
  const start = Date.parse(`${given}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(given) || Number.isNaN(start) || new Date(start).toISOString().slice(0, 10) !== given) usage(`--${name} '${given}' is not a day: write it as YYYY-MM-DD`);
  return Math.floor(start / 1000) + (name === "until" ? 86399 : 0);
}
export interface Span {
  since: number | undefined;
  until: number | undefined;
}
export function spanOf(parsed: Parsed): Span {
  const [since, until] = [dayFlag(parsed, "since"), dayFlag(parsed, "until")];
  if (since !== undefined && until !== undefined && since > until) usage("--since is later than --until");
  return { since, until };
}
/** The seconds say exactly what is meant, in UTC: X's own `since:` and `until:` take days, and nothing tells where one ends. */
export const spanWords = ({ since, until }: Span): string[] => [since === undefined ? "" : `since_time:${since}`, until === undefined ? "" : `until_time:${until}`].filter(Boolean);
