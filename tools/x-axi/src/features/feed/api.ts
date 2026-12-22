import { defineApi, form } from "axi-site-kit";
import { query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** The home timelines. For you and every topic tab are one operation; Following is its own. */
export const operations = {
  "pinned-tabs": query("pinnedTimelinesQuery", { requires: ["pinned_timelines.pinned_timelines:array"], summary: "the tabs pinned on Home, besides For you and Following", probe: true }),
  "home-timeline": query("HomeTimeline", { method: "POST", requires: ["home.home_timeline_urt.instructions:array"], summary: "For you, or a topic tab by its tag" }),
  "home-following": query("HomeLatestTimelineQuery", { method: "POST", requires: ["home.home_timeline_urt.instructions:array"], summary: "Following" }),
  "home-feedback": form("POST", "/2/timeline/feedback.json", { host: "api", summary: "'Not interested in this post', and its undo" }),
};

export const api = defineApi(site, operations);
