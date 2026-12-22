import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The resources group's part of the fake Piazza: an invented account with three classes whose
 * course pages are built from the state each time, as the site builds them:
 *
 * - `/account_settings` carries the account's window.USER (every class with its address parts);
 * - `/<school_ext>/<term_key>/<short_number>/resources` carries RESOURCES, USER (with last_network
 *   set to the page's class, as opening it does live) and ANNOUNCEMENTS; an address of no class of
 *   the account answers HTTP 500 with Piazza's error page, as the live site does;
 * - `/class_profile/get_resource/<nid>/<id>` answers the file (404 with an HTML page for an id it
 *   does not have), `/class_profile/syllabus/<nid>` redirects to the stand-in of the file store
 *   (resources.syllabus-file, on the syllabus store);
 * - every page and file asks for the session cookie; without it the visitor is sent to `/`.
 *
 * Every value is invented. A test reads and changes the state with `world.stateOf<ResourcesState>("resources")`.
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const SCHOOL = "Sample University";
export const SCHOOL_EXT = "example.edu";
/** The account studies in STUDY (everything on its page), EMPTY (nothing) and BROKEN (its page never opens); it teaches TEACH. */
export const STUDY = "kfakeres00001";
export const EMPTY = "kfakeres00002";
export const TEACH = "kfakeres00003";
export const BROKEN = "kfakeres00004";
export const PROF = "kfakeresp001";
export const TA = "kfakeresp002";

export interface ResourcesState {
  user: Dict;
  /** RESOURCES of each class, in the order the page receives them. */
  resources: Record<string, Dict[]>;
  announcements: Record<string, Dict[]>;
  /** The bytes of each file by resource id; a resource without bytes answers 404. */
  files: Record<string, string>;
  /** The name a file was uploaded under (its Content-Disposition), when it is not the title. */
  stored: Record<string, string>;
  /** The syllabus bytes of each class. */
  syllabi: Record<string, string>;
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});
const templateSpot = (fixture: string, variable: string): unknown => readSpot(String(dict(fixtureOf(fixture).response).body), { variable });
const templateUser = (fixture: string): Dict => dict(templateSpot(fixture, "USER"));

const iso = (day: string, time = "10:00:00"): string => `2026-${day}T${time}Z`;

function resource(id: string, section: string, subject: string, created: string, extra: Dict = {}, config: Dict = {}): Dict {
  return { subject, created, id, config: { resource_type: "file", section, visibility: "all", date: "", ...config }, updated: created, content: subject, ...extra };
}

/** The resources of STUDY, in the order RESOURCES lists them (oldest first, as live). */
function studyResources(): Dict[] {
  return [
    resource("kfakeresr001", "lecture_notes", "Lecture 1.pdf", iso("06-01")),
    resource("kfakeresh001", "homework", "Homework 1.pdf", iso("06-02")),
    resource("kfakeresd001", "kfakesec0001", "Reading A.pdf", iso("06-03"), {}, { date: "Jun 3, 2026" }),
    resource("kfakeresr002", "lecture_notes", "Lecture 2.pdf", iso("06-08")),
    // A title without an extension (the site keeps it with "_" for spaces as `content`): the file is saved with the stored file's.
    resource("kfakeresh002", "homework", "Homework 2", iso("06-09"), { content: "Homework_2", updated: iso("06-11") }),
    resource("kfakeresd002", "kfakesec0001", "Reading B.pdf", iso("06-10")),
    resource("kfakeresd003", "kfakesec0001", "Reading C.pdf", iso("06-12"), {}, { date: "Jun 10, 2026" }),
    resource("kfakeresl001", "kfakesec0002", "Course site", iso("06-13"), { content: "https://example.edu/course?a=1&amp;b=2" }, { resource_type: "link" }),
    resource("kfakeresl002", "kfakesec0002", "Archive", iso("06-14"), { content: "https://example.edu/archive" }, { resource_type: "link" }),
    resource("kfakeresr003", "lecture_notes", "Lecture 3 &amp; notes.pdf", iso("06-15")),
    resource("kfakeresh003", "homework", "Homework 3.pdf", iso("06-16")),
    resource("kfakeresr004", "lecture_notes", "Lecture 0.pdf", iso("06-20")),
  ];
}

function studySections(): Dict[] {
  return [
    // The saved ordering lists r2 and r1 (r2 twice, and a homework id): r3 and r4, added later, go to its front.
    { visibility: null, name: "lecture_notes", date_title: "Lecture Date", title: "Lecture Notes", has_date: false, ordering: ["kfakeresr002", "kfakeresr001", "kfakeresh001", "kfakeresr002"], page_size: 50, disabled_pagination: false },
    { visibility: null, name: "homework", title: "Homework", has_date: false, ordering: [], page_size: 2, disabled_pagination: false, order_settings: { sort_auto: true, sort_criteria: "date_added", sort_reverse: false } },
    // No page size of its own: the page takes the first section's (50).
    { visibility: null, name: "kfakesec0001", title: "Readings", has_date: true, date_title: "Reading Date", ordering: [], order_settings: { sort_auto: true, sort_criteria: "specific_date" } },
    { visibility: null, name: "kfakesec0002", title: "Links", has_date: false, ordering: [], page_size: 50, order_settings: { sort_auto: true, sort_criteria: "alphabetical" } },
    { visibility: null, name: "exams", title: "Exams", has_date: false, ordering: [], page_size: 50, disabled_pagination: false },
  ];
}

const LONG = `<p>${"The project report is due at the end of the term. ".repeat(12).trim()}</p>`;

/** Ten announcements, in RESOURCES' way: oldest first. The tenth was posted from a clock behind the ninth's. */
function studyAnnouncements(): Dict[] {
  const times = ["6/1/2026, 9:00:00 AM", "6/2/2026, 10:30:00 AM", "6/3/2026, 12:15:00 PM", "6/4/2026, 1:45:10 PM", "6/5/2026, 8:05:00 AM", "6/8/2026, 11:59:59 PM", "6/9/2026, 12:00:00 AM", "6/10/2026, 3:20:00 PM", "6/12/2026, 4:00:00 PM", "6/11/2026, 9:30:00 AM"];
  return times.map((clientTime, index) => ({
    nr: index + 1,
    client_time: clientTime,
    subject: index === 2 ? "Room &amp; time" : `Announcement ${index + 1}`,
    created: iso(`06-${String(index + 1).padStart(2, "0")}`, "07:00:00"),
    id: `kfakeresa${String(index + 1).padStart(3, "0")}`,
    content: index === 5 ? LONG : `<p>Text of announcement ${index + 1}.</p>`,
  }));
}

function network(template: Dict, id: string, course: string, name: string, term: string, extra: Dict = {}): Dict {
  return {
    ...structuredClone(template),
    id,
    course_number: course,
    name,
    my_name: `${course}: ${name}`,
    term,
    term_key: term.toLowerCase().replace(/\s+/g, ""),
    short_number: course.toLowerCase().replace(/[^a-z0-9]/g, ""),
    school: SCHOOL,
    school_short: "SU",
    school_ext: SCHOOL_EXT,
    school_id: "kfakeresschool",
    status: "active",
    syllabus: "",
    course_description: "",
    general_information: [],
    office_hours: {},
    profs: [{ role: "professor", name: "Sample Professor", endorser: {}, admin: true, photo: null, id: PROF, photo_url: null, us: false, facebook_id: null }],
    config: { ...structuredClone(dict(template.config)), resource_sections: [], class_sections: { section_list: [] } },
    ...extra,
  };
}

function freshNetworks(template: Dict): Dict[] {
  const staff = [
    { role: "professor", name: "Sample Professor", endorser: {}, admin: true, photo: null, id: PROF, photo_url: null, us: false, facebook_id: null },
    { role: "ta", name: "Sample Assistant", endorser: {}, admin: true, photo: "kfakeresphoto.jpg", id: TA, photo_url: "https://cdn-uploads.piazza.com/photos/kfakeresp002/kfakeresphoto.jpg", us: false, facebook_id: null },
    // A staff entry without a name: the page leaves it out.
    { role: "ta", name: "", endorser: {}, admin: true, photo: null, id: "kfakeresp003", photo_url: null, us: false, facebook_id: null },
  ];
  const study = network(template, STUDY, "NET 403", "Sample Networks", "Summer 2026", {
    syllabus: "sample-syllabus.docx",
    course_description: "<p>Graphs and <b>networks</b> &amp; their uses.</p>",
    general_information: [
      { label: "Lecture Location", text: "Room 101" },
      { label: "Lab", text: "<p>Building B, <i>second</i> floor</p>" },
    ],
    profs: staff,
    office_hours: { [PROF]: { time: "Mon 10:00 &amp; Wed 14:00", location: "Room 5" } },
  });
  dict(study.config).resource_sections = studySections();
  const teach = network(template, TEACH, "NET 300", "Sample Teaching", "Spring 2027", { office_hours: { [ME]: { time: "", location: "" } } });
  dict(teach.config).resource_sections = [
    { visibility: null, name: "lecture_notes", title: "Lecture Notes", has_date: false, ordering: ["kfakerest001", "kfakerest002"], page_size: 50, disabled_pagination: false },
    { visibility: null, name: "exams", title: "Exams", has_date: false, ordering: [], page_size: 50, disabled_pagination: false },
  ];
  return [
    study,
    network(template, EMPTY, "NET 100", "Sample Empty", "Spring 2027"),
    teach,
    network(template, BROKEN, "NET 999", "Sample Broken", "Spring 2027"),
  ];
}

function freshState(): Omit<ResourcesState, "reset"> {
  const template = templateUser("course-page");
  const net = dict((template.networks as Dict[])[0]);
  return {
    user: { ...template, id: ME, name: "Sample Student", networks: freshNetworks(net), can_admin: { [TEACH]: 15 }, last_network: EMPTY },
    resources: {
      [STUDY]: studyResources(),
      [EMPTY]: [],
      [TEACH]: [resource("kfakerest001", "lecture_notes", "Answer key.pdf", iso("07-01"), {}, { visibility: "instructors" }), resource("kfakerest002", "lecture_notes", "Week 1.pdf", iso("07-02"))],
      [BROKEN]: [],
    },
    announcements: { [STUDY]: studyAnnouncements(), [EMPTY]: [], [TEACH]: [], [BROKEN]: [] },
    files: {
      kfakeresr001: "bytes of lecture 1\n",
      kfakeresr002: "bytes of lecture 2\n",
      kfakeresr003: "bytes of lecture 3\n",
      kfakeresr004: "bytes of lecture 0\n",
      kfakeresh001: "bytes of homework 1\n",
      kfakeresh002: "bytes of homework 2\n",
      kfakeresh003: "bytes of homework 3\n",
      kfakeresd001: "bytes of reading A\n",
      kfakeresd002: "bytes of reading B\n",
      kfakeresd003: "bytes of reading C\n",
      kfakerest001: "bytes of the answer key\n",
      kfakerest002: "bytes of week 1\n",
    },
    stored: { kfakeresh002: "hw2-handout.docx" },
    syllabi: { [STUDY]: "bytes of the syllabus\n" },
  };
}

const html = (status: number, body: string): FakeResponse => ({ status, headers: { "content-type": "text/html; charset=utf-8" }, body });
const toSignIn: FakeResponse = { status: 302, headers: { location: "/" }, body: "" };
/** Piazza's answer to an address it does not know (live: HTTP 500 "Piazza Site Error"). */
const siteError = (): FakeResponse => ({ ...html(500, "<!DOCTYPE html><html><head><title>Piazza Site Error</title></head><body><h1>Piazza Site Error</h1></body></html>"), unchecked: true });

function document(scripts: string[]): string {
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    `<meta name="csrf_token" content="${SESSION.csrf}" />`,
    "<title>Piazza</title></head><body><div id=\"react_root\"></div>",
    ...scripts,
    "</body></html>",
  ].join("\n");
}

export default function install(fake: Fake): ResourcesState {
  const state = { ...freshState(), reset: () => Object.assign(state, freshState()) } as ResourcesState;
  const networks = (): Dict[] => state.user.networks as Dict[];
  const accountTemplate = templateUser("page-account");
  // The page's other variables, which no command reads: as the fixture has them.
  const stats = JSON.stringify(templateSpot("course-page", "STATS"));
  const visibility = JSON.stringify(templateSpot("course-page", "VISIBILITY"));

  fake.allowAnonymous(["page-account", "course-page", "resources.file", "resources.file-head", "resources.syllabus", "resources.syllabus-file"]);
  // The syllabus answers 302, outside 2xx: the fake gives it only while selected, so it is selected for good.
  fake.select("resources.syllabus", Number.MAX_SAFE_INTEGER);

  fake.handle("page-account", (request) => {
    if (!signedIn(request)) return toSignIn;
    const user = { ...accountTemplate, id: ME, name: state.user.name, networks: structuredClone(networks()), can_admin: state.user.can_admin, last_network: state.user.last_network };
    return html(200, document([`<script>const USER = ${JSON.stringify(user)};</script>`]));
  });

  fake.handle("course-page", (request) => {
    if (!signedIn(request)) return toSignIn;
    const [school, term, course] = request.path.split("/").filter(Boolean);
    const net = networks().find((one) => one.school_ext === school && one.term_key === term && one.short_number === course);
    const nid = String(net?.id ?? "");
    if (!net || nid === BROKEN) return siteError();
    // Opening the course page makes its class the account's last class.
    state.user.last_network = nid;
    return html(
      200,
      document([
        `<script>var RESOURCES = ${JSON.stringify(state.resources[nid] ?? [])};</script>`,
        `<script>const USER = ${JSON.stringify(state.user)};</script>`,
        `<script>var USER_TYPE = "${Number(dict(state.user.can_admin)[nid] ?? 0) > 0 ? "prof" : "stud"}";</script>`,
        `<script>var ANNOUNCEMENTS = ${JSON.stringify(state.announcements[nid] ?? [])};</script>`,
        `<script>var STATS = ${stats};</script>`,
        `<script>var VISIBILITY = ${visibility};</script>`,
      ]),
    );
  });

  /** A file of the Resources tab as the site sends it (GET: the bytes; HEAD: the same headers), or its 404. */
  const file = (request: FakeRequest, head: boolean): FakeResponse => {
    if (!signedIn(request)) return toSignIn;
    const id = request.path.split("/").pop() ?? "";
    const bytes = state.files[id];
    const item = Object.values(state.resources).flat().find((one) => one.id === id);
    if (bytes === undefined || !item) return { ...html(404, head ? "" : "<!DOCTYPE html><html><body>Not Found</body></html>"), unchecked: true };
    const name = state.stored[id] ?? String(item.subject);
    return { status: 200, headers: { "content-type": head ? "application/pdf" : "application/octet-stream", "content-disposition": `${head ? "inline" : "attachment"}; filename="${name}"`, ...(head ? { "cache-control": "private" } : { etag: `W/"${id}"` }) }, body: head ? "" : bytes };
  };
  fake.handle("resources.file", (request) => file(request, false));
  fake.handle("resources.file-head", (request) => file(request, true));

  fake.handle("resources.syllabus", (request) => {
    if (!signedIn(request)) return toSignIn;
    const nid = request.path.split("/").pop() ?? "";
    const net = networks().find((one) => one.id === nid);
    const name = String(net?.syllabus ?? "");
    if (!net || !name) return { ...html(404, "<!DOCTYPE html><html><body>Not Found</body></html>"), unchecked: true };
    const signed = "X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=fake&X-Amz-Date=20261221T000000Z&X-Amz-Expires=600&X-Amz-Security-Token=fake&X-Amz-SignedHeaders=host&X-Amz-Signature=fake";
    return { status: 302, headers: { location: `https://piazza-syllabus.s3.amazonaws.com/${nid}/${encodeURIComponent(name)}?${signed}` }, body: "" };
  });

  // The file store: no session (it gets none, live either).
  fake.handle("resources.syllabus-file", (request): FakeResponse => {
    const nid = request.path.split("/")[1] ?? "";
    const bytes = state.syllabi[nid];
    if (bytes === undefined) return { status: 403, headers: { "content-type": "application/xml" }, body: "<Error><Code>AccessDenied</Code></Error>", unchecked: true };
    return { status: 200, headers: { "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", etag: `"${nid}"`, "accept-ranges": "bytes" }, body: bytes };
  });

  return state;
}
