import { join, resolve } from "node:path";
import {
  asOf,
  count,
  dict,
  dicts,
  downloadAll,
  fail,
  flagBool,
  flagString,
  formatBytes,
  head,
  listView,
  moves,
  str,
  truncate,
  view,
  type Command,
  type Dict,
  type Group,
  type Output,
  type Parsed,
} from "axi-site-kit";
import { courseTabs, marked, opensPost } from "../../around.ts";
import { inClass } from "../../class-page.ts";
import { openResource, openSyllabus } from "../../open-file.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, when } from "../../piazza.ts";
import { courseItems, syllabusItem, type CourseFile } from "../../course-files.ts";
import { api } from "./api.ts";
import { announcementDate, announcementsOf, emptySection, findSection, header, kindOf, readCoursePage, resourceAddress, nearTitles, sameText, sectionsOf, type CoursePage, type Section, sectionNames, sectionRef } from "../../course-page.ts";

/**
 * The course page of a class as the account sees it ("Resources" in the class's top bar): the
 * Resources tab with its sections, files and links; the Course Information tab (description,
 * general information, announcements); the Staff tab (office hours); the syllabus; and the files
 * themselves. Each command reads the page once (src/course-page.ts). The Groups tab is
 * `pz-axi class-extra groups`; the instructor's edits are `pz-axi instr-resources`.
 */

const SECTION_FLAG = { name: "section", type: "string" as const, value: "<title>", desc: "Only this section of the Resources tab (its title, as the page shows it)" };
const OUT_FLAG = { name: "out", type: "string" as const, value: "<folder>", desc: "Folder to save into (default: the current folder)" };
const FULL_FLAG = { name: "full", type: "boolean" as const, desc: "Print the announcements' texts whole instead of cutting them" };
const PAGE_NOTES = [
  "The course page is https://piazza.com/<school>/<term>/<course>/<tab>; its address comes from the account settings page and is kept a day (--fresh reads it again)",
  "Opening the course page makes the class the account's last class (the one https://piazza.com/class opens), as opening it in a browser does",
];

/** Announcements the page shows before "Show all". */
const RECENT = 8;
/** Characters of an announcement's text shown without --full (the page folds a long one after a few lines: "Show More"). */
const TEXT_MAX = 400;

const classArg = (nid: string): string => `--class ${nid}`;

/** The resources of these sections with this id, else those with this title; and the titles like it when there is none. */
function resourcesNamed(sections: Section[], wanted: string): { found: CourseFile[]; near: string[] } {
  const entries = sections.flatMap((section) => section.resources.map((resource) => ({ section, resource })));
  const byId = entries.filter((entry) => str(entry.resource.id) === wanted.trim());
  const found = byId.length ? byId : entries.filter((entry) => sameText(htmlText(entry.resource.subject), wanted));
  return { found, near: found.length ? [] : nearTitles(entries.map((entry) => htmlText(entry.resource.subject)), wanted) };
}

function chosenSections(page: CoursePage, parsed: Parsed, all: Section[] = sectionsOf(page)): Section[] {
  const wanted = flagString(parsed, "section");
  if (wanted === undefined) return all;
  const found = findSection(all, wanted, page.nid);
  if (!found) {
    const titles = sectionNames(all);
    fail("NOT_FOUND", `the Resources tab of class ${page.nid} has no section '${wanted}'`, [all.length ? `Its sections: ${titles}` : `The Resources tab of class ${page.nid} has no sections`, `Run \`${BIN} resources list ${classArg(page.nid)}\` to see them`]);
  }
  return [found];
}

const visibilityLabel = (resource: Dict): string => {
  const value = str(dict(resource.config).visibility);
  return value === "all" ? "All" : value === "instructors" ? "Instructors" : value;
};

/** A section's name in the output: its title, with its key when another section has the same title. */
const nameOf = (sections: Section[], section: Section): string => {
  const ref = sectionRef(sections, section);
  return ref === section.title ? section.title : `${section.title} (${ref})`;
};

/** What the rows of the listed sections need a column for. */
interface Columns {
  date: boolean;
  modified: boolean;
  link: boolean;
}

/** One resource as the page shows it, under its section, with when it was added; a link with its address. */
function resourceRow(page: CoursePage, name: string, section: Section, resource: Dict, columns: Columns): Output {
  return {
    id: str(resource.id),
    section: name,
    title: htmlText(resource.subject),
    kind: kindOf(resource),
    ...(columns.date ? { date: section.hasDate ? str(dict(resource.config).date) || "none" : "-" } : {}),
    added: when(resource.created),
    ...(columns.modified ? { modified: section.sortedBy === "date_modified" ? when(resource.updated) : "-" } : {}),
    ...(page.instructor ? { visibility: visibilityLabel(resource) } : {}),
    ...(columns.link ? { link: kindOf(resource) === "link" ? resourceAddress(page, resource) : "-" } : {}),
  };
}

/** The sections of the page, for the ones whose rows follow. */
function sectionRow(page: CoursePage, sections: Section[], section: Section, shown: number, dates: boolean): Output {
  const total = section.resources.length;
  return {
    section: nameOf(sections, section),
    resources: total ? count(shown, total, "resource") : `0 resources: the page says "${emptySection(page, section)}"`,
    order: section.order,
    ...(dates ? { date_column: section.hasDate ? section.dateTitle : "-" } : {}),
  };
}

/** The sections and the course page's tabs beside this list. */
const besideResources = (parsed: Parsed, all: Section[], chosen?: Section): string => {
  const c = inClass(parsed);
  const names = all.map((one) => sectionRef(all, one));
  const sections = all.length ? `${chosen ? `all sections: \`${BIN} resources list${c}\`; ` : ""}sections ${marked(names, chosen && sectionRef(all, chosen))}: \`${BIN} resources list --section "<section>"${c}\`; ` : "";
  return `${sections}course page: ${courseTabs(parsed, "Resources")}`;
};

function syllabusLine(page: CoursePage, c: string): string {
  const name = str(page.network.syllabus);
  return name ? `${name} (\`${BIN} resources view syllabus${c}\` opens it)` : "none (the page shows no Syllabus)";
}

function roleLines(page: CoursePage): Output {
  return page.instructor ? { your_role: `${page.role}: the page shows you its edit controls (${BIN} instr-resources)` } : {};
}

const list: Command = {
  spec: {
    path: "resources list",
    screen: "list",
    summary: "The course page's Resources tab: its sections in the page's order, each with its files and links in the section's own order, as many as the page shows before \"See all\"",
    flags: [CLASS_FLAG, SECTION_FLAG, { name: "all", type: "boolean", desc: "Every resource of each section (the page's \"See all <n> resources\"), not only as many as the section's page size" }],
    notes: [...PAGE_NOTES, "`pz-axi resources view <id>` opens a row: a file is saved and its path printed, a link has its address", "One request (two the first time in a day)"],
    examples: [`${BIN} resources list --class <id>`, `${BIN} resources list --class <id> --section "Lecture Notes" --all`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const page = await readCoursePage(nid);
    const all = sectionsOf(page);
    const sections = chosenSections(page, parsed, all);
    const everything = flagBool(parsed, "all");
    const c = inClass(parsed);
    const chosen = flagString(parsed, "section") === undefined ? undefined : sections[0];
    const what = view(`Resources tab of the course page of class ${nid}${chosen ? `, section ${nameOf(all, chosen)}` : ""}`, "sections in the page's order, each in its own order");
    const beside = { page: `${page.url}resources`, tabs: besideResources(parsed, all, chosen) };
    const facts: Output = { class: header(page), ...roleLines(page), syllabus: syllabusLine(page, c) };
    if (!sections.length) {
      return {
        ...head(what, beside),
        ...facts,
        sections: `0 resource sections: the Resources tab of class ${nid} is empty`,
        ...(page.instructor ? { help: [`Run \`${BIN} instr-resources section-add --class ${nid} --title "<title>"\` to add one`] } : {}),
      };
    }
    const parts = sections.map((section) => ({ section, rows: everything ? section.resources : section.resources.slice(0, section.pageSize) }));
    const filled = parts.filter((one) => one.rows.length);
    const columns: Columns = {
      date: filled.some((one) => one.section.hasDate),
      modified: filled.some((one) => one.section.sortedBy === "date_modified"),
      link: filled.some((one) => one.rows.some((resource) => kindOf(resource) === "link")),
    };
    const rows = parts.flatMap(({ section, rows: shown }) => shown.map((resource) => resourceRow(page, nameOf(all, section), section, resource, columns)));
    const total = sections.reduce((sum, section) => sum + section.resources.length, 0);
    const cut = parts.filter((one) => one.rows.length < one.section.resources.length);
    const files = rows.some((row) => row.kind === "file");
    const more = `${BIN} resources list${chosen ? ` --section ${JSON.stringify(sectionRef(all, chosen))}` : ""}${c} --all`;
    const out = listView({
      name: "resources",
      noun: "resource",
      view: what,
      ...beside,
      open: `${BIN} resources view <id>${c}`,
      rows,
      total,
      offset: 0,
      extra: { ...facts, sections: parts.map((one) => sectionRow(page, all, one.section, one.rows.length, sections.some((section) => section.hasDate))) },
      emptyScope: chosen ? `in section ${nameOf(all, chosen)}` : `on the Resources tab of class ${nid}`,
      help: [
        ...(cut.length ? [`Run \`${more}\` for every resource (the page's "See all": ${cut.map((one) => `${one.section.resources.length} in ${one.section.title}`).join(", ")})`] : []),
        ...(files ? [`Run \`${BIN} resources download${chosen ? ` --section ${JSON.stringify(sectionRef(all, chosen))}` : ""} --out <folder>${c}\` to save ${chosen ? "the section's files" : "all files, a folder per section"}`] : []),
      ],
    });
    // The page cuts each section at its own size, so the rows left out are not the last ones.
    if (cut.length) out.showing = `each section as far as the page shows it: ${total - rows.length} more in ${cut.map((one) => one.section.title).join(", ")}`;
    return out;
  },
};

const show: Command = {
  spec: {
    path: "resources view",
    screen: "item",
    summary: "Open one resource of the Resources tab, as a click on it does: a file is saved into the tool's own folder and its path printed, to be read from there; a link gives its address; with its section, dates and what can be done with it",
    positionals: [{ name: "resource", desc: "The resource: its id or its title, as `resources list` prints them; `syllabus` for the class's syllabus", required: true }],
    flags: [CLASS_FLAG, SECTION_FLAG],
    notes: [...PAGE_NOTES, "Requests: the course page and the file (one HEAD more when its title has no extension); a file opened before and not replaced since is not fetched again", "`pz-axi resources download` saves files into a folder of yours"],
    examples: [`${BIN} resources view <id> --class <id>`, `${BIN} resources view "Homework 2" --class <id>`, `${BIN} resources view syllabus --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = String(parsed.positionals[0] ?? "");
    const page = await readCoursePage(nid);
    const { found, near } = resourcesNamed(chosenSections(page, parsed), wanted);
    const [one] = found;
    if (!one && sameText(wanted, "syllabus")) return openSyllabus(parsed, page);
    if (!one) fail("NOT_FOUND", `the Resources tab of class ${nid} has no resource '${wanted}'`, [...near, `Run \`${BIN} resources list --all ${classArg(nid)}\` for the resources with their titles and ids`]);
    if (found.length > 1) fail("VALIDATION_ERROR", `${found.length} resources of class ${nid} are called '${wanted}': open one by its id`, found.map((entry) => `${str(entry.resource.id)}: in ${entry.section.title}, added ${when(entry.resource.created)}`));
    return openResource(parsed, page, one.section, one.resource);
  },
};

const info: Command = {
  spec: {
    path: "resources info",
    screen: "list",
    summary: "The course page's Course Information tab: Description, General Information and Announcements (the 8 newest, as the page; --all for every one)",
    flags: [CLASS_FLAG, { name: "all", type: "boolean", desc: "Every announcement (the page's \"Show all\"), not only the 8 newest" }, FULL_FLAG],
    notes: [
      ...PAGE_NOTES,
      "Announcements are posts of the class: `pz-axi post-read view <number>` opens one (View on Piazza); their dates are the poster's clock, as the page prints them, and `posted` is the same moment in UTC",
      "The page orders announcements by month, day and time of day (its own code ignores the year)",
    ],
    examples: [`${BIN} resources info --class <id>`, `${BIN} resources info --class <id> --all --full`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const page = await readCoursePage(nid);
    const network = page.network;
    const prof = page.instructor;
    const description = htmlText(network.course_description);
    const general = dicts(network.general_information).map((entry) => ({ label: htmlText(entry.label), text: htmlText(entry.text) }));
    const all = announcementsOf(page);
    const everything = flagBool(parsed, "all");
    const rows = everything || all.length <= RECENT ? all : all.slice(0, RECENT);
    const full = flagBool(parsed, "full");
    let longest = 0;
    const announcements = rows.map((item) => {
      const text = htmlText(item.content);
      const cut = full ? { text, truncated: false, total: text.length } : truncate(text, TEXT_MAX);
      if (cut.truncated) longest = Math.max(longest, cut.total);
      return { id: `@${str(item.nr)}`, title: htmlText(item.subject), date: announcementDate(str(item.client_time)), posted: when(item.created), text: cut.text };
    });
    const help: string[] = [];
    if (rows.length < all.length) help.push(`Run \`${BIN} resources info ${classArg(nid)} --all\` for all ${all.length} announcements (the page's "Show all")`);
    if (longest) help.push(`Run \`${BIN} resources info ${classArg(nid)}${everything ? " --all" : ""} --full\` for the complete texts (the longest has ${longest} chars)`);
    const out = listView({
      name: "announcements",
      noun: "announcement",
      view: view(`Course Information tab of the course page of class ${nid}`),
      page: `${page.url}info`,
      tabs: courseTabs(parsed, "Course Information"),
      open: opensPost(parsed),
      rows: announcements,
      total: all.length,
      offset: 0,
      extra: {
        class: header(page),
        ...roleLines(page),
        syllabus: syllabusLine(page, inClass(parsed)),
        description: description || `none: the page says "${prof ? "No description, yet." : "No description, yet. Stay tuned!"}"`,
        general_information: general.length ? general : `none: the page says "${prof ? "No information, yet." : "No information, yet. Stay tuned!"}"`,
        ...(all.length ? { announcements_view: view("announcements", "newest first, as the page orders them") } : {}),
      },
      help,
    });
    if (!all.length) out.announcements = `0 announcements: the page says "${prof ? "No announcements, yet." : "No announcements, yet. Stay tuned!"}"`;
    return out;
  },
};

const staff: Command = {
  spec: {
    path: "resources staff",
    screen: "item",
    summary: "The course page's Staff tab: Staff Office Hours, each instructor with when and where (\"--\" when not given)",
    flags: [CLASS_FLAG],
    notes: PAGE_NOTES,
    examples: [`${BIN} resources staff --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const page = await readCoursePage(nid);
    const hours = dict(page.network.office_hours);
    const people = dicts(page.network.profs).filter((one) => str(one.name) !== "");
    // The page shows each one's picture: a column only when someone has one of their own (the rest show the default).
    const photos = people.some((one) => str(one.photo_url) !== "");
    const rows = people.map((one) => {
      const entry = dict(hours[str(one.id)]);
      return {
        name: str(one.name),
        role: str(one.role),
        when: htmlText(entry.time) || "--",
        where: htmlText(entry.location) || "--",
        ...(photos ? { photo: str(one.photo_url) || "none (the default picture)" } : {}),
      };
    });
    return {
      ...head(view(`Staff tab of the course page of class ${nid}: Staff Office Hours`, "in the page's order"), { page: `${page.url}staff`, tabs: courseTabs(parsed, "Staff") }),
      class: header(page),
      ...roleLines(page),
      ...(rows.length ? { count: count(rows.length, rows.length, "staff member"), staff: rows } : { staff: `0 staff members: the Staff tab of class ${nid} lists nobody` }),
      ...(page.instructor ? moves([{ action: "Edit your own office hours", command: `${BIN} instr-resources office-hours --when "<when>" --where "<where>"${inClass(parsed)}` }]) : moves([], ["edit the office hours: the page offers it to instructors only"])),
    };
  },
};

const download: Command = {
  spec: {
    path: "resources download",
    screen: { none: "files saved into a folder: `resources list` is the screen they come from" },
    summary: "Download the files of the Resources tab into a folder, one folder per section, each file under the title the page shows",
    positionals: [{ name: "resource", desc: "Only these resources: their ids or titles, as `resources list` prints them", variadic: true }],
    flags: [CLASS_FLAG, SECTION_FLAG, OUT_FLAG],
    notes: [
      ...PAGE_NOTES,
      "Each file is /class_profile/get_resource/<class>/<id> with the session (one request per file, a few at a time); a link is not a file: it is listed with its address",
      "A browser saves a file under the name the site stored it with; this saves it under the title the page shows, with the stored file's extension when the title has none (one HEAD request for each such file, the first time)",
      "A file that exists is kept; manifest.json in the folder records every file with its size and SHA-256",
    ],
    examples: [`${BIN} resources download --class <id> --out ./course`, `${BIN} resources download --class <id> --section "Lecture Notes" --out ./course`, `${BIN} resources download <resource id> --class <id> --out ./course`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const outDir = resolve(flagString(parsed, "out") ?? ".");
    const page = await readCoursePage(nid);
    const sections = chosenSections(page, parsed);
    let entries: CourseFile[] = sections.flatMap((section) => section.resources.map((resource) => ({ section, resource })));
    const wanted = parsed.positionals;
    if (wanted.length) {
      const matches = (entry: CourseFile, name: string) => str(entry.resource.id) === name || sameText(htmlText(entry.resource.subject), name);
      const missing = wanted.filter((name) => !entries.some((entry) => matches(entry, name)));
      if (missing.length) fail("NOT_FOUND", `the Resources tab of class ${nid} has no resource ${missing.map((name) => `'${name}'`).join(", ")}`, [...missing.flatMap((name) => nearTitles(entries.map((entry) => htmlText(entry.resource.subject)), name)), `Run \`${BIN} resources list ${classArg(nid)}\` for the resources with their titles and ids`]);
      entries = entries.filter((entry) => wanted.some((name) => matches(entry, name)));
    }
    const files = entries.filter((entry) => kindOf(entry.resource) === "file");
    const links = entries
      .filter((entry) => kindOf(entry.resource) === "link")
      .map((entry) => ({ title: htmlText(entry.resource.subject), section: entry.section.title, address: resourceAddress(page, entry.resource) }));
    const base: Output = { view: view(`files of the Resources tab of class ${nid}`, "a folder per section, in the page's order"), as_of: asOf(new Date()), class: header(page) };
    const linkPart: Output = links.length ? { links_not_files: links } : {};
    if (!files.length) {
      const scope = wanted.length ? "of the resources named" : sections.length === 1 ? `in the ${sections[0]?.title} section` : "on the Resources tab";
      return { ...base, files: `none: no file ${scope} of class ${nid}${links.length ? " (only links, listed below)" : ""}`, ...linkPart };
    }
    const items = await courseItems(nid, files, outDir);
    const { rows, manifest } = await downloadAll(api.client(), items, outDir);
    const failed = rows.filter((row) => row.status === "failed");
    if (failed.length) process.exitCode = 1;
    const saved = rows.length - failed.length;
    return {
      ...base,
      result: failed.length ? `${saved} of ${rows.length} saved, ${failed.length} failed` : rows.every((row) => row.status === "exists") ? `all ${rows.length} already downloaded (no-op)` : `${saved} saved`,
      folder: outDir,
      files: rows.map((row) => {
        const entry = files.find((one) => str(one.resource.id) === row.id);
        return { file: row.path, section: entry?.section.title ?? "", status: row.status, size: row.status === "failed" ? (row.detail ?? "") : formatBytes(row.bytes) };
      }),
      ...linkPart,
      manifest: join(outDir, "manifest.json") === manifest ? "manifest.json" : manifest,
      ...(failed.length ? { help: ["Run the same command again: files that are complete are kept, a file that was cut off continues where it stopped"] } : {}),
    };
  },
};

const syllabus: Command = {
  spec: {
    path: "resources syllabus",
    screen: { none: "a file saved into a folder: `resources view syllabus` is the screen that opens it" },
    summary: "Download the class's syllabus (the course page's Syllabus, Download)",
    flags: [CLASS_FLAG, OUT_FLAG],
    notes: [...PAGE_NOTES, "The site sends the syllabus to a signed address of its file store, which gets no cookies; a class without a syllabus sends nothing more"],
    examples: [`${BIN} resources syllabus --class <id> --out ./course`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const outDir = resolve(flagString(parsed, "out") ?? ".");
    const page = await readCoursePage(nid);
    const name = str(page.network.syllabus);
    const base: Output = { view: view(`syllabus of class ${nid}`), as_of: asOf(new Date()), class: header(page) };
    if (!name) return { ...base, syllabus: `none: class ${nid} has no syllabus (the course page shows no Syllabus)` };
    const items = [syllabusItem(nid, name)];
    const { rows, manifest } = await downloadAll(api.client(), items, outDir);
    const row = rows[0];
    const failedRow = row?.status === "failed";
    if (failedRow) process.exitCode = 1;
    return {
      ...base,
      syllabus: name,
      result: failedRow ? `not saved: ${row?.detail ?? "the download failed"}` : row?.status === "exists" ? "already downloaded (no-op)" : "saved",
      folder: outDir,
      file: row?.path ?? "",
      ...(row && !failedRow ? { size: formatBytes(row.bytes) } : {}),
      ...(row?.host ? { from: row.host } : {}),
      manifest: join(outDir, "manifest.json") === manifest ? "manifest.json" : manifest,
      ...(failedRow ? { help: ["Run the same command again: a file that was cut off continues where it stopped"] } : {}),
    };
  },
};

const group: Group = {
  name: "resources",
  summary: "The course page of a class (Resources in the top bar): the Resources tab's sections with their files and links, Course Information (description, general information, announcements), Staff office hours, the syllabus, and downloading the files",
  subcommands: { list, view: show, info, staff, download, syllabus },
  fallback: "list",
};

export default group;
