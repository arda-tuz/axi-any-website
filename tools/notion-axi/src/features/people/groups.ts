import { defineWrite, empty, flagList, flagString, head, listView, moves, plural, str, usage, view, dict, type Command, type Dict, type WriteStep } from "axi-site-kit";
import { short } from "../../ids.ts";
import { api } from "./api.ts";
import { groupMembers, groupNamed, groups, nameOf, personIds, spaceId } from "./directory.ts";

const BIN = "notion-axi";
const SETTINGS = "https://app.notion.com/?target=members";
const GROUP = { name: "group", desc: "Its name or id", required: true };

export const groupList: Command = {
  spec: { path: "people groups", summary: "Groups of the workspace and how many people are in each", examples: [`${BIN} people groups`], screen: "list" },
  run: async () => {
    const rows = (await groups()).map((one) => ({ id: short(one.id), name: one.name, members: one.members, managed_by: one.managed }));
    return listView({ name: "groups", noun: "group", view: view("groups of the workspace"), rows, total: rows.length, offset: 0, page: SETTINGS, open: `${BIN} people group <id>`, emptyScope: "in this workspace", help: rows.length ? [] : [`Make one: \`${BIN} people group-create <name> --add <who>\``] });
  },
};

export const groupShow: Command = {
  spec: { path: "people group", summary: "Who is in a group", positionals: [GROUP], examples: [`${BIN} people group Design`], screen: "item" },
  run: async (parsed) => {
    const one = await groupNamed(parsed.positionals[0] as string);
    const [ids, name] = await Promise.all([groupMembers(one.id), nameOf()]);
    const id = short(one.id);
    return {
      ...head(view(`group '${one.name}'`), { page: SETTINGS }),
      id,
      ...(one.icon ? { icon: one.icon } : {}),
      members: ids.length ? ids.map((who) => ({ id: short(who), name: name(who) })) : empty("person", "in this group", "people"),
      ...moves([{ action: "add people", command: `${BIN} people group-edit ${id} --add <who>` }, { action: "rename it", command: `${BIN} people group-edit ${id} --name <name>` }, { action: "delete it", command: `${BIN} people group-delete ${id}` }]),
    };
  },
};

export const groupCreate = defineWrite(api, {
  spec: { path: "people group-create", summary: "Make a group", positionals: [{ name: "name", desc: "Its name", required: true }], flags: [{ name: "add", type: "list", value: "<who,...>", desc: "Who is in it" }, { name: "icon", type: "string", value: "<emoji>", desc: "Its icon" }], notes: ["Groups need a plan that has them (Plus and above)"], examples: [`${BIN} people group-create Design --add ann@example.com,me`] },
  noDiff: "the group is not there before",
  plan: async (parsed) => {
    const [ids, space] = await Promise.all([personIds(flagList(parsed, "add")), spaceId()]);
    const name = parsed.positionals[0] as string;
    const icon = flagString(parsed, "icon");
    return { target: `group '${name}'`, effect: `it is made with ${plural(ids.length, "person", "people")}`, operation: "groups-create", input: { body: { spaceId: space, name, ...(icon ? { icon } : {}), ...(ids.length ? { userIds: ids } : {}) } }, done: "made the group", after: (answer) => ({ id: short(str(dict(answer).groupId)), name, people: String(ids.length) }), check: `${BIN} people groups` };
  },
});

export const groupEdit = defineWrite(api, {
  spec: {
    path: "people group-edit",
    summary: "Rename a group, add people, take them out, or make them owners of the group",
    positionals: [GROUP],
    flags: [{ name: "name", type: "string", value: "<text>", desc: "New name" }, { name: "icon", type: "string", value: "<emoji>", desc: "New icon" }, { name: "add", type: "list", value: "<who,...>", desc: "People to add" }, { name: "remove", type: "list", value: "<who,...>", desc: "People to take out" }, { name: "owner", type: "list", value: "<who,...>", desc: "People of the group who may manage it" }],
    examples: [`${BIN} people group-edit Design --add bob@example.com --remove ann@example.com`],
  },
  plan: async (parsed) => {
    const one = await groupNamed(parsed.positionals[0] as string);
    const [before, add, remove, owner, space, name] = await Promise.all([groupMembers(one.id), personIds(flagList(parsed, "add")), personIds(flagList(parsed, "remove")), personIds(flagList(parsed, "owner")), spaceId(), nameOf()]);
    const look = Object.fromEntries((["name", "icon"] as const).flatMap((flag) => (flagString(parsed, flag) === undefined ? [] : [[flag, flagString(parsed, flag) as string]])));
    const members = (operation: Dict, says: string): WriteStep => ({ says, operation: "groups-change", input: { body: { spaceId: space, groupId: one.id, operation } } });
    const steps: WriteStep[] = [
      ...(Object.keys(look).length ? [{ says: "change its look", operation: "groups-update", input: { body: { spaceId: space, groupId: one.id, ...look } } }] : []),
      ...(add.length ? [members({ op: "add", userIds: add }, `add ${add.map(name).join(", ")}`)] : []),
      ...(remove.length ? [members({ op: "remove", userIds: remove }, `take out ${remove.map(name).join(", ")}`)] : []),
      ...(owner.length ? [members({ op: "setRole", updates: owner.map((userId) => ({ userId, membershipType: "owner" })) }, `make ${owner.map(name).join(", ")} owner`)] : []),
    ];
    if (!steps.length) usage("say what changes", ["Give --name, --icon, --add, --remove or --owner"]);
    const state = async (): Promise<Record<string, string>> => {
      const [ids, all] = await Promise.all([groupMembers(one.id), groups()]);
      const now = all.find((two) => two.id === one.id);
      return { name: now?.name ?? "-", icon: now?.icon || "-", people: ids.map(name).join(", ") || "-", managed_by: now?.managed || "-" };
    };
    return { target: `group '${one.name}'`, effect: steps.map((step) => step.says).join("; "), steps, done: "changed the group", sets: look, first: { name: one.name, icon: one.icon || "-", people: before.map(name).join(", ") || "-", managed_by: one.managed || "-" }, read: state, check: `${BIN} people group ${short(one.id)}` };
  },
});

export const groupDelete = defineWrite(api, {
  spec: { path: "people group-delete", summary: "Delete a group; its people stay in the workspace", positionals: [GROUP], examples: [`${BIN} people group-delete Design`] },
  plan: async (parsed) => {
    const one = await groupNamed(parsed.positionals[0] as string);
    return { target: `group '${one.name}'`, effect: `it is deleted; its ${plural(one.members, "person", "people")} lose what the group could open`, operation: "groups-delete", input: { body: { spaceId: await spaceId(), groupId: one.id } }, done: "deleted the group", sets: { exists: "no" }, first: { exists: "yes" }, read: async () => ({ exists: (await groups()).some((two) => two.id === one.id) ? "yes" : "no" }), check: `${BIN} people groups` };
  },
});

