import { dict, dicts, expectRequires, fail, isAxiError, num, str, type Dict, usage, plural } from "axi-site-kit";
import { factsOf, learn, type CourseAddress } from "./known.ts";
import { BIN, htmlText } from "./piazza.ts";
import { site } from "./site.ts";
import { api } from "./api.ts";

/**
 * The course page of a class as its own code (the class_profile bundle) turns its inline data
 * into what it shows and what it sends back: the header, the sections of the Resources tab with
 * their resources in the section's order and page size, the sections as the page holds them for a
 * save (`heldSections`: every save sends the whole list), the Course Information tab with the
 * announcements in the page's order, and the Staff tab. Every command of the resources and instr-resources groups reads the page
 * once through `readCoursePage`.
 */

export type Address = CourseAddress;

export interface Section {
  /** The section's key in RESOURCES[].config.section. */
  name: string;
  title: string;
  hasDate: boolean;
  dateTitle: string;
  /** How many resources the page shows before "See all <n> resources". */
  pageSize: number;
  /** The page's order, in its own words. */
  order: string;
  /** Set when the order is by a time the rows should show. */
  sortedBy: "date_added" | "date_modified" | "alphabetical" | "specific_date" | "manual";
  /** Every resource of the section, in the page's order. */
  resources: Dict[];
}

export interface CoursePage {
  nid: string;
  /** The course page's address, ending in a slash: add `resources`, `info`, `staff` or `groups`. */
  url: string;
  network: Dict;
  user: Dict;
  resources: Dict[];
  announcements: Dict[];
  /** The account teaches the class (`USER.can_admin[nid]` above 0): the page shows its edit controls. */
  instructor: boolean;
  role: "student" | "TA" | "professor";
}

/** The class entry's fields the commands read (checked on the chosen class only: other classes of the account may lack some). */
const CLASS_FIELDS = [
  "my_name:string",
  "school:string",
  "term:string",
  "syllabus:string",
  "profs:array",
  "office_hours",
  "config.resource_sections:array",
  "course_description:string|null",
  "general_information:array|null",
  "folders:array",
];

// ---------------------------------------------------------------------------------------------
// The address of a class's course page

/**
 * Every page of the account says where the course pages of its classes are (src/known.ts keeps it), so
 * a class id becomes its address without another page. An address that no longer leads to its class (a
 * course number or term renamed: Piazza answers HTTP 500, or the page is another class's) is looked up
 * again at once: a kept address is proven by the page it opens, also with `--fresh`.
 */
function keptAddress(nid: string): Address | undefined {
  const address = factsOf(nid)?.address;
  return address?.school && address.term && address.course ? address : undefined;
}

/** The course page address of the class, from the account settings page. */
async function lookUpAddress(nid: string): Promise<Address> {
  const user = dict(dict(await api.call("account-page")).user);
  expectRequires(site, "account-page: the course page address of each class", user, ["networks[].school_ext:string", "networks[].term_key:string", "networks[].short_number:string"]);
  learn(user);
  const one = dicts(user.networks).find((network) => str(network.id) === nid);
  if (!one) fail("NOT_FOUND", `class ${nid} is not one of this account's classes, so this account has no course page of it`, [`Run \`${BIN} account classes --inactive\` for the account's classes and their ids`]);
  return { school: str(one.school_ext), term: str(one.term_key), course: str(one.short_number) };
}

export const pageUrl = (address: Address): string => `https://piazza.com/${address.school}/${address.term}/${address.course}/`;

/** The page at this address, or why it is not the page of class `nid`. */
async function pageAt(nid: string, address: Address): Promise<{ answer?: Dict; why?: string }> {
  let answer: Dict;
  try {
    answer = dict(await api.call("course-page", { path: { ...address } }));
  } catch (error) {
    // Piazza answers an address it does not know with HTTP 500 ("Piazza Site Error", seen live).
    if (isAxiError(error) && error.code === site.errorCode && /HTTP 500/.test(error.message)) return { why: "Piazza answered HTTP 500" };
    throw error;
  }
  // The page makes its class the account's last class: USER.last_network names the class it shows (seen live).
  const shown = str(dict(answer.user).last_network);
  return shown === nid ? { answer } : { why: `the page showed class ${shown || "(none)"}` };
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * The course page of a class: one request (two when the address is not kept: the account settings
 * page gives it). An address that fails at once after a fresh lookup is tried once more a moment
 * later: right after a syllabus upload the page failed once (live, 2026-12-21) and opened again.
 */
export async function readCoursePage(nid: string): Promise<CoursePage> {
  const kept = keptAddress(nid);
  let address = kept;
  let read = kept ? await pageAt(nid, kept) : {};
  if (!read.answer) {
    address = await lookUpAddress(nid);
    read = await pageAt(nid, address);
    if (!read.answer) {
      await pause(1500);
      read = await pageAt(nid, address);
    }
  }
  const url = pageUrl(address ?? { school: "", term: "", course: "" });
  const answer = read.answer;
  if (!answer) {
    fail(site.errorCode, `the course page of class ${nid} (${url}resources) did not open: ${read.why ?? "no answer"}`, [
      "Piazza answers HTTP 500 for an address it does not know; the address is the one the account settings page gives for this class",
      "Run the command again later; if it keeps failing, run `pz-axi doctor`",
    ]);
  }
  const user = dict(answer.user);
  learn(user);
  const network = dicts(user.networks).find((one) => str(one.id) === nid);
  if (!network) fail(site.changedCode, `the course page at ${url}resources does not carry class ${nid} in its window.USER`, ["Run `pz-axi doctor` to see what changed"]);
  expectRequires(site, "course-page", network, CLASS_FIELDS);
  const level = num(dict(user.can_admin)[nid]);
  return {
    nid,
    url,
    network,
    user,
    resources: dicts(answer.resources),
    announcements: dicts(answer.announcements),
    instructor: level > 0,
    role: level === 0 ? "student" : level <= 5 ? "TA" : "professor",
  };
}

/** The page of a class the account teaches: the edit controls are shown only to its instructors. */
export async function readTaughtPage(nid: string): Promise<CoursePage> {
  const page = await readCoursePage(nid);
  if (!page.instructor) fail("FORBIDDEN", `the account is a student of class ${nid}: the course page shows its edit controls only to the class's instructors`, [`Run \`${BIN} resources list --class ${nid}\` for the course page as a student sees it`]);
  return page;
}

/** The header of the page: the class's name, and its school and term under it. */
export const header = (page: CoursePage): string => `${str(page.network.my_name)}; ${str(page.network.school)} - ${str(page.network.term)}`;

// ---------------------------------------------------------------------------------------------
// Resources tab

/** The default page size of a section without one: the first section's that has one, else 50 (as the page). */
function defaultPageSize(raw: Dict[]): number {
  for (const one of raw) if (num(one.page_size) > 0) return num(one.page_size);
  return 50;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A resource's date as the page parses it ("MMM D, YYYY", e.g. "Dec 21, 2026"); NaN when it is not one. */
function resourceDate(text: string): number {
  const match = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(text.trim());
  const month = match ? MONTHS.indexOf((match[1] ?? "").toLowerCase()) : -1;
  return match && month >= 0 ? Date.UTC(Number(match[3]), month, Number(match[2])) : Number.NaN;
}

const time = (value: unknown): number => Date.parse(str(value));

/**
 * The sections of the Resources tab in the page's order, each with its resources ordered as the
 * page orders them. The comparators are the page's own, sorted by the same engine, so that even
 * equal keys come out as in a browser:
 *
 * - the saved ordering keeps the ids of resources of that section, once; a resource of the section
 *   that it lacks goes to its front (the later in RESOURCES, the earlier);
 * - "Sort on" (order_settings.sort_auto): Date added, Date modified, File name (0-9,aA-zZ) or the
 *   section's date field; newest to oldest unless sort_reverse; a date field sorts the undated last
 *   (first from oldest), and in a section without a date field it falls back to Date added.
 */
export function sectionsOf(page: CoursePage): Section[] {
  const raw = dicts(dict(page.network.config).resource_sections);
  const fallbackSize = defaultPageSize(raw);
  return raw.map((section) => {
    const name = str(section.name);
    const inSection = (resource: Dict): boolean => str(dict(resource.config).section) === name;
    const saved = Array.isArray(section.ordering) ? section.ordering.map(String) : [];
    const ordering = saved.filter((id, index, all) => all.indexOf(id) === index && page.resources.some((resource) => str(resource.id) === id && inSection(resource)));
    for (const resource of page.resources) if (inSection(resource) && !ordering.includes(str(resource.id))) ordering.unshift(str(resource.id));
    const hasDate = section.has_date === true;
    const settings = dict(section.order_settings);
    const auto = settings.sort_auto === true;
    let criteria = str(settings.sort_criteria, "date_added");
    if (criteria === "specific_date" && !hasDate) criteria = "date_added";
    const reverse = settings.sort_reverse === true;
    const r = reverse ? -1 : 1;
    const list = page.resources.filter(inSection);
    let sortedBy: Section["sortedBy"] = "manual";
    let order = "the instructor's order";
    const direction = reverse ? "oldest to newest" : "newest to oldest";
    if (auto) {
      switch (criteria) {
        case "date_added":
          list.sort((a, b) => (time(a.created) - time(b.created) < 0 ? r : -r));
          sortedBy = "date_added";
          order = `date added, ${direction}`;
          break;
        case "date_modified":
          list.sort((a, b) => (time(a.updated) - time(b.updated) < 0 ? r : -r));
          sortedBy = "date_modified";
          order = `date modified, ${direction}`;
          break;
        case "alphabetical":
          list.sort((a, b) => {
            const x = str(a.subject).toLowerCase();
            const y = str(b.subject).toLowerCase();
            return x < y ? -1 : x > y ? 1 : 0;
          });
          sortedBy = "alphabetical";
          order = "file name, 0-9,aA-zZ";
          break;
        case "specific_date":
          list.sort((a, b) => {
            const x = str(dict(a.config).date);
            const y = str(dict(b.config).date);
            if (x === y) return 0;
            if (x.length === 0) return r;
            if (y.length === 0) return -r;
            return resourceDate(x) - resourceDate(y) < 0 ? r : -r;
          });
          sortedBy = "specific_date";
          order = `the '${str(section.date_title)}' field, ${direction}`;
          break;
        default:
          // A criterion the page does not know leaves RESOURCES' order, as the page's switch does.
          order = `'${criteria}' (not a criterion the page knows: in the order the page receives them)`;
      }
    } else {
      list.sort((a, b) => (ordering.indexOf(str(a.id)) - ordering.indexOf(str(b.id)) > 0 ? 1 : -1));
    }
    return {
      name,
      title: str(section.title),
      hasDate,
      dateTitle: str(section.date_title),
      pageSize: num(section.page_size) > 0 ? num(section.page_size) : fallbackSize,
      order,
      sortedBy,
      resources: list,
    };
  });
}

/**
 * The sections as the page holds them for a save: each one as RESOURCES and the class came, with
 * its ordering made what the page makes it when it loads (the ids of resources of that section,
 * once; a resource of the section that it lacks goes to its front, the later in RESOURCES, the
 * earlier). Every section write sends this list, changed only where the command changes it.
 */
export function heldSections(page: CoursePage): Dict[] {
  return dicts(dict(page.network.config).resource_sections).map((section) => {
    const name = str(section.name);
    const inSection = (resource: Dict): boolean => str(dict(resource.config).section) === name;
    const saved = Array.isArray(section.ordering) ? section.ordering.map(String) : [];
    const ordering = saved.filter((id, index, all) => all.indexOf(id) === index && page.resources.some((resource) => str(resource.id) === id && inSection(resource)));
    for (const resource of page.resources) if (inSection(resource) && !ordering.includes(str(resource.id))) ordering.unshift(str(resource.id));
    return { ...structuredClone(section), ordering };
  });
}

/** What the page links a resource to: the link's address, or the file's download address. */
export function resourceAddress(page: CoursePage, resource: Dict): string {
  const config = dict(resource.config);
  return str(config.resource_type) === "link" ? htmlText(resource.content) : `https://piazza.com/class_profile/get_resource/${page.nid}/${str(resource.id)}`;
}

/** The kind of a resource as the page treats it: a link opens its address, everything else is a file. */
export const kindOf = (resource: Dict): "link" | "file" => (str(dict(resource.config).resource_type) === "link" ? "link" : "file");

/** The page's empty text of a section: to the instructor without "Stay tuned!". */
export const emptySection = (page: CoursePage, section: Section): string =>
  page.instructor ? `Nothing has been added to the ${section.title} section, yet.` : `Nothing has been added to the ${section.title} section, yet. Stay tuned!`;

/**
 * Text as a user types it and as the page stores it, made comparable: Piazza keeps some titles
 * decomposed ("I" and a combining dot for "İ", seen live), which a keyboard does not type.
 */
export const sameText = (a: string, b: string): boolean => a.normalize("NFC").trim().toLowerCase() === b.normalize("NFC").trim().toLowerCase();

/**
 * A section by its title or its key, as a user may name it (`key:<key>` never means a title);
 * undefined when none matches. The page takes two sections of one title: then the key has to say which.
 */
export function findSection(sections: Section[], wanted: string, nid: string): Section | undefined {
  const key = /^\s*key:(.*)$/i.exec(wanted)?.[1];
  const byTitle = key === undefined ? sections.filter((one) => sameText(one.title, wanted)) : [];
  if (byTitle.length > 1) {
    usage(`class ${nid} has ${byTitle.length} sections called '${byTitle[0]?.title}': name one by its key`, byTitle.map((one) => `key:${one.name} is number ${sections.indexOf(one) + 1} on the Resources tab, with ${plural(one.resources.length, "resource")}`));
  }
  return byTitle[0] ?? sections.find((one) => sameText(one.name, key ?? wanted));
}

/** How a command names this section: its title, or its key when another section has the same title. */
export const sectionRef = (sections: Section[], section: Section): string => (sections.some((one) => one !== section && sameText(one.title, section.title)) ? `key:${section.name}` : section.title);

/** The sections by title, for an error that lists them. */
/** Help for a resource nobody has by that name: the titles that hold it or one of its words. */
export function nearTitles(titles: readonly string[], wanted: string): string[] {
  const flat = (text: string): string => text.normalize("NFC").toLowerCase();
  const parts = flat(wanted).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2);
  const whole = titles.filter((title) => flat(title).includes(flat(wanted).trim()));
  const near = [...new Set(whole.length ? whole : titles.filter((title) => parts.some((word) => flat(title).includes(word))))];
  if (!near.length) return [];
  return [`Titles like it: ${near.slice(0, 8).map((title) => `'${title}'`).join(", ")}${near.length > 8 ? `, and ${near.length - 8} more` : ""}`];
}

export const sectionNames = (sections: Section[]): string => sections.map((one) => `'${sectionRef(sections, one)}'${sectionRef(sections, one) === one.title ? "" : ` (${one.title})`}`).join(", ");

// ---------------------------------------------------------------------------------------------
// Course Information tab

/**
 * The time the page sorts announcements by: `moment(client_time, "M/DD/YY hh:mm:ss a")` of a
 * client_time such as "8/25/2026, 5:21:32 PM". Its two-digit year reads the "20" of "2026" and the
 * rest of the year is skipped, so every announcement is dated in 2020: the page orders them by
 * month, day and time of day (read from the page's code; every live announcement seen was of one
 * year). The page reads the time in the browser's zone; this reads it as UTC, which differs only
 * inside the hour a clock change repeats.
 */
function sortTime(clientTime: string): number {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2})\d*,?\s+(\d{1,2}):(\d{1,2}):(\d{1,2})\s*([AaPp])?/.exec(clientTime.trim());
  if (!match) return Number.NaN;
  let hour = Number(match[4]);
  const meridiem = (match[7] ?? "").toLowerCase();
  if (meridiem === "p" && hour < 12) hour += 12;
  if (meridiem === "a" && hour === 12) hour = 0;
  return Date.UTC(2000 + Number(match[3]), Number(match[1]) - 1, Number(match[2]), hour, Number(match[5]), Number(match[6]));
}

/** The announcements in the page's order (newest first, by the poster's clock). */
export function announcementsOf(page: CoursePage): Dict[] {
  const list = [...page.announcements];
  list.sort((a, b) => (sortTime(str(a.client_time)) > sortTime(str(b.client_time)) ? -1 : 1));
  return list;
}

/** The date line of an announcement as the page prints it: "08/25/26 - 5:21 PM" (the poster's clock). */
export function announcementDate(clientTime: string): string {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/.exec(clientTime.trim());
  if (!match) return clientTime;
  const pad = (n: string | undefined) => (n ?? "").padStart(2, "0");
  let hour = Number(match[4]);
  let meridiem = (match[6] ?? "").toUpperCase();
  if (!meridiem) {
    meridiem = hour >= 12 ? "PM" : "AM";
    hour = hour % 12 === 0 ? 12 : hour % 12;
  }
  return `${pad(match[1])}/${pad(match[2])}/${(match[3] ?? "").slice(2)} - ${hour}:${match[5]} ${meridiem}`;
}
