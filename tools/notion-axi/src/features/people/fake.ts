import type { Fake, FakeResponse } from "axi-site-kit/testing";
import { ANN, BOB, deskOf, GROUP, GUEST, HOME, mapOf, ME, NEW, PLAN, refuses, TEAM, type Desk, type Json } from "../share/fake.ts";

export interface PeopleDesk extends Desk {
  /** Who is in the workspace, with the page's words for the roles. */
  members: Record<string, string>;
  groupMembers: Record<string, string[]>;
  groupOwned: string[];
  code: string;
}

/** A workspace with an owner, two members, a guest, a group and a teamspace; the last owner of anything cannot go. */
export default function install(fake: Fake): PeopleDesk {
  const desk = deskOf(fake);
  const state = Object.assign(desk, {
    members: { [ME]: "owner", [ANN]: "member", [BOB]: "restricted_member", [GUEST]: "page_guest" } as Record<string, string>,
    groupMembers: { [GROUP]: [ME, ANN] } as Record<string, string[]>,
    groupOwned: [] as string[],
    code: "example-code",
  });
  const team = (id: string): Json => (desk.tables.team as Json)[id];
  (desk.tables.space ??= {})["0e0e18de-293e-4f2a-8292-b63833aea3a4"] = { id: "0e0e18de-293e-4f2a-8292-b63833aea3a4", name: "Workshop", invite_link_enabled: true };
  (desk.tables.block as Json)[PLAN].permissions = [{ type: "user_permission", user_id: GUEST, role: "comment_only" }];
  const own = (id: string): string | undefined => team(id).membership.find((one: Json) => one.user_id === ME)?.type;
  const done: FakeResponse = { body: {} };
  const handle = (id: string, handler: (body: Json) => FakeResponse): void => fake.handle(id, ({ body }) => handler(body as Json));
  handle("people-visible", () => ({ body: { users: Object.entries(state.members).map(([userId, membershipType]) => ({ userId, membershipType, isPageGuest: membershipType === "page_guest", isTeamGuest: false, aliases: [], ...(membershipType === "page_guest" ? { guestPageIds: [PLAN] } : {}) })), userSimilarity: {}, shouldUseEdgeCache: false, joinedMemberIds: [] }, unchecked: true }));
  handle("people-names", ({ requests }) => ({ body: { recordMap: { __version__: 3, notion_user: Object.fromEntries(requests.map(({ pointer }: Json) => [pointer.id, { value: { value: desk.people.find((one) => one.id === pointer.id) ?? { id: pointer.id }, role: "reader" } }])) } }, unchecked: true }));
  handle("people-active", ({ userIds }) => ({ body: { lastActiveAtByUserId: Object.fromEntries(userIds.filter((id: string) => id !== GUEST && id !== NEW).map((id: string) => [id, 1767225600000])) } }));
  handle("people-invites", ({ inviteeIds }) => ({ body: { invites: inviteeIds.filter((id: string) => id === GUEST).map((id: string) => ({ id: desk.next(), version: 1, flow_id: id, space_id: id, target_id: PLAN, target_table: "block", inviter_id: ME, inviter_table: "notion_user", invitee_id: id, invitee_table_or_group: "notion_user", message: "", created_time: 1767139200000, attributes: {} })) }, unchecked: true }));
  handle("people-profiles", ({ userIds }) => ({ body: { profiles: Object.fromEntries(userIds.map((id: string) => [id, { timeZone: "Europe/Lisbon", permissionGroups: Object.keys(state.groupMembers).filter((group) => state.groupMembers[group]?.includes(id)) }])), permissionGroups: Object.fromEntries(Object.entries(desk.tables.space_permission_group as Json)), recordMap: { __version__: 3 } }, unchecked: true }));
  handle("people-guest-pages", ({ guestUserIds }) => ({ body: { guestIdToPages: Object.fromEntries(guestUserIds.map((id: string) => [id, { pageIds: [PLAN] }])), recordMap: mapOf(desk, [["block", PLAN], ["block", HOME]]) }, unchecked: true }));
  handle("people-removed", () => ({ body: { recentlyRemovedMembers: [] } }));
  handle("people-invite-link", () => ({ body: { inviteLinkCode: state.code } }));
  handle("people-invite-link-new", () => ((state.code = "another-code"), done));
  handle("people-new-user", ({ email }) => (desk.people.push({ type: "person", id: NEW, name: "", email }), { body: { userId: NEW } }));
  handle("people-invite", ({ invitees }) => ({ body: { inviteIds: invitees.map(() => desk.next()) } }));
  handle("people-add", ({ userIds, membershipType }) => {
    for (const id of userIds) state.members[id] = membershipType;
    return done;
  });
  handle("people-role", ({ userId, membershipType }) => {
    if (userId === ME && membershipType !== "owner") return refuses(400, "ValidationError", "A workspace must have at least one owner.");
    state.members[userId] = membershipType;
    return done;
  });
  handle("people-remove", ({ userIds }) => {
    if (userIds.includes(ME)) return refuses(400, "ValidationError", "A workspace must have at least one owner.");
    for (const id of userIds) delete state.members[id];
    return done;
  });
  handle("groups-list", () => ({ body: { groupsWithMemberCount: Object.values(desk.tables.space_permission_group as Json).map((group: Json) => ({ group: { ...group, id: `${group.id}|${group.space_id ?? "space"}`, group_id: group.id }, memberCount: state.groupMembers[group.id]?.length ?? 0, membershipTypes: {}, managedBy: state.groupOwned.includes(group.id) ? "user_managed" : "admin_managed" })) }, unchecked: true }));
  handle("groups-members", ({ groupIds }) => ({ body: { groupUsersMap: Object.fromEntries(groupIds.map((id: string) => [id, { userIds: state.groupMembers[id] ?? [] }])) } }));
  handle("groups-create", ({ name, userIds }) => {
    const id = desk.next();
    (desk.tables.space_permission_group as Json)[id] = { id, name };
    state.groupMembers[id] = userIds ?? [];
    return { body: { groupId: id } };
  });
  handle("groups-update", ({ groupId, name, icon }) => (Object.assign((desk.tables.space_permission_group as Json)[groupId], { ...(name ? { name } : {}), ...(icon ? { icon } : {}) }), done));
  handle("groups-change", ({ groupId, operation }) => {
    const held = state.groupMembers[groupId] as string[];
    if (operation.op === "add") held.push(...operation.userIds);
    if (operation.op === "setRole") state.groupOwned.push(groupId);
    if (operation.op === "remove") state.groupMembers[groupId] = held.filter((id) => !operation.userIds.includes(id));
    return done;
  });
  handle("groups-delete", ({ groupId }) => (delete (desk.tables.space_permission_group as Json)[groupId], done));
  handle("teams-roles", ({ userIds }) => ({ body: { userTeamRolesMap: Object.fromEntries(userIds.map((id: string) => [id, id === ME ? { [TEAM]: "owner" } : {}])) }, unchecked: true }));
  handle("teams-list", () => {
    const all = Object.values(desk.tables.team as Json) as Json[];
    return { body: { teams: all.map((one) => ({ id: one.id, type: one.archived_at ? "Archived" : own(one.id) ? "Joined" : "UnjoinedActive", title: one.name, isDefaultTeam: Boolean(one.is_default), accessLevel: one.settings.visibility === "team_members" ? "private" : one.settings.space_member_join_access === "self_join" ? "open" : "closed", ...(own(one.id) ? { teamRole: own(one.id) } : {}), membershipSummary: { membersIncludingOwnersCount: one.membership.length, teamGuestsCount: 0 } })), recordMap: mapOf(desk, all.map((one) => ["team", one.id])), hasUnjoinedActiveTeams: false }, unchecked: true };
  });
  handle("teams-create", ({ name, description, settings, members, teamPermissionRole, spacePermissionRole }) => {
    const id = desk.next();
    (desk.tables.team as Json)[id] = { id, name, description, settings, membership: members, permissions: [{ type: "explicit_team_permission", team_id: id, role: teamPermissionRole }, { type: "space_permission", role: spacePermissionRole }] };
    return { body: { teamId: id } };
  });
  handle("teams-members", ({ teamId, operations }) => {
    const one = team(teamId);
    let left = one.membership as Json[];
    for (const { op, member, target } of operations) {
      left = left.filter((who) => who.user_id !== (member ?? target).user_id);
      if (op === "add") left = [...left, member];
    }
    if (!left.some((who) => who.type === "owner")) return refuses(400, "unsaved_transactions", "Unsaved transactions: Teamspace must always have at least one owner.");
    one.membership = left;
    return done;
  });
  return state;
}
