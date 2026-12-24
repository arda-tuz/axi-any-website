import { at, dict, dicts, str, strings, usage, type Dict } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { userId, users } from "../../props.ts";
import { record } from "../../records.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { same } from "../../names.ts";

export const ROLES = { owner: "owner", admin: "membership_admin", member: "member", restricted: "restricted_member" } as const;
export type Role = keyof typeof ROLES;
/** The workspace's word for a role, and the page's. */
export const roleOf = (type: unknown): string => (Object.keys(ROLES) as Role[]).find((role) => ROLES[role] === type) ?? str(type, "-").replace(/_/g, " ").replace("page guest", "guest");

export const spaceId = async (): Promise<string> => (await currentWorkspace()).id;

export interface Person {
  id: string;
  name: string;
  email: string;
  role: string;
  /** The pages a guest was given. */
  pages: string[];
  joined: unknown;
}

/** Everybody the workspace shows: members and guests, with the names and addresses they have. */
export async function everybody(): Promise<Person[]> {
  const space = await spaceId();
  const [visible, known] = await Promise.all([api.call("people-visible", { body: { spaceId: space, supportsEdgeCache: false, earlyReturnForEdgeCache: true } }).then(dict), users().catch(() => [])]);
  const all = dicts(visible.users);
  const missing = all.filter((one) => !known.some((person) => person.id === one.userId)).map((one) => str(one.userId));
  const names = missing.length ? dict(await api.call("people-names", { body: { requests: missing.map((id) => ({ pointer: { table: "notion_user", id }, version: -1 })) } })).recordMap : undefined;
  return all.map((one) => {
    const id = str(one.userId);
    const person = known.find((two) => two.id === id) ?? { name: str(record(names, "notion_user", id)?.name), email: str(record(names, "notion_user", id)?.email) };
    return { id, name: person.name || "-", email: person.email || str(strings(one.aliases)[0], "-"), role: roleOf(one.membershipType), pages: strings(one.guestPageIds), joined: one.firstJoinedSpaceTime };
  });
}


/** The list behind `userId` can lack a guest; what the workspace itself shows has everybody. */
export const personIds = (words: string[]): Promise<string[]> =>
  Promise.all(
    words.map((word) =>
      userId(word).catch(async (error: unknown) => {
        const hits = (await everybody()).filter((one) => same(one.name, word) || same(one.email, word));
        if (hits.length === 1) return (hits[0] as Person).id;
        throw error;
      }),
    ),
  );

/** The names behind ids, for a table; an unknown one keeps its id. */
export async function nameOf(): Promise<(id: string) => string> {
  // Without the MCP server the workspace's own list of people has the names.
  const all: Array<{ id: string; name: string }> = await users().catch(everybody);
  return (id) => all.find((one) => one.id === id)?.name || short(id);
}

function pick<T extends { id: string; name: string }>(text: string, all: T[], what: string, command: string): T {
  const ref = parseRef(text);
  const hits = all.filter((one) => (ref ? one.id === ref.id : same(one.name, text)));
  if (hits.length === 1) return hits[0] as T;
  return usage(hits.length ? `${hits.length} ${what}s are called '${text}'` : `no ${what} is called '${text}'`, [...(hits.length ? hits : all).slice(0, 12).map((one) => `${short(one.id)}  ${one.name}`), `Run \`${command}\` for all of them`]);
}

export interface GroupRow {
  id: string;
  name: string;
  members: number;
  icon: string;
  managed: string;
}
export async function groups(): Promise<GroupRow[]> {
  const answer = dict(await api.call("groups-list", { body: { spaceId: await spaceId() } }));
  return dicts(answer.groupsWithMemberCount).map((one) => ({ id: str(at(one, "group.group_id"), str(at(one, "group.id")).split("|")[0]), name: str(at(one, "group.name")), members: Number(one.memberCount ?? 0), icon: str(at(one, "group.icon")), managed: str(one.managedBy, "-") }));
}
export const groupNamed = async (text: string): Promise<GroupRow> => pick(text, await groups(), "group", "notion-axi people groups");
export async function groupMembers(id: string): Promise<string[]> {
  const answer = dict(await api.call("groups-members", { body: { groupIds: [id], spaceId: await spaceId() } }));
  return strings(at(dict(answer.groupUsersMap)[id], "userIds"));
}

export interface Team {
  id: string;
  name: string;
  /** open, closed or private. */
  access: string;
  /** What this account is in it: owner, member, or nothing. */
  own: string;
  people: string;
  state: string;
  record: Dict;
}
export async function teams(): Promise<Team[]> {
  const answer = dict(await api.call("teams-list", { body: { spaceId: await spaceId(), teamTypes: ["Joined", "UnjoinedActive", "Archived"], canTruncateRecordMap: false, includeMembershipSummary: true } }));
  return dicts(answer.teams).map((one) => {
    const id = str(one.id);
    const held = record(answer.recordMap, "team", id) ?? {};
    const guests = Number(at(one, "membershipSummary.teamGuestsCount") ?? 0);
    return { id, name: str(one.title, str(held.name)), access: str(one.accessLevel, "-"), own: str(one.teamRole, "-"), people: `${at(one, "membershipSummary.membersIncludingOwnersCount") ?? "?"}${guests ? ` and ${guests} guests` : ""}`, state: held.archived_at || one.type === "Archived" ? "archived" : one.isDefaultTeam ? "default" : "active", record: held };
  });
}
export const teamNamed = async (text: string): Promise<Team> => pick(text, await teams(), "teamspace", "notion-axi people teams");

