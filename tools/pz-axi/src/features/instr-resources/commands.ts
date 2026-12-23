import { readFileSync, statSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import {
  asOf,
  changed,
  dict,
  dicts,
  diffState,
  DRY_RUN_FLAG,
  fail,
  flagBool,
  flagInt,
  flagList,
  flagString,
  formatBytes,
  isAxiError,
  listView,
  preview,
  str,
  strings,
  usage,
  view,
  type CallInput,
  type Command,
  type Dict,
  type FlagSpec,
  type Group,
  type Output,
  type Parsed,
  type State,
} from "axi-site-kit";
import { courseTabs, manageTabs } from "../../around.ts";
import { detailsOf, readBack } from "../../text.ts";
import { plainHtml, safeHtml, storedSummary, SUMMARY_MAX } from "../../compose.ts";
import { foldersIn, folderWords, foldersAsked } from "../../folders.ts";
import { api as siteApi } from "../../api.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, when } from "../../piazza.ts";
import { api, type operations } from "./api.ts";
import { announcementDate, announcementsOf, emptySection, findSection, header, heldSections, kindOf, nearTitles, readTaughtPage, resourceAddress, sameText, sectionsOf, type CoursePage, type Section, sectionNames, sectionRef } from "../../course-page.ts";

/**
 * The course page as its instructor edits it. Every command reads the page once (its address is
 * kept a day, see src/course-page.ts) and then sends what the page sends for the same control:
 *
 * - course information, office hours and the Course Page settings: `network.update` with only the
 *   keys that change (the answer is the class roster, so the page is read again for the result);
 * - sections, their order and sort: `network.update_resource_sections` with the WHOLE list as the
 *   page holds it, changed only where the command changes it (the answer is the read-back);
 * - a new link or file: `content.create` or the upload, then the section's ordering with the new
 *   id first, as the page does (its answer is the read-back);
 * - a resource's title, date or address: `content.update` with the resource as the page holds it
 *   (a RESOURCES entry) with the change; visibility `content.set_config`; delete `content.delete`
 *   and the ordering without it.
 *
 * `--dry-run` reads the page (one request, to put the exact lists in the requests) and prints every
 * request the command would send; an id the site would give is a <placeholder>. Nothing is sent.
 */

const classArg = (nid: string): string => `--class ${nid}`;
const isDry = (parsed: Parsed): boolean => flagBool(parsed, "dry-run");

const PAGE_NOTE = "The course page is read first (one request; the first time in a day two: its address comes from the account settings page). Opening it makes the class the account's last class, as a browser does";
const DRY_NOTE = "--dry-run reads the page and prints every request the command would send, with the exact lists; nothing is sent";

const SECTION_FLAG: FlagSpec = { name: "section", type: "string", value: "<title>", desc: "The section, by its title as the page shows it, or key:<key>" };
const VISIBILITY_FLAG: FlagSpec = { name: "visibility", type: "string", value: "<all|instructors>", choices: ["all", "instructors"], desc: "Who sees it: all (the default, as the page) or instructors only" };

// ---------------------------------------------------------------------------------------------
// What a write prints

type OpId = keyof typeof operations | "class-update";

interface Step {
  operation: OpId;
  input: CallInput;
}

/** Send a step: the partial save of the class is an operation the whole site shares. */
const sendStep = ({ operation, input }: Step): Promise<unknown> => (operation === "class-update" ? siteApi.call(operation, input) : api.call(operation, input));

/** The output of a dry run: every request, as the client would send it. */
async function dryRun(target: string, effect: string, steps: Step[], note?: string): Promise<Output> {
  const would = await Promise.all(steps.map((step) => api.client().plan(step.operation, step.input)));
  return { dry_run: "nothing was sent", target, effect, would_send: would.length === 1 ? would[0] : would, ...(note ? { note } : {}) };
}

const noop = (sentence: string, target: string): Output => ({ result: `${sentence} (no-op)`, target, outcome: "no-op" });

/** The fields that do not read as asked, each with both values. */
const misses = (asked: State, now: State): string[] => Object.entries(asked).filter(([what, value]) => (now[what] ?? "nothing") !== value).map(([what, value]) => `${what} is "${now[what] ?? "nothing"}", asked for "${value}"`);

/** The title the site makes of an uploaded file's name: every space `_`, and of the other signs only `_`, `-` and `.` stay. */
const fileTitle = (name: string): string => name.replace(/\s/g, "_").replace(/[!-,/:-@[-^`{-~]/g, "");

/** What a write did, from the site's own data before and after (its answer, or the page read again); `wrong`: what does not read as asked (`misses`). */
function result(target: string, done: string, before: State, after: State, readBack: boolean, help: string[] = [], wrong: string[] = []): Output {
  const changes = diffState(before, after);
  return {
    result: changes.length && !wrong.length ? done : `${done}: the site accepted the request`,
    target,
    outcome: changes.length && !wrong.length ? "applied" : "unknown",
    ...(wrong.length ? { note: `not as asked: ${wrong.join("; ")}` } : {}),
    ...changed(changes, `nothing: the site accepted the request, but ${target} reads exactly as before`),
    as_of: asOf(new Date(), readBack ? "read back from the site after the request" : "from the site's answer to the request"),
    ...(help.length ? { help } : {}),
  };
}

/** The page as it reads after a section save, from the save's answer (the resources and the sections as saved). */
function savedPage(page: CoursePage, answer: unknown): CoursePage {
  const saved = dict(answer);
  return { ...page, resources: dicts(saved.resources), network: { ...page.network, config: { ...dict(page.network.config), resource_sections: dicts(saved.resource_section_info) } } };
}

/** What a section shows otherwise than asked. */
const sectionMisses = (section: Section | undefined, asked: State): string[] => (section ? misses(asked, { title: section.title, "date column": dateColumn(section) }) : ["the section is not there"]);

/** Save the whole section list. */
const saveSections = async (nid: string, info: Dict[]): Promise<unknown> => api.call("instr-resources-sections", { body: { nid, info } });
const sectionsStep = (nid: string, info: Dict[]): Step => ({ operation: "instr-resources-sections", input: { body: { nid, info } } });

// ---------------------------------------------------------------------------------------------
// Finding things on the page

function sectionOf(page: CoursePage, wanted: string | undefined, sections: Section[] = sectionsOf(page)): Section {
  if (wanted === undefined || wanted === "") usage("name the section: --section <title>", [`Run \`${BIN} instr-resources page ${classArg(page.nid)}\` for the sections`]);
  const found = findSection(sections, wanted, page.nid);
  if (!found) {
    fail("NOT_FOUND", `the Resources tab of class ${page.nid} has no section '${wanted}'`, [
      sections.length ? `Its sections: ${sectionNames(sections)}` : `The Resources tab of class ${page.nid} has no sections: \`${BIN} instr-resources section-add ${classArg(page.nid)} --title <title>\` adds one`,
    ]);
  }
  return found;
}

interface Found {
  section: Section;
  resource: Dict;
}

/** A resource by its id or its title (in one section with --section). */
function resourceOf(page: CoursePage, wanted: string, parsed: Parsed): Found {
  const sections = sectionsOf(page);
  const only = flagString(parsed, "section");
  const scope = only !== undefined ? [sectionOf(page, only, sections)] : sections;
  const all = scope.flatMap((section) => section.resources.map((resource) => ({ section, resource })));
  const byId = all.filter((one) => str(one.resource.id) === wanted);
  const matches = byId.length ? byId : all.filter((one) => sameText(htmlText(one.resource.subject), wanted));
  if (!all.length) {
    fail("NOT_FOUND", `the Resources tab of class ${page.nid} has no resources${only !== undefined ? ` in ${scope[0]?.title}` : ""}, so none '${wanted}'`, [
      sections.length ? `Run \`${BIN} instr-resources link-add <url> --section "<section>" ${classArg(page.nid)}\` or \`file-add <file>... --section "<section>"\` to add one` : `The Resources tab of class ${page.nid} has no sections either: \`${BIN} instr-resources section-add ${classArg(page.nid)} --title <title>\` adds one`,
    ]);
  }
  if (!matches.length) fail("NOT_FOUND", `the Resources tab of class ${page.nid} has no resource '${wanted}'${only !== undefined ? ` in ${scope[0]?.title}` : ""}`, [...nearTitles(all.map((one) => htmlText(one.resource.subject)), wanted), `Run \`${BIN} instr-resources page ${classArg(page.nid)}\` for the resources with their ids`]);
  if (matches.length > 1) usage(`${matches.length} resources are called '${wanted}': name one by its id`, matches.map((one) => `${str(one.resource.id)} in ${one.section.title}`));
  return matches[0] as Found;
}

const visibilityLabel = (resource: Dict): string => {
  const value = str(dict(resource.config).visibility, "all");
  return value === "all" ? "All" : value === "instructors" ? "Instructors" : value;
};

/** A resource as its row reads, flat: what a resource write changes. */
function resourceState(page: CoursePage, resource: Dict, section?: Section): State {
  const config = dict(resource.config);
  return {
    title: htmlText(resource.subject),
    kind: kindOf(resource),
    section: section?.title ?? str(config.section),
    visibility: visibilityLabel(resource),
    date: str(config.date) || "none",
    ...(kindOf(resource) === "link" ? { address: resourceAddress(page, resource) } : {}),
    modified: when(resource.updated),
  };
}

/** What a resource of this page shows otherwise than asked. */
function resourceMisses(page: CoursePage, id: string, asked: State): string[] {
  const resource = page.resources.find((one) => str(one.id) === id);
  return resource ? misses(asked, resourceState(page, resource, sectionsOf(page).find((one) => one.name === str(dict(resource.config).section)))) : [`the page has no resource ${id}`];
}

/** A section's resources with their place in the page's order, flat: what an add or a delete changes. */
function sectionResources(page: CoursePage, name: string): State {
  const section = sectionsOf(page).find((one) => one.name === name);
  if (!section) return { section: "gone" };
  if (!section.resources.length) return { [section.title]: "0 resources" };
  return Object.fromEntries(section.resources.map((resource, index) => [`${htmlText(resource.subject)} (${str(resource.id)})`, `place ${index + 1}: ${kindOf(resource)}, ${visibilityLabel(resource)}${str(dict(resource.config).date) ? `, ${str(dict(resource.config).date)}` : ""}`]));
}

const dateColumn = (section: Section): string => (section.hasDate ? `'${section.dateTitle}'` : "none");

/** The sections, flat and keyed by their key (a rename keeps it): what a section save changes. */
function sectionsState(page: CoursePage): State {
  const sections = sectionsOf(page);
  if (!sections.length) return {};
  return Object.fromEntries(sections.map((section, index) => [`section ${section.name}`, `place ${index + 1}: ${section.title}; date column ${dateColumn(section)}; ${section.order}; ${section.resources.length} resources`]));
}

// ---------------------------------------------------------------------------------------------
// Files

const MIME: Record<string, string> = {
  ".txt": "text/plain", ".md": "text/markdown", ".csv": "text/csv", ".json": "application/json", ".pdf": "application/pdf", ".zip": "application/zip",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".html": "text/html", ".ipynb": "application/x-ipynb+json",
  ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".ppt": "application/vnd.ms-powerpoint", ".py": "text/x-python",
};
const mimeOf = (path: string): string => MIME[extname(path).toLowerCase()] ?? "application/octet-stream";

interface LocalFile {
  path: string;
  name: string;
  data: Buffer;
  type: string;
  size: string;
}

function localFile(path: string, what: string): LocalFile {
  const full = resolve(path);
  try {
    if (!statSync(full).isFile()) fail("IO_ERROR", `${what} ${path} is not a file`, ["Name a file"]);
    const data = readFileSync(full);
    return { path: full, name: basename(full), data, type: mimeOf(full), size: formatBytes(data.length) };
  } catch (error) {
    if (isAxiError(error)) throw error;
    fail("IO_ERROR", `cannot read ${what} ${path}: ${(error as NodeJS.ErrnoException).code ?? String(error)}`, ["Check the path"]);
  }
}

// ---------------------------------------------------------------------------------------------
// The page

const page: Command = {
  spec: {
    path: "instr-resources page",
    screen: "list",
    summary: "The course page as its instructor edits it: the syllabus, the Resources tab's sections with their settings, each resource with its Visibility, and the command of each edit control",
    flags: [CLASS_FLAG],
    notes: [PAGE_NOTE, "The Course Information and Staff tabs read as a student sees them with `pz-axi resources info` and `pz-axi resources staff`; this lists what an instructor changes there", "One request (two the first time in a day)"],
    examples: [`${BIN} instr-resources page --class <id>`, `${BIN} instr-resources --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const course = await readTaughtPage(nid);
    const sections = sectionsOf(course);
    const config = dict(course.network.config);
    const publicSettings = dict(config.public_visibility_settings);
    const publicSections = dict(publicSettings.resource_sections);
    const first = dicts(config.resource_sections)[0];
    const description = htmlText(course.network.course_description);
    const blocks = dicts(course.network.general_information);
    const staff = dicts(course.network.profs).filter((one) => str(one.name) !== "");
    const hours = dict(course.network.office_hours);
    const withHours = staff.filter((one) => str(dict(hours[str(one.id)]).time) || str(dict(hours[str(one.id)]).location)).length;
    const c = ` ${classArg(nid)}`;
    const extra: Output = {
      class: header(course),
      your_role: `${course.role}: the page shows you its edit controls`,
      syllabus: str(course.network.syllabus) || "none (the page offers Add Syllabus)",
      course_information: `description: ${description ? preview(description, 80) : "none (Add a Class Description)"}; General Information: ${blocks.length} ${blocks.length === 1 ? "block" : "blocks"}; announcements on the page: ${course.announcements.length}`,
      staff: `${staff.length} ${staff.length === 1 ? "staff member" : "staff members"}, ${withHours} with office hours`,
      page_settings: `${first ? pageSizeLabel(first) : "Show 50 by default (no section holds a size yet)"}; public course page: announcements ${publicSettings.announcements === true ? "on" : "off"}, sections ${sections.filter((one) => publicSections[one.name] === true).map((one) => one.title).join(", ") || "none"}`,
    };
    extra.sections = sections.length ? sections.map((section, index) => ({
      n: index + 1,
      section: section.title,
      key: section.name,
      date_column: section.hasDate ? section.dateTitle : "none",
      order: section.order,
      shows: `${section.pageSize >= 1000 ? "all" : section.pageSize} by default`,
      resources: section.resources.length,
    })) : `0 resource sections: the Resources tab of class ${nid} is empty`;
    const rows = sections.flatMap((section) =>
      section.resources.map((resource) => ({
        id: str(resource.id),
        section: sectionRef(sections, section),
        title: htmlText(resource.subject),
        kind: kindOf(resource),
        visibility: visibilityLabel(resource),
        date: str(dict(resource.config).date) || (section.hasDate ? "none" : "-"),
        added: when(resource.created),
        modified: when(resource.updated),
      })),
    );
    const out = listView({
      name: "resources",
      noun: "resource",
      view: view(`the course page of class ${nid} as its instructor edits it`, "sections in the page's order, each section's resources in its own order"),
      page: `${course.url}resources`,
      tabs: `${courseTabs(parsed, "")}; ${manageTabs(parsed, "Customize Course Page")}`,
      open: `${BIN} resources view <id>${c}`,
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: sections.length ? `in the ${sections.length} sections, which say "${emptySection(course, sections[0] as Section)}"` : "on the page",
      extra,
      help: sections.length
        ? [
            `Run \`${BIN} instr-resources link-add <url> --section "<section>"${c}\` or \`file-add <file>... --section "<section>"\` to add to a section`,
            `Run \`${BIN} instr-resources <rename|update|date|visibility|move|post-note|delete> <id>${c}\` for a resource's actions (\`--help\` shows each)`,
            `Run \`${BIN} instr-resources section-edit "<section>"${c}\` (also section-add, section-move, section-delete, sort) to edit the sections`,
          ]
        : [
            `Run \`${BIN} instr-resources section-add${c} --title "<title>"\` to add one (Edit Resource Sections, Add Section)`,
            `Run \`${BIN} instr-resources syllabus-upload <file>${c}\` to add the syllabus`,
            `Run \`${BIN} instr-resources description${c} --text "<text>"\` for the class description`,
          ],
    });
    // The page was read just now, whatever was kept beside it.
    out.as_of = asOf(new Date());
    return out;
  },
};

/**
 * The page size the first section holds, as the course page uses it (a size of 0 or none: 50).
 * Manage Class's menu reads the same value as `disabled_pagination ? all : page_size < 50 ? 10 : 50`,
 * so a stored 0 (what the site keeps after a save without a size) reads there as Show 10: said so.
 */
function pageSizeLabel(section: Dict): string {
  if (section.disabled_pagination === true) return "Show all by default";
  const size = section.page_size;
  if (typeof size !== "number") return "Show 50 by default";
  if (size === 0) return "Show 50 by default (the site keeps 0, which Manage Class's menu shows as Show 10)";
  return `Show ${size >= 1000 ? "all" : size} by default`;
}

/**
 * The size to send so that a save keeps what the sections show: the stored one; 50 when none is
 * stored (what Manage Class's menu holds then and sends); none for a stored 0, which the site then
 * keeps (Manage Class would send its "Show 10" reading and change the course page from 50 to 10).
 */
function keptSize(section: Dict | undefined): number | undefined {
  if (!section) return undefined;
  if (section.disabled_pagination === true) return 1000;
  if (typeof section.page_size !== "number") return 50;
  return section.page_size > 0 ? section.page_size : undefined;
}


// ---------------------------------------------------------------------------------------------
// Course Information and Staff: network.update

/** A `network.update` save of course information; the page is read again for the state after it (three requests). */
async function networkSave(parsed: Parsed, course: CoursePage, params: Dict, target: string, effect: string, done: string, state: (page: CoursePage) => State, asked: State, help: string[] = []): Promise<Output> {
  const nid = course.nid;
  const step: Step = { operation: "class-update", input: { body: { id: nid, ...params } } };
  if (isDry(parsed)) return dryRun(target, effect, [step]);
  const before = state(course);
  await sendStep(step);
  const after = state(await readTaughtPage(nid));
  return result(target, done, before, after, true, help, misses(asked, after));
}

const description: Command = {
  spec: {
    path: "instr-resources description",
    needs: ["text"],
    summary: "Add, change or clear the class description (Course Information, Description)",
    flags: [CLASS_FLAG, { name: "text", type: "string", value: "<text>", desc: "The description (HTML: a < that starts no tag is sent as text)" }, { name: "clear", type: "boolean", desc: "Remove the description" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, the save (`network.update {id, course_description}`), the page again for the result", "As the page, carriage returns are dropped and the text is trimmed", DRY_NOTE],
    examples: [`${BIN} instr-resources description --class <id> --text "deneme açıklama"`, `${BIN} instr-resources description --class <id> --clear`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const text = flagString(parsed, "text");
    const clear = flagBool(parsed, "clear");
    if ((text === undefined) === !clear) usage("give the new description with --text <text>, or --clear to remove it");
    const value = clear ? "" : safeHtml((text ?? "").replace(/\r/g, "").trim());
    if (!clear && !value) usage("--text is empty: give the description, or --clear to remove it");
    const course = await readTaughtPage(nid);
    const target = `the class description of class ${nid}`;
    if (!isDry(parsed) && str(course.network.course_description) === value) return noop(value ? "the description already reads so" : "the class has no description", target);
    return networkSave(parsed, course, { course_description: value }, target, value ? `set the class description to "${preview(htmlText(value), 60)}"` : "remove the class description", value ? "description saved" : "description removed", (one) => ({ description: htmlText(one.network.course_description) || "none" }), { description: htmlText(value) || "none" }, [`Run \`${BIN} resources info ${classArg(nid)}\` for the Course Information tab as students see it`]);
  },
};

const generalInfo: Command = {
  spec: {
    path: "instr-resources general-info",
    summary: "Add, change or remove a block of General Information on the Course Information tab (a label and a text)",
    positionals: [{ name: "block", desc: "The block's number as `pz-axi resources info` lists them (1 is the first), or `new` to add one at the end", required: true }],
    flags: [CLASS_FLAG, { name: "label", type: "string", value: "<label>", desc: "The block's label" }, { name: "text", type: "string", value: "<text>", desc: "The block's text (plain text: the site escapes < and >)" }, { name: "remove", type: "boolean", desc: "Remove the block" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, the save (`network.update {id, general_information: [...]}`, the whole list as the page sends it), the page again for the result", "As the page, a block with neither label nor text is dropped when saving", DRY_NOTE],
    examples: [`${BIN} instr-resources general-info new --class <id> --label "deneme" --text "deneme metin"`, `${BIN} instr-resources general-info 1 --class <id> --remove`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const which = String(parsed.positionals[0] ?? "");
    const label = flagString(parsed, "label");
    const text = flagString(parsed, "text");
    const remove = flagBool(parsed, "remove");
    const course = await readTaughtPage(nid);
    const blocks = dicts(course.network.general_information).map((one) => ({ label: str(one.label), text: str(one.text) }));
    const target = `the General Information of class ${nid}`;
    let effect: string;
    if (which === "new") {
      if (remove) usage("--remove takes a block number, not `new`");
      if (!label && !text) usage("a new block needs --label <label>, --text <text> or both");
      blocks.push({ label: label ?? "", text: text ?? "" });
      effect = `add the block "${label ?? ""}" at the end`;
    } else {
      const index = Number(which) - 1;
      if (!Number.isInteger(index) || index < 0) usage(`the block is a number (1 is the first) or \`new\`, not '${which}'`);
      if (index >= blocks.length) fail("NOT_FOUND", `class ${nid} has ${blocks.length} General Information blocks, so no block ${which}`, [`Run \`${BIN} resources info ${classArg(nid)}\` for them`]);
      if (remove) {
        if (label !== undefined || text !== undefined) usage("--remove takes no --label or --text");
        effect = `remove block ${which} ("${blocks[index]?.label ?? ""}")`;
        blocks.splice(index, 1);
      } else {
        if (label === undefined && text === undefined) usage("say what changes: --label <label>, --text <text>, or --remove");
        const block = blocks[index] as { label: string; text: string };
        if (label !== undefined) block.label = label;
        if (text !== undefined) block.text = text;
        effect = `change block ${which}`;
      }
    }
    const list = blocks.filter((one) => one.label !== "" || one.text !== "");
    // The site escapes < and > itself, so a text reads back as typed.
    const kept = (one: string): string => one.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const words = (saved: Dict[]): State => {
      return saved.length ? Object.fromEntries(saved.map((block, index) => [`block ${index + 1}`, `${htmlText(block.label)}: ${htmlText(block.text)}`])) : { blocks: "none" };
    };
    const state = (one: CoursePage): State => words(dicts(one.network.general_information));
    const asked = words(list.map((one) => ({ label: kept(one.label), text: kept(one.text) })));
    const now = state(course);
    if (!isDry(parsed) && Object.keys(now).length === Object.keys(asked).length && !misses(asked, now).length) return noop("the General Information already reads so", target);
    return networkSave(parsed, course, { general_information: list }, target, effect, "General Information saved", state, asked, [`Run \`${BIN} resources info ${classArg(nid)}\` for the Course Information tab as students see it`]);
  },
};

const decode = (text: string): string => text.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_m, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" })[name] ?? _m);

const officeHours: Command = {
  spec: {
    path: "instr-resources office-hours",
    summary: "Set when and where a staff member holds office hours (Staff, Staff Office Hours, Edit)",
    flags: [CLASS_FLAG, { name: "staff", type: "string", value: "<name|id>", desc: "The staff member, by name or id (default: the signed-in account)" }, { name: "when", type: "string", value: "<text>", desc: "When? (empty to clear)" }, { name: "where", type: "string", value: "<text>", desc: "Where? (empty to clear)" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, the save (`network.update {id, office_hours}`: the whole map, every staff member in it, as the page sends it), the page again for the result", DRY_NOTE],
    examples: [`${BIN} instr-resources office-hours --class <id> --when "deneme" --where "deneme"`, `${BIN} instr-resources office-hours --class <id> --when "" --where ""`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const whenText = flagString(parsed, "when");
    const whereText = flagString(parsed, "where");
    if (whenText === undefined && whereText === undefined) usage("say what changes: --when <text>, --where <text> or both");
    const course = await readTaughtPage(nid);
    const staff = dicts(course.network.profs).filter((one) => str(one.name) !== "");
    const wanted = flagString(parsed, "staff");
    const me = str(course.user.id);
    const person = wanted === undefined ? staff.find((one) => str(one.id) === me) : (staff.find((one) => str(one.id) === wanted) ?? staff.find((one) => sameText(str(one.name), wanted)));
    if (!person) fail("NOT_FOUND", wanted === undefined ? `the signed-in account is not on the Staff tab of class ${nid}` : `the Staff tab of class ${nid} lists nobody '${wanted}'`, [`Its staff: ${staff.map((one) => `${str(one.name)} (${str(one.id)})`).join(", ") || "nobody"}`]);
    const namesakes = wanted === undefined || str(person.id) === wanted ? [] : staff.filter((one) => sameText(str(one.name), wanted));
    if (namesakes.length > 1) usage(`${namesakes.length} staff members are called '${wanted}': name one by the id`, namesakes.map((one) => str(one.id)));
    const id = str(person.id);
    const name = str(person.name);
    // The page's map: every entry it got (decoded, as its editor holds them), every staff member in it.
    const map: Record<string, { time: string; location: string }> = {};
    for (const [key, value] of Object.entries(dict(course.network.office_hours))) map[key] = { time: decode(str(dict(value).time)), location: decode(str(dict(value).location)) };
    for (const one of staff) map[str(one.id)] ??= { time: "", location: "" };
    const entry = map[id] as { time: string; location: string };
    const next = { time: whenText ?? entry.time, location: whereText ?? entry.location };
    const target = `the office hours of ${name} in class ${nid}`;
    if (!isDry(parsed) && next.time === entry.time && next.location === entry.location && dict(course.network.office_hours)[id] !== undefined) return noop("the office hours already read so", target);
    map[id] = next;
    const state = (one: CoursePage): State => {
      const saved = dict(dict(one.network.office_hours)[id]);
      return { "When?": htmlText(saved.time) || "--", "Where?": htmlText(saved.location) || "--" };
    };
    return networkSave(parsed, course, { office_hours: map }, target, `When? ${next.time || "--"}; Where? ${next.location || "--"}`, "office hours saved", state, { "When?": next.time.trim() || "--", "Where?": next.location.trim() || "--" }, [`Run \`${BIN} resources staff ${classArg(nid)}\` for the Staff tab`]);
  },
};

const announcementRemove: Command = {
  spec: {
    path: "instr-resources announcement-remove",
    summary: "Take an announcement off the course page (Course Information, Announcements, \"Delete from course homepage\"); the post itself stays",
    positionals: [{ name: "post", desc: "The announcement: its post number (@12 or 12) or id, as `pz-axi resources info` lists them", required: true }],
    flags: [CLASS_FLAG, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, `content.unannounce {cid}` (sent to /main/api, as the page sends it), the page again for the result", "Deleting the post as well is the post's own delete (the modal's other choice)", DRY_NOTE],
    examples: [`${BIN} instr-resources announcement-remove @26 --class <id>`, `${BIN} instr-resources announcement-remove @26 --class <id> --dry-run`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = String(parsed.positionals[0] ?? "").replace(/^@/, "");
    const course = await readTaughtPage(nid);
    const list = announcementsOf(course);
    const item = list.find((one) => str(one.id) === wanted || String(one.nr) === wanted);
    if (!item) fail("NOT_FOUND", `the course page of class ${nid} shows no announcement ${String(parsed.positionals[0])}`, [list.length ? `Its announcements: ${list.map((one) => `@${String(one.nr)}`).join(", ")}` : "It shows no announcements", `Run \`${BIN} resources info ${classArg(nid)} --all\` for them`]);
    const id = str(item.id);
    const label = `@${String(item.nr)} "${htmlText(item.subject)}"`;
    const target = `the announcements of the course page of class ${nid}`;
    const step: Step = { operation: "instr-resources-unannounce", input: { body: { cid: id } } };
    if (isDry(parsed)) return dryRun(target, `take ${label} off the course page (the post stays)`, [step]);
    const state = (one: CoursePage): State => Object.fromEntries(announcementsOf(one).map((entry) => [`@${String(entry.nr)}`, `${htmlText(entry.subject)} (${announcementDate(str(entry.client_time))})`]));
    const before = state(course);
    await sendStep(step);
    const after = state(await readTaughtPage(nid));
    return result(target, `${label} taken off the course page; the post stays`, before, after, true);
  },
};

const PAGE_SIZES: Record<string, number> = { "10": 10, "50": 50, all: 1000 };

const pageSettings: Command = {
  spec: {
    path: "instr-resources page-settings",
    summary: "Set how many resources a section shows by default and which parts of the course page are public (Manage Class, Customize Course Page)",
    flags: [
      CLASS_FLAG,
      { name: "page-size", type: "string", value: "<10|50|all>", choices: ["10", "50", "all"], desc: "Resources each section shows before \"See all\": Show 10 / Show 50 / Show all by default" },
      { name: "public-announcements", type: "string", value: "<on|off>", choices: ["on", "off"], desc: "Announcements on the public course page" },
      { name: "public-section", type: "repeat", value: "<section>=<on|off>", desc: "A section on the public course page (its title); repeat for more" },
      DRY_RUN_FLAG,
    ],
    notes: [
      PAGE_NOTE,
      "Three requests: the page, the save (`network.update` with the whole `visibility_settings` and `resource_page_size`, as Manage Class's full save sends them), the page again for the result",
      "Seen live (2026-12-21): the site keeps a page size only when `visibility_settings` comes in the same request (the size alone is accepted and changes nothing), and a `visibility_settings` without a size sets every section's size to 0. So every save sends both: the size given, or the one the sections hold. The site sets the size on every section (all: 1000 with disabled_pagination); a class without sections has nowhere to keep it",
      "The site also sets each section's own public flag from this list: a new section is public on the public course page until the first save of these settings",
      DRY_NOTE,
    ],
    examples: [`${BIN} instr-resources page-settings --class <id> --page-size 10`, `${BIN} instr-resources page-settings --class <id> --public-announcements on --public-section "Lecture Notes=on"`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const size = flagString(parsed, "page-size");
    const announcements = flagString(parsed, "public-announcements");
    const sectionFlags = flagList(parsed, "public-section");
    if (size === undefined && announcements === undefined && !sectionFlags.length) usage("say what changes: --page-size, --public-announcements or --public-section");
    const course = await readTaughtPage(nid);
    const sections = sectionsOf(course);
    const config = dict(course.network.config);
    const settings = dict(config.public_visibility_settings);
    const params: Dict = {};
    const effects: string[] = [];
    const asked: State = {};
    const firstSection = dicts(config.resource_sections)[0];
    if (size !== undefined) {
      if (!sections.length) fail("NOT_FOUND", `class ${nid} has no resource section: the site keeps the page size in each section, so there is nothing to keep it in`, [`Run \`${BIN} instr-resources section-add ${classArg(nid)} --title "<title>"\` first, or leave --page-size out`]);
      params.resource_page_size = PAGE_SIZES[size];
      effects.push(`Show ${size} by default`);
    } else {
      // Without a size the site would set every section's size to 0: send the one they hold.
      const kept = keptSize(firstSection);
      if (kept !== undefined) params.resource_page_size = kept;
    }
    // Always the whole visibility_settings: without it the site drops the page size.
    const resourceSections = { ...dict(settings.resource_sections) };
    for (const one of sectionFlags) {
      const match = /^(.*)=(on|off)$/.exec(one);
      if (!match) usage(`--public-section takes <section>=on or <section>=off, not '${one}'`);
      const section = sectionOf(course, match[1], sections);
      resourceSections[section.name] = match[2] === "on";
      asked[`public: ${sectionRef(sections, section)}`] = match[2] as string;
      effects.push(`${section.title} ${match[2] === "on" ? "public" : "not public"}`);
    }
    params.visibility_settings = { announcements: announcements === undefined ? settings.announcements === true : announcements === "on", resource_sections: resourceSections };
    if (announcements !== undefined) {
      effects.push(`public announcements ${announcements}`);
      asked["public: announcements"] = announcements;
    }
    if (size !== undefined) asked["page size"] = pageSizeLabel({ page_size: PAGE_SIZES[size], disabled_pagination: size === "all" });
    const state = (one: CoursePage): State => {
      const conf = dict(one.network.config);
      const pub = dict(conf.public_visibility_settings);
      const first = dicts(conf.resource_sections)[0];
      return {
        "page size": first ? pageSizeLabel(first) : "no section holds it",
        "public: announcements": pub.announcements === true ? "on" : "off",
        ...Object.fromEntries(sectionsOf(one).map((section, _i, all) => [`public: ${sectionRef(all, section)}`, dict(pub.resource_sections)[section.name] === true ? "on" : "off"])),
      };
    };
    const target = `the Course Page settings of class ${nid}`;
    if (!isDry(parsed)) {
      const now = state(course);
      const sameSize = size === undefined || (firstSection !== undefined && now["page size"] === pageSizeLabel({ page_size: PAGE_SIZES[size], disabled_pagination: size === "all" }));
      const sameVisibility = JSON.stringify(params.visibility_settings) === JSON.stringify({ announcements: settings.announcements === true, resource_sections: dict(settings.resource_sections) });
      if (sameSize && sameVisibility) return noop("the Course Page settings already read so", target);
    }
    return networkSave(parsed, course, params, target, effects.join("; "), "Course Page settings saved", state, asked);
  },
};

// ---------------------------------------------------------------------------------------------
// Sections: network.update_resource_sections with the whole list

async function sectionSave(parsed: Parsed, course: CoursePage, info: Dict[], target: string, effect: string, done: string, wrong: (sections: Section[]) => string[], help: string[] = []): Promise<Output> {
  const step = sectionsStep(course.nid, info);
  if (isDry(parsed)) return dryRun(target, effect, [step]);
  const before = sectionsState(course);
  const saved = savedPage(course, await saveSections(course.nid, info));
  return result(target, done, before, sectionsState(saved), false, help, wrong(sectionsOf(saved)));
}

const sectionAdd: Command = {
  spec: {
    path: "instr-resources section-add",
    needs: ["title"],
    summary: "Add a resource section at the end of the Resources tab (Edit Resource Sections, Add Section, Save Changes)",
    flags: [CLASS_FLAG, { name: "title", type: "string", value: "<title>", desc: "The section's title" }, { name: "date-title", type: "string", value: "<title>", desc: "The title of its date column (default: Date, as the page)" }, { name: "no-date", type: "boolean", desc: "No date column (the page's \"Add a Date?\" unticked)" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Two requests: the page, the save (the whole section list with the new one at the end; the site gives it its id)", DRY_NOTE],
    examples: [`${BIN} instr-resources section-add --class <id> --title "deneme bolum"`, `${BIN} instr-resources section-add --class <id> --title "deneme bolum" --no-date`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const title = (flagString(parsed, "title") ?? "").trim();
    if (!title) usage("give the section a title: --title <title>");
    const noDate = flagBool(parsed, "no-date");
    const dateTitle = flagString(parsed, "date-title") ?? "Date";
    if (!noDate && dateTitle.trim() === "") usage("Date Title missing: give --date-title <title>, or --no-date", ["The page refuses a section with a date column and no date title"]);
    const course = await readTaughtPage(nid);
    // As the page's Add Section: a temporary name (the time in seconds) and needs_id, for the site to give it an id.
    const added = { has_date: !noDate, date_title: dateTitle, needs_id: true, name: String(Math.floor(Date.now() / 1000)), title, ordering: [] };
    return sectionSave(parsed, course, [...heldSections(course), added], `the resource sections of class ${nid}`, `add the section "${title}" at the end`, `section "${title}" added`, (now) => (now.length === sectionsOf(course).length + 1 ? sectionMisses(now.at(-1), { title, "date column": noDate ? "none" : `'${dateTitle}'` }) : [`the class has ${now.length} sections, not ${sectionsOf(course).length + 1}`]), [`Run \`${BIN} instr-resources link-add <url> --section "${title}" ${classArg(nid)}\` or \`file-add <file>... --section "${title}"\` to fill it`]);
  },
};

const sectionEdit: Command = {
  spec: {
    path: "instr-resources section-edit",
    summary: "Rename a resource section, or turn its date column on or off and name it (Edit Resource Sections, Save Changes)",
    positionals: [{ name: "section", desc: "The section, by its title or key:<key>", required: true }],
    flags: [CLASS_FLAG, { name: "title", type: "string", value: "<title>", desc: "The new title" }, { name: "date", type: "string", value: "<on|off>", choices: ["on", "off"], desc: "The date column (\"Add a Date?\")" }, { name: "date-title", type: "string", value: "<title>", desc: "The title of the date column" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Two requests: the page, the save (the whole section list)", DRY_NOTE],
    examples: [`${BIN} instr-resources section-edit "deneme bolum" --class <id> --title "deneme bolum 2"`, `${BIN} instr-resources section-edit "deneme bolum" --class <id> --date off`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const title = flagString(parsed, "title");
    const date = flagString(parsed, "date");
    const dateTitle = flagString(parsed, "date-title");
    if (title === undefined && date === undefined && dateTitle === undefined) usage("say what changes: --title, --date or --date-title");
    const course = await readTaughtPage(nid);
    const section = sectionOf(course, String(parsed.positionals[0] ?? ""));
    const info = heldSections(course);
    const entry = info.find((one) => str(one.name) === section.name) as Dict;
    // As the page's Save: an empty title keeps the old one.
    const next = { ...entry, title: title?.trim() || str(entry.title), has_date: date === undefined ? entry.has_date === true : date === "on", date_title: dateTitle ?? str(entry.date_title) };
    if (next.has_date && str(next.date_title).trim() === "") usage("Date Title missing: give --date-title <title>", ["The page refuses a section with a date column and no date title"]);
    const target = `the resource sections of class ${nid}`;
    if (!isDry(parsed) && next.title === entry.title && next.has_date === (entry.has_date === true) && next.date_title === entry.date_title) return noop(`the section "${section.title}" already reads so`, target);
    Object.assign(entry, next);
    return sectionSave(parsed, course, info, target, `change the section "${section.title}"`, `section "${section.title}" saved`, (now) => sectionMisses(now.find((one) => one.name === section.name), { title: str(next.title), "date column": next.has_date ? `'${str(next.date_title)}'` : "none" }));
  },
};

const sectionMove: Command = {
  spec: {
    path: "instr-resources section-move",
    needs: ["to"],
    summary: "Move a resource section to another place on the Resources tab (Edit Resource Sections, drag, Save Changes)",
    positionals: [{ name: "section", desc: "The section, by its title or key:<key>", required: true }],
    flags: [CLASS_FLAG, { name: "to", type: "int", value: "<n>", desc: "Its new place (1 is the top)" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Two requests: the page, the save (the whole section list in the new order)", DRY_NOTE],
    examples: [`${BIN} instr-resources section-move "deneme bolum" --class <id> --to 1`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const to = flagInt(parsed, "to");
    if (to === undefined) usage("give the new place: --to <n> (1 is the top)");
    const course = await readTaughtPage(nid);
    const section = sectionOf(course, String(parsed.positionals[0] ?? ""));
    const info = heldSections(course);
    if (to < 1 || to > info.length) usage(`the Resources tab has ${info.length} sections: --to is 1 to ${info.length}`);
    const from = info.findIndex((one) => str(one.name) === section.name);
    const target = `the resource sections of class ${nid}`;
    if (!isDry(parsed) && from === to - 1) return noop(`the section "${section.title}" is already at place ${to}`, target);
    const [entry] = info.splice(from, 1);
    info.splice(to - 1, 0, entry as Dict);
    return sectionSave(parsed, course, info, target, `move the section "${section.title}" from place ${from + 1} to ${to}`, `section "${section.title}" moved to place ${to}`, (now) => (now[to - 1]?.name === section.name ? [] : [`it is at place ${now.findIndex((one) => one.name === section.name) + 1}, asked for ${to}`]));
  },
};

const sectionDelete: Command = {
  spec: {
    path: "instr-resources section-delete",
    summary: "Delete a resource section (Edit Resource Sections, delete, \"Are you sure you want to delete this section?\", Save Changes)",
    positionals: [{ name: "section", desc: "The section, by its title or key:<key>", required: true }],
    flags: [CLASS_FLAG, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Two requests: the page, the save (the whole section list without it)", "Resources that it still holds are not deleted: they are then on no section the page shows. The dry run and the result name them", DRY_NOTE],
    examples: [`${BIN} instr-resources section-delete "deneme bolum" --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const course = await readTaughtPage(nid);
    const section = sectionOf(course, String(parsed.positionals[0] ?? ""));
    const left = section.resources.map((one) => `${str(one.id)}: ${htmlText(one.subject)}`);
    const effect = `delete the section "${section.title}"${left.length ? `; its ${left.length} resources are then on no section the page shows: ${left.join("; ")}` : ""}`;
    const info = heldSections(course).filter((one) => str(one.name) !== section.name);
    return sectionSave(parsed, course, info, `the resource sections of class ${nid}`, effect, `section "${section.title}" deleted`, (now) => (now.some((one) => one.name === section.name) ? ["the section is still there"] : []), left.length ? [`On no section the page shows now: ${left.join("; ")}. To delete one: \`${BIN} instr-resources delete <id> ${classArg(nid)}\``] : []);
  },
};

const SORTS: Record<string, string> = { "date-added": "date_added", "date-modified": "date_modified", "file-name": "alphabetical", "date-field": "specific_date" };

const sort: Command = {
  spec: {
    path: "instr-resources sort",
    summary: "Sort a section manually or automatically: by date added, date modified, file name or its date column, newest or oldest first (Edit Resource Sections, \"Manually sort\" / \"Sort on\")",
    positionals: [{ name: "section", desc: "The section, by its title or key:<key>", required: true }],
    flags: [
      CLASS_FLAG,
      { name: "manual", type: "boolean", desc: "Manually sort: the instructor's order (`pz-axi instr-resources move` sets it)" },
      { name: "by", type: "string", value: "<date-added|date-modified|file-name|date-field>", choices: Object.keys(SORTS), desc: "Sort on: Date added, Date modified, File name (0-9,aA-zZ) or the section's date column" },
      { name: "order", type: "string", value: "<newest-first|oldest-first>", choices: ["newest-first", "oldest-first"], desc: "Newest to oldest, or Oldest to newest" },
      DRY_RUN_FLAG,
    ],
    notes: [PAGE_NOTE, "Two requests: the page, the save (the whole section list, the section's order_settings changed as the page merges them)", DRY_NOTE],
    examples: [`${BIN} instr-resources sort "deneme bolum" --class <id> --by file-name`, `${BIN} instr-resources sort "deneme bolum" --class <id> --by date-added --order oldest-first`, `${BIN} instr-resources sort "deneme bolum" --class <id> --manual`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const manual = flagBool(parsed, "manual");
    const by = flagString(parsed, "by");
    const order = flagString(parsed, "order");
    if (manual && (by !== undefined || order !== undefined)) usage("--manual takes no --by or --order");
    if (!manual && by === undefined && order === undefined) usage("say how: --manual, or --by <field> and/or --order <newest-first|oldest-first>");
    const course = await readTaughtPage(nid);
    const section = sectionOf(course, String(parsed.positionals[0] ?? ""));
    if (by === "date-field" && !section.hasDate) usage(`the section "${section.title}" has no date column to sort on`, [`Run \`${BIN} instr-resources section-edit "${section.title}" --date on ${classArg(nid)}\` first`]);
    const info = heldSections(course);
    const entry = info.find((one) => str(one.name) === section.name) as Dict;
    const settings = dict(entry.order_settings);
    const next: Dict = manual ? { ...settings, sort_auto: false } : { ...settings, sort_auto: true, ...(by !== undefined ? { sort_criteria: SORTS[by] } : {}), ...(order !== undefined ? { sort_reverse: order === "oldest-first" } : {}) };
    const target = `the order of the section "${section.title}" of class ${nid}`;
    if (!isDry(parsed) && JSON.stringify(next) === JSON.stringify(settings)) return noop(`the section "${section.title}" is already sorted so`, target);
    entry.order_settings = next;
    const step = sectionsStep(nid, info);
    const effect = manual ? "sort it manually" : `sort it on ${by ?? "its present field"}${order ? `, ${order}` : ""}`;
    if (isDry(parsed)) return dryRun(target, effect, [step]);
    const before = { order: section.order, resources: section.resources.map((one) => htmlText(one.subject)).join(" | ") || "none" };
    const saved = savedPage(course, await saveSections(nid, info));
    const now = sectionsOf(saved).find((one) => one.name === section.name);
    const sorted = dict(heldSections(saved).find((one) => str(one.name) === section.name)?.order_settings);
    return result(target, `section "${section.title}" sorted`, before, { order: now?.order ?? "gone", resources: now?.resources.map((one) => htmlText(one.subject)).join(" | ") || "none" }, false, [], Object.entries(next).filter(([key, value]) => JSON.stringify(settings[key]) !== JSON.stringify(value) && JSON.stringify(sorted[key]) !== JSON.stringify(value)).map(([key, value]) => `${key} is ${JSON.stringify(sorted[key] ?? null)}, asked for ${JSON.stringify(value)}`));
  },
};

const move: Command = {
  spec: {
    path: "instr-resources move",
    needs: ["to"],
    summary: "Move a resource to another place in its section's own order (the drag handle of a manually sorted section)",
    positionals: [{ name: "resource", desc: "The resource: its id (or its title)", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, { name: "to", type: "int", value: "<n>", desc: "Its new place in the section (1 is the top)" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Two requests: the page, the save (the whole section list with the section's new ordering)", "A section sorted automatically keeps showing its sort: the order set here shows once it is sorted manually (`pz-axi instr-resources sort <section> --manual`)", DRY_NOTE],
    examples: [`${BIN} instr-resources move <resource id> --class <id> --to 1`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const to = flagInt(parsed, "to");
    if (to === undefined) usage("give the new place: --to <n> (1 is the top)");
    const course = await readTaughtPage(nid);
    const found = resourceOf(course, String(parsed.positionals[0] ?? ""), parsed);
    const info = heldSections(course);
    const entry = info.find((one) => str(one.name) === found.section.name) as Dict;
    const ordering = (entry.ordering as string[]).slice();
    if (to < 1 || to > ordering.length) usage(`the section "${found.section.title}" holds ${ordering.length} resources: --to is 1 to ${ordering.length}`);
    const id = str(found.resource.id);
    const from = ordering.indexOf(id);
    const target = `the order of the section "${found.section.title}" of class ${nid}`;
    if (!isDry(parsed) && from === to - 1) return noop(`"${htmlText(found.resource.subject)}" is already at place ${to} of the section's own order`, target);
    ordering.splice(from, 1);
    ordering.splice(to - 1, 0, id);
    entry.ordering = ordering;
    const step = sectionsStep(nid, info);
    const label = (page: CoursePage, ids: string[]): string => ids.map((one) => htmlText(page.resources.find((resource) => str(resource.id) === one)?.subject)).join(" | ");
    if (isDry(parsed)) return dryRun(target, `move "${htmlText(found.resource.subject)}" to place ${to}`, [step]);
    const before = { "own order": label(course, heldSections(course).find((one) => str(one.name) === found.section.name)?.ordering as string[]) };
    const saved = savedPage(course, await saveSections(nid, info));
    const savedEntry = heldSections(saved).find((one) => str(one.name) === found.section.name);
    const help = found.section.sortedBy !== "manual" ? [`The section is sorted on ${found.section.order}: run \`${BIN} instr-resources sort "${found.section.title}" --manual ${classArg(nid)}\` to show this order`] : [];
    return result(target, `"${htmlText(found.resource.subject)}" moved to place ${to}`, before, { "own order": label(saved, (savedEntry?.ordering as string[]) ?? []) }, false, help, (savedEntry?.ordering as string[] | undefined)?.[to - 1] === id ? [] : [`it is not at place ${to}`]);
  },
};

// ---------------------------------------------------------------------------------------------
// Adding resources

/** The section list with these ids put first in the section's ordering, one after another, as the page does after each add. */
function withFirst(course: CoursePage, sectionName: string, ids: string[]): Dict[] {
  const info = heldSections(course);
  const entry = info.find((one) => str(one.name) === sectionName) as Dict;
  const ordering = ((entry.ordering as string[]) ?? []).filter((id) => !ids.includes(id));
  for (const id of ids) ordering.unshift(id);
  entry.ordering = ordering;
  return info;
}

const linkAdd: Command = {
  spec: {
    path: "instr-resources link-add",
    summary: "Add a link to a resource section, for everyone or instructors only (a section's Add Links, Post Link)",
    positionals: [{ name: "url", desc: "The address (http or https)", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, { name: "title", type: "string", value: "<title>", desc: "Its title (default: the address, as the page)" }, VISIBILITY_FLAG, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, `content.create` (type resource, resource_type link), the section list with the new id first in the section (its answer is the read-back)", DRY_NOTE],
    examples: [`${BIN} instr-resources link-add https://example.com/deneme --section "deneme bolum" --class <id> --title "deneme link"`, `${BIN} instr-resources link-add https://example.com/deneme --section "deneme bolum" --class <id> --visibility instructors`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const url = String(parsed.positionals[0] ?? "").trim();
    let valid = false;
    try {
      valid = ["http:", "https:"].includes(new URL(url).protocol) && new URL(url).hostname.includes(".");
    } catch {
      valid = false;
    }
    if (!valid) usage(`'${url}' is not a web address: give one that starts with https:// (or http://)`);
    const course = await readTaughtPage(nid);
    const section = sectionOf(course, flagString(parsed, "section"));
    const visibility = flagString(parsed, "visibility") ?? "all";
    const title = (flagString(parsed, "title") ?? "").trim();
    const create: Step = { operation: "instr-resources-link", input: { body: { type: "resource", nid, subject: plainHtml(title || url), content: url, config: { section: section.name, date: "", resource_type: "link", visibility } } } };
    const target = `the section "${section.title}" of class ${nid}`;
    const effect = `add the link "${title || url}" (${visibility}) at the top of the section`;
    if (isDry(parsed)) return dryRun(target, effect, [create, sectionsStep(nid, withFirst(course, section.name, ["<the new link's id>"]))]);
    const before = sectionResources(course, section.name);
    const made = dict(await sendStep(create));
    const id = str(made.id);
    try {
      const saved = savedPage(course, await saveSections(nid, withFirst(course, section.name, [id])));
      return { ...result(target, `link "${htmlText(made.subject)}" added (${id})`, before, sectionResources(saved, section.name), false, [`Run \`${BIN} instr-resources post-note ${id} ${classArg(nid)} --folders <folder>\` to tell the class (Post a note)`], resourceMisses(saved, id, { title: title || url, kind: "link", section: section.title, visibility: visibility === "all" ? "All" : "Instructors", address: url })), id };
    } catch (error) {
      if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
      return { result: `link added (${id}), but the section's order was not saved (${error.code}): the page shows it at the top of the section anyway`, target, outcome: "applied", id, help: [`Run \`${BIN} instr-resources page ${classArg(nid)}\` to see it`] };
    }
  },
};

const fileAdd: Command = {
  spec: {
    path: "instr-resources file-add",
    summary: "Upload files to a resource section, for everyone or instructors only (a section's Add File(s))",
    positionals: [{ name: "file", desc: "The files to upload", required: true, variadic: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, { name: "title", type: "string", value: "<title>", desc: "The title of every file uploaded (default: each file's name, as the page)" }, VISIBILITY_FLAG, DRY_RUN_FLAG],
    notes: [
      PAGE_NOTE,
      "Requests: the page, one upload per file (`/class_profile/add_resource`, one after another), then the section list once with the new ids first (the page saves it after each file: the result is the same)",
      "The site keeps the title with \"_\" for every space (\"deneme dosya\" becomes \"deneme_dosya\") and drops every sign but _ - and . from it: a --title with such a sign is refused (`rename` keeps them all), a file's own name loses them, and the output prints the title as the site answered",
      DRY_NOTE,
    ],
    examples: [`${BIN} instr-resources file-add ./deneme.txt --section "deneme bolum" --class <id>`, `${BIN} instr-resources file-add ./a.pdf ./b.pdf --section "deneme bolum" --class <id> --visibility instructors`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const files = parsed.positionals.map((path) => localFile(String(path), "the file to upload"));
    if (!files.length) usage("name the files to upload");
    const course = await readTaughtPage(nid);
    const section = sectionOf(course, flagString(parsed, "section"));
    const visibility = flagString(parsed, "visibility") ?? "all";
    const title = (flagString(parsed, "title") ?? "").trim();
    const kept = fileTitle(title);
    if (kept !== title.replace(/\s/g, "_")) {
      usage(`the site drops the signs ${[...new Set([...title].filter((sign) => !/\s/.test(sign) && !fileTitle(sign)))].join(" ")} from a new file's title: "${title}" would become "${kept}"`, [
        `Upload it with --title "${kept.replace(/_/g, " ").trim() || "<title>"}", then \`${BIN} instr-resources rename <id> --title "<title>" ${classArg(nid)}\`: a rename keeps every sign`,
      ]);
    }
    const uploads: Step[] = files.map((file) => ({ operation: "instr-resources-add-file", input: { body: { name: title || file.name, nid, section: section.name, visibility }, files: { file: { name: file.name, data: file.data, type: file.type } } } }));
    const target = `the section "${section.title}" of class ${nid}`;
    const effect = `upload ${files.map((file) => `${file.name} (${file.size})`).join(", ")} to the top of the section, visible to ${visibility}`;
    if (isDry(parsed)) return dryRun(target, effect, [...uploads, sectionsStep(nid, withFirst(course, section.name, files.map((file) => `<the id of ${file.name}>`)))]);
    const before = sectionResources(course, section.name);
    const made: Dict[] = [];
    let failure: unknown;
    for (const upload of uploads) {
      try {
        made.push(dict(await sendStep(upload)));
      } catch (error) {
        failure = error;
        break;
      }
    }
    if (!made.length) throw failure;
    const ids = made.map((one) => str(one.id));
    let saved: CoursePage;
    try {
      saved = savedPage(course, await saveSections(nid, withFirst(course, section.name, ids)));
    } catch (error) {
      if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
      process.exitCode = 1;
      return { result: `${made.length} ${made.length === 1 ? "file" : "files"} added (${ids.join(", ")}), but the section's order was not saved (${error.code}): the page shows them at the top of the section anyway`, target, outcome: "applied", ids, help: [`Run \`${BIN} instr-resources page ${classArg(nid)}\` to see them`] };
    }
    const out = result(target, `${made.length} ${made.length === 1 ? "file" : "files"} added: ${made.map((one) => `"${str(one.subject)}" (${str(one.id)})`).join(", ")}`, before, sectionResources(saved, section.name), false, [`Run \`${BIN} instr-resources rename <id> --title "<title>" ${classArg(nid)}\` for another title`, `Run \`${BIN} instr-resources post-note <id> ${classArg(nid)} --folders <folder>\` to tell the class (Post a note)`], made.flatMap((one, index) => resourceMisses(saved, str(one.id), { title: fileTitle(title || (files[index]?.name ?? "")), kind: "file", section: section.title, visibility: visibility === "all" ? "All" : "Instructors" })));
    if (failure) {
      process.exitCode = 1;
      return { ...out, result: `${made.length} of ${files.length} files added; ${files[made.length]?.name} failed: ${isAxiError(failure) ? failure.message : String(failure)}`, help: ["Run the command again for the files that were not added (the others are on the page already)"] };
    }
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// One resource's actions

/** The resource as the page holds it for `content.update`: the RESOURCES entry, a link's address decoded (as the page decodes it on load). */
function held(resource: Dict): Dict {
  const copy = structuredClone(resource);
  if (kindOf(copy) === "link" && typeof copy.content === "string") copy.content = decode(copy.content);
  return copy;
}

/** A `content.update` of one resource; its answer is the resource without its content. */
async function resourceUpdate(parsed: Parsed, course: CoursePage, found: Found, changes: Dict, effect: string, done: string, readBack: boolean, asked: State): Promise<Output> {
  const nid = course.nid;
  const id = str(found.resource.id);
  const step: Step = { operation: "instr-resources-edit", input: { body: { ...held(found.resource), ...changes, cid: id } } };
  const target = `the resource "${htmlText(found.resource.subject)}" (${id}) of class ${nid}`;
  if (isDry(parsed)) return dryRun(target, effect, [step]);
  const before = resourceState(course, found.resource, found.section);
  const answer = dict(await sendStep(step));
  if (readBack) {
    const now = await readTaughtPage(nid);
    const again = now.resources.find((one) => str(one.id) === id);
    const state: State = again ? resourceState(now, again, sectionsOf(now).find((one) => one.name === str(dict(again.config).section))) : { title: "gone" };
    return result(target, done, before, state, true, [], misses(asked, state));
  }
  // The answer carries the title, the config and when it changed; the content is what was sent.
  const after = { ...found.resource, subject: answer.subject ?? found.resource.subject, config: answer.config ?? found.resource.config, updated: answer.updated ?? found.resource.updated };
  const state = resourceState(course, after, found.section);
  return result(target, done, before, state, false, [], misses(asked, state));
}

const rename: Command = {
  spec: {
    path: "instr-resources rename",
    needs: ["title"],
    summary: "Rename a resource (a resource's Edit)",
    positionals: [{ name: "resource", desc: "The resource: its id (or its title)", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, { name: "title", type: "string", value: "<title>", desc: "The new title" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Two requests: the page, `content.update` with the resource as the page holds it and the new title (its answer is the result)", DRY_NOTE],
    examples: [`${BIN} instr-resources rename <resource id> --class <id> --title "deneme link 2"`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const title = (flagString(parsed, "title") ?? "").trim();
    if (!title) usage("give the new title: --title <title>", ["The page refuses an empty name (\"Resource name missing\")"]);
    const course = await readTaughtPage(nid);
    const found = resourceOf(course, String(parsed.positionals[0] ?? ""), parsed);
    if (!isDry(parsed) && htmlText(found.resource.subject) === title) return noop(`the resource is already called "${title}"`, `the resource ${str(found.resource.id)} of class ${nid}`);
    return resourceUpdate(parsed, course, found, { subject: plainHtml(title) }, `rename it to "${title}"`, `renamed to "${title}"`, false, { title });
  },
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const date: Command = {
  spec: {
    path: "instr-resources date",
    needs: ["on"],
    summary: "Give a resource a date in its section's date column, or clear it (a resource's Add date)",
    positionals: [{ name: "resource", desc: "The resource: its id (or its title)", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, { name: "on", type: "string", value: "<YYYY-MM-DD>", desc: "The date" }, { name: "clear", type: "boolean", desc: "Remove the date" }, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Two requests: the page, `content.update` with the resource as the page holds it and the date in its config (\"Dec 15, 2026\", as the date picker writes it)", "Only a section with a date column shows dates", DRY_NOTE],
    examples: [`${BIN} instr-resources date <resource id> --class <id> --on 2026-12-15`, `${BIN} instr-resources date <resource id> --class <id> --clear`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const on = flagString(parsed, "on");
    const clear = flagBool(parsed, "clear");
    if ((on === undefined) === !clear) usage("give the date with --on <YYYY-MM-DD>, or --clear");
    let value = "";
    if (on !== undefined) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(on);
      const day = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : undefined;
      if (!match || !day || day.getUTCMonth() !== Number(match[2]) - 1) usage(`'${on}' is not a date: give it as YYYY-MM-DD`);
      value = `${MONTH_NAMES[day.getUTCMonth()]} ${day.getUTCDate()}, ${day.getUTCFullYear()}`;
    }
    const course = await readTaughtPage(nid);
    const found = resourceOf(course, String(parsed.positionals[0] ?? ""), parsed);
    if (!found.section.hasDate) usage(`the section "${found.section.title}" has no date column, so the page shows no date for its resources`, [`Run \`${BIN} instr-resources section-edit "${found.section.title}" --date on ${classArg(nid)}\` first`]);
    const config = dict(found.resource.config);
    if (!isDry(parsed) && str(config.date) === value) return noop(value ? `the resource is already dated ${value}` : "the resource has no date", `the resource ${str(found.resource.id)} of class ${nid}`);
    return resourceUpdate(parsed, course, found, { config: { ...config, date: value } }, value ? `date it ${value}` : "clear its date", value ? `dated ${value}` : "date cleared", false, { date: value || "none" });
  },
};

const update: Command = {
  spec: {
    path: "instr-resources update",
    summary: "Replace a link's address or a file's content (a resource's Update link / Update file)",
    positionals: [{ name: "resource", desc: "The resource: its id (or its title)", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, { name: "url", type: "string", value: "<url>", desc: "A link's new address" }, { name: "file", type: "string", value: "<path>", desc: "A file's new content (its title becomes this file's name, as on the page: spaces become _, and signs other than _ - . are dropped)" }, DRY_RUN_FLAG],
    notes: [
      PAGE_NOTE,
      "A link: three requests (the page, `content.update` with the new address, the page again: the answer does not carry the address). A file: two (the page, `/class_profile/update_resource`, whose answer names the new file)",
      DRY_NOTE,
    ],
    examples: [`${BIN} instr-resources update <link id> --class <id> --url https://example.com/deneme-2`, `${BIN} instr-resources update <file id> --class <id> --file ./deneme-2.txt`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const url = flagString(parsed, "url");
    const path = flagString(parsed, "file");
    if ((url === undefined) === (path === undefined)) usage("give a link's new address with --url, or a file's new content with --file");
    const local = path !== undefined ? localFile(path, "the new file") : undefined;
    const course = await readTaughtPage(nid);
    const found = resourceOf(course, String(parsed.positionals[0] ?? ""), parsed);
    const kind = kindOf(found.resource);
    const id = str(found.resource.id);
    if (url !== undefined) {
      if (kind !== "link") usage(`the resource ${id} is a file: replace it with --file`);
      if (!/^https?:\/\/[^\s]+\.[^\s]+/.test(url.trim())) usage(`'${url}' is not a web address: give one that starts with https://`);
      if (!isDry(parsed) && htmlText(found.resource.content) === url.trim()) return noop("the link already leads there", `the resource ${id} of class ${nid}`);
      return resourceUpdate(parsed, course, found, { content: url.trim() }, `point it to ${url.trim()}`, "address replaced", true, { address: url.trim() });
    }
    if (kind !== "file") usage(`the resource ${id} is a link: replace its address with --url`);
    const file = local as LocalFile;
    const step: Step = { operation: "instr-resources-replace-file", input: { body: { nid, cid: id, name: file.name }, files: { file: { name: file.name, data: file.data, type: file.type } } } };
    const target = `the resource "${htmlText(found.resource.subject)}" (${id}) of class ${nid}`;
    if (isDry(parsed)) return dryRun(target, `replace its file with ${file.name} (${file.size})`, [step]);
    const before = resourceState(course, found.resource, found.section);
    const answer = dict(await sendStep(step));
    const after = resourceState(course, { ...found.resource, subject: str(answer.result, file.name), updated: str(answer.updated) || found.resource.updated }, found.section);
    return result(target, `file replaced with ${file.name}`, before, after, false, [], misses({ title: fileTitle(file.name) }, after));
  },
};

const visibility: Command = {
  spec: {
    path: "instr-resources visibility",
    summary: "Make a resource visible to everyone or to instructors only (a resource's Visibility: All / Instructors)",
    positionals: [{ name: "resource", desc: "The resource: its id (or its title)", required: true }, { name: "who", desc: "all or instructors", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, `content.set_config {cid, key: \"visibility\", val}`, the page again for the result", "Students do not get an instructors-only resource on their page", DRY_NOTE],
    examples: [`${BIN} instr-resources visibility <resource id> instructors --class <id>`, `${BIN} instr-resources visibility <resource id> all --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const who = String(parsed.positionals[1] ?? "");
    if (!["all", "instructors"].includes(who)) usage(`visibility is all or instructors, not '${who}'`);
    const course = await readTaughtPage(nid);
    const found = resourceOf(course, String(parsed.positionals[0] ?? ""), parsed);
    const id = str(found.resource.id);
    const target = `the resource "${htmlText(found.resource.subject)}" (${id}) of class ${nid}`;
    const step: Step = { operation: "instr-resources-set-config", input: { body: { cid: id, key: "visibility", val: who } } };
    if (isDry(parsed)) return dryRun(target, `make it visible to ${who}`, [step]);
    if (str(dict(found.resource.config).visibility, "all") === who) return noop(`the resource is already visible to ${who}`, target);
    const before = resourceState(course, found.resource, found.section);
    await sendStep(step);
    const now = await readTaughtPage(nid);
    const again = now.resources.find((one) => str(one.id) === id);
    const state: State = again ? resourceState(now, again, found.section) : { title: "gone" };
    return result(target, `visible to ${who}`, before, state, true, [], misses({ visibility: who === "all" ? "All" : "Instructors" }, state));
  },
};

const remove: Command = {
  spec: {
    path: "instr-resources delete",
    summary: "Delete a resource (a resource's Delete, popover Yes)",
    positionals: [{ name: "resource", desc: "The resource: its id (or its title)", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, `content.delete {cid}`, the section list without the id (its answer is the read-back)", "It cannot be undone: a file is gone with it", DRY_NOTE],
    examples: [`${BIN} instr-resources delete <resource id> --class <id>`, `${BIN} instr-resources delete <resource id> --class <id> --dry-run`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const course = await readTaughtPage(nid);
    const found = resourceOf(course, String(parsed.positionals[0] ?? ""), parsed);
    const id = str(found.resource.id);
    const info = heldSections(course).map((one) => (str(one.name) === found.section.name ? { ...one, ordering: (one.ordering as string[]).filter((each) => each !== id) } : one));
    const step: Step = { operation: "instr-resources-delete", input: { body: { cid: id } } };
    const target = `the section "${found.section.title}" of class ${nid}`;
    if (isDry(parsed)) return dryRun(target, `delete "${htmlText(found.resource.subject)}" (${id})`, [step, sectionsStep(nid, info)]);
    const before = sectionResources(course, found.section.name);
    await sendStep(step);
    const saved = savedPage(course, await saveSections(nid, info));
    return result(target, `"${htmlText(found.resource.subject)}" (${id}) deleted`, before, sectionResources(saved, found.section.name), false, [], saved.resources.some((one) => str(one.id) === id) ? ["the resource is still there"] : []);
  },
};

// ---------------------------------------------------------------------------------------------
// Post a note

const clientTime = (): string => new Date().toLocaleString("en-US").replace(/[\u202f\u00a0]/g, " ");
const anchor = (href: string): string => `<a href="${href}" target="_blank" rel="noreferrer">${href}</a><br />`;

const postNote: Command = {
  spec: {
    path: "instr-resources post-note",
    summary: "Post the class note about a resource that \"Post a note\" fills in: \"<resource> has been added to class resources page under <section>\" (an announcement, as the page sets it)",
    positionals: [{ name: "resource", desc: "The resource: its id (or its title)", required: true }],
    flags: [
      CLASS_FLAG,
      SECTION_FLAG,
      { name: "folders", type: "list", value: "<a,b>", desc: "The folders to file the note under (at least one), as `pz-axi feed folders` lists them" },
      { name: "not-announcement", type: "boolean", desc: "Untick \"Make this an announcement\": a plain note, not on the course page and without the announcement's email" },
      { name: "email-now", type: "boolean", desc: "Tick \"Send email notifications immediately\" (every member gets it now)" },
      { name: "summary", type: "string", value: "<text>", desc: "A summary of your own instead of the one \"Post a note\" fills in (New Post's Summary field, at most 100 characters)" },
      DRY_RUN_FLAG,
    ],
    notes: [
      PAGE_NOTE,
      "Two requests: the page, `content.create` of the note (the New Post form that the link /class/<id>/create?announce=1&cid=<resource> opens, filled in as it fills it)",
      "An announcement notifies every member of the class and shows on the course page",
      "New Post refuses a summary over 100 characters (\"Please enter a summary with no more than 100 characters.\"), and so does this command: with long resource or section names, give one with --summary (the site, sent a longer one, keeps the first 100, seen live)",
      DRY_NOTE,
    ],
    examples: [`${BIN} instr-resources post-note <resource id> --class <id> --folders other --dry-run`, `${BIN} instr-resources post-note <resource id> --class <id> --folders other --not-announcement`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const asked = flagList(parsed, "folders");
    const plain = flagBool(parsed, "not-announcement");
    const emailNow = flagBool(parsed, "email-now");
    if (!asked.length) usage("file the note under at least one folder: --folders <a,b>", ["The New Post form posts a note only with a folder"]);
    const course = await readTaughtPage(nid);
    const folders = foldersIn(strings(course.network.folders), asked, nid);
    const found = resourceOf(course, String(parsed.positionals[0] ?? ""), parsed);
    const resource = found.resource;
    const config = dict(resource.config);
    const id = str(resource.id);
    const title = str(resource.subject);
    const sectionTitle = plainHtml(found.section.title);
    const address = kindOf(resource) === "file" ? `https://piazza.com/class_profile/get_resource/${nid}/${id}` : str(resource.content);
    const coursePage = `/${str(course.network.school_ext)}/${str(course.network.term_key)}/${str(course.network.short_number)}/resources`;
    const day = str(config.date);
    const dateLine = day ? `${str(config.section) === "lecture notes" ? `Lecture date: ${day}` : `Due date: ${day}`}<br/>` : "";
    const given = flagString(parsed, "summary");
    const filled = `${htmlText(title)} has been added to class resources page under ${found.section.title}`;
    // New Post's checks before it posts (the qa bundle: no_subject, subject_long).
    if (given !== undefined && !given.trim()) usage("Please enter a brief summary of your post. (--summary)");
    if (given === undefined && plainHtml(filled).length > SUMMARY_MAX) usage(`Please enter a summary with no more than ${SUMMARY_MAX} characters. (the one Post a note fills in has ${plainHtml(filled).length}: give a shorter one with --summary <text>)`, [`The filled-in summary: "${filled}"`]);
    const subject = storedSummary(given === undefined ? filled : given.trim());
    const content = `The teaching staff has posted a new ${sectionTitle} resource. <br/><br/>Title: ${title}<br/>${address ? anchor(address) : ""}<br/>${dateLine}<br/>You can view it on the course page: ${anchor(coursePage)}<br/>`;
    const noteConfig: Dict = plain ? {} : { is_announcement: 1 };
    if (emailNow) noteConfig.bypass_email = 1;
    const body: Dict = { nid, type: "note", subject, content, anonymous: "no", client_time: clientTime(), status: "active", config: noteConfig, folders, ...(plain ? {} : { prof_override: true }) };
    const step: Step = { operation: "instr-resources-note", input: { body } };
    const target = `the posts of class ${nid}`;
    const effect = `post the note "${preview(htmlText(subject), 80)}" in ${folderWords(folders)}${plain ? "" : " as an announcement"}${emailNow ? ", emailing every member now" : ""}`;
    if (isDry(parsed)) return dryRun(target, effect, [step], plain ? undefined : "an announcement reaches every member of the class");
    const post = dict(await sendStep(step));
    // A note's answer holds its summary in history[0] (the walk's answer), as the site stored it.
    const top = dict(dicts(post.history)[0]);
    const now: State = { summary: htmlText(top.subject), details: readBack(top.content, content), folders: folderWords(post.folders), announcement: dict(post.config).is_announcement ? "yes" : "no" };
    const wrong = misses({ summary: htmlText(subject), details: detailsOf(content), folders: foldersAsked(folders, post.folders), announcement: plain ? "no" : "yes" }, now);
    return {
      result: `note @${String(post.nr)} posted${plain ? "" : " as an announcement"}`,
      target,
      outcome: wrong.length ? "unknown" : "applied",
      ...(wrong.length ? { note: `not as asked: ${wrong.join("; ")}` } : {}),
      changed: [{ what: "post", after: `@${String(post.nr)} "${now.summary}" (${str(post.id)}) in ${now.folders}${plain ? "" : "; on the course page's announcements"}` }],
      as_of: asOf(new Date(), "from the site's answer to the request"),
      help: [`Run \`${BIN} post-read view @${String(post.nr)} ${classArg(nid)}\` to read it`],
    };
  },
};

// ---------------------------------------------------------------------------------------------
// The syllabus

const syllabusState = (one: CoursePage): State => ({ syllabus: str(one.network.syllabus) || "none" });

const syllabusUpload: Command = {
  spec: {
    path: "instr-resources syllabus-upload",
    summary: "Upload or replace the class syllabus (the course page header's Add Syllabus / Syllabus)",
    positionals: [{ name: "file", desc: "The syllabus file", required: true }],
    flags: [CLASS_FLAG, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, `/class_profile/overwrite_syllabus` (multipart: the file, its name, the class), the page again for the result", "Students download it with `pz-axi resources syllabus`", DRY_NOTE],
    examples: [`${BIN} instr-resources syllabus-upload ./deneme-syllabus.txt --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const file = localFile(String(parsed.positionals[0] ?? ""), "the syllabus");
    const course = await readTaughtPage(nid);
    const step: Step = { operation: "instr-resources-syllabus-upload", input: { body: { name: file.name, nid }, files: { file: { name: file.name, data: file.data, type: file.type } } } };
    const target = `the syllabus of class ${nid}`;
    if (isDry(parsed)) return dryRun(target, `${str(course.network.syllabus) ? `replace ${str(course.network.syllabus)} with` : "upload"} ${file.name} (${file.size})`, [step]);
    const before = syllabusState(course);
    await sendStep(step);
    return result(target, `syllabus ${file.name} uploaded`, before, syllabusState(await readTaughtPage(nid)), true, [`Run \`${BIN} resources syllabus ${classArg(nid)} --out <folder>\` to download it as students do`]);
  },
};

const syllabusDelete: Command = {
  spec: {
    path: "instr-resources syllabus-delete",
    summary: "Delete the class syllabus (Syllabus, \"Delete Syllabus\")",
    flags: [CLASS_FLAG, DRY_RUN_FLAG],
    notes: [PAGE_NOTE, "Three requests: the page, `/class_profile/delete_syllabus` (multipart: the class), the page again for the result", DRY_NOTE],
    examples: [`${BIN} instr-resources syllabus-delete --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const course = await readTaughtPage(nid);
    const target = `the syllabus of class ${nid}`;
    const step: Step = { operation: "instr-resources-syllabus-delete", input: { body: { nid } } };
    if (isDry(parsed)) return dryRun(target, `delete ${str(course.network.syllabus) || "the syllabus (there is none)"}`, [step]);
    if (!str(course.network.syllabus)) return noop("the class has no syllabus", target);
    const before = syllabusState(course);
    await sendStep(step);
    return result(target, "syllabus deleted", before, syllabusState(await readTaughtPage(nid)), true);
  },
};

const writes = { description, "general-info": generalInfo, "office-hours": officeHours, "announcement-remove": announcementRemove, "page-settings": pageSettings, "section-add": sectionAdd, "section-edit": sectionEdit, "section-move": sectionMove, "section-delete": sectionDelete, sort, move, "link-add": linkAdd, "file-add": fileAdd, rename, update, date, visibility, "post-note": postNote, delete: remove, "syllabus-upload": syllabusUpload, "syllabus-delete": syllabusDelete };
for (const command of Object.values(writes)) command.spec.kind = "write";
page.spec.kind = "read";

const group: Group = {
  name: "instr-resources",
  summary: "The course page as its instructor edits it: course information, office hours, the syllabus, resource sections, links and files, and the Course Page settings",
  kind: "write",
  subcommands: { page, ...writes },
  fallback: "page",
};

export default group;
