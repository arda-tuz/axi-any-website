import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, rpcError, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The instr-class group's part of the fake Piazza: an invented instructor whose `window.USER` the
 * Manage Class page carries, and the class requests changing it as the real site does:
 *
 * - `/configure-classes/<nid>` and `/license_portal` are built from the state each time; a visitor
 *   without the session cookie is sent to `/`;
 * - `network.update` merges what it gets into the class (`updateNetwork`, below: the part another
 *   group copies) and answers the roster, as the site does;
 * - `content.create` posts a note (the welcome post, the Piazza Network intro note) and
 *   `network.mark_seen` marks a section of the class done;
 * - the requests never sent live (a licence code, Import Settings, the LMS, a new class, a clone)
 *   change the state the way their page reads it next; their answers are the fixtures' own.
 *
 * Every value is invented; the account is the site fixtures' test account (ktest0000000001). The
 * USER starts from the page fixture's synthesized USER, so it has every key the real page carries.
 * A test reads and changes the state with `world.stateOf<ClassState>("instr-class")`.
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const NAME = "Sample Instructor";
export const EMAIL = "instructor@example.edu";
export const SCHOOL = "Sample University";
export const SCHOOL_EXT = "example.edu";
export const TERM = "Spring 2027";

/** The account's classes (invented). The ids grow with time, as Piazza's do: Import Settings compares them. */
export const OLD = "kfakeicls0000"; // DEN 200, Fall 2026, inactive, the account was its professor
export const PROF = "kfakeicls0001"; // DEN 300, Spring 2027, the account is its professor: most tests work here
export const STUDENT = "kfakeicls0002"; // BIO 210, the account is a student
export const TA = "kfakeicls0003"; // CS 101, the account is a TA
export const LINKED = "kfakeicls0004"; // LMS 400, linked to an LMS course, roster sync on
export const LMS_COURSE = "kfakelms00001";
/** The access code kept in PROF while its access code is off (as in the live write class). */
export const STORED_CODE = "deneme-kod";
/** The licence code the fake accepts. */
export const LICENCE_CODE = "deneme-licence-0001";
export const DEMO_AUTH = "fakedemoauth01";

export interface ClassState {
  user: Dict;
  /** network.update's answer: the class roster. */
  roster: Dict[];
  /** Notes posted with content.create. */
  posts: Dict[];
  /** What the never-live requests asked for, in order. */
  imports: Dict[];
  created: Dict[];
  cloned: Dict[];
  /** The licence portal's INFO and NET_INFO. */
  portal: { info: Dict; net: Dict };
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** The keys `network.update` takes at the top level and the site keeps in the class's `config`. */
export const CONFIG_KEYS = ["disable_top", "disable_syntax", "disable_mentions", "enable_mentions_students", "enable_context_paste", "default_posts_to_private", "disable_folders"];

/**
 * `network.update` as the site applies it to the class entry of `USER.networks` (copy this for
 * another group): a top-level key replaces its value; `config` is merged key by key (an object
 * inside it, `timer`, `locks`, is replaced whole); the keys of CONFIG_KEYS land in `config`;
 * `licensing` merges. A whole-section save with `start_date: "Invalid date"` is refused with the
 * site's sentence. Returns the error sentence, or undefined when saved.
 */
export function updateNetwork(network: Dict, params: Dict): string | undefined {
  if (params.start_date === "Invalid date") return "Start date is not in format MM/DD/YYYY";
  for (const [key, value] of Object.entries(params)) {
    if (key === "id") continue;
    if (key === "config") network.config = { ...dict(network.config), ...dict(value) };
    else if (CONFIG_KEYS.includes(key)) network.config = { ...dict(network.config), [key]: value };
    else if (key === "licensing") network.licensing = { ...dict(network.licensing), ...dict(value) };
    else network[key] = value;
  }
  return undefined;
}

/** The synthesized USER of the page fixture: every key the real page carries, with invented values. */
function templateUser(): Dict {
  const response = dict(fixtureOf("class-manage").response);
  return dict(readSpot(String(response.body), { variable: "USER" }));
}

function portalTemplate(): { info: Dict; net: Dict } {
  const body = String(dict(fixtureOf("instr-class.licence-portal").response).body);
  return { info: dict(readSpot(body, { variable: "INFO" })), net: dict(readSpot(body, { variable: "NET_INFO" })) };
}

const FOLDERS = ["hw1", "hw2", "hw3", "project", "exam", "logistics", "other"];

function network(template: Dict, id: string, course: string, name: string, term: string, extra: Dict = {}): Dict {
  const config = dict(template.config);
  const short = course.toLowerCase().replace(/[^a-z0-9]/g, "");
  return {
    ...structuredClone(template),
    id,
    course_number: course,
    name,
    term,
    term_key: term.toLowerCase().replace(/\s+/g, ""),
    short_number: short,
    my_name: `${course}: ${name}`,
    status: "active",
    school: SCHOOL,
    school_short: "SU",
    school_ext: SCHOOL_EXT,
    school_id: "kfakeschool01",
    auto_join: "all,no-profs",
    join_code: "",
    anonymity: "full",
    private_posts: "yes",
    start_date: null,
    enrollment: 30,
    folders: [...FOLDERS],
    lti: null,
    lti_ids: [],
    auth: DEMO_AUTH,
    licensing: {
      type: "donation",
      how: {},
      licensed_by: [],
      donations_small: true,
      donations: { amount1: 1, amount2: 2, amount3: 3, amountMin: 8 },
      license_required: true,
      days_to_expire: 21,
      show_contribution: true,
    },
    config: {
      ...structuredClone(config),
      seen_message: [],
      locks: [],
      disable_top: false,
      inactive_private: false,
      inactive_block: false,
      tips_tricks_nr: 3,
      get_familiar_nr: 2,
      introduce_piazza_nr: 1,
    },
    ...extra,
  };
}

export function freshUser(): Dict {
  const template = templateUser();
  const net = dict((template.networks as Dict[])[0]);
  const config = dict(template.config);
  // As in the live write class: the welcome post added, the Piazza Network intro note not published, a code kept while the access code is off.
  const prof = network(net, PROF, "DEN 300", "deneme 300", TERM, { join_code: STORED_CODE });
  dict(prof.config).seen_message = ["welcomePostSection", "group_email"];
  return {
    ...template,
    id: ME,
    name: NAME,
    email: EMAIL,
    emails: [EMAIL],
    networks: [
      network(net, OLD, "DEN 200", "deneme 200", "Fall 2026", { status: "inactive" }),
      prof,
      network(net, STUDENT, "BIO 210", "Sample Biology", TERM),
      network(net, TA, "CS 101", "Sample Computing", TERM),
      network(net, LINKED, "LMS 400", "Sample Linked Course", TERM, {
        lti: { roster_sync: { enabled: true, synced_at: "2027-01-12T10:00:00Z" }, integrations: { [LMS_COURSE]: { title: "Sample LMS course", custom: { term: TERM } } } },
        lti_ids: [LMS_COURSE],
      }),
    ],
    can_admin: { [OLD]: 10, [PROF]: 15, [TA]: 5, [LINKED]: 10 },
    new_questions: { [PROF]: 2, [STUDENT]: 1 },
    feed_prefetch: { ...dict(template.feed_prefetch), can_access_school_admin: false },
    config: {
      ...config,
      feed: { ...dict(config.feed), compact_mode: 0 },
      class_list: { [PROF]: 0, [STUDENT]: 1, [TA]: 2, [LINKED]: 3, [OLD]: 4 },
      roles: { [OLD]: "professor", [PROF]: "professor", [STUDENT]: "student", [TA]: "ta", [LINKED]: "professor" },
    },
  };
}

function freshPortal(): { info: Dict; net: Dict } {
  const { info, net } = portalTemplate();
  const admin = dict(info.admin_info);
  const licensing = dict(info.licensing);
  return {
    info: {
      ...info,
      admin_info: { ...admin, uid: ME, name: NAME, email: EMAIL, emails: [EMAIL], prices: { student: 5, individual_400: 379, individual_700: 429, individual_unlimited: 479, multiple: 379, department_2000: 2000, department_3000: 3000 } },
      licensing: {
        ...licensing,
        uid: ME,
        name: NAME,
        email: EMAIL,
        emails: [EMAIL],
        school: { ...dict(licensing.school), name: SCHOOL, id: "kfakeschool01", terms: ["Spring 2027", "Summer 2027", "Fall 2027"], licensed_terms: [], can_revoke: [], terms_per_year: 3, is_quarter: false },
        admin_grants: {},
        licenses_purchased: {},
        licenses_granted: {},
        available_licenses: 0,
      },
    },
    net: { ...net, nid: PROF, role: "professor", term: TERM, name: "deneme 300", licensing: { type: "donation", waiver: null } },
  };
}

const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000011" } });
/**
 * The classes this fake invented. In a run of every group a request of another group can reach these
 * handlers; a class that is not one of these is left to the fixture's own answer (`undefined`).
 */
const ours = (nid: unknown): boolean => /^kfakeicls\d+$/.test(String(nid));
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);

function document(scripts: string[]): string {
  return [
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\">",
    `<meta name="csrf_token" content="${SESSION.csrf}" />`,
    "<title>Piazza</title></head><body><div id=\"react_root\"></div>",
    ...scripts,
    "</body></html>",
  ].join("\n");
}

export default function install(fake: Fake): ClassState {
  /** The roster `network.update` answers: the account, from the fixture's synthesized member. */
  const roster = (): Dict[] => {
    const body = dict(dict(fixtureOf("instr-class.network.update").response).body);
    const one = dict(Array.isArray(body.result) ? body.result[0] : undefined);
    return [{ ...one, id: ME, name: NAME, email: EMAIL, role: "professor", admin: true, us: false, class_sections: [] }];
  };
  const state: ClassState = {
    user: freshUser(),
    roster: roster(),
    posts: [],
    imports: [],
    created: [],
    cloned: [],
    portal: freshPortal(),
    reset: () => Object.assign(state, { user: freshUser(), roster: roster(), posts: [], imports: [], created: [], cloned: [], portal: freshPortal() }),
  };
  const networks = (): Dict[] => state.user.networks as Dict[];
  const networkOf = (nid: unknown): Dict | undefined => networks().find((one) => one.id === nid);
  const teaches = (nid: unknown): boolean => Number(dict(state.user.can_admin)[String(nid)] ?? 0) > 0;
  let nextClass = 100;

  fake.allowAnonymous(["class-manage", "instr-class.licence-portal"]);
  const html = (body: string): FakeResponse => ({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body });
  const signIn = { status: 302, headers: { location: "/" }, body: "" };
  fake.handle("class-manage", (request): FakeResponse => (signedIn(request) ? html(document([`<script>const USER = ${JSON.stringify(state.user)};</script>`])) : signIn));
  fake.handle("instr-class.licence-portal", (request): FakeResponse =>
    signedIn(request) ? html(document([`<script>var INFO = ${JSON.stringify(state.portal.info)};</script>`, `<script>var NET_INFO = ${JSON.stringify(state.portal.net)};</script>`])) : signIn,
  );

  fake.handle("instr-class.network.update", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    const net = networkOf(p.id);
    if (!net) return rpcError("Unknown network");
    if (!teaches(p.id)) return rpcError("You are not an instructor of this class");
    const refused = updateNetwork(net, p);
    if (refused) return rpcError(refused);
    return ok(structuredClone(state.roster));
  });

  fake.handle("instr-class.content.create", (request, fixture) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const template = dict(dict(fixture.response.body).result);
    const nr = 10 + state.posts.length;
    const now = new Date().toISOString();
    const post = {
      ...structuredClone(template),
      id: `kfakeicpost${String(nr).padStart(3, "0")}`,
      nr,
      type: p.type,
      folders: p.folders,
      tags: [...strings(p.folders), "instructor-note"],
      created: now,
      history: [{ ...dict((template.history as Dict[])[0]), uid: ME, subject: p.subject, content: p.content, created: now }],
      change_log: [{ ...dict((template.change_log as Dict[])[0]), uid: ME, type: "create", when: now }],
      status: "active",
    };
    state.posts.push({ ...post, nid: p.nid });
    return ok(post);
  });

  fake.handle("instr-class.network.mark_seen", (request) => {
    const { nid, message } = params(request);
    if (!ours(nid)) return undefined;
    const net = networkOf(nid);
    if (!net) return rpcError("Unknown network");
    const config = dict(net.config);
    if (!strings(config.seen_message).includes(String(message))) net.config = { ...config, seen_message: [...strings(config.seen_message), String(message)] };
    // Live, the class then read `config.piazza_network_post` = the intro note's number (content.create and this
    // request were sent together; which of the two stores it was not separated).
    const note = state.posts.filter((one) => one.nid === nid && dict((one.history as Dict[])[0]).subject === "The Piazza Network").at(-1);
    if (message === "welcomePostNetworkSection" && note) net.config = { ...dict(net.config), piazza_network_post: note.nr };
    return ok("OK");
  });

  fake.handle("instr-class.licensing.grant_department_licenses", (request) => {
    const { access_code, nid } = params(request);
    if (!ours(nid)) return undefined;
    // The sentence of a wrong code was never seen: this one is invented.
    if (access_code !== LICENCE_CODE) return rpcError("This license code is not valid");
    const net = networkOf(nid);
    if (net) net.licensing = { ...dict(net.licensing), type: "instructor", licensed_by_instructor: true };
    return undefined;
  });

  fake.handle("instr-class.network.import_settings", (request) => {
    const p = params(request);
    if (!ours(p.nid_to)) return undefined;
    const to = networkOf(p.nid_to);
    const from = networkOf(p.nid_from);
    if (!to || !from) return rpcError("Unknown network");
    state.imports.push(p);
    if (p.clone_folders) to.folders = [...new Set([...strings(to.folders), ...strings(from.folders)])];
    if (p.clone_qa) Object.assign(to, { anonymity: from.anonymity, private_posts: from.private_posts });
    if (p.clone_info) Object.assign(to, { course_description: from.course_description, general_information: from.general_information });
    return undefined;
  });

  fake.handle("instr-class.network.remove_lti_id", (request) => {
    const { network_id, lti_id } = params(request);
    if (!ours(network_id)) return undefined;
    const net = networkOf(network_id);
    if (!net) return rpcError("Unknown network");
    const lti = dict(net.lti);
    const integrations = { ...dict(lti.integrations) };
    delete integrations[String(lti_id)];
    net.lti = { ...lti, integrations };
    net.lti_ids = strings(net.lti_ids).filter((one) => one !== lti_id);
    return undefined;
  });

  fake.handle("instr-class.network.sync_roster", (request) => {
    const { nid } = params(request);
    if (!ours(nid)) return undefined;
    const net = networkOf(nid);
    if (!net) return rpcError("Unknown network");
    const lti = dict(net.lti);
    net.lti = { ...lti, roster_sync: { ...dict(lti.roster_sync), synced_at: "2027-01-20T09:30:00Z" } };
    return undefined;
  });

  fake.handle("instr-class.network.create", (request) => {
    const p = params(request);
    if (p.school !== SCHOOL) return undefined;
    const id = `kfakeicls${String(nextClass++).padStart(4, "0")}`;
    state.created.push({ ...p, id });
    return ok({ id, status: "active", course_number: p.course_number, name: p.name });
  });

  fake.handle("instr-class.network.clone", (request) => {
    const p = params(request);
    if (!ours(p.old_course_id)) return undefined;
    const old = networkOf(p.old_course_id);
    if (!old) return rpcError("Unknown network");
    const id = `kfakeicls${String(nextClass++).padStart(4, "0")}`;
    state.cloned.push({ ...p, id });
    const copy = structuredClone(old);
    Object.assign(copy, { id, name: p.new_course_name, course_number: p.new_course_number, term: p.new_term, status: p.status, join_code: p.join_code, auto_join: p.auto_join, anonymity: p.anonymity, private_posts: p.private_posts });
    if (!p.clone_tags) copy.folders = [];
    networks().push(copy);
    state.user.can_admin = { ...dict(state.user.can_admin), [id]: 15 };
    return ok(`/class/${id}`);
  });

  return state;
}
