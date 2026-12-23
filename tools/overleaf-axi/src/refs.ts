import { cachePath, dict, dicts, fail, guessing, isAxiError, readJson, readSession, str, usage, writeJsonAtomic, type Dict } from "axi-site-kit";
import { join } from "node:path";
import { api } from "./api.ts";
import { BIN, projectName } from "./format.ts";
import { near, Room, type Entity } from "./room.ts";
import { site } from "./site.ts";

/** What a caller names: a project by its id, its address or its name, and a file by its path in the project. */

export const PROJECT = { name: "project", desc: "A project: its name, its id, or the address of its page", required: true };
export const PATH = { name: "path", desc: "A file of the project: its path as `files tree` prints it, `chapters/intro.tex`", required: true };

const ID = /^[0-9a-f]{24}$/;
/** The id in what a caller gives, when it holds one. */
export function idIn(given: string): string | undefined {
  const text = given.trim();
  return ID.test(text) ? text : /\/(?:project|Project)\/([0-9a-f]{24})/.exec(text)?.[1];
}

export async function allProjects(): Promise<Dict[]> {
  return dicts(dict(await api.call("projects", { body: { sort: { by: "lastUpdated", order: "desc" } } })).projects);
}

/** The one project a name stands for: exactly, else but for its capitals. Two of one name are listed, never chosen between. */
export function pick(projects: Dict[], given: string): Dict {
  const id = idIn(given);
  const text = given.trim();
  if (!text) usage("which project?", ["Give its name, its id or the address of its page"]);
  const fits = id ? projects.filter((one) => one.id === id) : [projects.filter((one) => one.name === text), projects.filter((one) => str(one.name).toLowerCase() === text.toLowerCase())].find((some) => some.length) ?? [];
  if (fits.length === 1) return fits[0] as Dict;
  if (fits.length) usage(`${fits.length} projects are called '${text}'`, fits.map((one) => `${str(one.id)}: changed ${str(one.lastUpdated).slice(0, 10)}${one.trashed ? ", in the trash" : one.archived ? ", archived" : ""}`));
  return fail("NOT_FOUND", id ? `this account has no project ${id}` : `this account has no project called '${text}'`, [...near(text, projects.map((one) => str(one.name)), "Its projects"), `Run \`${BIN} projects list\` for all of them`]);
}

export interface Project { id: string; name: string; of: Dict; label: string }
const asProject = (of: Dict): Project => ({ id: str(of.id), name: str(of.name), of, label: projectName(str(of.id), str(of.name)) });
/** The project itself, as the list of projects has it. */
export const loadProject = async (given = ""): Promise<Project> => asProject(pick(await allProjects(), given));

/** Read something of a project: with an id at once, with a name at once when the name was looked up before. */
export async function ofProject<Answer>(given: string, use: (id: string) => Promise<Answer>): Promise<{ id: string; answer: Answer }> {
  const id = idIn(given);
  if (id) return { id, answer: await use(id) };
  const { key, answer } = await guessing(site, `project ${given.trim().toLowerCase()}`, async () => (await loadProject(given)).id, use);
  return { id: key, answer };
}
/** The live channel of a project, for a change: with the right id only. */
export const openRoom = async (given: string): Promise<Room> => Room.open(idIn(given) ?? (await loadProject(given)).id);

/** The ids of a project's files as the live channel said them last; they never change, only which of them exist. */
const treeFile = (id: string): string => join(cachePath(site, "trees"), `${readSession(site)?.user?.id ?? "me"}-${id}.json`);
interface Kept { root: string; entities: Entity[] }
export function keepTree(id: string, room: Room): void {
  try {
    writeJsonAtomic(treeFile(id), { root: room.root, entities: room.entities } satisfies Kept, 0o600);
  } catch {
    // Nowhere to keep it: the next read opens the channel again.
  }
}
/** That tree as it was read last, without a request; empty when it never was. */
export const keptTree = (id: string): Entity[] => readJson<Kept>(treeFile(id))?.entities ?? [];

/**
 * The present text of one document. When the id behind the path is known from an earlier run, it is asked for at once, beside
 * the list of the paths that exist now; else the live channel gives both the id and the text.
 */
export async function textOf(id: string, path: string): Promise<{ text: string; path: string }> {
  const wanted = path.trim().replace(/^\.?\//, "");
  const known = readJson<Kept>(treeFile(id))?.entities.find((one) => one.path === wanted && one.kind === "doc");
  if (known) {
    const [paths, text] = await Promise.allSettled([api.call("entities", { path: { project: id } }), api.call("doc-text", { path: { project: id, doc: known.id } })]);
    if (paths.status === "rejected" && !(isAxiError(paths.reason) && paths.reason.code === "NOT_FOUND")) throw paths.reason;
    if (paths.status === "fulfilled" && text.status === "fulfilled" && dicts(dict(paths.value).entities).some((one) => one.path === `/${wanted}` && one.type === "doc")) return { text: String(text.value), path: wanted };
  }
  const room = await Room.open(id);
  keepTree(id, room);
  return { text: (await room.doc(wanted)).text, path: wanted };
}

/** The top folder of a project: its id is as lasting as the project's, so one look is enough for ever. */
export async function rootOf(id: string): Promise<string> {
  const kept = readJson<Kept>(treeFile(id))?.root;
  if (kept) return kept;
  const room = await Room.open(id);
  keepTree(id, room);
  return room.root;
}
