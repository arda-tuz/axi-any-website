import { defineApi, rest } from "axi-site-kit";
import { site } from "./site.ts";

/** Medium's feeds, which several groups read: at most the ten newest stories each. Kept for five minutes. */
const FEED = { response: "text", cache: 300 } as const;
export const operations = {
  feed: rest("GET", "/feed/{name}", { ...FEED, surfaceKey: "/feed/{}", summary: "the feed of a writer (@name) or a publication" }),
  "feed-tagged": rest("GET", "/feed/{name}/tagged/{tag}", { ...FEED, surfaceKey: "/feed/{}/tagged/{}", summary: "the feed of one topic inside a publication" }),
  "feed-topic": rest("GET", "/feed/tag/{tag}", { ...FEED, surfaceKey: "/feed/tag/{}", summary: "the feed of a topic" }),
  "feed-own": rest("GET", "/feed", { ...FEED, surfaceKey: "/feed", host: "own", summary: "the feed of a publication or writer with an address of its own" }),
};

export const api = defineApi(site, operations);
