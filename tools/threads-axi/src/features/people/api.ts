import { defineApi } from "axi-site-kit";
import { caller, mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** A profile with its tabs, who follows whom, and what stands between a person and the account. */
const tab = { requires: ["mediaData.edges[].node", "mediaData.page_info.has_next_page"] };
export const operations = {
  "people-about": query("BarcelonaAboutThisProfileDialogQuery", { requires: ["xth_about_this_profile"], summary: "when somebody joined, and where they are" }),
  "people-menu": query("BarcelonaProfileOverflowMenuPopoverQuery", { requires: ["user"], summary: "whether somebody is muted, blocked or restricted" }),
  "people-media": query("BarcelonaProfileMediaTabRefetchableDirectQuery", { ...tab, summary: "the tab Media of a profile" }),
  "people-reposts": query("BarcelonaProfileRepostsTabRefetchableDirectQuery", { ...tab, summary: "the tab Reposts of a profile" }),
  "people-followers": query("BarcelonaFriendshipsFollowersTabRefetchableQuery", { summary: "who follows a person" }),
  "people-following": query("BarcelonaFriendshipsFollowingTabRefetchableQuery", { summary: "whom a person follows" }),
  "people-followers-find": query("BarcelonaFriendshipsSearchResultsFollowersQuery", { summary: "search among those who follow a person" }),
  "people-following-find": query("BarcelonaFriendshipsSearchResultsFollowingQuery", { summary: "search among those a person follows" }),
  "people-counts": query("BarcelonaFriendshipsDialogUserQuery", { summary: "how many follow and are followed" }),
  "people-restricted": query("BarcelonaRestrictedListDialogQuery", { requires: ["data.users"], summary: "whom the account restricted" }),
  "people-requests": query("BarcelonaActivityFeedV2ListPaginationQuery", { requires: ["notifications.edges"], summary: "who asked to follow the account" }),
  "people-follow": mutation("useTHFollowMutationFollowMutation", { summary: "follow somebody" }),
  "people-unfollow": mutation("useTHFollowMutationUnfollowMutation", { summary: "stop following somebody" }),
  "people-mute": mutation("useTHMuteMutationMuteMutation", { summary: "mute somebody" }),
  "people-unmute": mutation("useTHMuteMutationUnmuteMutation", { summary: "unmute somebody" }),
  "people-block": mutation("useTHUserBlockMutation", { summary: "block somebody" }),
  "people-unblock": mutation("useTHUserUnblockMutation", { summary: "unblock somebody" }),
  "people-restrict": mutation("useBarcelonaRestrictMutationRestrictMutation", { summary: "restrict somebody" }),
  "people-unrestrict": mutation("useBarcelonaRestrictMutationUnrestrictMutation", { summary: "lift a restriction" }),
  "people-bell": query("BarcelonaProfileUserNotificationsDialogQuery", { summary: "which posts of a person make a notification" }),
  "people-bell-set": mutation("useBarcelonaSetUserNotificationsMutation", { summary: "choose which posts of a person make a notification" }),
  "people-remove": mutation("useBarcelonaRemoveFollowerMutation", { summary: "remove a follower" }),
  "people-accept": mutation("useBarcelonaFollowRequestMutationApproveMutation", { summary: "accept a request to follow" }),
  "people-refuse": mutation("useBarcelonaFollowRequestMutationIgnoreMutation", { summary: "refuse a request to follow" }),
};
export const api = defineApi(site, operations);
export const { ask, input } = caller(api, operations);
