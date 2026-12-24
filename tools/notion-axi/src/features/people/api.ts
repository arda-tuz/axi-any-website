import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal } from "../../ways.ts";

export const operations = {
  "people-visible": internal("getVisibleUsers", { write: false, requires: ["users[].userId:string"], summary: "members and guests with their role and addresses" }),
  "people-names": internal("syncRecordValuesMain", { write: false, requires: ["recordMap"], summary: "the names of people the list of the MCP server leaves out" }),
  "people-active": internal("getLastActiveAtForUserIds", { write: false, summary: "when people were last there" }),
  "people-profiles": internal("getExtendedUserProfiles", { write: false, summary: "time zone, groups and profile page of people" }),
  "people-guest-pages": internal("getGuestPagesForUserIds", { write: false, summary: "the pages guests can open" }),
  "people-invites": internal("getInvitesForInvitees", { write: false, summary: "invitations that were not accepted yet" }),
  "people-invite-link": internal("getOrGenerateInviteLinkCode", { write: false, summary: "the link that lets anyone join as a member" }),
  "people-invite-link-new": internal("refreshInviteLink", { write: true, summary: "a new invite link; the old one stops working" }),
  "people-new-user": internal("createEmailUser", { write: true, requires: ["userId:string"], summary: "the Notion account behind an email address; a new one for an address without" }),
  "people-invite": internal("inviteGuestsToSpace", { write: true, summary: "invite people to the workspace, with a message" }),
  "people-add": internal("addMembersToSpace", { write: true, summary: "add members to the workspace" }),
  "people-remove": internal("removeUsersFromSpace", { write: true, summary: "remove people from the workspace" }),
  "people-role": internal("updateSpaceMembership", { write: true, summary: "change the role of a member" }),
  "people-expiry": internal("updateSpaceMembershipExpiration", { write: true, summary: "when a membership ends" }),
  "people-transfer": internal("transferSpaceUserContent", { write: true, summary: "give the private pages of one member to another" }),
  "people-removed": internal("getRecentlyRemovedUsers", { write: false, summary: "people who were removed lately" }),
  "groups-list": internal("getAllSpacePermissionGroupsWithMemberCount", { write: false, requires: ["groupsWithMemberCount"], summary: "groups of the workspace and how many are in each" }),
  "groups-members": internal("getSpacePermissionGroupMembers", { write: false, summary: "who is in a group" }),
  "groups-create": internal("createPermissionGroup", { write: true, requires: ["groupId:string"], summary: "a new group" }),
  "groups-update": internal("updatePermissionGroup", { write: true, summary: "rename a group, change its icon" }),
  "groups-change": internal("updatePermissionGroupMembers", { write: true, summary: "add, remove or promote people of a group" }),
  "groups-delete": internal("deletePermissionGroup", { write: true, summary: "delete a group" }),
  "teams-list": internal("getTeamsV2", { write: false, requires: ["teams[].id:string"], summary: "teamspaces with access, role and number of people" }),
  "teams-roles": internal("getTeamRolesForUsersInSpace", { write: false, summary: "the teamspaces people are in, with their role" }),
  "teams-create": internal("createTeam", { write: true, requires: ["teamId:string"], summary: "a new teamspace" }),
  "teams-members": internal("updateTeamMembers", { write: true, summary: "add people to a teamspace or remove them" }),
  "teams-ask": internal("requestAccess", { write: true, summary: "ask to join a teamspace" }),
};

export const api = defineApi(site, operations);
