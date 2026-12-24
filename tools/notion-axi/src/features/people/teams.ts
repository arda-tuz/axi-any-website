import { at, defineWrite, dict, dicts, empty, flagList, flagString, head, listView, moves, plural, str, usage, view, type Command, type Dict, type FlagSpec, type Parsed, type WriteStep } from "axi-site-kit";
import { short } from "../../ids.ts";
import { readRecord, readRecords, time, titleOf, transaction, type Change } from "../../records.ts";
import { currentUser } from "../../workspace.ts";
import { api } from "./api.ts";
import { nameOf, personIds, spaceId, teamNamed, teams, type Team } from "./directory.ts";

const BIN = "notion-axi";
const TEAM = { name: "team", desc: "Its name or id", required: true };
const address = (id: string): string => `https://app.notion.com/team/${short(id)}`;
const ON_OFF = ["on", "off"];
const CAN = { view: "reader", comment: "comment_only", edit: "read_and_write", full: "editor", nothing: "none" } as const;
type Can = keyof typeof CAN;
const canOf = (role: unknown): string => (Object.keys(CAN) as Can[]).find((can) => CAN[can] === role) ?? "nothing";

export const teamList: Command = {
  spec: { path: "people teams", summary: "Teamspaces: who may see and join them, your role, how many are in them, archived ones too", examples: [`${BIN} people teams`], screen: "list" },
  run: async () => {
    const rows = (await teams()).map((one) => ({ id: short(one.id), name: one.name, access: one.access, you: one.own, people: one.people, state: one.state }));
    return listView({ name: "teamspaces", noun: "teamspace", view: view("teamspaces of the workspace"), rows, total: rows.length, offset: 0, page: "https://app.notion.com/?target=teams", open: `${BIN} people team <id>`, emptyScope: "in this workspace", help: rows.length ? [] : [`Make one: \`${BIN} people team-create <name>\``] });
  },
};

/** Everything a teamspace's settings show, in the words of the flags that change it. */
function stateOf(record: Dict | undefined): Record<string, string> {
  const settings = dict(record?.settings);
  const items = dicts(record?.permissions);
  const role = (type: string): string => canOf(items.find((item) => item.type === type)?.role);
  const on = (key: string): string => (settings[key] ? "off" : "on");
  return {
    name: str(record?.name),
    description: str(record?.description) || "-",
    icon: str(record?.icon) || "-",
    access: settings.visibility === "team_members" ? "private" : settings.space_member_join_access === "invite_only" ? "closed" : "open",
    default: record?.is_default ? "on" : "off",
    "members-can": role("explicit_team_permission"),
    "others-can": role("space_permission"),
    "invite-by": settings.invite_access === "team_owners" ? "owners" : "members",
    guests: on("disable_guests"),
    public: on("disable_public_access"),
    export: on("disable_export"),
    "edit-sidebar": settings.disable_team_page_edits ? "owners" : "members",
    state: record?.archived_at ? `archived ${time(record.archived_at)}` : "active",
  };
}

export const teamShow: Command = {
  spec: { path: "people team", summary: "One teamspace: its settings, its people and its pages at the top", positionals: [TEAM], examples: [`${BIN} people team Makers`], screen: "item" },
  run: async (parsed) => {
    const one = await teamNamed(parsed.positionals[0] as string);
    const id = short(one.id);
    const tops = (Array.isArray(one.record.team_pages) ? one.record.team_pages : []).map(String);
    const [name, pages] = await Promise.all([nameOf(), tops.length ? readRecords(tops.map((page) => ({ table: "block", id: page }))) : []]);
    const members = dicts(one.record.membership);
    return {
      ...head(view(`teamspace '${one.name}'`), { page: address(one.id) }),
      id,
      ...stateOf(one.record),
      you: one.own,
      people: members.length ? members.map((who) => ({ id: short(str(who.user_id, str(who.group_id))), name: who.entity_type === "group" ? "group" : name(str(who.user_id)), role: str(who.type) })) : one.people,
      pages: pages.some(Boolean) ? pages.flatMap((page) => (page && page.alive !== false ? [{ id: short(str(page.id)), title: titleOf(page) }] : [])) : empty("page", "in this teamspace"),
      ...moves([{ action: "add people", command: `${BIN} people team-edit ${id} --add <who>` }, one.own === "-" ? { action: "join", command: `${BIN} people team-join ${id}` } : { action: "leave", command: `${BIN} people team-leave ${id}` }, one.state === "archived" ? { action: "restore", command: `${BIN} people team-restore ${id}` } : { action: "archive", command: `${BIN} people team-archive ${id}` }]),
    };
  },
};

const SETTINGS: FlagSpec[] = [
  { name: "description", type: "string", value: "<text>", desc: "What it is for" },
  { name: "icon", type: "string", value: "<emoji>", desc: "Its icon" },
  { name: "access", type: "string", choices: ["open", "closed", "private"], desc: "open: anyone in the workspace can join; closed: seen, joined by invitation; private: seen by its members only" },
  { name: "default", type: "string", choices: ON_OFF, desc: "Everybody in the workspace is in it" },
  { name: "members-can", type: "string", choices: Object.keys(CAN), desc: "What its members can do with its pages" },
  { name: "others-can", type: "string", choices: Object.keys(CAN), desc: "What the rest of the workspace can do with them" },
  { name: "invite-by", type: "string", choices: ["members", "owners"], desc: "Who may invite" },
  { name: "guests", type: "string", choices: ON_OFF, desc: "Whether its pages can have guests" },
  { name: "public", type: "string", choices: ON_OFF, desc: "Whether its pages can be published" },
  { name: "export", type: "string", choices: ON_OFF, desc: "Whether its pages can be exported" },
  { name: "edit-sidebar", type: "string", choices: ["members", "owners"], desc: "Who may change the pages at its top" },
];
const PEOPLE: FlagSpec[] = [
  { name: "add", type: "list", value: "<who,...>", desc: "Members to add" },
  { name: "add-owner", type: "list", value: "<who,...>", desc: "Owners to add" },
];

/** The settings the flags name, as the teamspace's record holds them. */
function settingsOf(parsed: Parsed): Dict {
  const given = (flag: string): string | undefined => flagString(parsed, flag);
  const access = given("access");
  const off = (flag: string, key: string): Dict => (given(flag) === undefined ? {} : { [key]: given(flag) === "off" });
  return {
    ...(access ? { visibility: access === "private" ? "team_members" : "space_members", space_member_join_access: access === "open" ? "self_join" : "invite_only" } : {}),
    ...(given("invite-by") ? { invite_access: given("invite-by") === "owners" ? "team_owners" : "team_members" } : {}),
    ...off("guests", "disable_guests"),
    ...off("public", "disable_public_access"),
    ...off("export", "disable_export"),
    ...(given("edit-sidebar") ? { disable_team_page_edits: given("edit-sidebar") === "owners" } : {}),
  };
}
const asked = (parsed: Parsed, flags: FlagSpec[]): Record<string, string> => Object.fromEntries(flags.flatMap(({ name }) => (flagString(parsed, name) === undefined ? [] : [[name, flagString(parsed, name) || "-"]])));

export const teamCreate = defineWrite(api, {
  spec: { path: "people team-create", summary: "Make a teamspace", positionals: [{ name: "name", desc: "Its name", required: true }], flags: [...SETTINGS, ...PEOPLE], examples: [`${BIN} people team-create Makers --access closed --add ann@example.com`] },
  noDiff: "the teamspace is not there before",
  plan: async (parsed) => {
    const [space, me, add, owners] = await Promise.all([spaceId(), currentUser(), personIds(flagList(parsed, "add")), personIds(flagList(parsed, "add-owner"))]);
    const name = parsed.positionals[0] as string;
    const access = flagString(parsed, "access") ?? "open";
    const member = (type: string) => (id: string): Dict => ({ type, entity_type: "user", user_id: id });
    const role = (flag: string, usual: Can): string => CAN[(flagString(parsed, flag) as Can | undefined) ?? usual];
    let made = "";
    return {
      target: `teamspace '${name}'`,
      effect: `it is made, ${access}, with ${plural(1 + add.length + owners.length, "person", "people")}`,
      operation: "teams-create",
      input: { body: { spaceId: space, name, description: flagString(parsed, "description") ?? "", ...(flagString(parsed, "icon") ? { icon: flagString(parsed, "icon") } : {}), isDefault: flagString(parsed, "default") === "on", accessLevel: access, teamPermissionRole: role("members-can", "full"), spacePermissionRole: role("others-can", access === "open" ? "full" : "nothing"), members: [member("owner")(me.id), ...owners.map(member("owner")), ...add.map(member("member"))], settings: { visibility: "space_members", space_member_join_access: "self_join", invite_access: "team_members", disable_guests: false, disable_public_access: false, disable_export: false, disable_team_page_edits: false, ...settingsOf(parsed) } } },
      done: "made the teamspace",
      after: (answer) => {
        made = str(dict(answer).teamId);
        return { id: short(made), name, access, address: address(made) };
      },
      check: `${BIN} people teams`,
      help: [`Undo: \`${BIN} people team-archive "${name}"\``],
    };
  },
});

export const teamEdit = defineWrite(api, {
  spec: {
    path: "people team-edit",
    summary: "Change a teamspace: name, access, what people can do, who is in it",
    positionals: [TEAM],
    flags: [{ name: "name", type: "string", value: "<text>", desc: "New name" }, ...SETTINGS, ...PEOPLE, { name: "remove", type: "list", value: "<who,...>", desc: "People to take out" }],
    examples: [`${BIN} people team-edit Makers --access private --guests off`, `${BIN} people team-edit Makers --add bob@example.com --add-owner ann@example.com`],
  },
  plan: async (parsed) => {
    const one = await teamNamed(parsed.positionals[0] as string);
    const [space, add, owners, remove, name] = await Promise.all([spaceId(), personIds(flagList(parsed, "add")), personIds(flagList(parsed, "add-owner")), personIds(flagList(parsed, "remove")), nameOf()]);
    const settings = settingsOf(parsed);
    const look = Object.fromEntries(["name", "description", "icon"].flatMap((flag) => (flagString(parsed, flag) === undefined ? [] : [[flag, flagString(parsed, flag) as string]])));
    const base = flagString(parsed, "default");
    const access = flagString(parsed, "access");
    const item = (flag: string, type: string, extra: Dict): Change[] => {
      // Only an open teamspace gives the rest of the workspace anything.
      const can = (flagString(parsed, flag) as Can | undefined) ?? (flag === "others-can" && access && access !== "open" ? "nothing" : undefined);
      return can ? [{ table: "team", id: one.id, path: ["permissions"], command: "setPermissionItem", args: { type, ...extra, role: CAN[can] } }] : [];
    };
    const changes: Change[] = [
      ...(Object.keys(look).length || base ? [{ table: "team" as const, id: one.id, command: "update", args: { ...look, ...(base ? { is_default: base === "on" } : {}) } }] : []),
      ...(Object.keys(settings).length ? [{ table: "team" as const, id: one.id, path: ["settings"], command: "update", args: settings }] : []),
      ...item("members-can", "explicit_team_permission", { team_id: one.id }),
      ...item("others-can", "space_permission", {}),
    ];
    const isIn = (id: string): boolean => dicts(one.record.membership).some((who) => who.user_id === id);
    const put = (type: string) => (id: string): Dict => ({ op: "add", member: { type, entity_type: "user", user_id: id } });
    const operations = [...remove.map((id) => ({ op: "remove", target: { entity_type: "user", user_id: id } })), ...add.map(put("member")), ...owners.map(put("owner"))];
    const steps: WriteStep[] = [
      ...(changes.length ? [{ says: "change its settings", operation: "transact", input: { body: await transaction(changes) } }] : []),
      ...(operations.length ? [{ says: "change its people", operation: "teams-members", input: { body: { spaceId: space, teamId: one.id, operations, ...([...add, ...owners].some(isIn) ? { existingMembersToUpdate: [...add, ...owners].filter(isIn) } : {}), addNewMembersToSpace: false } } }] : []),
    ];
    if (!steps.length) usage("say what changes", ["Give --name, --access, --add, --remove or another flag (--help lists them)"]);
    const state = (record: Dict | undefined): Record<string, string> => ({ ...stateOf(record), people: dicts(record?.membership).map((who) => `${name(str(who.user_id, str(who.group_id)))} (${str(who.type)})`).join(", ") || "-" });
    return { target: `teamspace '${one.name}'`, effect: [...Object.entries(asked(parsed, [{ name: "name", type: "string", desc: "" }, ...SETTINGS])).map(([key, value]) => `${key} ${value}`), ...(add.length ? [`add ${add.map(name).join(", ")}`] : []), ...(owners.length ? [`owners ${owners.map(name).join(", ")}`] : []), ...(remove.length ? [`take out ${remove.map(name).join(", ")}`] : [])].join("; "), steps, done: "changed the teamspace", sets: asked(parsed, [{ name: "name", type: "string", desc: "" }, ...SETTINGS]), first: state(one.record), read: async () => state(await readRecord("team", one.id)), check: `${BIN} people team ${short(one.id)}` };
  },
});

const own = async (id: string): Promise<Record<string, string>> => ({ you: (await teams()).find((one) => one.id === id)?.own ?? "-" });
const NONE = /^(-|none)$/;
export const join = defineWrite(api, {
  spec: { path: "people team-join", summary: "Join an open teamspace, or ask to join a closed one", positionals: [TEAM], flags: [{ name: "message", type: "string", value: "<text>", desc: "A note for its owners, when you have to ask" }], examples: [`${BIN} people team-join Makers`] },
  plan: async (parsed) => {
    const one = await teamNamed(parsed.positionals[0] as string);
    const [space, me] = await Promise.all([spaceId(), currentUser()]);
    const ask = one.access !== "open";
    return { target: `teamspace '${one.name}'`, effect: ask ? "its owners are asked to let you in" : "you become a member", operation: ask ? "teams-ask" : "teams-members", input: { body: ask ? { type: "current-actor-to-team", teamId: one.id, message: flagString(parsed, "message") ?? "" } : { spaceId: space, teamId: one.id, operations: [{ op: "add", member: { type: "member", entity_type: "user", user_id: me.id } }], addNewMembersToSpace: false } }, done: ask ? "asked to join" : "joined the teamspace", first: { you: one.own }, sets: (ask ? { asked: "yes" } : { you: "member" }) as Record<string, string>, ...(ask ? { after: () => ({ asked: "yes" }) } : { read: () => own(one.id) }), noop: () => (NONE.test(one.own) ? undefined : `you are ${one.own} already`), check: `${BIN} people team ${short(one.id)}` };
  },
});
export const leave = defineWrite(api, {
  spec: { path: "people team-leave", summary: "Leave a teamspace", positionals: [TEAM], examples: [`${BIN} people team-leave Makers`] },
  plan: async (parsed) => {
    const one = await teamNamed(parsed.positionals[0] as string);
    const [space, me] = await Promise.all([spaceId(), currentUser()]);
    return { target: `teamspace '${one.name}'`, effect: "it leaves your sidebar; you keep what the workspace can open", operation: "teams-members", input: { body: { spaceId: space, teamId: one.id, operations: [{ op: "remove", target: { entity_type: "user", user_id: me.id } }], addNewMembersToSpace: false } }, done: "left the teamspace", first: { you: one.own }, read: () => own(one.id), noop: () => (NONE.test(one.own) ? "you are not in it" : undefined), check: `${BIN} people teams`, help: [`Back: \`${BIN} people team-join ${short(one.id)}\``] };
  },
});

const shelf = async (id: string): Promise<Record<string, string>> => ({ state: (await readRecord("team", id))?.archived_at ? "archived" : "active" });
/** Archive and restore are one field of the record, as the page writes them. */
const shelving = (on: boolean) => async (parsed: Parsed): ReturnType<Parameters<typeof defineWrite>[1]["plan"]> => {
  const one: Team = await teamNamed(parsed.positionals[0] as string);
  const me = await currentUser();
  const wanted = on ? "archived" : "active";
  return { target: `teamspace '${one.name}'`, effect: on ? "it leaves everybody's sidebar with its pages, and can be restored" : "it and its pages are back", operation: "transact", input: { body: await transaction([{ table: "team", id: one.id, command: "update", args: on ? { archived_by: me.id, archived_at: Date.now(), is_default: false } : { archived_by: null, archived_at: null, is_default: false } }]) }, done: on ? "archived the teamspace" : "restored the teamspace", sets: { state: wanted }, first: { state: at(one.record, "archived_at") ? "archived" : "active" }, read: () => shelf(one.id), noop: (now) => (now.state === wanted ? `it is ${wanted} already` : undefined), check: `${BIN} people team ${short(one.id)}`, help: on ? [`Undo: \`${BIN} people team-restore ${short(one.id)}\``] : [] };
};
export const archive = defineWrite(api, { spec: { path: "people team-archive", summary: "Archive a teamspace; Notion has no deleting for good", positionals: [TEAM], examples: [`${BIN} people team-archive Makers`] }, plan: shelving(true) });
export const restore = defineWrite(api, { spec: { path: "people team-restore", summary: "Bring an archived teamspace back", positionals: [TEAM], examples: [`${BIN} people team-restore Makers`] }, plan: shelving(false) });
