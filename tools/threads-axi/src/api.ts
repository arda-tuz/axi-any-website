import { defineApi, form, page, rest, upload } from "axi-site-kit";
import { caller, mutation, query } from "./graphql.ts";
import { site } from "./site.ts";

/**
 * Requests of the site as a whole, and those that several groups share: one person and their posts, one post, one topic,
 * the owner's feeds, and everything that makes a post.
 */
const tab = { requires: ["mediaData.edges[].node", "mediaData.page_info.has_next_page"] };
export const operations = {
  "page-home": page("/", { summary: "the start page" }),
  "page-1": page("/{p1}", { summary: "a page of the site" }),
  "page-profile": page("/@{name}", { summary: "a profile" }),
  "page-profile-tab": page("/@{name}/{tab}", { summary: "a tab of a profile" }),
  "page-2": page("/{p1}/{p2}", { summary: "a page below another" }),
  "page-3": page("/{p1}/{p2}/{p3}", { summary: "a page two below another" }),
  "asset-4": rest("GET", "/rsrc.php/{p1}/{p2}/{p3}/{p4}", { host: "assets", response: "text", summary: "a program file of the page" }),
  "asset-5": rest("GET", "/rsrc.php/{p1}/{p2}/{p3}/{p4}/{p5}", { host: "assets", response: "text", summary: "a program file in one language" }),
  "person-name": query("BarcelonaUsernameHovercardImplDirectQuery", { requires: ["user"], summary: "a person by name" }),
  "person-id": query("BarcelonaProfilePageDirectQuery", { requires: ["user"], summary: "the profile of a person" }),
  "people-blocked": query("BarcelonaBlockedListDialogPaginationFragmentRefetchableQuery", { requires: ["results.edges"], summary: "whom the account blocked" }),
  "post-one": query("BarcelonaPostPageTargetQuery", { requires: ["media"], summary: "one post" }),
  "post-below": query("BarcelonaPostPageDownwardQuery", { requires: ["media.text_post_app_info.direct_replies.edges", "media.text_post_app_info.direct_replies.page_info", "media.text_post_app_info.direct_replies.edges[].node.posts.edges[].node.text_post_app_info.reply_level:number"], summary: "the author's own next posts and the first replies" }),
  "people-posts": query("BarcelonaProfileThreadsTabRefetchableDirectQuery", { ...tab, summary: "the tab Threads of a profile" }),
  "people-replies": query("BarcelonaProfileRepliesTabRefetchableDirectQuery", { ...tab, summary: "the tab Replies of a profile" }),
  "communities-one": query("BarcelonaCommunityHovercardImplQuery", { summary: "one community" }),
  "posts-archived": query("BarcelonaArchiveColumnRefetchQuery", { requires: ["archivedPostsFeed.edges"], summary: "the archive" }),
  "my-feeds": query("useBarcelonaGetCommunityCustomFeedQuery", { requires: ["custom_feeds.interest_feeds"], summary: "the feeds the account made or follows" }),
  "post-text": form("POST", "/api/v1/media/configure_text_only_post/", { requires: ["media.pk"], summary: "publish a post of words" }),
  "post-file": form("POST", "/api/v1/media/configure_text_post_app_feed/", { requires: ["media.pk"], summary: "publish a post with one picture or video" }),
  "post-files": rest("POST", "/api/v1/media/configure_text_post_app_sidecar/", { requires: ["media.pk"], summary: "publish a post with several pictures or videos" }),
  "upload-picture": upload("/rupload_igphoto/{name}", { requires: ["upload_id"], summary: "send the bytes of a picture" }),
  "upload-video": upload("/rupload_igvideo/{name}", { summary: "send the bytes of a video" }),
  "post-delete": mutation("useBarcelonaDeletePostWWWMutation", { requires: ["data.did_delete"], summary: "delete an own post" }),
};
export const api = defineApi(site, operations);
/** For the operations above that are GraphQL. */
export const { ask, input } = caller(api, operations);
