import { defineApi, pageData, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** A publication: its archive on its own host, what it recommends, and the account's subscription to it. */
export const operations = {
  "pub-archive": rest("GET", "/api/v1/archive", { host: "publication", requires: ["posts:array"], summary: "the posts of a publication, searched and ordered" }),
  "pub-recommends": rest("GET", "/api/v1/recommendations/from/{id}", { summary: "the publications a publication recommends" }),
  "pub-lists": rest("GET", "/api/v1/lists/{id}", { requires: ["lists:array"], summary: "the lists of publications that a publication keeps" }),
  "pub-one-list": rest("GET", "/api/v1/lists/{id}/{list}", { requires: ["name:string"], summary: "one of these lists, with what is in it" }),
  "pub-list-feed": rest("GET", "/api/v1/lists/{id}/{list}/feed", { requires: ["items:array"], summary: "the newest posts of what is in a list" }),
  "pub-people": rest("GET", "/api/v1/publication/users/ranked", { host: "publication", fixed: { query: { public: "true" } }, summary: "who writes a publication" }),
  "pub-mine": rest("GET", "/api/v1/subscriptions/page_v2", { requires: ["subscriptions:array", "publications:array"], summary: "every subscription of the account" }),
  "my-address": pageData("/settings", { data: { user: { script: "preloads-json", at: "user" } }, requires: ["user.email:string"], summary: "the account's e-mail address, which a subscription needs" }),
  "pub-subscribe": rest("POST", "/api/v1/reader/signup/pub", { summary: "subscribe for free" }),
  "pub-unsubscribe": rest("DELETE", "/api/v1/free", { body: "json", summary: "end a free subscription" }),
  "pub-visibility": rest("POST", "/api/v1/subscription/{id}/visibility", { summary: "show or hide a subscription on the profile" }),
  "pub-emails": rest("POST", "/api/v1/subscription/email", { summary: "the e-mails of a subscription on or off" }),
};

export const api = defineApi(site, operations);
