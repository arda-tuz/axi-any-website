import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, searchPage, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** A search over invented posts: `river` finds 45 of them, 20 per request, on every tab something else. */
type Json = any;
export interface SearchState {
  /** The variables of every search, in order. */
  asked: Json[];
  suggested: Json[];
  /** Whose profiles were read. */
  profiles: string[];
  /** X names no place below the page, and does not say that it is the last one. */
  silent: boolean;
}
export const FOUND = 45;
export const idOf = (n: number): string => String(2000000000000004000n + BigInt(n));

export default function install(fake: Fake): SearchState {
  const state: SearchState = { asked: [], suggested: [], profiles: [], silent: false };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "search-results.json"));
  const make = (n: number, text: string, more: Json = {}): Json => post(shape, { id: idOf(n), text, at: Date.UTC(2026, 1, 28, 23 - (n % 24)) - Math.floor(n / 24) * 86_400_000, more });
  const answer = (all: Json[]): Json => ({ unchecked: true, body: { data: { search_by_raw_query: { search_timeline: { timeline: { instructions: all } } } } } });
  const user = (id: string, handle: string, name: string, more: Json = {}): Json => ({ __typename: "User", rest_id: id, core: { name, screen_name: handle }, profile_bio: { description: "Boats &amp; <b>rivers</b>\nSecond line", entities: { description: {} } }, privacy: { protected: false }, relationship_perspectives: { following: false, followed_by: false, muting: false, blocking: false }, verification: { is_blue_verified: false }, ...more });
  const person = (result: Json, context = ""): Json => ({ entry_id: `user-${result.rest_id}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineUser", user_results: { rest_id: result.rest_id, result }, ...(context ? { social_context: { __typename: "TimelineGeneralContext", context_type: "Follow", text: context } } : {}) } } });
  const captain = user("7001", "river_captain", "River | Captain", { relationship_perspectives: { following: true, followed_by: true }, verification: { is_blue_verified: true } });
  const other = user("7002", "river_captain2", "River | Captain", { verification: { is_blue_verified: true, verified_type: "Business" }, privacy: { protected: true } });

  fake.handle("search-results", (request) => {
    const asked = variablesOf(request);
    state.asked.push(asked);
    if (!String(asked.rawQuery).startsWith("river")) return answer([{ __typename: "TimelineTerminateTimeline", direction: "Bottom" }, ...instructions([], { bottom: "NONE" })]);
    const from = Number(asked.cursor ?? 0);
    if (asked.product === "People") return answer(instructions(from ? [] : [person(captain, "Followed by Sample Friend and 2 others"), person(other), person({ __typename: "UserUnavailable", rest_id: "7003" })], { bottom: "3" }));
    if (asked.product === "Media") {
      const tile = (n: number): Json => ({ entry_id: `search-grid-0-tweet-${idOf(n)}`, item: { itemContent: tweetItem(make(n, `Picture ${n}`, { media_entities2: [{ type: "photo", media_url_https: `https://pbs.twimg.com/media/p${n}.jpg`, original_info: { width: 1200, height: 800 } }] })) } });
      if (from) return answer([{ __typename: "TimelineAddToModule", module_entry_id: "search-grid-0", module_items: from === 2 ? [tile(103)] : [] }, ...searchPage([], { bottom: "3" }, asked.cursor)]);
      return answer([{ __typename: "TimelineTerminateTimeline", direction: "Top" }, ...instructions([{ entry_id: "search-grid-0", content: { __typename: "TimelineTimelineModule", items: [tile(101), tile(102)] } }], { bottom: "2" })]);
    }
    if (asked.product === "Top") return answer(instructions(from ? [] : [tweetEntry(make(201, "The best river", { birdwatch_pivot: { subtitle: { text: "Another river is longer." } } })), tweetEntry(make(202, "Buy a river"), true)], { bottom: "1" }));
    const page = Array.from({ length: Math.max(0, Math.min(20, FOUND - from)) }, (_, i) => make(from + i + 1, from + i === 1 ? `A long river. ${"It bends & bends. ".repeat(20)}The mouth.` : `River ${from + i + 1} &lt;north&gt;`));
    // `state.silent`: a page below which X names no place, without its end mark.
    return answer(searchPage(page.map((result) => tweetEntry(result)), { top: "T", ...(state.silent ? {} : { bottom: String(from + page.length) }) }, asked.cursor));
  });
  fake.handle("search-suggestions", (request) => {
    const asked = variablesOf(request);
    state.suggested.push(asked);
    const items = [
      { __typename: "TypeaheadQuerySuggestionItem", query: "river cruise" },
      { __typename: "TypeaheadUserItem", user_results: { result: { ...captain, is_following: true } } },
      { __typename: "TypeaheadUserItem", user_results: { result: other } },
      { __typename: "TypeaheadEventItem", live_event: { rest_id: "55", basic_data: { name: "River race", category: "Sports" } } },
    ];
    const known = asked.query === "riv" ? items : [];
    const assets = [{ asset: { smart_tag: "$RIV", ticker: "RIV", name: "River Works", quote: { change_24h_percent: -0.4918, price: { currency_code: "USD", units: "14", nanos: 669999999 } }, stock: { exchange_short_name: "SAMPLE" } } }];
    return { unchecked: true, body: { data: { ...(asked.withCashtag ? { finance_search_tags: { suggestions: asked.cashtagQuery === "RIV" ? assets : [] } } : {}), viewer: { search_search_by_raw_query: { global_search_typeahead: { __typename: "TypeaheadSlice", items: known } } } } } };
  });
  fake.handle("person-profile", (request) => {
    const name = String(variablesOf(request).screenName);
    state.profiles.push(name);
    return { unchecked: true, body: { data: name === "river_captain" ? { user_result_by_screen_name: { result: captain } } : {} } };
  });
  fake.handle("person-id", (request) => ({ unchecked: true, body: { data: { user_result_by_rest_id: variablesOf(request).userId === "7001" ? { result: { core: { screen_name: "river_captain" } } } : {} } } }));
  return state;
}
