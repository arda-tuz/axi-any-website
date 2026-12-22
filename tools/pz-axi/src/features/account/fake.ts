import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, rpcError, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The account group's part of the fake Piazza: an invented account whose `window.USER` the account
 * settings page carries, and the account's requests changing it as the real site does (the forms
 * the page sends are in docs/api-notes.md):
 *
 * - `/account_settings` is built from the state each time (with the `csrf_token` meta the CLI reads
 *   its token from); a visitor without the session cookie is sent to `/`. The tests select this
 *   page over the site's `page-account` (`world.fake.select("page-account", ...)`): the site's copy
 *   keeps answering the other groups;
 * - `user.set` / `user.unset` change `config.dark_mode`, `config.feed.compact_mode` and
 *   `config.class_list` (any other stat is the feed group's: its fixture's own answer);
 * - `user.update` saves a class's `email_prefs` (and `push_prefs`), the name and preferred email, an
 *   added email (pending until its link is opened) or the password, and answers the account;
 * - the colour of a class, push settings, unlink an email, the profile picture, drop, make inactive,
 *   the join page and the join, the Piazza Network, log out, report bug and the contribution.
 *
 * Every value here is invented; the account is the site fixtures' test account (ktest0000000001).
 * The account's USER starts from the page fixture's synthesized USER, so that it has every key the
 * page carries. A test reads and changes the state with `world.stateOf<AccountState>("account")`.
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const NAME = "Sample Student";
export const EMAIL = "student@example.edu";
export const OTHER_EMAIL = "sample.student@example.org";
export const PASSWORD = "deneme-password";
export const SCHOOL = "example_school";

/** The account's classes (invented). */
export const PROF = "kfakeacct0001"; // DEN 100, the account is its professor
export const BIO = "kfakeacct0002"; // BIO 210, student
export const BIO_I = "kfakeacct0003"; // BİO 110, student: sorts apart from BIO 210 by code unit and by collation
export const TA = "kfakeacct0004"; // CS 101, teaching assistant
export const TEMP = "kfakeacct0005"; // ZZZ 400, inactive for a while ("temp inactive": still in the menu)
export const OLD = "kfakeacct0006"; // OLD 300, inactive
export const OLD_I = "kfakeacct0007"; // İNŞ 200, inactive

/** Classes of the school's join page (invented). */
export const OPEN = "kfakesign0001"; // SAM 101, Spring 2027, anyone joins
export const CODED = "kfakesign0002"; // SAM 202, Spring 2027, joins with an access code
export const STUDENTS_ONLY = "kfakesign0003"; // SAM 303, Spring 2027, no instructors through the page
export const NO_PROF = "kfakesign0004"; // SAM 404, Spring 2027, no instructors yet: the page's search skips it
export const FALL = "kfakesign0005"; // SAM 101, Fall 2026
export const ACCESS_CODE = "deneme-code";
export const TERM = "Spring 2027";

export interface AccountState {
  user: Dict;
  password: string;
  /** Emails added and not yet confirmed (the site sends each a link). */
  pending: string[];
  unread: number;
  /** The school's join page: its catalog (allClassesData.result), email domains and terms. */
  catalog: Dict[];
  schoolEmails: string[];
  terms: string[];
  tosAccepted: boolean;
  loggedOut: number;
  bugReports: Dict[];
  /** The account as it was when the world opened: `reset()` puts it back. */
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});

/** The synthesized USER of the page fixture: every key the real page carries, with invented values. */
function templateUser(): Dict {
  const response = dict(fixtureOf("page-account").response);
  return dict(readSpot(String(response.body), { variable: "USER" }));
}

function network(template: Dict, id: string, course: string, name: string, term: string, status: string, extra: Dict = {}): Dict {
  return {
    ...structuredClone(template),
    id,
    course_number: course,
    name,
    term,
    status,
    school: "Sample University",
    school_short: "SU",
    school_ext: SCHOOL,
    school_id: "kfakeschool01",
    my_name: `${course}: ${name}`,
    profs: [],
    user_count: 12,
    licensing: { ...dict(template.licensing), show_contribution: true, donations: { amount1: 1, amount2: 2, amount3: 4, amountMin: 8 } },
    config: { ...dict(template.config), inactive_private: false },
    ...extra,
  };
}

export function freshUser(): Dict {
  const template = templateUser();
  const net = dict((template.networks as Dict[])[0]);
  const config = dict(template.config);
  return {
    ...template,
    id: ME,
    name: NAME,
    email: EMAIL,
    emails: [EMAIL, OTHER_EMAIL],
    photo: "",
    photo_url: null,
    networks: [
      network(net, PROF, "DEN 100", "deneme 100", TERM, "active"),
      network(net, BIO, "BIO 210", "Sample Biology", TERM, "active"),
      network(net, BIO_I, "BİO 110", "Sample Course", TERM, "active"),
      network(net, TA, "CS 101", "Sample Computing", TERM, "active"),
      network(net, TEMP, "ZZZ 400", "Sample Seminar", TERM, "inactive", { config: { ...dict(net.config), inactive_private: true } }),
      network(net, OLD, "OLD 300", "Sample Old Course", "Fall 2025", "inactive"),
      network(net, OLD_I, "İNŞ 200", "Sample Statics", "Fall 2025", "inactive"),
    ],
    can_admin: { [PROF]: 10, [TA]: 5 },
    new_questions: { [BIO]: 1, [BIO_I]: 5 },
    config: {
      ...config,
      feed: { ...dict(config.feed), compact_mode: 0 },
      class_list: { [BIO]: 0, [BIO_I]: 1, [PROF]: 2, [TA]: 3, [TEMP]: 4, [OLD]: 5, [OLD_I]: 6 },
      email_prefs: {
        [PROF]: { new: "auto_throttle", throttle: 2, auto_follow: false, updates: "realtime" },
        [BIO]: { new: "digest", auto_follow: false, updates: "realtime" },
        [BIO_I]: { new: "realtime", new_inst: true, auto_follow: false, updates: "no-emails" },
        [TA]: { new: "realtime", auto_follow: "follow", updates: "realtime" },
        careers: {},
      },
      topbar_colors: { [PROF]: "aqua", [BIO]: "" },
      push_prefs: { [PROF]: { new: true, updates: false } },
      roles: { [PROF]: "professor", [BIO]: "student", [BIO_I]: "student", [TA]: "ta" },
    },
  };
}

const entry = (id: string, cnt: number, auto: string, prof: string, name: string) => ({ short_number: name.toLowerCase().replace(/[^a-z0-9]/g, ""), cnt, name, auto_join: auto, id, prof });

export function freshCatalog(): Dict[] {
  return [
    { cn: "SAM 101", n: "Sample Introduction", terms: { [TERM]: entry(OPEN, 12, "all", "Sample Instructor", "Sample Introduction"), "Fall 2026": entry(FALL, 40, "all", "Sample Instructor", "Sample Introduction") } },
    { cn: "SAM 202", n: "Sample Methods", terms: { [TERM]: entry(CODED, 30, "code,no-profs", "Sample Instructor", "Sample Methods") } },
    { cn: "SAM 303", n: "Sample Seminar", terms: { [TERM]: entry(STUDENTS_ONLY, 5, "all,no-profs", "Other Instructor", "Sample Seminar") } },
    { cn: "SAM 404", n: "Sample Workshop", terms: { [TERM]: entry(NO_PROF, 0, "all", "None", "Sample Workshop") } },
    { cn: "BIO 210", n: "Sample Biology", terms: { [TERM]: entry(BIO, 25, "all", "Sample Instructor", "Sample Biology") } },
    { cn: "SAM 505", n: "Sample Wishlist" },
  ];
}

const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000004" } });
/**
 * The classes this fake invented. In a run of every group, a request of another group can reach these
 * handlers (a copied fixture wins the tie); a class id that is not one of these is left to the
 * fixture's own answer (`undefined`), never answered with an error invented here.
 */
const ours = (nid: unknown): boolean => /^kfake(acct|sign)\d+$/.test(String(nid));
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);

/** The account settings page as the site renders it for the signed-in account. */
function accountPage(user: Dict): string {
  return [
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\">",
    `<meta name="csrf_token" content="${SESSION.csrf}" />`,
    "<title>Piazza</title></head><body><div id=\"root\"></div>",
    `<script>const USER = ${JSON.stringify(user)};</script>`,
    "</body></html>",
  ].join("\n");
}

/** The school's join page: its classes and email domains inline, the selected term and the term select. */
function joinPage(state: AccountState): string {
  const options = state.terms.map((term) => `<option ${term === TERM ? "selected" : ""}>\n  ${term}\n</option>`).join("\n");
  return [
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>Join Classes</title></head><body>",
    `<p>Selected Term: <a class="change_link"><span id="term">${TERM}</span></a><span id="term_change"><select id="term_select" class="input-medium">`,
    `<option id="select_term_option">Select a Term</option>\n${options}\n</select></span></p>`,
    "<script type=\"text/javascript\">",
    `var schoolEmails = ${JSON.stringify(state.schoolEmails)};`,
    `var allClassesData = ${JSON.stringify({ result: state.catalog, error: null, aid: "fakeaid0000005" })};`,
    `selectedTerm = "${TERM}";`,
    "</script></body></html>",
  ].join("\n");
}

export default function install(fake: Fake): AccountState {
  const state: AccountState = {
    user: freshUser(),
    password: PASSWORD,
    pending: [],
    unread: 0,
    catalog: freshCatalog(),
    schoolEmails: ["example.edu"],
    terms: ["Fall 2026", TERM, "Summer 2027", "Other"],
    tosAccepted: false,
    loggedOut: 0,
    bugReports: [],
    reset: () => {
      Object.assign(state, { user: freshUser(), password: PASSWORD, pending: [], unread: 0, catalog: freshCatalog(), schoolEmails: ["example.edu"], tosAccepted: false });
    },
  };
  const user = (): Dict => state.user;
  const config = (): Dict => dict(state.user.config);
  const networks = (): Dict[] => state.user.networks as Dict[];
  const networkOf = (nid: unknown): Dict | undefined => networks().find((one) => one.id === nid);
  const answer = (): FakeResponse => ok(structuredClone(user()));

  // The pages carry no csrf header of their own (the CLI reads the token from the first): the handlers check the cookie.
  fake.allowAnonymous(["page-account", "account-signup-page"]);
  const html = (body: string): FakeResponse => ({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body });
  fake.handle("page-account", (request): FakeResponse => (signedIn(request) ? html(accountPage(user())) : { status: 302, headers: { location: "/" }, body: "" }));
  fake.handle("account-signup-page", (request): FakeResponse =>
    request.path === `/signup/${SCHOOL}` ? html(joinPage(state)) : { status: 404, headers: { "content-type": "text/html" }, body: "<html><body>Page not found</body></html>", unchecked: true },
  );

  fake.handle("account-unread-messages", () => ok(state.unread));

  fake.handle("account-set", (request) => {
    const { stat, val } = params(request);
    if (stat === "dark_mode") config().dark_mode = val;
    else if (stat === "feed.compact_mode") config().feed = { ...dict(config().feed), compact_mode: val };
    else if (stat === "class_list") config().class_list = val;
    else return undefined;
    return ok("OK");
  });
  fake.handle("account-unset", (request) => {
    if (params(request).stat !== "dark_mode") return undefined;
    delete config().dark_mode;
    return ok("OK");
  });

  fake.handle("account-update", (request) => {
    const p = params(request);
    let emailChange = "";
    if (p.email_prefs !== undefined) {
      if (!Object.keys(dict(p.email_prefs)).some(ours)) return undefined;
      config().email_prefs = { ...dict(config().email_prefs), ...dict(p.email_prefs) };
      if (p.push_prefs !== undefined) config().push_prefs = { ...dict(config().push_prefs), ...dict(p.push_prefs) };
    } else if (p.pass !== undefined) {
      if (p.old_pass !== state.password) return rpcError("Old password is incorrect");
      state.password = String(p.pass);
    } else if (p.addEmail) {
      if (!user().sso && p.old_pass !== state.password) return rpcError("Incorrect password");
      state.pending.push(String(p.addEmail));
      emailChange = String(p.addEmail);
    } else {
      const email = String(p.email ?? "");
      if (email !== user().email) {
        if (p.old_pass !== state.password) return rpcError("Incorrect password");
        if ((user().emails as string[]).includes(email)) user().email = email;
        else {
          state.pending.push(email);
          emailChange = email;
        }
      }
      if (typeof p.name === "string") user().name = p.name;
    }
    return ok({ ...structuredClone(user()), email_change: emailChange });
  });

  fake.handle("account-topbar-color", (request) => {
    const { network_id, color } = params(request);
    if (!ours(network_id)) return undefined;
    config().topbar_colors = { ...dict(config().topbar_colors), [String(network_id)]: color };
    return ok("OK");
  });
  fake.handle("account-push-settings", (request) => {
    const { no_qa_push, no_career_msg_push } = params(request);
    Object.assign(config(), { no_qa_push, no_career_msg_push });
    return ok("OK");
  });

  fake.handle("account-remove-email", (request) => {
    const email = params(request).email;
    if (email === user().email) return rpcError("You cannot remove your primary email");
    user().emails = (user().emails as string[]).filter((one) => one !== email);
    return answer();
  });
  fake.handle("account-remove-photo", () => {
    Object.assign(user(), { photo: "", photo_url: null });
    return answer();
  });
  fake.handle("account-upload-photo", (request) => {
    const fields = dict(request.body);
    const file = dict(fields.photo);
    if (request.query.uid !== ME || fields.uid !== ME) return rpcError("Request not valid");
    Object.assign(user(), { photo: `fakephoto_${String(file.filename)}`, photo_url: `https://cdn-uploads.piazza.com/photos/${ME}/${String(file.filename)}` });
    return answer();
  });

  fake.handle("account-drop", (request) => {
    const nid = params(request).nid;
    if (!ours(nid)) return undefined;
    if (!networkOf(nid)) return rpcError("You are not enrolled in this class");
    state.user.networks = networks().filter((one) => one.id !== nid);
    return ok("OK");
  });
  fake.handle("account-make-inactive", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    const net = networkOf(p.id);
    if (!net) return rpcError("Unknown network");
    if (!dict(user().can_admin)[String(p.id)]) return rpcError("You are not an instructor of this class");
    net.status = p.status;
    net.config = { ...dict(net.config), ...dict(p.config) };
    return { body: { result: [], error_codes: [], error: null, aid: "fakeaid0000006" } };
  });

  fake.handle("account-verify-codes", (request) => {
    const codes = dict(params(request).codes);
    if (!Object.keys(codes).some(ours)) return undefined;
    return ok({ invalid_codes: Object.entries(codes).filter(([, code]) => code !== ACCESS_CODE).map(([nid]) => nid) });
  });
  fake.handle("account-join", (request) => {
    const p = params(request);
    if (![...((p.nids as string[]) ?? []), ...((p.nids_ta as string[]) ?? []), ...((p.nids_prof as string[]) ?? [])].some(ours)) return undefined;
    const roles: Array<[unknown, number, string]> = [
      ...((p.nids as string[]) ?? []).map((nid): [unknown, number, string] => [nid, 0, "student"]),
      ...((p.nids_ta as string[]) ?? []).map((nid): [unknown, number, string] => [nid, 5, "ta"]),
      ...((p.nids_prof as string[]) ?? []).map((nid): [unknown, number, string] => [nid, 10, "professor"]),
    ];
    const template = networks()[0] ?? dict((templateUser().networks as Dict[])[0]);
    for (const [nid, level, role] of roles) {
      const found = state.catalog.flatMap((course) => Object.entries(dict(course.terms)).map(([term, one]) => ({ course, term, one: dict(one) }))).find((one) => one.one.id === nid);
      if (!found) return rpcError("Unknown network");
      if (/code/.test(String(found.one.auto_join)) && dict(p.codes)[String(nid)] !== ACCESS_CODE) return rpcError("Invalid access code");
      networks().push(network(template, String(nid), String(found.course.cn), String(found.course.n), found.term, "active"));
      if (level) user().can_admin = { ...dict(user().can_admin), [String(nid)]: level };
      config().roles = { ...dict(config().roles), [String(nid)]: role };
    }
    return ok("IS_REG");
  });

  fake.handle("account-accept-tos", () => {
    state.tosAccepted = true;
    return ok("OK");
  });
  fake.handle("account-opt-in", () => {
    if (!state.tosAccepted) return rpcError("Please accept the terms of service first");
    config().published = true;
    return ok("OK");
  });
  fake.handle("account-opt-out", () => {
    config().published = false;
    return ok("OK");
  });
  fake.handle("account-event-emails", (request) => {
    const prefs = dict(config().email_prefs);
    prefs.careers = { ...dict(prefs.careers), no_events: params(request).turn_off };
    return ok("OK");
  });

  fake.handle("account-logout", () => {
    state.loggedOut++;
    return ok("OK");
  });
  fake.handle("account-bug-report", (request) => {
    state.bugReports.push(params(request));
    return ok("OK");
  });
  fake.handle("account-licence", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!networkOf(p.nid)) return rpcError("Unknown network");
    const stripe = p.invoice === true ? { invoice_id: "in_fake0000000001" } : { session_id: "cs_test_fake0000000001" };
    return ok({ license: { payments: { kfakepayment01: { stripe } } } });
  });

  return state;
}
