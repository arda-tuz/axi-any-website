import { basename, extname, resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { decodeEntities, dict, dicts, download, fail, flagBool, flagString, formatBytes, head, isAxiError, moves, num, place, safeFilename, str, usage, view, type Command, type Dict, type Group, type Output, type Parsed, type State } from "axi-site-kit";
import { api as shared } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, level, pageOf, projectName, short, when, who, word } from "../../format.ts";
import { allProjects, idIn, loadProject, ofProject, openRoom, pick, PROJECT, type Project } from "../../refs.ts";
import { near, Room } from "../../room.ts";
import { defineRows, tabRow } from "../../rows.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

const VIEWS = ["all", "owned", "shared", "archived", "trash"] as const;
const PLACE: Record<string, string> = { all: "all projects that are neither archived nor in the trash", owned: "your own projects", shared: "projects shared with you", archived: "archived projects", trash: "projects in the trash" };
const isIn = (one: Dict, where: string): boolean => (where === "archived" ? one.archived === true && one.trashed !== true : where === "trash" ? one.trashed === true : one.archived !== true && one.trashed !== true && (where === "owned" ? one.accessLevel === "owner" : where === "shared" ? one.accessLevel !== "owner" : true));
/** Where a project stands on the page. */
const stands = (one: Dict): string => (one.trashed ? "in the trash" : one.archived ? "archived" : "active");
const tagsOf = (tags: Dict[], id: string): string => tags.filter((tag) => (tag.project_ids as string[]).includes(id)).map((tag) => str(tag.name)).join(", ") || "-";

const list = defineRows(
  {
    path: "projects list",
    summary: "The projects of the account, last changed first",
    name: "projects",
    noun: "project",
    columns: ["name", "changed", "by", "role", "tags"],
    more: ["owner", "stands"],
    flags: [
      { name: "view", type: "string", choices: VIEWS, desc: "The part of the page's list", default: "all" },
      { name: "tag", type: "string", value: "<name>", desc: "Only those with this tag; `none`: those without any" },
      { name: "search", type: "string", value: "<words>", desc: "Only those whose name holds these words" },
      { name: "sort", type: "string", choices: ["changed", "name", "owner"], desc: "The order", default: "changed" },
      { name: "reverse", type: "boolean", desc: "The other way round" },
    ],
    examples: [`${BIN} projects`, `${BIN} projects list --view trash`, `${BIN} projects list --search thesis --sort name`],
  },
  async (parsed) => {
    const where = flagString(parsed, "view") as string;
    const tag = flagString(parsed, "tag");
    const words = flagString(parsed, "search");
    const sort = flagString(parsed, "sort") as string;
    const [projects, tags] = await Promise.all([allProjects(), shared.call("tags").then(dicts)]);
    const wanted = tag && tag !== "none" ? tags.find((one) => str(one.name).toLowerCase() === tag.toLowerCase()) : undefined;
    if (tag && tag !== "none" && !wanted) fail("NOT_FOUND", `there is no tag '${tag}'`, [tags.length ? `The tags: ${tags.map((one) => str(one.name)).join(", ")}` : "The account has no tags"]);
    const rows = projects
      .filter((one) => isIn(one, where) && (!words || str(one.name).toLowerCase().includes(words.toLowerCase())) && (!wanted || (wanted.project_ids as string[]).includes(str(one.id))) && (tag !== "none" || tagsOf(tags, str(one.id)) === "-"))
      .map((one) => ({ id: str(one.id), name: str(one.name), changed: when(one.lastUpdated), by: who(one.lastUpdatedBy), role: level(one.accessLevel), tags: tagsOf(tags, str(one.id)), owner: who(one.owner), stands: stands(one) }));
    if (sort !== "changed") rows.sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name)));
    if (flagBool(parsed, "reverse")) rows.reverse();
    const chosen = [where === "all" ? "" : `--view ${where}`, tag ? `--tag ${word(tag)}` : "", words ? `--search ${word(words)}` : "", sort === "changed" ? "" : `--sort ${sort}`, flagBool(parsed, "reverse") ? "--reverse" : ""].filter(Boolean).join(" ");
    return {
      view: view(`${PLACE[where]}${tag ? `, tag ${tag}` : ""}${words ? `, named like '${words}'` : ""}`, `${sort === "changed" ? "last changed first" : `by ${sort}`}${flagBool(parsed, "reverse") ? ", reversed" : ""}`),
      rows,
      page: `${HOME}/project`,
      tabs: `${tabRow(BIN, where, VIEWS.map((one) => [one, `projects list${one === "all" ? "" : ` --view ${one}`}`]))}, tags: \`${BIN} tags\`, library: \`${BIN} library\`, templates: \`${BIN} templates search "<words>"\``,
      open: `${BIN} projects view <id>`,
      command: `${BIN} projects list${chosen ? ` ${chosen}` : ""}`,
      ...(words || tag || where !== "all" ? { emptyScope: words ? `with '${words}' in the name` : tag ? `with the tag ${tag}` : `among the ${PLACE[where]}` } : {}),
    };
  },
);

const settingsOf = (room: Room): Record<string, string> => ({ main_file: room.entities.find((one) => one.id === room.project.rootDoc_id)?.path ?? "-", compiler: str(room.project.compiler), tex_live: str(room.project.imageName).replace("texlive-full:", ""), spelling: str(room.project.spellCheckLanguage) || "off" });

const read: Command = {
  spec: { path: "projects view", screen: "item", summary: "One project: its settings, its people, its files in short, and what can be done with it", positionals: [PROJECT], examples: [`${BIN} projects view "My thesis"`] },
  run: async (parsed) => {
    const given = parsed.positionals[0] ?? "";
    const { id, answer: [room, projects, tags] } = await ofProject(given, (key) => Promise.all([Room.open(key), allProjects(), shared.call("tags").then(dicts)]));
    const row = projects.find((one) => one.id === id) ?? {};
    const p = room.project;
    const own = room.level === "owner";
    const ref = id;
    const texts = room.entities.filter((one) => one.kind === "doc");
    return {
      ...head(view(room.name), { page: pageOf(id), tabs: `files: \`${BIN} files tree ${ref}\`, PDF and errors: \`${BIN} compile run ${ref}\`, comments: \`${BIN} review list ${ref}\`, history: \`${BIN} history list ${ref}\`, chat: \`${BIN} chat list ${ref}\`, people: \`${BIN} share list ${ref}\`, references: \`${BIN} refs list ${ref}\`` }),
      project: {
        id,
        name: str(p.name),
        role: level(room.level),
        owner: who(p.owner),
        changed: `${when(row.lastUpdated)} by ${who(row.lastUpdatedBy)}`,
        stands: stands(row),
        tags: tagsOf(tags, id),
        ...settingsOf(room),
        people: `${dicts(p.members).length} beside the owner, ${dicts(p.invites).length} invited${str(p.publicAccesLevel) === "tokenBased" ? ", link sharing is on" : ""}`,
        files: `${texts.length} with text, ${room.entities.filter((one) => one.kind === "file").length} others, ${room.entities.filter((one) => one.kind === "folder").length} folders`,
      },
      ...place(site, id),
      ...moves(
        [
          { action: "read a file", command: `${BIN} files read ${ref} <path>` },
          { action: "get all of it as a zip", command: `${BIN} projects download ${ref}` },
          { action: "work on it in a folder here", command: `${BIN} sync pull ${ref} <folder>` },
          { action: "count its words", command: `${BIN} projects words ${ref}` },
          { action: "copy it", command: `${BIN} projects copy ${ref} "<new name>"` },
          ...(own ? [{ action: "rename it", command: `${BIN} projects rename ${ref} "<new name>"` }] : []),
          ...(room.level === "readOnly" ? [] : [{ action: "change its settings", command: `${BIN} projects set ${ref} --compiler <name>` }]),
          { action: "tag it", command: `${BIN} tags add "<tag>" ${ref}` },
          row.archived ? { action: "take it out of the archive", command: `${BIN} projects unarchive ${ref}` } : { action: "archive it", command: `${BIN} projects archive ${ref}` },
          row.trashed ? { action: "take it out of the trash", command: `${BIN} projects untrash ${ref}` } : { action: "put it into the trash", command: `${BIN} projects trash ${ref}` },
          ...(own ? [] : [{ action: "leave it", command: `${BIN} projects leave ${ref}` }]),
        ],
        own ? [] : ["rename it: only its owner can"],
      ),
    } as Output;
  },
};

const NEW = "a new project has no state before it: `overleaf-axi projects view <id>` shows it";
const born = (answer: unknown, name: string): State => ({ project: str(dict(answer).project_id), name, page: pageOf(str(dict(answer).project_id)) });
const afterwards = [`See its files: \`${BIN} files tree <the project's id>\``];
const NAME = { name: "name", desc: "The name of the new project", required: true };

const create = defineChange(api, {
  noDiff: NEW,
  spec: { path: "projects create", summary: "Make a project: with an empty main.tex, or Overleaf's example", positionals: [NAME], flags: [{ name: "example", type: "boolean", desc: "Start with Overleaf's example of text, tables, pictures and a bibliography" }], notes: [`From a template of the gallery: \`${BIN} templates use <template>\``], examples: [`${BIN} projects create "My paper"`] },
  plan: async (parsed) => {
    const name = parsed.positionals[0] as string;
    const example = flagBool(parsed, "example");
    return { target: "the projects of the account", effect: `make the project "${name}"${example ? " from Overleaf's example" : ""}`, operation: "project-new", input: { body: { projectName: name, template: example ? "example" : "none" } }, done: `made the project "${name}"`, whole: true, after: (answer) => born(answer, name), help: afterwards };
  },
});

const theFile = (given: string): { name: string; data: Uint8Array } => {
  const path = resolve(given);
  if (!existsSync(path)) usage(`there is no file ${given}`);
  return { name: basename(path), data: readFileSync(path) };
};
/** Overleaf names a project after the file that was sent. */
const fromFile = (parsed: Parsed, kinds: string[]): { file: string; name: string; data: Uint8Array; ending: string } => {
  const { name: file, data } = theFile(parsed.positionals[0] as string);
  const ending = extname(file).toLowerCase();
  if (!kinds.includes(ending)) usage(`${file} is no ${kinds.join(" or ")} file`);
  const name = flagString(parsed, "name") ?? file.slice(0, -ending.length);
  return { file, name, data, ending };
};
const FILE = { name: "file", desc: "A file on this computer", required: true };
const NAMED = { name: "name", type: "string" as const, value: "<name>", desc: "The project's name (default: the \\title in its main file, else the file's name)" };

const uploadZip = defineChange(api, {
  noDiff: NEW,
  spec: { path: "projects upload", summary: "Make a project from a zip file of its sources", positionals: [FILE], flags: [NAMED], examples: [`${BIN} projects upload paper.zip --name "My paper"`] },
  plan: async (parsed) => {
    const { name, data } = fromFile(parsed, [".zip"]);
    const wanted = flagString(parsed, "name");
    const upload = { says: "send the zip", operation: "project-zip", input: { body: { name: `${name}.zip`, type: "application/zip" }, files: { qqfile: { name: `${name}.zip`, type: "application/zip", data } } } };
    let made: unknown;
    // Overleaf calls the project after the \title in the main file, whatever the zip is called; a name that was asked for is set.
    const rename = { says: `name it "${name}"`, operation: "project-rename", input: { path: { project: "<the new project>" }, body: { newProjectName: name } }, from: (answers: unknown[]) => ({ path: { project: str(dict((made = answers[0])).project_id) }, body: { newProjectName: name } }) };
    return { target: "the projects of the account", effect: `make ${wanted ? `the project "${name}"` : "a project"} from ${formatBytes(data.length)} of zip`, steps: wanted ? [upload, rename] : [upload], done: "made the project", whole: true, after: (answer) => born(made ?? answer, wanted ?? "the \\title of its main file, else the zip's name"), help: afterwards };
  },
});
const importText = defineChange(api, {
  noDiff: NEW,
  spec: { path: "projects import", summary: "Make a project from a Word (.docx) or Markdown (.md) file: Overleaf turns it into LaTeX", positionals: [FILE], flags: [NAMED], examples: [`${BIN} projects import report.docx`] },
  plan: async (parsed) => {
    const { name, data, ending } = fromFile(parsed, [".docx", ".md"]);
    const type = ending === ".md" ? "markdown" : "docx";
    const mime = ending === ".md" ? "text/markdown" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    return { target: "the projects of the account", effect: `make the project "${name}" from a ${type} file`, operation: "project-import", input: { query: { type }, body: { name: `${name}${ending}`, type: mime }, files: { qqfile: { name: `${name}${ending}`, type: mime, data } } }, done: `made the project "${name}"`, whole: true, after: (answer) => born(answer, name), help: afterwards };
  },
});

const copy = defineChange(api, {
  noDiff: NEW,
  spec: { path: "projects copy", summary: "Copy a project with all its files; history, comments and people stay behind", positionals: [PROJECT, { name: "name", desc: "The copy's name (default: the name with `(Copy)`)" }], examples: [`${BIN} projects copy "My paper" "My paper, short"`] },
  plan: async (parsed) => {
    const project = await loadProject(parsed.positionals[0]);
    const name = parsed.positionals[1] ?? `${project.name} (Copy)`;
    return { target: project.label, effect: `copy it as "${name}"`, operation: "project-clone", input: { path: { project: project.id }, body: { projectName: name, tags: [] } }, done: `copied it as "${name}"`, whole: true, after: (answer) => born(answer, name), help: afterwards };
  },
});

const rename = defineChange(api, {
  spec: { path: "projects rename", summary: "Give a project another name", positionals: [PROJECT, { name: "name", desc: "The new name", required: true }], examples: [`${BIN} projects rename "My paper" "My paper, final"`] },
  plan: async (parsed) => {
    const project = await loadProject(parsed.positionals[0]);
    const name = (parsed.positionals[1] as string).trim();
    return { target: project.label, effect: `name it "${name}"`, operation: "project-rename", input: { path: { project: project.id }, body: { newProjectName: name } }, done: `renamed project ${project.id}`, sets: { name }, first: { name: project.name }, read: async () => ({ name: (await loadProject(project.id)).name }), noop: (before) => (before.name === name ? "it has this name already" : undefined), check: `${BIN} projects view ${project.id}` };
  },
});

/** Archive and trash: each has a way back, and a project is in one of them at most. */
const shelf = (path: string, summary: string, operation: string, goal: string, effect: string, done: string, wayBack: string): Command =>
  defineChange(api, {
    spec: { path, summary, positionals: [PROJECT], notes: ["Only for you: others who share the project keep it where it is"], examples: [`${BIN} ${path} "Old draft"`] },
    plan: async (parsed) => {
      const project = await loadProject(parsed.positionals[0]);
      const there = goal === "active" ? stands(project.of) !== (path === "projects unarchive" ? "archived" : "in the trash") : stands(project.of) === goal;
      const now = stands(project.of);
      return { target: project.label, effect, operation, input: { path: { project: project.id } }, done, sets: { stands: goal }, first: { stands: now }, read: async () => ({ stands: stands((await loadProject(project.id)).of) }), noop: () => (there ? `it is ${now} already` : undefined), check: `${BIN} projects view ${project.id}`, help: [`Undo: \`${BIN} ${wayBack} ${project.id}\``] };
    },
  });
const archive = shelf("projects archive", "Move a project to the archive", "project-archive", "archived", "archive it", "archived it", "projects unarchive");
const unarchive = shelf("projects unarchive", "Take a project out of the archive", "project-unarchive", "active", "take it out of the archive", "took it out of the archive", "projects archive");
const trash = shelf("projects trash", "Put a project into the trash; it can be taken out again", "project-trash", "in the trash", "put it into the trash", "put it into the trash", "projects untrash");
const untrash = shelf("projects untrash", "Take a project out of the trash", "project-untrash", "active", "take it out of the trash", "took it out of the trash", "projects trash");

const gone = async (id: string): Promise<State> => ({ listed: (await allProjects()).some((one) => one.id === id) ? "yes" : "no" });
const remove = defineChange(api, {
  spec: { path: "projects delete", summary: "Delete a project for good, for everybody who shares it", positionals: [PROJECT], notes: ["It cannot be brought back; `projects trash` can be undone"], examples: [`${BIN} projects delete "Old draft"`] },
  plan: async (parsed) => {
    const project = await loadProject(parsed.positionals[0]);
    // The page deletes from the trash alone, so a project goes there first.
    const path = { project: project.id };
    return { target: project.label, effect: "delete it for good", steps: [...(project.of.trashed ? [] : [{ says: "put it into the trash", operation: "project-trash", input: { path } }]), { says: "delete it", operation: "project-delete", input: { path } }], resumes: true, done: `deleted project ${project.id}`, sets: { listed: "no" }, first: { listed: "yes" }, read: () => gone(project.id), check: `${BIN} projects list` };
  },
});
const leave = defineChange(api, {
  spec: { path: "projects leave", summary: "Leave a project that somebody else shares with you", positionals: [PROJECT], notes: ["Only its owner can invite you again"], examples: [`${BIN} projects leave "Group report"`] },
  plan: async (parsed) => {
    const project = await loadProject(parsed.positionals[0]);
    if (project.of.accessLevel === "owner") usage(`${project.label} is your own: an owner cannot leave`, [`Hand it over first: \`${BIN} share transfer ${project.id} <person>\``, `Or delete it: \`${BIN} projects delete ${project.id}\``]);
    return { target: project.label, effect: "leave it", operation: "project-leave", input: { path: { project: project.id } }, done: `left project ${project.id}`, sets: { listed: "no" }, first: { listed: "yes" }, read: () => gone(project.id), check: `${BIN} projects list` };
  },
});

const fetchZip: Command = {
  spec: { path: "projects download", screen: { none: "it saves a file" }, summary: "Save the sources of a project as a zip file; several projects become one zip of zips", positionals: [{ ...PROJECT, variadic: true }], flags: [{ name: "out", type: "string", value: "<file>", desc: "Where to save it (default: the project's name, here)" }], notes: [`Unpacked into a folder: \`${BIN} sync pull\``], examples: [`${BIN} projects download "My paper"`, `${BIN} projects download "Paper A" "Paper B" --out both.zip`] },
  run: async (parsed) => {
    const projects = await allProjects();
    const chosen = parsed.positionals.map((one) => pick(projects, one));
    const [only] = chosen;
    const several = chosen.length > 1;
    const to = resolve(flagString(parsed, "out") ?? `${several ? "Overleaf projects" : safeFilename(str(only?.name), "project")}.zip`);
    const saved = await download(api.client(), several ? `/project/download/zip?project_ids=${chosen.map((one) => str(one.id)).join(",")}` : `/project/${str(only?.id)}/download/zip`, to, { overwrite: true });
    return { result: `saved ${several ? `${chosen.length} projects` : projectName(str(only?.id), str(only?.name))}`, file: saved.path, size: formatBytes(saved.bytes) };
  },
};

/** What the editor's page offers to choose from. */
async function choices(id: string): Promise<{ images: Dict[]; languages: Dict[] }> {
  const html = String(await api.call("project-page", { path: { project: id } }));
  const meta = (name: string): Dict[] => dicts(JSON.parse(decodeEntities(new RegExp(`name="${name}"[^>]*content="([^"]*)"`).exec(html)?.[1] ?? "[]")));
  return { images: meta("ol-imageNames"), languages: meta("ol-languages") };
}
const COMPILERS = ["pdflatex", "latex", "xelatex", "lualatex"] as const;
const settings: Command = {
  spec: { path: "projects settings", screen: "item", summary: "The settings of a project with every value they can take", positionals: [PROJECT], examples: [`${BIN} projects settings "My paper"`] },
  run: async (parsed) => {
    const { id, answer: [room, { images, languages }] } = await ofProject(parsed.positionals[0] ?? "", (key) => Promise.all([Room.open(key), choices(key)]));
    return {
      ...head(view(`the settings of ${room.name}`), { page: pageOf(id) }),
      settings: settingsOf(room),
      choices: { compiler: COMPILERS.join(", "), tex_live: images.filter((one) => one.allowed !== false).map((one) => `${str(one.imageName).replace("texlive-full:", "")} (${str(one.imageDesc)})`).join(", ") || "-", spelling: `off, ${languages.map((one) => `${str(one.code)} (${str(one.name)})`).join(", ")}`, main_file: room.entities.filter((one) => one.kind === "doc" && /\.(tex|rtex|rnw|ltx|md|typ|qmd)$/i.test(one.path)).map((one) => one.path).join(", ") || "-" },
      ...moves(room.level === "readOnly" ? [] : [{ action: "change a setting", command: `${BIN} projects set ${id} --compiler <name> --main <path> --tex-live <version> --spelling <code>` }], room.level === "readOnly" ? ["change a setting: you can only view this project"] : []),
    } as Output;
  },
};
/** Overleaf answers a value it does not know with an empty error 500, after the settings before it were changed: look first. */
async function known(id: string, texLive?: string, spelling?: string): Promise<void> {
  const { images, languages } = await choices(id);
  const versions = images.map((one) => str(one.imageName));
  if (spelling && spelling !== "off" && !languages.some((one) => one.code === spelling)) usage(`Overleaf checks no spelling in '${spelling}'`, near(spelling, languages.map((one) => str(one.code)), "Its codes"));
  if (texLive && !versions.some((one) => one === texLive || one === `texlive-full:${texLive}`)) usage(`Overleaf has no TeX Live '${texLive}'`, [`Its versions: ${versions.map((one) => one.replace("texlive-full:", "")).join(", ")}`]);
}
const set = defineChange(api, {
  spec: {
    path: "projects set",
    summary: "Change the settings of a project: compiler, main file, TeX Live version, spell check",
    positionals: [PROJECT],
    flags: [
      { name: "compiler", type: "string", choices: COMPILERS, desc: "The LaTeX program" },
      { name: "main", type: "string", value: "<path>", desc: "The file that is compiled" },
      { name: "tex-live", type: "string", value: "<version>", desc: "As `projects settings` prints it, `2026.1`" },
      { name: "spelling", type: "string", value: "<code>", desc: "The language of the spell check, `en_US`; `off`" },
    ],
    notes: ["They hold for everybody who works on the project"],
    examples: [`${BIN} projects set "My paper" --compiler xelatex`, `${BIN} projects set "My paper" --main chapters/all.tex`],
  },
  plan: async (parsed) => {
    const [compiler, main, texLive, spelling] = ["compiler", "main", "tex-live", "spelling"].map((name) => flagString(parsed, name));
    if (!compiler && !main && !texLive && !spelling) usage("nothing to change", ["Give --compiler, --main, --tex-live or --spelling"]);
    const wanted = idIn(parsed.positionals[0] ?? "") ?? (await loadProject(parsed.positionals[0])).id;
    const [room] = await Promise.all([Room.open(wanted), texLive || spelling ? known(wanted, texLive, spelling) : undefined]);
    const id = str(room.project._id);
    const doc = main ? room.find(main, ["doc"]) : undefined;
    const sets: State = { ...(compiler ? { compiler } : {}), ...(doc ? { main_file: doc.path } : {}), ...(texLive ? { tex_live: texLive } : {}), ...(spelling ? { spelling } : {}) };
    // The page sends one setting at a time.
    const bodies: Array<[string, Dict]> = [...(compiler ? [["compiler", { compiler }] as [string, Dict]] : []), ...(doc ? [["main file", { rootDocId: doc.id }] as [string, Dict]] : []), ...(texLive ? [["TeX Live version", { imageName: texLive.includes(":") ? texLive : `texlive-full:${texLive}` }] as [string, Dict]] : []), ...(spelling ? [["spell check", { spellCheckLanguage: spelling === "off" ? "" : spelling }] as [string, Dict]] : [])];
    const now = settingsOf(room);
    const says = Object.entries(sets).map(([key, value]) => `${key.replace("_", " ")} ${value}`).join(", ");
    return { target: room.name, effect: `set ${says}`, steps: bodies.map(([name, body]) => ({ says: `set the ${name}`, operation: "project-settings", input: { path: { project: id }, body } })), resumes: true, done: `set ${says}`, sets, first: now, read: async () => settingsOf(await Room.open(id)), noop: () => (Object.entries(sets).every(([key, value]) => now[key] === value) ? "it is set so already" : undefined), check: `${BIN} projects settings ${id}` };
  },
});

const words: Command = {
  spec: { path: "projects words", screen: { none: "a count of the words, nothing to go on to" }, summary: "Count the words of a project the way Overleaf does (texcount): text, headings, captions, formulas", positionals: [PROJECT], flags: [{ name: "file", type: "string", value: "<path>", desc: "Count from this file on, not from the main file" }], examples: [`${BIN} projects words "My paper"`] },
  run: async (parsed) => {
    const file = flagString(parsed, "file");
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", (key) => api.call("project-words", { path: { project: key }, ...(file ? { query: { file } } : {}) }));
    const c = dict(dict(answer).texcount);
    if (file && num(c.errors) && !num(c.textWords)) fail("NOT_FOUND", `texcount cannot read ${file} in project ${id}`, [`Its files: \`${BIN} files tree ${id}\``]);
    return { project: id, counted: `${file ?? "the main file"} and every file it includes`, words: num(c.textWords) + num(c.headWords) + num(c.outside), in_text: num(c.textWords), in_headings: num(c.headWords), in_captions: num(c.outside), headings: num(c.headers), floats: num(c.elements), formulas_in_text: num(c.mathInline), formulas_alone: num(c.mathDisplay), errors: num(c.errors), ...(str(c.messages) ? { messages: short(c.messages, true) } : {}) };
  },
};

const projects: Group = { name: "projects", summary: "The list of projects: find, open, make, copy, rename, archive, delete, download, settings, word count", subcommands: { list, view: read, create, upload: uploadZip, import: importText, copy, rename, archive, unarchive, trash, untrash, delete: remove, leave, download: fetchZip, settings, set, words }, fallback: "list" };
export default projects;
export type { Project };
