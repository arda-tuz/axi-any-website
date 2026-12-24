import { randomUUID } from "node:crypto";
import { at, defineWrite, dict, dicts, empty, flagBool, flagString, head, listView, moves, plural, str, strings, usage, view, type Command, type Dict, type WriteStep } from "axi-site-kit";
import { short } from "../../ids.ts";
import { readRecord, record, time, titleOf, transaction } from "../../records.ts";
import { currentUser } from "../../workspace.ts";
import { canOf } from "../share/permissions.ts";
import { api } from "./api.ts";
import { everybody, nameOf, personIds, ROLES, spaceId, type Role } from "./directory.ts";
import { plain } from "../../names.ts";

const BIN = "notion-axi";
const SETTINGS = "https://app.notion.com/?target=members";
const WHO = { name: "who", desc: "Email address, name or id; `me` for yourself", required: true, variadic: true };

/** When each of them was last there, and the invitations that nobody has used yet. */
async function lastSeen(ids: string[]): Promise<(id: string) => string> {
  if (!ids.length) return () => "-";
  const space = await spaceId();
  const [active, invites] = await Promise.all([api.call("people-active", { body: { spaceId: space, userIds: ids } }).then(dict), api.call("people-invites", { body: { spaceId: space, inviteeIds: ids } }).then(dict)]);
  const seen = dict(active.lastActiveAtByUserId);
  return (id) => {
    const invite = dicts(invites.invites).find((one) => one.invitee_id === id);
    return time(seen[id]) || (invite ? `invited ${time(invite.created_time)}` : "-");
  };
}

export const listPeople: Command = {
  spec: {
    path: "people list",
    summary: "Members and guests of the workspace: role, email, when they were last there, open invitations",
    positionals: [{ name: "words", desc: "Part of a name or an address", variadic: true }],
    flags: [
      { name: "role", type: "string", choices: [...Object.keys(ROLES), "guest"], desc: "Only people of this role" },
      { name: "removed", type: "boolean", desc: "People who were removed lately instead" },
    ],
    examples: [`${BIN} people`, `${BIN} people list ann --role guest`],
    screen: "list",
  },
  run: async (parsed) => {
    const words = plain(parsed.positionals.join(" "));
    if (flagBool(parsed, "removed")) {
      const answer = dict(await api.call("people-removed", { body: { spaceId: await spaceId() } }));
      const name = await nameOf();
      const rows = dicts(answer.recentlyRemovedMembers).map((one) => ({ id: short(str(one.userId, str(one.id))), name: str(one.name) || name(str(one.userId, str(one.id))), email: str(one.email, "-"), removed: time(one.removedAt ?? one.removedTime) || "-" }));
      return listView({ name: "people", noun: "person", nouns: "people", view: view("people removed lately"), rows, total: rows.length, offset: 0, page: SETTINGS, open: `${BIN} people get <id>`, emptyScope: "removed lately" });
    }
    const role = flagString(parsed, "role");
    const people = (await everybody()).filter((one) => (!role || one.role === role) && (!words || plain(`${one.name} ${one.email}`).includes(words)));
    const seen = await lastSeen(people.map((one) => one.id));
    const rows = people.map((one) => ({ id: short(one.id), name: one.name, email: one.email, role: one.role, last_seen: seen(one.id), ...(people.some((two) => two.pages.length) ? { pages: one.pages.length || "-" } : {}) }));
    return listView({ name: "people", noun: "person", nouns: "people", view: view(role ? `people with the role ${role}` : "people of the workspace"), rows, total: rows.length, offset: 0, page: SETTINGS, open: `${BIN} people get <id>`, emptyScope: words || role ? "that fit" : "in this workspace" });
  },
};

const guestPages = async (ids: string[]): Promise<(id: string) => Array<{ id: string; title: string; can: string }>> => {
  const answer = ids.length ? dict(await api.call("people-guest-pages", { body: { spaceId: await spaceId(), guestUserIds: ids, includeRecordMap: true } })) : {};
  return (id) =>
    strings(at(dict(answer.guestIdToPages)[id], "pageIds")).map((page) => {
      const block = record(answer.recordMap, "block", page);
      return { id: short(page), title: block ? titleOf(block) : "-", can: canOf(dicts(block?.permissions).find((item) => item.user_id === id)?.role) };
    });
};

export const get: Command = {
  spec: { path: "people get", summary: "One person: role, time zone, groups, teamspaces, last seen, and the pages a guest can open", positionals: [WHO], examples: [`${BIN} people get ann@example.com`, `${BIN} people get me`], screen: "item" },
  run: async (parsed) => {
    const [ids, all, space] = await Promise.all([personIds(parsed.positionals), everybody(), spaceId()]);
    const guests = ids.filter((id) => all.find((one) => one.id === id)?.pages.length);
    const [profiles, seen, pages, roles] = await Promise.all([
      api.call("people-profiles", { body: { userIds: ids, spaceId: space, includePermissionGroupMemberCounts: true } }).then(dict),
      lastSeen(ids),
      guestPages(guests),
      api.call("teams-roles", { body: { spaceId: space, userIds: ids } }).then(dict),
    ]);
    const people = ids.map((id) => {
      const one = all.find((person) => person.id === id);
      const profile = dict(dict(profiles.profiles)[id]);
      const groups = [...strings(profile.permissionGroups), ...dicts(profile.permissionGroups).map((group) => str(group.id, str(group.groupId)))].map((group) => str(dict(dict(profiles.permissionGroups)[group]).name, short(group)));
      const inTeams = Object.entries(dict(dict(roles.userTeamRolesMap)[id]));
      return { id: short(id), name: one?.name ?? "-", email: one?.email ?? "-", role: one?.role ?? "not in this workspace", last_seen: seen(id), joined: (one?.joined ? time(one.joined) : "") || "-", time_zone: str(profile.timeZone, "-"), groups: groups.join(", ") || "-", teamspaces: inTeams.map(([team, role]) => `${short(team)} (${str(role)})`).join(", ") || "-", ...(one?.pages.length ? { pages: pages(id) } : {}) };
    });
    const first = people[0];
    return {
      ...head(view(people.length === 1 ? `'${first?.name}'` : plural(people.length, "person", "people")), { page: SETTINGS }),
      ...(people.length === 1 ? { person: first } : { people }),
      ...moves([{ action: "change the role", command: `${BIN} people role ${first?.id} --role member` }, { action: "remove from the workspace", command: `${BIN} people remove ${first?.id}` }, { action: "share a page", command: `${BIN} share add <page> ${first?.id}` }]),
    };
  },
};

export const guests: Command = {
  spec: { path: "people guests", summary: "Guests of the workspace and every page each of them was given", examples: [`${BIN} people guests`], screen: "list" },
  run: async () => {
    const people = (await everybody()).filter((one) => one.role.includes("guest"));
    const [pages, seen] = await Promise.all([guestPages(people.map((one) => one.id)), lastSeen(people.map((one) => one.id))]);
    const rows = people.flatMap((one) => {
      const theirs = pages(one.id);
      return (theirs.length ? theirs : [{ id: "-", title: "-", can: "-" }]).map((page) => ({ guest: one.name, email: one.email, last_seen: seen(one.id), page: page.title, can: page.can, id: page.id }));
    });
    return listView({ name: "pages", noun: "page of a guest", nouns: "pages of guests", view: view("guests and their pages"), rows, total: rows.length, offset: 0, page: SETTINGS, open: `${BIN} share show <id>`, emptyScope: "in this workspace", help: [`Take one off a page: \`${BIN} share remove <page> <email>\`; out of everything: \`${BIN} people remove <email>\``] });
  },
};

const ROLE = { name: "role", type: "string" as const, value: "<owner|admin|member|restricted>", choices: Object.keys(ROLES), desc: "Their role in the workspace" };
const rolesNow = async (ids: string[]): Promise<Record<string, string>> => {
  const all = await everybody();
  return Object.fromEntries(ids.map((id) => [all.find((one) => one.id === id)?.email ?? short(id), all.find((one) => one.id === id)?.role ?? "not in this workspace"]));
};

export const invite = defineWrite(api, {
  spec: {
    path: "people invite",
    summary: "Add people to the workspace as members, with an invitation by email",
    positionals: [{ ...WHO, desc: "Email addresses" }],
    flags: [{ ...ROLE, default: "member" }, { name: "message", type: "string", value: "<text>", desc: "A note in the invitation" }, { name: "quiet", type: "boolean", desc: "Send no email" }, { name: "until", type: "string", value: "<2027-01-31>", desc: "When the membership ends by itself" }],
    notes: ["A guest belongs to a page: `share add <page> <email>`", "On a paid plan every member is billed"],
    examples: [`${BIN} people invite ann@example.com bob@example.com --message "Welcome"`],
  },
  plan: async (parsed) => {
    const emails = parsed.positionals.map((one) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(one) ? one.toLowerCase() : usage(`'${one}' is no email address`)));
    const role = (flagString(parsed, "role") ?? "member") as Role;
    const quiet = flagBool(parsed, "quiet");
    const space = await spaceId();
    const ids = emails.map(() => "");
    const until = flagString(parsed, "until");
    const ends = until === undefined ? undefined : Date.parse(until);
    if (Number.isNaN(ends)) usage(`'${until}' is no day`, ["Give it as 2027-01-31"]);
    const learn = (answers: unknown[]): void => emails.forEach((_, i) => void (ids[i] = str(dict(answers[i]).userId)));
    const invitation = (): Dict => ({ action: "create_invites", spaceId: space, target: { table: "space", id: space }, invitees: ids.map((userId) => ({ userId: userId || "(the id of the new account)", role: { owner: "editor", admin: "membership_admin", member: "read_and_write", restricted: "read_and_write" }[role] })), flowId: randomUUID(), ...(flagString(parsed, "message") === undefined ? {} : { message: flagString(parsed, "message") }), origin: "share_menu", disableInviteEmail: quiet, notifySharer: false, useSudoMode: false });
    const adding = (): Dict => ({ spaceId: space, userIds: ids.map((id) => id || "(the id of the new account)"), membershipType: ROLES[role], ...(ends === undefined ? {} : { expirationTime: ends }) });
    const steps: WriteStep[] = [
      ...emails.map((email) => ({ says: `find the Notion account of ${email}, or make a place for one`, operation: "people-new-user", input: { body: { email, preferredLocaleOrigin: "inferred_from_inviter", preferredLocale: "en-US" } } })),
      { says: "write the invitation", operation: "people-invite", input: { body: invitation() }, from: (answers) => (learn(answers), { body: invitation() }) },
      { says: "add them to the workspace", operation: "people-add", input: { body: adding() }, from: () => ({ body: adding() }) },
    ];
    return { target: `people ${emails.join(", ")}`, effect: `they become ${role} of the workspace${quiet ? ", without an email" : " and get an email"}`, steps, done: `invited ${plural(emails.length, "person", "people")}`, sets: Object.fromEntries(emails.map((email) => [email, role])), read: async () => { const all = await everybody(); return Object.fromEntries(emails.map((email, i) => [email, all.find((one) => one.id === ids[i])?.role ?? "not in this workspace"])); }, check: `${BIN} people` };
  },
});

export const role = defineWrite(api, {
  spec: { path: "people role", summary: "Change the role of members, make a guest a member, or let a membership end on a day", positionals: [WHO], flags: [ROLE, { name: "until", type: "string", value: "<2027-01-31|never>", desc: "When the membership ends by itself (one person)" }], examples: [`${BIN} people role ann@example.com --role owner`, `${BIN} people role ann@example.com --until 2027-01-31`] },
  plan: async (parsed) => {
    const [ids, space] = await Promise.all([personIds(parsed.positionals), spaceId()]);
    const to = flagString(parsed, "role") as Role | undefined;
    const until = flagString(parsed, "until");
    if (!to && until === undefined) usage("say what changes", ["Give --role or --until"]);
    const ends = until === undefined || until === "never" ? null : Date.parse(until);
    if (Number.isNaN(ends)) usage(`'${until}' is no day`, ["Give it as 2027-01-31, or never"]);
    const before = await rolesNow(ids);
    const steps: WriteStep[] = ids.flatMap((id, i) => {
      const guest = Object.values(before)[i]?.includes("guest");
      return [
        ...(to ? [guest ? { says: `make ${parsed.positionals[i]} a member`, operation: "people-add", input: { body: { spaceId: space, userIds: [id], membershipType: ROLES[to] } } } : { says: `make ${parsed.positionals[i]} ${to}`, operation: "people-role", input: { body: { spaceId: space, userId: id, membershipType: ROLES[to] } } }] : []),
        ...(until === undefined ? [] : [{ says: `the membership of ${parsed.positionals[i]} ends ${until}`, operation: "people-expiry", input: { body: { spaceId: space, userId: id, expirationTime: ends } } }]),
      ];
    });
    return {
      target: `people ${parsed.positionals.join(", ")}`,
      effect: [to ? `they become ${to}` : "", until === undefined ? "" : until === "never" ? "the membership has no end" : `the membership ends ${until}`].filter(Boolean).join("; "),
      steps,
      done: "changed the membership",
      sets: (to ? Object.fromEntries(Object.keys(before).map((key) => [key, to])) : { ends: until as string }) as Record<string, string>,
      first: before,
      ...(to ? { read: () => rolesNow(ids) } : { after: () => ({ ends: until as string }) }),
      noop: (now) => (until === undefined && Object.values(now).every((one) => one === to) ? `already ${to}` : undefined),
      check: `${BIN} people`,
    };
  },
});

export const remove = defineWrite(api, {
  spec: { path: "people remove", summary: "Remove members or guests from the workspace", positionals: [WHO], flags: [{ name: "sign-out", type: "boolean", desc: "Also end their sessions" }], notes: ["Their private pages can be given to somebody for a while: `people transfer <them> <to>`"], examples: [`${BIN} people remove ann@example.com`] },
  plan: async (parsed) => {
    const [ids, space, me] = await Promise.all([personIds(parsed.positionals), spaceId(), currentUser()]);
    const before = await rolesNow(ids);
    return { target: `people ${parsed.positionals.join(", ")}`, effect: `${ids.includes(me.id) ? "you leave the workspace" : "they lose access to everything in the workspace"}`, operation: "people-remove", input: { body: { userIds: ids, spaceId: space, revokeUserTokens: flagBool(parsed, "sign-out") } }, done: `removed ${plural(ids.length, "person", "people")}`, sets: Object.fromEntries(Object.keys(before).map((key) => [key, "not in this workspace"])), first: before, read: async () => { const all = await everybody(); return Object.fromEntries(Object.keys(before).map((key, i) => [key, all.find((one) => one.id === ids[i])?.role ?? "not in this workspace"])); }, noop: (now) => (Object.values(now).every((one) => one === "not in this workspace") ? "none of them is in the workspace" : undefined), check: `${BIN} people` };
  },
});

export const transfer = defineWrite(api, {
  spec: { path: "people transfer", summary: "Give the private pages or the workers of somebody who left to another member", positionals: [{ name: "from", desc: "Who left", required: true }, { name: "to", desc: "Who gets them", required: true }], flags: [{ name: "what", type: "string", choices: ["pages", "workers"], default: "pages", desc: "What is handed over" }], examples: [`${BIN} people transfer ann@example.com me`] },
  noDiff: "the pages of somebody else cannot be seen before they are handed over",
  plan: async (parsed) => {
    const [[from, to], space] = await Promise.all([personIds(parsed.positionals), spaceId()]);
    const what = flagString(parsed, "what") ?? "pages";
    return { target: `${what} of ${parsed.positionals[0]}`, effect: `they go to ${parsed.positionals[1]}`, operation: "people-transfer", input: { body: { spaceId: space, fromUserId: from, toUserId: to, contentTypes: [what] } }, done: `handed over the ${what}`, sets: { [what]: `with ${parsed.positionals[1]}` }, check: `${BIN} people list --removed` };
  },
});

const linkOf = async (): Promise<Record<string, string>> => {
  const space = await spaceId();
  const [answer, held] = await Promise.all([api.call("people-invite-link", { body: { spaceId: space } }).then(dict), readRecord("space", space)]);
  return { works: held?.invite_link_enabled ? "on" : "off", address: `https://app.notion.com/invite/${str(answer.inviteLinkCode)}` };
};
export const link: Command = {
  spec: { path: "people link", summary: "The invite link of the workspace: whoever opens it becomes a member", examples: [`${BIN} people link`], screen: "item" },
  run: async () => {
    const state = await linkOf();
    return { ...head(view("invite link of the workspace"), { page: SETTINGS }), ...state, ...moves([state.works === "on" ? { action: "turn it off", command: `${BIN} people link-set --allow off` } : { action: "turn it on", command: `${BIN} people link-set --allow on` }, { action: "make a new one", command: `${BIN} people link-set --new` }]) };
  },
};
export const linkSet = defineWrite(api, {
  spec: { path: "people link-set", summary: "Turn the invite link on or off, or replace it by a new one", flags: [{ name: "allow", type: "string", choices: ["on", "off"], desc: "Whether the link works" }, { name: "new", type: "boolean", desc: "Make a new link; the old one stops working" }], examples: [`${BIN} people link-set --allow off`, `${BIN} people link-set --new`] },
  plan: async (parsed) => {
    const [space, before] = await Promise.all([spaceId(), linkOf()]);
    const allow = flagString(parsed, "allow");
    const fresh = flagBool(parsed, "new");
    if (!allow && !fresh) usage("say what changes", ["Give --allow on, --allow off or --new"]);
    const steps: WriteStep[] = [...(allow ? [{ says: `turn the link ${allow}`, operation: "transact", input: { body: await transaction([{ table: "space", id: space, command: "update", args: { invite_link_enabled: allow === "on" } }]) } }] : []), ...(fresh ? [{ says: "make a new link", operation: "people-invite-link-new", input: { body: { spaceId: space } } }] : [])];
    return { target: "invite link of the workspace", effect: [allow ? `it works: ${allow}` : "", fresh ? "the old address stops working" : ""].filter(Boolean).join("; "), steps, done: "changed the invite link", ...(allow ? { sets: { works: allow } } : {}), first: before, read: linkOf, noop: (now) => (!fresh && now.works === allow ? `the link is ${allow} already` : undefined), check: `${BIN} people link` };
  },
});

