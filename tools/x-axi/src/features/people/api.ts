import { defineApi, dict, dicts, form, num, rest, str, type Dict } from "axi-site-kit";
import { mutation, query, variables } from "../../graphql.ts";
import { unknownPerson, withheldPerson } from "../../person.ts";
import { site } from "../../site.ts";

/** One person: the profile, every tab of it, and the follow button. Reading a profile tells nobody. */

export const operations = {
  "people-known": rest("GET", "/1.1/friends/following/list.json", { host: "api", requires: ["users:array", "total_count:number"], summary: "accounts the owner follows that follow this person" }),
  "people-about": query("AboutAccountQuery", { summary: "About this account" }),
  "people-posts": query("UserOriginalsTimeline", { summary: "tab Posts" }),
  "people-replies": query("UserRepliesTimeline", { summary: "tab Replies" }),
  "people-reposts": query("UserRepostsTimeline", { summary: "tab Reposts" }),
  "people-photos": query("UserPhotoTimeline", { summary: "tab Media, photos" }),
  "people-videos": query("UserVideoTimeline", { summary: "tab Media, videos" }),
  "people-articles": query("UserArticlesTweets", { summary: "tab Articles" }),
  "people-highlights": query("UserHighlightsTweets", { summary: "tab Highlights" }),
  "people-search": query("SearchByRawQuery", { requires: ["search_by_raw_query.search_timeline.timeline.instructions:array"], summary: "a person's posts between two days, also those the tabs no longer give" }),
  "people-post": query("TweetResultByRestId", { summary: "one post alone: the files of a video that a list leaves out" }),
  // The old form interface. Its answer describes the state BEFORE the call.
  "people-follow": form("POST", "/1.1/friendships/create.json", { host: "api", requires: ["id_str:string"], summary: "follow" }),
  "people-unfollow": form("POST", "/1.1/friendships/destroy.json", { host: "api", requires: ["id_str:string"], summary: "unfollow" }),
  "people-cancel-request": mutation("cancelFollowRequestMutation", { summary: "take back an own request to follow" }),
  "people-followers": query("followersQuery", { summary: "who follows an account" }),
  "people-verified-followers": query("verifiedFollowersQuery", { summary: "the verified ones of them" }),
  "people-known-followers": query("followersYouFollowQuery", { summary: "those of them the owner follows" }),
  "people-following": query("followingQuery", { summary: "whom an account follows" }),
  "people-affiliates": query("affiliatesQuery", { summary: "the accounts that belong to an organisation" }),
  "people-muted": query("mutedAccountsQuery", { requires: ["viewer_v2.muting_timeline.timeline.instructions:array"], summary: "the owner's muted accounts" }),
  "people-blocked": query("blockedAccountsQuery", { requires: ["viewer_v2.blocking_timeline.timeline.instructions:array"], summary: "the owner's blocked accounts" }),
  "people-requests": query("followerRequestsQuery", { requires: ["viewer_v2.incoming_follow_requests_timeline.timeline.instructions:array"], summary: "who asks to follow the owner" }),
  "people-accept-request": mutation("acceptFollowRequestMutation", { summary: "let somebody follow who asked" }),
  "people-refuse-request": mutation("denyFollowRequestMutation", { summary: "refuse somebody who asked to follow" }),
  "people-remove-follower": mutation("removeFollowerMutation", { summary: "make somebody stop following the owner" }),
  "people-mute": form("POST", "/1.1/mutes/users/create.json", { host: "api", requires: ["id_str:string"], summary: "mute" }),
  "people-unmute": form("POST", "/1.1/mutes/users/destroy.json", { host: "api", requires: ["id_str:string"], summary: "unmute" }),
  "people-block": form("POST", "/1.1/blocks/create.json", { host: "api", requires: ["id_str:string"], summary: "block" }),
  // The bell and the reposts of a followed account are two switches of one address: `device` and `retweets`.
  "people-switch": form("POST", "/1.1/friendships/update.json", { host: "api", requires: ["relationship.source:object"], summary: "the bell and the reposts of a followed account, on and off" }),
};

export type OperationId = keyof typeof operations;
export const api = defineApi(site, operations);

export async function readAbout(name: string): Promise<Dict> {
  const user = dict(dict(dict(await api.call("people-about", { body: variables("AboutAccountQuery", { screenName: name }) })).user_result_by_screen_name).result);
  if (user.__typename === "UserUnavailable") return unknownPerson(`@${name}`, withheldPerson(user));
  return str(user.rest_id) ? user : unknownPerson(`@${name}`);
}

/** The line "Followed by ... and N others you follow" of the page. */
export async function known(name: string): Promise<{ names: string[]; total: number }> {
  const answer = dict(await api.call("people-known", { query: { screen_name: name, count: "3", with_total_count: "true", skip_status: "1" } }));
  return { names: dicts(answer.users).map((user) => `@${str(user.screen_name)}`), total: num(answer.total_count) };
}
