import { dicts, fail, flagString, plural, str, usage, view, type Command, type Dict, type Group } from "axi-site-kit";
import { api as shared } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, word } from "../../format.ts";
import { allProjects, pick, PROJECT } from "../../refs.ts";
import { near } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { api } from "./api.ts";

const TAG = { name: "tag", desc: "A tag by its name", required: true };
/** The colours the page offers. */
const COLOURS: Record<string, string> = { red: "#B83A33", orange: "#C95807", yellow: "#D5A723", green: "#2DA94F", blue: "#1EA1E3", purple: "#8F39A5", pink: "#E03990", grey: "#767676" };
const colour = (given: string): string => COLOURS[given.toLowerCase()] ?? (/^#[0-9a-f]{6}$/i.test(given) ? given : usage(`'${given}' is no colour`, [`Give ${Object.keys(COLOURS).join(", ")}, or a value like #1EA1E3`]));
const nameOfColour = (value: string): string => Object.entries(COLOURS).find(([, hex]) => hex.toLowerCase() === value.toLowerCase())?.[0] ?? (value || "-");
const load = async (): Promise<Dict[]> => dicts(await shared.call("tags"));
function find(tags: Dict[], given = ""): Dict {
  const same = tags.find((one) => str(one.name) === given) ?? tags.find((one) => str(one.name).toLowerCase() === given.trim().toLowerCase());
  return same ?? fail("NOT_FOUND", `there is no tag '${given}'`, [...near(given, tags.map((one) => str(one.name)), "The tags"), `Make it: \`${BIN} tags create ${word(given)}\``]);
}
const count = (tag: Dict): number => (tag.project_ids as string[]).length;

const list = defineRows({ path: "tags list", summary: "Your tags and how many projects have each", name: "tags", noun: "tag", key: "name", columns: ["projects", "colour"], examples: [`${BIN} tags`] }, async () => ({
  view: view("the tags of the account", "by name"),
  rows: (await load()).map((one) => ({ name: str(one.name), projects: count(one), colour: nameOfColour(str(one.color)) })).sort((a, b) => a.name.localeCompare(b.name)),
  page: `${HOME}/project`,
  tabs: `projects: \`${BIN} projects\`, projects without a tag: \`${BIN} projects list --tag none\``,
  open: `${BIN} projects list --tag <name>`,
  command: `${BIN} tags list`,
  help: [`Make one: \`${BIN} tags create "<name>"\``],
}));

const HUE = { name: "colour", type: "string" as const, value: "<colour>", desc: `${Object.keys(COLOURS).join(", ")}, or #rrggbb` };
const create = defineChange(api, {
  spec: { path: "tags create", summary: "Make a tag", positionals: [TAG], flags: [{ ...HUE, default: "blue" }], examples: [`${BIN} tags create Thesis --colour green`] },
  plan: async (parsed) => {
    const name = parsed.positionals[0] as string;
    const color = colour(flagString(parsed, "colour") as string);
    const state = async (): Promise<Record<string, string>> => ({ tag: (await load()).some((one) => one.name === name) ? name : "none" });
    return { target: "the tags of the account", effect: `make the tag "${name}"`, operation: "tag-new", input: { body: { name, color } }, done: `made the tag "${name}"`, sets: { tag: name }, read: state, noop: (before) => (before.tag === name ? "there is such a tag already" : undefined), check: `${BIN} tags list`, help: [`Put it on projects: \`${BIN} tags add ${word(name)} <project>\``] };
  },
});
const edit = defineChange(api, {
  spec: { path: "tags edit", summary: "Rename a tag or give it another colour", positionals: [TAG], flags: [{ name: "name", type: "string", value: "<name>", desc: "The new name" }, HUE], examples: [`${BIN} tags edit Thesis --name "Thesis 2027"`] },
  plan: async (parsed) => {
    const [name, hue] = [flagString(parsed, "name"), flagString(parsed, "colour")];
    if (!name && !hue) usage("nothing to change", ["Give --name or --colour"]);
    const tag = find(await load(), parsed.positionals[0]);
    const wanted = { name: name ?? str(tag.name), color: hue ? colour(hue) : str(tag.color) };
    const state = (one: Dict): Record<string, string> => ({ name: str(one.name), colour: nameOfColour(str(one.color)) });
    return { target: `tag "${str(tag.name)}"`, effect: `make it "${wanted.name}", ${nameOfColour(wanted.color)}`, operation: "tag-edit", input: { path: { tag: str(tag._id) }, body: wanted }, done: "changed the tag", sets: state(wanted), first: state(tag), read: async () => state((await load()).find((one) => one._id === tag._id) ?? {}), noop: () => (wanted.name === tag.name && wanted.color === tag.color ? "it is so already" : undefined), check: `${BIN} tags list` };
  },
});
const remove = defineChange(api, {
  spec: { path: "tags delete", summary: "Delete a tag; its projects stay", positionals: [TAG], examples: [`${BIN} tags delete Thesis`] },
  plan: async (parsed) => {
    const tag = find(await load(), parsed.positionals[0]);
    return { target: `tag "${str(tag.name)}", on ${plural(count(tag), "project")}`, effect: "delete the tag", operation: "tag-delete", input: { path: { tag: str(tag._id) } }, done: "deleted the tag", sets: { there: "no" }, first: { there: "yes" }, read: async () => ({ there: (await load()).some((one) => one._id === tag._id) ? "yes" : "no" }), check: `${BIN} tags list` };
  },
});

const onProjects = (on: boolean): Command =>
  defineChange(api, {
    spec: { path: on ? "tags add" : "tags remove", summary: on ? "Put a tag on projects" : "Take a tag off projects", positionals: [TAG, { ...PROJECT, variadic: true }], examples: [`${BIN} tags ${on ? "add" : "remove"} Thesis "My paper"`] },
    plan: async (parsed) => {
      const [given = "", ...named] = parsed.positionals;
      const [tags, projects] = await Promise.all([load(), allProjects()]);
      const tag = find(tags, given);
      const chosen = named.map((one) => pick(projects, one));
      const ids = chosen.map((one) => str(one.id));
      const state = (one: Dict): Record<string, string> => Object.fromEntries(chosen.map((project) => [str(project.name), ((one.project_ids ?? []) as string[]).includes(str(project.id)) ? "has it" : "without it"]));
      const goal = on ? "has it" : "without it";
      const before = state(tag);
      return { target: `tag "${str(tag.name)}"`, effect: `${on ? "put it on" : "take it off"} ${chosen.map((one) => `"${str(one.name)}"`).join(", ")}`, operation: on ? "tag-put" : "tag-take", input: { path: { tag: str(tag._id) }, body: { projectIds: ids } }, done: on ? "put the tag on" : "took the tag off", sets: Object.fromEntries(chosen.map((one) => [str(one.name), goal])), first: before, read: async () => state((await load()).find((one) => one._id === tag._id) ?? {}), noop: () => (Object.values(before).every((one) => one === goal) ? "it is so already" : undefined), check: `${BIN} projects list --tag ${word(str(tag.name))}` };
    },
  });

const tags: Group = { name: "tags", summary: "Your own tags for projects: make, change, delete, put on, take off", subcommands: { list, create, edit, delete: remove, add: onProjects(true), remove: onProjects(false) }, fallback: "list" };
export default tags;
