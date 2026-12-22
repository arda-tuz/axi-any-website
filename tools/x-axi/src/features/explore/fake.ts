import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** Explore on the fake site: two tabs, one with posts below its trends, one with stories; one story with a long text. */
type Json = any;
export interface ExploreState {
  /** The timelines that were asked for by their id, with the cursor. */
  asked: string[];
}
export const STORY = "2100000000000000501";
export const SHORT_STORY = "2100000000000000502";
export const idOf = (n: number): string => String(2000000000000007000n + BigInt(n));

export default function install(fake: Fake): ExploreState {
  const state: ExploreState = { asked: [] };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "explore-story.json"));
  const make = (n: number, text = `Post ${n}`): Json => post(shape, { id: idOf(n), by: "herb_ann", name: "Ann", text, at: Date.UTC(2026, 2, 28 - (n % 100)) });
  const ok = (data: Json): Json => ({ unchecked: true, body: { data } });
  const plain = (id: string, itemContent: Json): Json => ({ entry_id: id, content: { __typename: "TimelineTimelineItem", itemContent } });
  const trend = (name: string, more: Json = {}): Json => ({ __typename: "TimelineTrend", name, url: { url: `twitter://search/?query=${encodeURIComponent(name.includes(" ") ? `"${name.replaceAll("&amp;", "&")}"` : name).replaceAll("%20", "+")}&src=trend_click&vertical=trends`, url_type: "DeepLink" }, trend_metadata: { domain_context: "Trending in Atlantis", meta_description: "5,594 posts" }, ...more });
  const group = (id: string, header: string, items: Json[]): Json => ({ entry_id: id, content: { __typename: "TimelineTimelineModule", header: { text: header }, items: items.map((itemContent, i) => ({ entry_id: `${id}-${i}`, item: { itemContent } })) } });
  const buy = { promotedMetadata: { advertiser_name: "Shop" } };
  const first = (): Json => ({
    timeline: {
      instructions: [{ __typename: "TimelineClearCache" }, ...instructions([
        plain("eventsummary-1", { __typename: "TimelineEventSummary", title: "Buy this", ...buy }),
        plain("frame-1", { __typename: "TimelineFrame", height: 1, payload: "" }),
        plain("trend-1", trend("Moss &amp; lichen", { grouped_trends: [{ name: "#fern" }, { name: "#ivy" }] })),
        plain("trend-2", trend("#rain", { trend_metadata: { domain_context: "" } })),
        plain("trend-3", trend("Buy that", buy)),
        group("who-to-follow-1", "Who to follow", [{ __typename: "TimelineUser", user_results: { rest_id: "9", result: {} } }]),
        group("tweet-1", "What's happening", [tweetItem(make(1)), tweetItem(make(2)), tweetItem(make(3))]),
      ], { top: "T", bottom: "E2" })],
    },
  });
  const story = (id: string, name: string): Json => ({ __typename: "TimelineTrend", name, is_ai_trend: true, url: { url: `twitter://trending/${id}`, url_type: "DeepLink" }, social_context: { text: "2 days ago · News · 148K posts" } });
  const end = { __typename: "TimelineTerminateTimeline", direction: "Bottom" };
  const tabs = [{ section: "for_you", label: "Explore" }, { section: "news", label: "News" }].map(({ section, label }) => ({ label_text: label, scribe_config: { page: "explore", section }, timeline: { id: `TL-${section}` } }));

  fake.handle("explore-page", () => ok({ explore_page: { page_body: { __typename: "SegmentedTimelines", initial_timeline: { id: "for_you", timeline: first() }, timelines: tabs } } }));
  fake.handle("explore-tab", (request) => {
    const { timelineId, cursor } = variablesOf(request);
    state.asked.push(`${timelineId} ${cursor}`);
    const page: Record<string, () => Json> = {
      "TL-for_you null": first,
      "TL-for_you E2": () => ({ timeline: { instructions: instructions([tweetEntry(make(4)), tweetEntry(make(5))], { top: "T", bottom: "E3" }) } }),
      "TL-for_you E3": () => ({ timeline: { instructions: instructions([], { bottom: "E3" }) } }),
      "TL-news null": () => ({ timeline: { instructions: [end, ...instructions([group("stories-1", "", [story(STORY, "Moss wins &amp; grows")]), group("trends-1", "Trending", [trend("Ferns", { rank: "1" })])], { bottom: "N2" })] } }),
      "TL-latest L2": () => ({ timeline: { instructions: instructions([tweetEntry(make(24))], { bottom: "L3" }) } }),
      "TL-latest L3": () => ({ timeline: { instructions: instructions([], { bottom: "L3" }) } }),
    };
    return ok({ timeline_by_id: page[`${timelineId} ${cursor}`]?.() ?? {} });
  });
  fake.handle("explore-news", () => ok({ story_topic: { stories: { items: [[STORY, "Moss wins &amp; grows", "News"], [SHORT_STORY, "Rain falls", "Other"]].map(([rest_id, name, category]) => ({ trend_results: { result: { __typename: "AiTrend", rest_id, core: { name, category, created_at_ms: Date.UTC(2026, 2, 27, 4, 5) } } } })) } } }));
  fake.handle("explore-story", (request) => {
    const id = variablesOf(request).trendId;
    // For an unknown id X answers with a trend that has nothing but a count of 0.
    if (id !== STORY && id !== SHORT_STORY) return ok({ ai_trend_by_rest_id: { rest_id: id, result: { __typename: "AiTrend", post_count: "0" } } });
    const posts = (label: string, key: string, from: number, bottom: string): Json => ({ label, post_timeline: { id: `TL-${key}`, timeline: { instructions: instructions([1, 2, 3].map((n) => tweetEntry(make(from + n))), { bottom }) } } });
    const other = { trend_results: { result: { __typename: "AiTrend", rest_id: SHORT_STORY, post_count: "77", core: { name: "Rain falls" } } } };
    return ok({ ai_trend_by_rest_id: { rest_id: id, result: {
      __typename: "AiTrend", post_count: "357", core: { name: "Moss wins &amp; grows", category: "News", created_at_ms: Date.UTC(2026, 2, 27, 4, 5), keywords: [], summary: "Moss won." },
      page: { disclaimer: "Grok can make mistakes.", last_updated_at_ms: Date.UTC(2026, 2, 28, 6, 7), post_timelines: [posts("Top", "top", 10, "P2"), posts("Latest", "latest", 20, "L2")] },
      // X lists the story itself among the related ones.
      related_stories: [{ trend_results: { result: { __typename: "AiTrend", rest_id: id, post_count: "357", core: { name: "Itself" } } } }, ...(id === STORY ? [other] : [])],
    } } });
  });
  fake.handle("explore-article", (request) => {
    const holder = (n: number, text: string): Json => ({ post_results: { rest_id: idOf(n), result: make(n, text) } });
    const sections = [{ __typename: "TextBlock", textContent: "Moss &amp; stone." }, { __typename: "PostBlock", postContent: holder(31, "I saw it") }, { __typename: "CarouselPostBlock", carouselContent: [holder(32, "Me too"), { post_results: { rest_id: idOf(33) } }] }, { __typename: "TextBlock", textContent: "The end." }];
    return ok({ ai_trend_by_rest_id: { result: { __typename: "AiTrend", ...(variablesOf(request).id === STORY ? { deepsearch_news_articles: { title: "Moss wins", summary: "Moss won.", sections: sections.map((content) => ({ content })) } } : {}) } } });
  });
  return state;
}
