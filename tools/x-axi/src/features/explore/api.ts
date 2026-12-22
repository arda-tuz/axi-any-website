import { defineApi } from "axi-site-kit";
import { query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Explore: what people on X talk about now, and the news stories that Grok writes from their posts. */
export const operations = {
  "explore-page": query("explorePageQuery", { requires: ["explore_page.page_body.timelines:array"], summary: "the tabs of Explore, and the content of the first" }),
  "explore-tab": query("genericTimelineQuery", { summary: "a tab of Explore, or the posts of a story, by the id of its timeline" }),
  "explore-news": query("ExploreNewsFeed", { requires: ["story_topic.stories.items:array"], summary: "the news stories of today, 20 at most" }),
  "explore-story": query("AiTrendById", { summary: "a news story: summary, related stories, posts" }),
  "explore-article": query("AiTrendByRestId", { summary: "the long text of a news story" }),
};

export const api = defineApi(site, operations);
