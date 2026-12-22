import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, SESSION, signedIn, siteKeeps, siteTitle, siteFiles } from "../../../test/e2e/harness.ts";

/**
 * The instr-resources group's part of the fake Piazza: an invented account that teaches two classes
 * (TEACH with everything on its course page, BARE with nothing) and studies a third (STUDENT). The
 * course page is built from the state each time, as the site builds it, and every write changes the
 * state the way the next page shows it (seen live, 2026-12-21, see docs/api-notes.md):
 *
 * - `network.update` merges what it gets (course_description, general_information, office_hours;
 *   visibility_settings into config.public_visibility_settings and each section's own `visibility`,
 *   null when the list lacks the section; with it, every section's page_size becomes the
 *   resource_page_size of the request, or 0 without one; a resource_page_size alone changes nothing)
 *   and answers the roster;
 * - `network.update_resource_sections` stores the list as sent (a `needs_id` entry gets an id and
 *   `visibility: true`) and answers the resources and the sections as saved;
 * - `content.create` makes a resource (type resource) or a post (a note: an announcement also goes
 *   to the course page's ANNOUNCEMENTS); `content.update`, `content.set_config`, `content.delete`
 *   change or remove a resource; `content.unannounce` takes a post off ANNOUNCEMENTS;
 * - the uploads: add_resource keeps `name` with "_" for spaces and without signs other than _ - . as the title and as `content`,
 *   update_resource renames the resource to the new file's name; the syllabus routes answer
 *   `{error: false, result}` as live;
 * - a student's course page carries only the resources visible to all (an assumption: this account
 *   cannot see a student's page of a class it teaches).
 *
 * Every value is invented. A test reads and changes the state with `world.stateOf<InstrResourcesState>("instr-resources")`.
 */

type Dict = Record<string, unknown>;

/** As the site named the files of 2026-12-22: spaces `_`, then letters, digits, `_`, `-` and `.` only. */
const fileTitle = (name: unknown): string => String(name).replace(/ /g, "_").replace(/[^\p{L}\p{N}_.-]/gu, "");

export const ME = "ktest0000000001";
export const TA = "kfakeiresta01";
export const TEACH = "kfakeires0001";
export const BARE = "kfakeires0002";
export const STUDENT = "kfakeires0003";

export interface InstrResourcesState {
  user: Dict;
  resources: Record<string, Dict[]>;
  announcements: Record<string, Dict[]>;
  /** Posts made by content.create (notes), newest last. */
  posts: Dict[];
  /** Uploaded files by resource id: the name and size the site got. */
  uploads: Record<string, { name: string; bytes: number }>;
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});
const dicts = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const templateSpot = (fixture: string, variable: string): unknown => readSpot(String(dict(fixtureOf(fixture).response).body), { variable });

const iso = (day: string, time = "10:00:00"): string => `2026-${day}T${time}Z`;

function resource(id: string, section: string, subject: string, created: string, config: Dict = {}, extra: Dict = {}): Dict {
  return { subject, created, id, config: { resource_type: "file", section, visibility: "all", date: "", ...config }, updated: created, content: subject.replace(/ /g, "_"), ...extra };
}

function teachResources(): Dict[] {
  return [
    resource("kfakeiresr001", "lecture notes", "Week 1.pdf", iso("11-02"), { date: "Nov 2, 2026" }),
    resource("kfakeiresr002", "lecture notes", "Week 2.pdf", iso("11-09")),
    resource("kfakeiresr003", "homework", "Homework 1.pdf", iso("11-03"), { date: "Nov 20, 2026" }),
    resource("kfakeiresr004", "kfakeiressec1", "Course site", iso("11-04"), { resource_type: "link" }, { content: "https://example.edu/course?a=1&amp;b=2" }),
    resource("kfakeiresr005", "lecture notes", "Answer key.pdf", iso("11-10"), { visibility: "instructors" }),
    resource("kfakeiresr006", "homework", "Homework 2.pdf", iso("11-12")),
  ];
}

function teachSections(): Dict[] {
  return [
    // Its saved ordering lacks r005 (added later): the page puts it first.
    { has_date: true, date_title: "Lecture Date", name: "lecture notes", title: "Lecture Notes", ordering: ["kfakeiresr002", "kfakeiresr001"], visibility: true, page_size: 50, disabled_pagination: false },
    { has_date: true, date_title: "Due Date", name: "homework", title: "Homework", ordering: ["kfakeiresr003", "kfakeiresr006"], visibility: true, order_settings: { sort_auto: true, sort_criteria: "date_added" }, page_size: 50, disabled_pagination: false },
    { has_date: false, date_title: "Date", name: "kfakeiressec1", title: "Links", ordering: ["kfakeiresr004"], visibility: true, page_size: 50, disabled_pagination: false },
  ];
}

function teachAnnouncements(): Dict[] {
  return [
    { nr: 5, client_time: "11/2/2026, 9:00:00 AM", subject: "Week 1.pdf has been added to class resources page under Lecture Notes", created: iso("11-02", "06:00:00"), id: "kfakeiresp005", content: "<p>The teaching staff has posted a new resource.</p>" },
    { nr: 7, client_time: "11/9/2026, 10:30:00 AM", subject: "Midterm room", created: iso("11-09", "07:30:00"), id: "kfakeiresp007", content: "<p>Room 101.</p>" },
  ];
}

function network(template: Dict, id: string, course: string, name: string, extra: Dict = {}, config: Dict = {}): Dict {
  return {
    ...structuredClone(template),
    id,
    course_number: course,
    name,
    my_name: `${course}: ${name}`,
    term: "Spring 2027",
    term_key: "spring2027",
    short_number: course.toLowerCase().replace(/[^a-z0-9]/g, ""),
    school: "Sample University",
    school_short: "SU",
    school_ext: "example.edu",
    school_id: "kfakeiresschool",
    status: "active",
    syllabus: "",
    course_description: "",
    general_information: [],
    office_hours: { [ME]: { time: "", location: "" } },
    folders: ["hw1", "hw2", "other"],
    profs: [
      { role: "professor", name: "Sample Instructor", endorser: {}, admin: true, photo: null, id: ME, photo_url: null, us: false, facebook_id: null },
      { role: "ta", name: "Sample Assistant", endorser: {}, admin: true, photo: null, id: TA, photo_url: null, us: false, facebook_id: null },
    ],
    config: { ...structuredClone(dict(template.config)), resource_sections: [], public_visibility_settings: { resource_sections: {}, announcements: false }, ...config },
    ...extra,
  };
}

function freshState(): Omit<InstrResourcesState, "reset"> {
  const template = dict(templateSpot("course-page", "USER"));
  const net = dict((template.networks as Dict[])[0]);
  const teach = network(net, TEACH, "DEN 410", "Sample Course", {
    syllabus: "sample-syllabus.pdf",
    course_description: "<p>Sample course &amp; its page.</p>",
    general_information: [{ label: "Lecture Location", text: "Room 101" }],
    office_hours: { [ME]: { time: "Mon 10:00", location: "Room 5" }, [TA]: { time: "", location: "" } },
  });
  dict(teach.config).resource_sections = teachSections();
  return {
    user: {
      ...template,
      id: ME,
      name: "Sample Instructor",
      networks: [teach, network(net, BARE, "DEN 420", "Sample Empty"), network(net, STUDENT, "BIO 110", "Sample Study")],
      can_admin: { [TEACH]: 15, [BARE]: 15 },
      last_network: BARE,
    },
    resources: { [TEACH]: teachResources(), [BARE]: [], [STUDENT]: [resource("kfakeiresr101", "lecture notes", "Notes.pdf", iso("10-01"))] },
    announcements: { [TEACH]: teachAnnouncements(), [BARE]: [], [STUDENT]: [] },
    posts: [],
    uploads: {},
  };
}

const html = (status: number, body: string): FakeResponse => ({ status, headers: { "content-type": "text/html; charset=utf-8" }, body });
const toSignIn: FakeResponse = { status: 302, headers: { location: "/" }, body: "" };
const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "kfakeiresaid01" } });
const rpcError = (message: string): FakeResponse => ({ body: { result: null, error: message, aid: "kfakeiresaid01" }, unchecked: true });
/** The ids this fake invented: in a run of every group another group's request can reach these handlers. */
const ours = (id: unknown): boolean => /^kfakeires/.test(String(id));
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);
const fields = (request: FakeRequest): Dict => dict(request.body);

function document(scripts: string[]): string {
  return ['<!DOCTYPE html><html><head><meta charset="utf-8">', `<meta name="csrf_token" content="${SESSION.csrf}" />`, '<title>Piazza</title></head><body><div id="react_root"></div>', ...scripts, "</body></html>"].join("\n");
}

export default function install(fake: Fake): InstrResourcesState {
  const state = { ...freshState(), reset: () => Object.assign(state, freshState()) } as InstrResourcesState;
  const networks = (): Dict[] => state.user.networks as Dict[];
  const networkOf = (nid: unknown): Dict | undefined => networks().find((one) => one.id === nid);
  const teaches = (nid: unknown): boolean => Number(dict(state.user.can_admin)[String(nid)] ?? 0) > 0;
  const accountTemplate = dict(templateSpot("page-account", "USER"));
  const stats = JSON.stringify(templateSpot("course-page", "STATS"));
  const visibility = JSON.stringify(templateSpot("course-page", "VISIBILITY"));
  const roster = (): Dict[] => {
    const one = dict(dicts(dict(dict(fixtureOf("instr-resources.network.update").response).body).result)[0]);
    return [{ ...one, id: ME, name: "Sample Instructor", email: "instructor@example.edu", role: "professor", admin: true, us: false }];
  };
  /** The class and the resource of a content id. */
  const located = (cid: unknown): { nid: string; list: Dict[]; item: Dict } | undefined => {
    for (const [nid, list] of Object.entries(state.resources)) {
      const item = list.find((one) => one.id === cid);
      if (item) return { nid, list, item };
    }
    return undefined;
  };
  let counter = 0;
  const newId = (kind: string): string => `kfakeires${kind}${String(++counter).padStart(4, "0")}`;
  const now = (): string => new Date(Date.UTC(2026, 11, 21, 12, 0, counter)).toISOString().replace(/\.\d{3}Z$/, "Z");

  fake.allowAnonymous(["page-account", "course-page"]);

  fake.handle("page-account", (request) => {
    if (!signedIn(request)) return toSignIn;
    const user = { ...accountTemplate, id: ME, name: state.user.name, networks: structuredClone(networks()), can_admin: state.user.can_admin, last_network: state.user.last_network };
    return html(200, document([`<script>const USER = ${JSON.stringify(user)};</script>`]));
  });

  fake.handle("course-page", (request) => {
    if (!signedIn(request)) return toSignIn;
    const [school, term, course] = request.path.split("/").filter(Boolean);
    const net = networks().find((one) => one.school_ext === school && one.term_key === term && one.short_number === course);
    if (!net) return { ...html(500, "<!DOCTYPE html><html><head><title>Piazza Site Error</title></head><body><h1>Piazza Site Error</h1></body></html>"), unchecked: true };
    const nid = String(net.id);
    state.user.last_network = nid;
    // A student's page carries only what is visible to all.
    const resources = (state.resources[nid] ?? []).filter((one) => teaches(nid) || dict(one.config).visibility !== "instructors");
    return html(
      200,
      document([
        `<script>var RESOURCES = ${JSON.stringify(resources)};</script>`,
        `<script>const USER = ${JSON.stringify(state.user)};</script>`,
        `<script>var USER_TYPE = "${teaches(nid) ? "prof" : "stud"}";</script>`,
        `<script>var ANNOUNCEMENTS = ${JSON.stringify(state.announcements[nid] ?? [])};</script>`,
        `<script>var STATS = ${stats};</script>`,
        `<script>var VISIBILITY = ${visibility};</script>`,
      ]),
    );
  });

  fake.handle("instr-resources.network.update", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    const net = networkOf(p.id);
    if (!net) return rpcError("Unknown network");
    if (!teaches(p.id)) return rpcError("You are not an instructor of this class");
    for (const [key, value] of Object.entries(p)) {
      if (key === "id") continue;
      const config = dict(net.config);
      if (key === "resource_page_size") {
        // Seen live (2026-12-21): the size alone is accepted and changes nothing (visibility_settings applies it).
        continue;
      } else if (key === "visibility_settings") {
        config.public_visibility_settings = structuredClone(value);
        // Seen live: every section takes the request's size, 0 without one (all: 1000 and disabled_pagination),
        // and its own public flag from the list (null when the list lacks it; true or false as listed is assumed).
        const listed = dict(dict(value).resource_sections);
        const size = typeof p.resource_page_size === "number" ? p.resource_page_size : 0;
        for (const section of dicts(config.resource_sections)) {
          Object.assign(section, { page_size: size, disabled_pagination: size === 1000 });
          section.visibility = typeof listed[String(section.name)] === "boolean" ? listed[String(section.name)] : null;
        }
      } else {
        net[key] = key === "course_description" ? siteKeeps(value) : structuredClone(value);
      }
    }
    return ok(roster());
  });

  fake.handle("instr-resources.network.update_resource_sections", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const net = networkOf(p.nid);
    if (!net) return rpcError("Unknown network");
    if (!teaches(p.nid)) return rpcError("You are not an instructor of this class");
    const info = dicts(p.info).map((entry) => {
      if (entry.needs_id !== true) return structuredClone(entry);
      const { needs_id: _, ...rest } = entry;
      return { ...rest, name: newId("sec"), visibility: true };
    });
    dict(net.config).resource_sections = info;
    return ok({ resources: structuredClone(state.resources[String(p.nid)] ?? []), resource_section_info: structuredClone(info) });
  });

  fake.handle("instr-resources.content.create", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!networkOf(p.nid)) return rpcError("Unknown network");
    const created = now();
    if (p.type === "resource") {
      const item = { subject: siteKeeps(p.subject), created, id: newId("r"), config: structuredClone(p.config), updated: created, content: p.content };
      (state.resources[String(p.nid)] ??= []).push(item);
      const { content: _, ...answer } = item;
      return ok({ anon: "", folders: [], data: null, ...answer, bucket_order: 3, bucket_name: "Today", type: "resource", uid_a: "a_0", children: [] });
    }
    const nr = 30 + state.posts.length;
    // Seen live (2026-12-21, through the stored post): the site keeps the first 100 characters of a longer
    // summary (New Post refuses one, and so does the command). A note's answer holds the summary in
    // history[0] only (the keys of a note's answer as the walk saw them).
    const subject = siteTitle(p.subject);
    const id = newId("p");
    const post = {
      anon_icons: false, anon_map: {}, bucket_name: "Today", bucket_order: 3,
      change_log: [{ anon: "no", uid: ME, data: id, v: "all", type: "create", when: created }],
      children: [], config: structuredClone(p.config), created, data: { embed_links: [] }, folders: siteFiles(p.folders), followup_summary: {},
      history: [{ anon: "no", uid: ME, subject, created, content: siteKeeps(p.content) }], history_size: 1, id, no_answer_followup: 0, nr,
      status: "active", tag_good: [], tag_good_arr: [], tags: [...siteFiles(p.folders), "instructor-note"], type: p.type, unique_views: 0,
    };
    state.posts.push({ ...post, subject, content: p.content, client_time: p.client_time, prof_override: p.prof_override });
    if (dict(p.config).is_announcement === 1) (state.announcements[String(p.nid)] ??= []).push({ nr, client_time: p.client_time, subject, created, id: post.id, content: p.content });
    return ok(post);
  });

  fake.handle("instr-resources.content.update", (request) => {
    const p = params(request);
    if (!ours(p.cid)) return undefined;
    const found = located(p.cid);
    if (!found) return rpcError("The post you are looking for cannot be found");
    const item = found.item;
    if (typeof p.subject === "string") item.subject = p.subject;
    if (typeof p.content === "string") item.content = p.content;
    if (p.config && typeof p.config === "object") item.config = structuredClone(p.config);
    item.updated = now();
    return ok({ network_id: found.nid, subject: item.subject, created: item.created, id: item.id, config: structuredClone(item.config), updated: item.updated });
  });

  fake.handle("instr-resources.content.set_config", (request) => {
    const p = params(request);
    if (!ours(p.cid)) return undefined;
    const found = located(p.cid);
    if (!found) return rpcError("The post you are looking for cannot be found");
    found.item.config = { ...dict(found.item.config), [String(p.key)]: p.val };
    return ok("OK");
  });

  fake.handle("instr-resources.content.delete", (request) => {
    const p = params(request);
    if (!ours(p.cid)) return undefined;
    const found = located(p.cid);
    // Live, deleting a content id that is gone answers OK as well.
    if (found) found.list.splice(found.list.indexOf(found.item), 1);
    return ok("OK");
  });

  fake.handle("instr-resources.content.unannounce", (request) => {
    const p = params(request);
    if (!ours(p.cid)) return undefined;
    for (const list of Object.values(state.announcements)) {
      const index = list.findIndex((one) => one.id === p.cid);
      if (index >= 0) list.splice(index, 1);
    }
    return { body: { aid: "kfakeiresaid01", result: "OK", error: null, needs_refresh: null } };
  });

  fake.handle("instr-resources.add_resource", (request) => {
    const f = fields(request);
    if (!ours(f.nid)) return undefined;
    if (!networkOf(f.nid)) return { body: { error: "Unknown network" }, unchecked: true };
    const created = now();
    const subject = fileTitle(f.name);
    const file = dict(f.file);
    const item = { subject, created, id: newId("r"), config: { resource_type: "file", section: f.section, visibility: f.visibility, date: "" }, updated: created, content: subject };
    (state.resources[String(f.nid)] ??= []).push(item);
    state.uploads[item.id] = { name: String(file.filename), bytes: Number(file.bytes) };
    const { content: _, ...answer } = item;
    return { body: { result: { anon: "", folders: [], data: null, ...answer, bucket_order: 3, bucket_name: "Today", type: "resource", uid_a: "a_0", children: [] } } };
  });

  fake.handle("instr-resources.update_resource", (request) => {
    const f = fields(request);
    if (!ours(f.cid)) return undefined;
    const found = located(f.cid);
    if (!found) return { body: { error: "Resource not found" }, unchecked: true };
    const file = dict(f.file);
    found.item.subject = fileTitle(f.name);
    found.item.content = fileTitle(f.name);
    found.item.updated = now();
    state.uploads[String(f.cid)] = { name: String(file.filename), bytes: Number(file.bytes) };
    return { body: { result: fileTitle(f.name), updated: `${String(found.item.updated).replace("Z", "")}.026Z` } };
  });

  const syllabus = (request: FakeRequest, name: string | undefined): FakeResponse | undefined => {
    const f = fields(request);
    if (!ours(f.nid)) return undefined;
    const net = networkOf(f.nid);
    if (!net) return { body: { error: true, result: "Unknown network" }, unchecked: true };
    const old = String(net.syllabus ?? "");
    net.syllabus = name ?? "";
    return { body: { error: false, result: { nid: f.nid, syllabus: net.syllabus, syllabus_old: old } } };
  };
  fake.handle("instr-resources.overwrite_syllabus", (request) => syllabus(request, String(fields(request).name)));
  fake.handle("instr-resources.delete_syllabus", (request) => syllabus(request, undefined));

  return state;
}
