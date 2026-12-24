import { defineWrite, dict, flagString, listView, str, usage, view, type Command } from "axi-site-kit";
import { parseRef } from "../../ids.ts";
import { users } from "../../props.ts";
import { recordsOf, time } from "../../records.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { BIN, known, PAGE, picture, short } from "./space.ts";

interface Emoji {
  id: string;
  name: string;
  url: string;
  by: string;
  added: unknown;
}
async function emojis(): Promise<{ all: Emoji[]; total: number }> {
  const answer = dict(await api.call("space-emojis", { body: { spaceId: (await currentWorkspace()).id, limit: 200, offset: 0 } }));
  const all = recordsOf(answer.recordMap, "custom_emoji").filter((one) => one.alive !== false).map((one) => ({ id: str(one.id), name: str(one.name), url: str(one.url), by: str(one.created_by_id), added: one.created_time }));
  return { all: all.sort((a, b) => a.name.localeCompare(b.name)), total: known(answer.totalCount) ?? all.length };
}
async function named(text: string): Promise<Emoji> {
  const { all } = await emojis();
  const id = parseRef(text)?.id;
  const bare = text.replace(/^:|:$/g, "");
  const hits = all.filter((one) => (id ? one.id === id : one.name === bare));
  return hits.length === 1 ? (hits[0] as Emoji) : usage(hits.length ? `${hits.length} emojis are called '${bare}'` : `the workspace has no emoji '${bare}'`, (hits.length ? hits : all).slice(0, 20).map((one) => `${short(one.id)}  ${one.name}`));
}
const read = (id: string) => async (): Promise<Record<string, string>> => {
  const one = (await emojis()).all.find((held) => held.id === id);
  return one ? { name: one.name, picture: shown(one.url) } : { name: "-", picture: "-" };
};
/** A picture given as a file is stored inside its address. */
const shown = (url: string): string => (url.startsWith("data:") ? `${url.slice(5, url.indexOf(";"))} inside the record, ${url.length} characters` : url);

export const list: Command = {
  spec: { path: "workspace emoji", summary: "The emojis of the workspace: name, picture, who added them", examples: [`${BIN} workspace emoji`], screen: "list" },
  run: async () => {
    const [{ all, total }, people] = await Promise.all([emojis(), users().catch(() => [])]);
    const rows = all.map((one) => ({ name: one.name, id: short(one.id), by: people.find((person) => person.id === one.by)?.name ?? "-", added: time(one.added), picture: shown(one.url) }));
    return listView({ name: "emojis", noun: "emoji", view: view("emojis of the workspace"), rows, total, offset: 0, page: PAGE, open: `${BIN} workspace emoji-edit <name> --name <new name>`, emptyScope: "in this workspace", help: [`Add one: \`${BIN} workspace emoji-add <name> <file or address>\``] });
  },
};

export const add = defineWrite(api, {
  spec: { path: "workspace emoji-add", summary: "Add an emoji to the workspace from a picture", positionals: [{ name: "name", desc: "Its name", required: true }, { name: "picture", desc: "File (png, jpg, gif, webp, svg) or address", required: true }], examples: [`${BIN} workspace emoji-add shipped ./shipped.png`] },
  noDiff: "a new emoji has no state before it",
  plan: async (parsed) => {
    const [name, file] = parsed.positionals as [string, string];
    const bare = name.replace(/^:|:$/g, "");
    const url = picture(file);
    return { target: `emoji '${bare}'`, effect: "everybody in the workspace can use it", operation: "space-emoji-new", input: { body: { spaceId: (await currentWorkspace()).id, name: bare, url } }, done: "added the emoji", sets: { name: bare }, whole: true, after: (answer) => { const one = recordsOf(dict(answer).recordMap, "custom_emoji")[0]; return { name: str(one?.name, bare), id: short(str(dict(answer).customEmojiId)) }; }, check: `${BIN} workspace emoji` };
  },
});

export const edit = defineWrite(api, {
  spec: { path: "workspace emoji-edit", summary: "Rename an emoji of the workspace or give it another picture", positionals: [{ name: "emoji", desc: "Its name or id", required: true }], flags: [{ name: "name", type: "string", value: "<text>", desc: "The new name" }, { name: "picture", type: "string", value: "<file|address>", desc: "The new picture" }], examples: [`${BIN} workspace emoji-edit shipped --name done`] },
  plan: async (parsed) => {
    const one = await named(parsed.positionals[0] as string);
    const [name, file] = [flagString(parsed, "name"), flagString(parsed, "picture")];
    if (name === undefined && file === undefined) usage("say what changes", ["Give --name or --picture"]);
    const url = file === undefined ? undefined : picture(file);
    const sets = { ...(name === undefined ? {} : { name }), ...(url === undefined ? {} : { picture: shown(url) }) };
    return { target: `emoji '${one.name}'`, effect: Object.entries(sets).map(([what, to]) => `${what} becomes ${to}`).join("; "), operation: "space-emoji-edit", input: { body: { spaceId: (await currentWorkspace()).id, customEmojiId: one.id, name: name ?? one.name, ...(url === undefined ? {} : { url }) } }, done: "changed the emoji", sets, first: { name: one.name, picture: shown(one.url) }, read: read(one.id), noop: (now) => (url === undefined && now.name === name ? "it has this name already" : undefined), check: `${BIN} workspace emoji` };
  },
});

export const remove = defineWrite(api, {
  spec: { path: "workspace emoji-delete", summary: "Delete emojis of the workspace", positionals: [{ name: "emoji", desc: "Names or ids", required: true, variadic: true }], examples: [`${BIN} workspace emoji-delete shipped`] },
  plan: async (parsed) => {
    const [{ id: spaceId }, all] = await Promise.all([currentWorkspace(), Promise.all(parsed.positionals.map(named))]);
    const state = (there: (id: string) => boolean): Record<string, string> => Object.fromEntries(all.map((one) => [one.name, there(one.id) ? "there" : "gone"]));
    return { target: `emoji ${all.map((one) => one.name).join(", ")}`, effect: "pages that use it show an empty sign", steps: all.map((one) => ({ says: `delete ${one.name}`, operation: "space-emoji-delete", input: { body: { spaceId, customEmojiId: one.id } } })), done: "deleted the emoji", sets: state(() => false), first: state(() => true), read: async () => { const left = (await emojis()).all; return state((id) => left.some((one) => one.id === id)); }, check: `${BIN} workspace emoji` };
  },
});
