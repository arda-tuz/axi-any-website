import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The careers group's part of the fake Piazza: the account page (for the Employers menu of three invented
 * classes), the menu's unread badge, the Piazza Employer Network's page (its companies, the account's
 * network profile, the events it RSVP'd), Upcoming Events, Messages, and the profile's two writes.
 *
 * Every value is invented (fixtures/careers.*.json); the account is the site fixtures' test account
 * (ktest0000000001). A test reads and changes the state with `world.stateOf<CareersState>("careers")`.
 * The account page and the network's page have no id in their address: the careers tests select these
 * fixtures over the other groups' (`world.fake.select`), and the handlers answer whenever they are chosen.
 *
 * Chosen here, not seen on the site: what update_profile answers (the profile), what
 * update_profile_settings answers ("OK"), and a conversation's fields (the page's code reads them).
 */

type Dict = Record<string, unknown>;

export const STUDENT_CLASS = "kcareers000001"; // CAR 101, the account is a student: the menu is there
export const PROF_CLASS = "kcareers000002"; // CAR 201, the account is its professor: no menu
export const TA_CLASS = "kcareers000003"; // CAR 301, the account is a TA: no menu

export interface CareersState {
  user: Dict;
  unread: number;
  companies: Dict;
  active: Dict;
  profile: Dict;
  following: string[];
  visas: Dict[];
  roles: Dict;
  events: Dict[];
  inbox: Dict[];
  outbox: Dict[];
  /** The params of every update_profile and update_profile_settings, in order. */
  profileWrites: Dict[];
  settingsWrites: Dict[];
  /** The students of the network (cards), in its order; the first two come with the list, the rest by their ids. */
  students: Dict[];
  /** Every search query, every tag change and every connect, in order. */
  queries: string[];
  tagWrites: Dict[];
  connects: string[];
  /** The company pages by internal id, the open roles, the older postings, and every message sent, in order. */
  pages: Dict;
  roleposts: Dict[];
  posts: Dict[];
  messagesSent: Dict[];
  /** What the site makes of a save before it keeps it (a site that drops a value). */
  onSet: (set: Dict) => Dict;
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});
const bodyOf = (name: string): unknown => dict(fixtureOf(name).response).body;

const ACCOUNT_USER = dict(readSpot(String(bodyOf("page-account")), { variable: "USER" }));
const DASHBOARD_HTML = String(bodyOf("careers.dashboard"));
const spot = (name: string): unknown => readSpot(DASHBOARD_HTML, { variable: name });
const EVENTS = dict(bodyOf("careers.events")).result as Dict[];
const CONVERSATIONS = dict(dict(bodyOf("careers.conversations")).result).conversations as Dict[];

function freshUser(): Dict {
  const template = structuredClone(ACCOUNT_USER);
  const network = dict((template.networks as Dict[])[0]);
  const cls = (id: string, course: string, name: string): Dict => ({ ...structuredClone(network), id, course_number: course, name, term: "Spring 2027", status: "active" });
  const config = dict(template.config);
  return {
    ...template,
    id: "ktest0000000001",
    email: "student@example.edu",
    networks: [cls(STUDENT_CLASS, "CAR 101", "Careers Sample"), cls(PROF_CLASS, "CAR 201", "Careers Taught"), cls(TA_CLASS, "CAR 301", "Careers Assisted")],
    can_admin: { [PROF_CLASS]: 15, [TA_CLASS]: 5 },
    config: { ...config, email_prefs: { ...dict(config.email_prefs), careers: {} } },
  };
}

/** Upcoming Events as the fake keeps them: the fixture's two and three more the page leaves out or keeps. */
function freshEvents(): Dict[] {
  const [talk, past] = structuredClone(EVENTS) as [Dict, Dict];
  return [
    talk,
    past,
    // A fair for every company (internal id "all"), third version: the page links its RSVP to /checkin/<id>.
    { ...structuredClone(past), id: "kevt0000000003", title: "deneme Career Fair", internal_id: "all", company_id: undefined, start_date: "2099-02-01T00:00:00.000Z", end_date: "2099-02-01T00:00:00.000Z", start_date_str: "2/1/2099", end_date_str: "2/1/2099", start_time: "", end_time: "", description: "", version: 3, show_at: "2098-12-01T00:00:00.000Z", schools: undefined, location: "Main Hall" },
    // A child of a parent event: the list shows only the parent.
    { ...structuredClone(talk), id: "kevt0000000004", title: "deneme Child Session", config: { is_child: true } },
    // An event of a company that the network's page lists only among its active companies: the page draws no card for it.
    { ...structuredClone(talk), id: "kevt0000000005", title: "deneme Active Only", internal_id: undefined, company_id: "co_kactive000001" },
  ];
}

const html = (body: string): FakeResponse => ({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body });
const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000081" } });
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);
const signedOutPage: FakeResponse = { status: 302, headers: { location: "/" }, body: "" };

/** Set or delete a dotted path ("company.<id>.blocked", "preference.company.location") as the site's update does. */
function setPath(target: Dict, path: string, value: unknown, remove: boolean): void {
  const keys = path.split(".");
  let at = target;
  for (const key of keys.slice(0, -1)) {
    if (!at[key] || typeof at[key] !== "object") at[key] = {};
    at = at[key] as Dict;
  }
  const last = keys.at(-1) as string;
  if (remove) delete at[last];
  else at[last] = value;
}

export default function install(fake: Fake): CareersState {
  const fresh = () => ({
    user: freshUser(),
    unread: 0,
    companies: structuredClone(dict(spot("ALL_COMPANIES"))),
    active: structuredClone(dict(spot("ACTIVE_COMPANIES"))),
    profile: structuredClone(dict(spot("MY_PROFILE"))),
    following: [...((spot("FOLLOWING") as string[] | undefined) ?? [])],
    visas: structuredClone((spot("STUDENT_VISA_STATUSES") as Dict[] | undefined) ?? []),
    roles: structuredClone(dict(spot("STUDENT_ROLES"))),
    events: freshEvents(),
    inbox: structuredClone(CONVERSATIONS),
    outbox: structuredClone(CONVERSATIONS.filter((c) => (c.messages as Dict[]).some((m) => m.mine === true))),
    profileWrites: [] as Dict[],
    settingsWrites: [] as Dict[],
    students: [...(dict(dict(bodyOf("careers.network")).result).list as Dict[]), ...(dict(bodyOf("careers.profiles")).result as Dict[])].map((one) => structuredClone(one)),
    queries: [] as string[],
    tagWrites: [] as Dict[],
    connects: [] as string[],
    pages: { exampleco: structuredClone(dict(dict(bodyOf("careers.company")).result)) } as Dict,
    roleposts: structuredClone(dict(bodyOf("careers.open-roles")).result as Dict[]),
    posts: structuredClone(dict(bodyOf("careers.job-posts")).result as Dict[]),
    messagesSent: [] as Dict[],
    onSet: (set: Dict) => set,
  });
  const state: CareersState = { ...fresh(), reset: () => Object.assign(state, fresh()) };

  /** The account page: its window.USER (with the csrf meta every page has). */
  const accountPage = (): string =>
    ['<!DOCTYPE html><html><head><meta charset="utf-8">', `<meta name="csrf_token" content="${SESSION.csrf}" />`, "<title>Piazza</title></head><body>", `<script>var USER = ${JSON.stringify(state.user)};</script>`, "</body></html>"].join("\n");

  /** The network's page: its inline scripts with the state's companies, profile and RSVPs. */
  const dashboardPage = (): string =>
    [
      '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Piazza Careers</title></head><body ng-app="piazzaCareers">',
      '<script type="text/javascript">',
      `    var ALL_COMPANIES = ${JSON.stringify(state.companies)};`,
      `    var ACTIVE_COMPANIES = ${JSON.stringify(state.active)};`,
      `    var MY_PROFILE = ${JSON.stringify(state.profile)};`,
      `    var FOLLOWING = ${JSON.stringify(state.following)};`,
      "</script>",
      `<script type="text/javascript">\n  var STUDENT_ROLES = ${JSON.stringify(state.roles)};\n  var STUDENT_VISA_STATUSES = ${JSON.stringify(state.visas)};\n</script>`,
      "</body></html>",
    ].join("\n");

  fake.allowAnonymous(["page-account", "careers.dashboard"]);
  fake.handle("page-account", (request) => (signedIn(request) ? html(accountPage()) : signedOutPage));
  fake.handle("careers.dashboard", (request) => (signedIn(request) ? html(dashboardPage()) : signedOutPage));
  fake.handle("careers.unread", () => ok(state.unread));
  fake.handle("careers.events", () => ok(structuredClone(state.events)));

  fake.handle("careers.conversations", (request) => {
    const p = params(request);
    const box = p.box_type === "outbox" ? state.outbox : state.inbox;
    const key = p.box_type === "outbox" ? "last_mine" : "last_other";
    const sorted = [...box].sort((a, b) => Number(b[key]) - Number(a[key]));
    const below = p.updated_before === undefined ? sorted : sorted.filter((c) => Number(c[key]) < Number(p.updated_before));
    const limit = Number(p.limit ?? 20);
    return ok({ total: box.length, unread: state.inbox.filter((c) => c.unread === true).length, conversations: structuredClone(below.slice(0, limit)) });
  });

  fake.handle("careers.update-profile", (request) => {
    const p = params(request);
    state.profileWrites.push(structuredClone(p));
    for (const [path, value] of Object.entries(state.onSet(dict(p.set)))) setPath(state.profile, path, structuredClone(value), false);
    for (const path of Object.keys(dict(p.unset))) setPath(state.profile, path, undefined, true);
    return ok(structuredClone(state.profile));
  });

  fake.handle("careers.update-settings", (request) => {
    const p = params(request);
    state.settingsWrites.push(structuredClone(p));
    const settings = dict(state.profile.profile_settings);
    if (p.students_view_settings !== undefined) settings.students_view_settings = structuredClone(p.students_view_settings);
    if (p.companies_view_settings !== undefined) settings.companies_view_settings = structuredClone(p.companies_view_settings);
    if (p.resume_visible_to_students !== undefined) settings.resume_visible_to_students = p.resume_visible_to_students;
    state.profile.profile_settings = settings;
    return ok("OK");
  });

  fake.handle("careers.update-tags", (request) => {
    const p = params(request);
    state.tagWrites.push(structuredClone(p));
    const [add, pull] = [p.add as string[], p.pull as string[]];
    const tags = (state.profile.tags as string[]).filter((tag) => !pull.includes(tag));
    state.profile.tags = [...tags, ...add.filter((tag) => !tags.includes(tag))];
    return ok("OK");
  });
  fake.handle("careers.upload-resume", () => {
    state.profile.resume = bodyOf("careers.upload-resume");
    return { body: String(state.profile.resume) };
  });
  fake.handle("careers.upload-picture", () => {
    state.profile.profile_pic = structuredClone(dict(bodyOf("careers.upload-picture")));
    return { body: state.profile.profile_pic };
  });
  fake.handle("careers.crop-picture", (request) => {
    const area = dict(params(request).cropArea);
    state.profile.profile_pic = { ...dict(state.profile.profile_pic), large: `https://cdn-uploads.piazza.com/photos/ktest0000000001/large-${String(area.x)}-${String(area.y)}-${String(area.w)}.png` };
    return ok(structuredClone(state.profile.profile_pic));
  });

  // The Network tab, its search (the fake finds every student of the state) and the profile dialog.
  const listOf = (students: Dict[]): Dict => ({ total: students.length, list: structuredClone(students.slice(0, 2)), uids: students.slice(2).map((one) => one.user_id) });
  fake.handle("careers.network", (request) => ok({ tab: params(request).from, ...listOf(params(request).from === "explicit" ? [] : state.students) }));
  for (const id of ["careers.search-network", "careers.search-all"]) {
    fake.handle(id, (request) => {
      state.queries.push(String(params(request).query));
      return ok({ query: params(request).query, ...listOf(state.students) });
    });
  }
  fake.handle("careers.profiles", (request) => ok(structuredClone(state.students.filter((one) => (params(request).uids as string[]).includes(String(one.user_id))))));
  fake.handle("careers.student", (request) => {
    const id = params(request).user_id;
    if (id === state.profile.user_id) return ok({ photo_url: null, ...structuredClone(state.profile) });
    const found = state.students.find((one) => one.user_id === id);
    return ok(found ? { ...structuredClone(dict(dict(bodyOf("careers.student")).result)), ...structuredClone(found) } : null);
  });
  fake.handle("careers.connect", (request) => {
    const id = String(params(request).user_id);
    state.connects.push(id);
    const links = dict(state.profile.connect);
    const received = (links.requestsReceived as string[] | undefined) ?? [];
    state.profile.connect = received.includes(id)
      ? { ...links, requestsReceived: received.filter((one) => one !== id), confirmed: [...((links.confirmed as string[] | undefined) ?? []), id] }
      : { ...links, requestsSent: [...((links.requestsSent as string[] | undefined) ?? []), id] };
    return ok("OK");
  });

  // The buttons of the screens (actions.ts).
  const toggled = (kept: unknown, id: string, off: boolean): string[] => {
    const rest = ((kept as string[] | undefined) ?? []).filter((one) => one !== id);
    return off ? rest : [...rest, id];
  };
  fake.handle("careers.company", (request) => ok(structuredClone(state.pages[String(params(request).internal_id)] ?? null)));
  fake.handle("careers.follow", (request) => {
    state.profile.following = toggled(state.profile.following, String(params(request).internal_id), params(request).unfollow === true);
    return ok("OK");
  });
  fake.handle("careers.hide", (request) => {
    state.profile.hidden = toggled(state.profile.hidden, String(params(request).id), params(request).unhide === true);
    return ok("OK");
  });
  fake.handle("careers.upvote", (request) => {
    const p = params(request);
    const alum = dict(dict(dict(state.pages[String(p.internal_id)]).alumni)[String(p.alum_id)]);
    const answer = (alum.answers as Dict[])[Number(p.index)] as Dict;
    answer.upvoted_users = toggled(answer.upvoted_users, String(state.profile.user_id), p.downvote === true);
    answer.upvotes = Number(answer.upvotes) + (p.downvote === true ? -1 : 1);
    return ok({ upvotes: answer.upvotes, upvoted_users: answer.upvoted_users, [p.downvote === true ? "downvoted" : "upvoted"]: true, id: `${String(p.internal_id)}_${String(p.alum_id)}_${String(p.index)}` });
  });
  for (const id of ["careers.rsvp", "careers.rsvp-v2"]) {
    fake.handle(id, (request) => {
      state.following = toggled(state.following, String(params(request).event_id), params(request).unfollow === true);
      return ok("OK");
    });
  }
  const boxes = (): Dict[] => [...state.inbox, ...state.outbox];
  const withOther = (id: unknown): Dict[] => boxes().filter((one) => one.secondary_user_id === id);
  for (const id of ["careers.reply-employer", "careers.reply-campaign", "careers.message-student"]) {
    fake.handle(id, (request) => {
      const p = params(request);
      state.messagesSent.push(structuredClone(p));
      const message = { user_id: String(state.profile.user_id), name: String(state.profile.name), affiliation: String(state.profile.school), content: p.content, mine: true, date_long: 4102531200000, ...(p.attachment_url ? { attachment_url: p.attachment_url, attachment_name: p.attachment_name } : {}) };
      const found = withOther(p.secondary_id);
      for (const one of found) one.messages = [...(one.messages as Dict[]), message];
      return ok(structuredClone(found[0] ?? { ...structuredClone(CONVERSATIONS[0] as Dict), secondary_user_id: p.secondary_id, messages: [message] }));
    });
  }
  fake.handle("careers.message-attachment", () => ({ body: bodyOf("careers.message-attachment") }));
  fake.handle("careers.message-read", (request) => {
    for (const one of withOther(params(request).secondary_id)) one.unread = false;
    return ok("OK");
  });
  fake.handle("careers.message-spam", (request) => {
    for (const one of withOther(params(request).secondary_id)) one.spam = params(request).status === "spam";
    return ok("OK");
  });
  fake.handle("careers.message-block", (request) => {
    for (const one of boxes()) if (dict(one.secondary_user).company_id === params(request).company_id) one.can_message = params(request).status;
    return ok("OK");
  });
  fake.handle("careers.open-roles", () => ok(structuredClone(state.roleposts)));
  fake.handle("careers.job-posts", () => ok(structuredClone(state.posts)));
  fake.handle("careers.job-resume", (request) => {
    const id = String(dict(request.body).role_id);
    const role = state.roleposts.find((one) => one.id === id) as Dict;
    state.profile.company = { ...dict(state.profile.company), [String(role.company_id)]: { open_roles: { [id]: { resume: true } } } };
    return { body: "OK" };
  });

  return state;
}
