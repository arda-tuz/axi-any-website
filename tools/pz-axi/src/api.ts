import { defineApi, page, pageData, rest, rpc } from "axi-site-kit";
import { site } from "./site.ts";

/**
 * The requests that belong to the site as a whole: who is signed in, the pages the surface reader in
 * site.ts fetches, and every request that more than one feature group sends (each is called by one
 * shared module of src/: post.ts, class-page.ts, manage-class.ts, course-page.ts). A request of one
 * feature alone is declared in that group's own `src/features/<group>/api.ts`; all of them share one
 * operation table and one client.
 *
 * Every Piazza call is `rpc(API, "<method>", { methodIn: "both", paramsKey: "params", unwrap: "result" })`:
 * the method name travels in the query (`?method=`) and in the body, the values under `params`, and
 * the payload is the answer's `result`. `piazzaRpc` below says that once; groups use it too.
 */
export const API = "/logic/api";

export const piazzaRpc = (name: string, options: Omit<Parameters<typeof rpc>[2], "methodIn" | "paramsKey" | "unwrap">) =>
  rpc(API, name, { methodIn: "both", paramsKey: "params", unwrap: "result", surfaceKey: name, ...options });

/** What the commands read of one feed item (the same item in the feed, a filtered feed and a search). */
export const FEED_ITEM = ["id:string", "nr:number", "subject:string", "type:string", "is_new:boolean", "tags[]:string", "bucket_name:string", "updated:string", "main_version:number", "content_snipet:string"];

export const operations = {
  "profile-get": piazzaRpc("user_profile.get_profile", { write: false, requires: ["name:string", "user_id:string"], summary: "the signed-in account's profile (who is signed in)", probe: true }),
  // Names and roles of users of a class by id (`people()` in src/piazza.ts); the page asks this for the authors it shows.
  "users-get": piazzaRpc("network.get_users", { write: false, requires: ["[].id:string", "[].name:string"], summary: "names and roles of users of a class, by id" }),
  // Pages and bundles, read as text by the surface reader in site.ts.
  "page-class": page("/class/{nid}", { summary: "a class page (the qa app and its bundle list)" }),
  // The csrf token's refresh (`session.tokens.csrf` in site.ts) reads this page; declared so its fixture is backed.
  // Signing in (src/sign-in.ts): the page with the form, and the form itself. Without the csrf header: there is no
  // token before signing in, the form carries its own. The answer of a sign-in is a redirect into the
  // site, followed as a browser does; it sets the `piazza_session` cookie.
  "sign-in-page": page("/account/login", { auth: true, tokens: false, summary: "the sign-in page (carries the form's csrf token)" }),
  "sign-in": { ...page("/class", { auth: true, tokens: false, write: true, summary: "the sign-in form: email, password, remember, csrf_token" }), method: "POST" as const, body: "form" as const },
  "page-account": page("/account_settings", { summary: "the account settings page (carries a fresh csrf token)" }),
  // The same page for its window.USER (src/class-page.ts): the class's settings, groups and licence, the
  // account's role in it. 360 KB that change rarely: kept 10 minutes; any write of the tool empties the store.
  "class-page": page("/class/{nid}", { cache: 600, summary: "the class page (its window.USER: the class's settings, groups and licence, the account's role and groups)" }),
  // The account settings page: window.USER of the whole account (its classes with their course page
  // address, email settings, menu order). Not kept: the class menu's badges change all the time.
  "account-page": pageData("/account_settings", {
    data: { user: { variable: "USER" } },
    requires: ["user.id:string", "user.name:string", "user.email:string", "user.emails[]:string", "user.networks[].id:string", "user.networks[].course_number:string", "user.networks[].name:string", "user.networks[].status:string"],
    summary: "the account settings page (its window.USER: name, emails, classes, notification and interface settings, the class menu)",
  }),
  // Manage Class (src/manage-class.ts). Never kept: a view is the site's now, and a save is built from it.
  "class-manage": pageData("/configure-classes/{nid}", {
    data: { user: { variable: "USER" } },
    requires: ["user.id:string", "user.name:string", "user.can_admin", "user.config", "user.networks[].id:string", "user.networks[].course_number:string", "user.networks[].name:string", "user.networks[].status:string", "user.networks[].config"],
    summary: "the Manage Class page of a class (its window.USER: the class's settings, folders and groups, the account's classes)",
  }),
  // The save of class settings: a partial `{id, <changed keys>}`. Answers the class's roster, never the class.
  "class-update": piazzaRpc("network.update", {
    write: true,
    requires: ["[].id:string", "[].role:string"],
    summary: "save class settings or change its roster: only the keys sent change (the site merges `config` key by key)",
  }),
  // Every member of a class (src/members.ts), in the site's order: role, addresses ("a, b"), the name once activated, the groups.
  "class-members": piazzaRpc("network.get_all_users", { write: false, requires: ["[].id:string", "[].role:string", "[].email:string"], summary: "every member of a class: name, addresses, role, groups" }),
  // The course page of a class (src/course-page.ts). Never kept: a read shows the page as it is now.
  "course-page": pageData("/{school}/{term}/{course}/resources", {
    data: { resources: { variable: "RESOURCES" }, user: { variable: "USER" }, announcements: { variable: "ANNOUNCEMENTS" } },
    requires: ["resources:array", "announcements:array", "user.id:string", "user.last_network:string", "user.can_admin", "user.networks[].id:string"],
    summary: "the course page of a class: its files and links by section, course information, announcements, staff and office hours, syllabus",
  }),
  // One post with its answers, followups and replies (src/post.ts). MARKS THE POST READ. A deleted
  // post answers only {nr, status}: the rest is checked once the post is known to be there.
  "post-get": piazzaRpc("content.get", { write: false, requires: ["nr:number", "status:string"], summary: "one post with its versions, answers, followups and replies (MARKS THE POST READ)" }),
  // The feed with one filter. src/post.ts asks Unread ({unread: 1, hidden: "both"}) and Updated ({updated: 1})
  // before it opens a post; other filters are Posts I Archived, Posts I Follow, Live Q&A, Reading List.
  "posts-filter": piazzaRpc("network.filter_feed", { write: false, requires: ["feed[].id:string", "feed[].nr:number", "feed[].is_new:boolean", "more:boolean"], summary: "the class feed with one filter (Unread, Updated, Archived, Live Q&A, ...)" }),
  // Post Actions, Mark as Unread. The post id only (a number is "cannot be found").
  "post-mark-unread": piazzaRpc("content.mark_unread", { write: true, summary: "mark a post unread (also puts back the mark that reading the post took away)" }),
  // The editor's Insert file (src/text.ts): the file as base64. Answers {name, url}; the text then links the file.
  "upload-file": piazzaRpc("generic.upload_paste_file", { write: true, requires: ["name:string", "url:string"], summary: "upload a file to link in the text of a post, an answer, a followup or a reply" }),
  // The first page of the feed carries every saved draft, the scheduled posts among them (src/drafts.ts);
  // limit 1 keeps the answer small.
  "saved-drafts": piazzaRpc("network.get_my_feed", { write: false, requires: ["drafts:object", "feed:array"], summary: "the saved drafts and scheduled posts of a class (with the first row of the feed)" }),
  // The class feed the page loads at start and on scroll (src/feed.ts): {nid, sort, offset, limit}; `more` says
  // whether rows follow, no total. The folders (`tags`) and the drafts come only with the first page (offset 0). Marks nothing read.
  "feed-rows": piazzaRpc("network.get_my_feed", { write: false, requires: [...FEED_ITEM.map((path) => `feed[].${path}`), "more:boolean"], summary: "the class feed: posts, newest first by default, paged by offset and limit; also the folders and the saved drafts" }),
  // New Post, Save Draft and "Schedule My Post": the whole form; answers the draft's id. With an id in the form it replaces that draft.
  "draft-save": piazzaRpc("network.save_draft", { write: true, summary: "save the New Post form as a draft (Save Draft, and the first step of scheduling a post)" }),
  // The same address without the bytes: its Content-Disposition names the stored file (for a title without an extension).
  "resources-file-head": rest("HEAD", "/class_profile/get_resource/{nid}/{id}", { response: "text", summary: "the headers of a Resources file: the name the site stored it under" }),
  "asset-pack": rest("GET", "/packs/js/{file}", { response: "text", summary: "a script bundle of the page" }),
};

export const api = defineApi(site, operations);
