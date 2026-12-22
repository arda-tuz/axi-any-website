import { defineApi } from "axi-site-kit";
import { mutation, query } from "../../graphql.ts";
import { site } from "../../site.ts";

/** Lists of X: a named set of accounts whose posts are read together. Reading one tells nobody. */
export const operations = {
  "lists-mine": query("listsManagementQuery", { requires: ["viewer_v2.list_management_timeline.timeline.instructions:array"], summary: "the lists the owner made or follows, and three suggestions" }),
  "lists-suggested": query("ListsDiscovery", { summary: "lists X suggests" }),
  "lists-search": query("listsSearchQuery", { requires: ["search_by_raw_query.list_search_timeline.timeline.instructions:array"], summary: "lists by words" }),
  "lists-of": query("userListsQuery", { summary: "the lists a person made or follows" }),
  "lists-with": query("listsMembershipsQuery", { summary: "the lists a person stands in" }),
  "lists-one": query("ListByIdQuery", { summary: "what a list is" }),
  "lists-posts": query("ListTimeline", { summary: "the posts of a list" }),
  "lists-members": query("listMembersQuery", { summary: "who is in a list" }),
  "lists-followers": query("listSubscribersQuery", { summary: "who follows a list" }),
  "lists-holds": query("listMembersSuggestedSlotSearchMembershipQuery", { summary: "whether up to five accounts are in a list" }),
  "lists-create": mutation("ListCreate", { summary: "create a list" }),
  "lists-update": mutation("listEditSlotUpdateMutation", { summary: "replace name, description and visibility of a list" }),
  "lists-delete": mutation("listEditSlotDeleteMutation", { summary: "delete a list" }),
  "lists-add": mutation("ListMemberAdd", { summary: "put an account into a list" }),
  "lists-take-out": mutation("setListMembershipRemoveMutation", { summary: "take an account out of a list" }),
  "lists-follow": mutation("followListButtonSubscribeMutation", { summary: "follow a list" }),
  "lists-unfollow": mutation("followListButtonUnsubscribeMutation", { summary: "unfollow a list" }),
  "lists-tabs": query("pinnedTimelinesManagementSheetQuery", { requires: ["pinned_timelines.pinned_timelines:array", "pinnable_timelines.pinnable_timelines:array"], summary: "the pinned tabs of Home, and what could be pinned" }),
  "lists-pin": mutation("pinButtonMutation", { summary: "pin a list, topic or community to Home" }),
  "lists-unpin": mutation("unpinButtonMutation", { summary: "unpin a tab of Home" }),
  "lists-order": mutation("pinnedTimelinesManagementSheetUpdateMutation", { summary: "replace all pinned tabs of Home, in this order" }),
};

export type OperationId = keyof typeof operations;
export const api = defineApi(site, operations);
