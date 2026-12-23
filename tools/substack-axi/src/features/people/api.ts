import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** People: the tabs of a profile, and what the account does about somebody. The profile itself is `person-one` of the site. */
export const operations = {
  "people-feed": rest("GET", "/api/v1/reader/feed/profile/{id}", { requires: ["items:array"], summary: "a tab of a profile: activity, replies, likes" }),
  "people-posts": rest("GET", "/api/v1/profile/posts", { requires: ["posts:array"], summary: "the posts of a person, in every publication" }),
  "people-podcasts": rest("GET", "/api/v1/publication/podcasts/{id}", { requires: ["podcasts:array"], summary: "the podcasts of a publication, as its writer's profile shows them" }),
  "people-search": rest("GET", "/api/v1/profile/{id}/search", { requires: ["items:array"], summary: "search in what a person wrote" }),
  "people-reads": rest("GET", "/api/v1/users/{id}/reads", { fixed: { query: { include_byline_publications: "true" } }, requires: ["items:array"], summary: "the publications a person reads" }),
  "people-suggested": rest("GET", "/api/v1/reader/feed/user-suggestions", { requires: ["suggestions:array"], summary: "people Substack suggests to follow" }),
  "people-follow": rest("POST", "/api/v1/feed/{id}/follow", { summary: "follow somebody" }),
  "people-unfollow": rest("DELETE", "/api/v1/feed/{id}/follow", { body: "json", summary: "stop following somebody" }),
  "people-blocks": rest("GET", "/api/v1/blocks", { requires: ["blocks:array", "mutes:array"], summary: "whom the account blocks and mutes" }),
  "people-block": rest("POST", "/api/v1/blocks/{id}", { summary: "block or mute somebody" }),
  "people-unblock": rest("DELETE", "/api/v1/blocks/{id}", { fixed: { query: { surface: "profile" } }, summary: "take a block or a mute back" }),
};

export const api = defineApi(site, operations);
