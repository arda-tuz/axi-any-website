import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, rpcError, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The instr-stats group's part of the fake Piazza: an invented instructor whose class page (`window.USER`)
 * carries five classes, the numbers of Class at a Glance (`network.get_instructor_stats`), the rest of a
 * long feed (`network.get_my_feed`), the Statistics tab (`network.get_stats`, only with the licence), its
 * exports (`/class_statistics_zip`, the poll participation link, `network.export_class`) and the class
 * report page.
 *
 * Every value is invented; the account is the site fixtures' test account (ktest0000000001). A test reads
 * and changes the state with `world.stateOf<StatsState>("instr-stats")`. Only the classes invented here are
 * answered by these handlers; another group's class falls back to the fixture.
 *
 * Not seen on the site, chosen here: what the statistics requests answer in a class without the licence
 * (an error), the export's answer (a zip by default, as the route's name says; a test can switch it to a
 * CSV), the poll participation answer (a CSV) and the report page (an invented document).
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const PAID = "kinststat001"; // DEN 501, professor, statistics licence, three posts (two unread), two ended Live Q&A sessions
export const LOCKED = "kinststat002"; // DEN 502, professor, no statistics licence (as the write class)
export const STUDENT = "kinststat003"; // BIO 230, the account is a student
export const EMPTY = "kinststat004"; // DEN 504, TA, inactive (private posts allowed), no posts, followups card off, a running session, licence, no activity
export const LONG = "kinststat005"; // DEN 505, professor, 30 posts: the page's first part has 20 and says more

export const MY_EMAIL = "instructor@example.edu";

export interface ExportCall {
  api: unknown;
  name: unknown;
  nid: unknown;
  params: Dict;
  contentType: string;
}

export interface StatsState {
  user: Dict;
  /** The posts of each class, newest first, as the feed answers them. */
  feeds: Record<string, Dict[]>;
  /** How many posts the class page carries before it says `more`. */
  firstPart: number;
  /** The Live Q&A state of each class (`feed_prefetch.live`). */
  live: Record<string, Dict>;
  /** network.get_instructor_stats of each class. */
  numbers: Record<string, Dict>;
  /** network.get_stats of each class with the licence. */
  stats: Record<string, Dict>;
  /** What /class_statistics_zip answers: a zip (the default) or a CSV. */
  exportAnswer: "zip" | "csv";
  exports: ExportCall[];
  pollDays: string[];
  exportedClasses: string[];
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});

const TEMPLATE = dict(readSpot(String(dict(fixtureOf("instr-stats.class-page").response).body), { variable: "USER" }));
const NET = dict((TEMPLATE.networks as Dict[])[0]);
const ITEM = dict((dict(TEMPLATE.feed_prefetch).feed as Dict[])[0]);
const MORE_BODY = dict(dict(fixtureOf("instr-stats.network.get_my_feed").response).body);

function post(nid: string, nr: number, subject: string, isNew: boolean): Dict {
  return { ...structuredClone(ITEM), id: `kinstpost${String(nr).padStart(4, "0")}${nid.slice(-1)}`, nr, nid, subject, is_new: isNew, type: "question", status: "active" };
}

function freshFeeds(): Record<string, Dict[]> {
  return {
    [PAID]: [post(PAID, 3, "deneme hoca odev 2", true), post(PAID, 2, "deneme hoca odev 1", false), post(PAID, 1, "deneme hoca hos geldiniz", true)],
    [LOCKED]: [post(LOCKED, 1, "deneme hoca", false)],
    [STUDENT]: [post(STUDENT, 1, "Sample question", true)],
    [EMPTY]: [],
    // 30 posts, newest first; every fifth is unread: 2 of them in the first 20, 2 more after.
    [LONG]: Array.from({ length: 30 }, (_, i) => post(LONG, 30 - i, `deneme hoca ${30 - i}`, (30 - i) % 5 === 0)),
  };
}

function freshLive(): Record<string, Dict> {
  const session = (id: string, start: string, hours: number) => ({ uid: ME, start, end: Date.parse(start) + hours * 3600_000, id });
  return {
    [PAID]: { sessions: { l0: session("l0", "2026-12-01T09:00:00Z", 1), l1: session("l1", "2026-12-08T09:30:00Z", 2) } },
    [LOCKED]: {},
    [STUDENT]: {},
    [EMPTY]: { sessions: { l0: session("l0", "2026-12-21T20:00:00Z", 24) }, current: "l0" },
    [LONG]: {},
  };
}

function numbers(total: number, unansweredQ: number, unansweredF: number, responseTime: number | null): Dict {
  return {
    total_posts: total,
    unanswered_questions_on_timer: 0,
    unanswered_questions: unansweredQ,
    unanswered_questions_on_timer_due: 0,
    total_contributions: total * 2,
    instructors_response: 4,
    response_time: responseTime,
    students_response: 7,
    unanswered_followups: unansweredF,
  };
}

function freshNumbers(): Record<string, Dict> {
  return {
    [PAID]: numbers(3, 1, 2, 5400),
    [LOCKED]: numbers(1, 0, 1, 45),
    [STUDENT]: numbers(1, 1, 0, null),
    [EMPTY]: { ...numbers(0, 0, 0, null), total_contributions: 0, instructors_response: 0, students_response: 0 },
    [LONG]: numbers(30, 0, 0, 0),
  };
}

const person = (name: string, email: string, extra: Dict): Dict => ({ name, email, ...extra });

function freshStats(): Record<string, Dict> {
  const users = [1, 2, 3, 4, 5, 6].map((n) => person(`Sample Student ${n}`, `student${n}@example.edu`, { days: n, views: n * 3, posts: n > 1 ? n - 1 : 0 }));
  return {
    [PAID]: {
      network: { total_content_stud: 9 },
      total: { questions: 3, posts: 6, anon_pool: 1, i_answers: 4, response_time: 5400 },
      daily: [
        { raw_day: "20261219", users: 2, posts: 1 },
        { raw_day: "20261220", users: 3, posts: 2 },
        { raw_day: "20261221", users: 1, posts: 0 },
      ],
      top_users: [person("Sample Student 6", "student6@example.edu", { posts: 5, days: 6 }), person("Sample Student 5", "student5@example.edu", { posts: 4, days: 5 })],
      top_askers: [person("Sample Student 6", "student6@example.edu", { asks: 2 })],
      top_good_q: [],
      top_answerers: [person("Sample Student 5", "student5@example.edu", { answers: 3 })],
      top_good_a: [],
      top_listeners: [person("Sample Student 4", "student4@example.edu", { views: 12 })],
      profs: [person("Sample Instructor", MY_EMAIL, { days: 9, views: 30, posts: 4 })],
      users,
    },
    [EMPTY]: { network: { total_content_stud: 0 }, total: { questions: 0, posts: 0, anon_pool: 0, i_answers: 0 }, daily: [], top_users: [], top_askers: [], top_good_q: [], top_answerers: [], top_good_a: [], top_listeners: [], profs: [], users: [] },
  };
}

function network(id: string, course: string, name: string, extra: { users?: number; status?: string; allowStats?: boolean; config?: Dict; folders?: string[] }): Dict {
  const licensing = { ...structuredClone(dict(NET.licensing)), type: "donation", license_required: true, days_to_expire: 21, show_contribution: true, how: {}, ...(extra.allowStats ? { allow_stats: true } : {}) };
  return {
    ...structuredClone(NET),
    id,
    course_number: course,
    name,
    term: "Spring 2027",
    my_name: `${course}: ${name}`,
    status: extra.status ?? "active",
    user_count: extra.users ?? 1,
    prof_hash: { [ME]: 1 },
    licensing,
    folders: extra.folders ?? ["hw1", "hw2", "exam"],
    config: { ...structuredClone(dict(NET.config)), seen_message: [], locks: [], disable_followup_resolve: false, inactive_private: false, inactive_block: false, ...extra.config },
  };
}

function freshUser(): Dict {
  return {
    ...structuredClone(TEMPLATE),
    id: ME,
    name: "Sample Instructor",
    email: MY_EMAIL,
    emails: [MY_EMAIL],
    networks: [
      network(PAID, "DEN 501", "deneme 501", { users: 9, allowStats: true }),
      network(LOCKED, "DEN 502", "deneme 502", { users: 1 }),
      network(STUDENT, "BIO 230", "Sample Biology", { users: 120 }),
      network(EMPTY, "DEN 504", "deneme 504", { users: 0, status: "inactive", allowStats: true, config: { disable_followup_resolve: true, inactive_private: true } }),
      network(LONG, "DEN 505", "deneme 505", { users: 31 }),
    ],
    can_admin: { [PAID]: 15, [LOCKED]: 15, [EMPTY]: 5, [LONG]: 10 },
    config: { ...structuredClone(dict(TEMPLATE.config)), feed: { ...dict(dict(TEMPLATE.config).feed), sort: "updated" } },
  };
}

const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000071" } });
const ours = (nid: unknown): boolean => /^kinststat\d{3}$/.test(String(nid));
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);
const html = (body: string): FakeResponse => ({ status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body });

export default function install(fake: Fake): StatsState {
  const state: StatsState = {
    user: freshUser(),
    feeds: freshFeeds(),
    firstPart: 20,
    live: freshLive(),
    numbers: freshNumbers(),
    stats: freshStats(),
    exportAnswer: "zip",
    exports: [],
    pollDays: [],
    exportedClasses: [],
    reset: () =>
      Object.assign(state, { user: freshUser(), feeds: freshFeeds(), firstPart: 20, live: freshLive(), numbers: freshNumbers(), stats: freshStats(), exportAnswer: "zip", exports: [], pollDays: [], exportedClasses: [] }),
  };
  const networkOf = (nid: unknown): Dict | undefined => (state.user.networks as Dict[]).find((one) => one.id === nid);
  const teaches = (nid: unknown): boolean => Number(dict(state.user.can_admin)[String(nid)] ?? 0) > 0;
  const licensed = (nid: unknown): boolean => dict(networkOf(nid)?.licensing).allow_stats === true;
  const nidOf = (request: FakeRequest): string => request.path.split("/").at(-1) ?? "";

  /** The class page: window.USER with the class's first part of the feed and its Live Q&A state. */
  function document(nid: string): string {
    const feed = state.feeds[nid] ?? [];
    const user = {
      ...state.user,
      last_network: nid,
      feed_prefetch: { ...dict(state.user.feed_prefetch), feed: structuredClone(feed.slice(0, state.firstPart)), more: feed.length > state.firstPart, live: structuredClone(state.live[nid] ?? {}), tags: { ...dict(dict(state.user.feed_prefetch).tags), instructor: networkOf(nid)?.folders } },
    };
    return [
      '<!DOCTYPE html><html><head><meta charset="utf-8">',
      `<meta name="csrf_token" content="${SESSION.csrf}" />`,
      '<title>Piazza</title></head><body><div id="react_root"></div>',
      `<script>const USER = ${JSON.stringify(user)};</script>`,
      "</body></html>",
    ].join("\n");
  }

  fake.allowAnonymous(["instr-stats.class-page", "instr-stats.stats_report", "instr-stats.bulk_poll_statistics"]);
  fake.handle("instr-stats.class-page", (request): FakeResponse | undefined => {
    const nid = nidOf(request);
    if (!ours(nid)) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    if (!networkOf(nid)) return { status: 302, headers: { location: "/class" }, body: "" };
    return html(document(nid));
  });

  fake.handle("instr-stats.network.get_instructor_stats", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!networkOf(p.nid)) return rpcError("Not enrolled");
    return ok(structuredClone(state.numbers[String(p.nid)]));
  });

  fake.handle("instr-stats.network.get_my_feed", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const feed = state.feeds[String(p.nid)] ?? [];
    const offset = Number(p.offset ?? 0);
    const limit = Number(p.limit ?? 170);
    return ok({ ...structuredClone(dict(MORE_BODY.result)), feed: structuredClone(feed.slice(offset, offset + limit)), more: feed.length > offset + limit, sort: String(p.sort ?? "") });
  });

  fake.handle("instr-stats.network.get_stats", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!licensed(p.nid)) return rpcError("This feature is not available in your class");
    return ok(structuredClone(state.stats[String(p.nid)] ?? {}));
  });

  fake.handle("instr-stats.network.export_class", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!teaches(p.nid) || !licensed(p.nid)) return rpcError("This feature is not available in your class");
    state.exportedClasses.push(String(p.nid));
    return ok("OK");
  });

  // The exports: JSON sent as text, as the page's XHR does. The answer: a zip, or a CSV when a test asks for one.
  fake.handle("instr-stats.class_statistics_zip", (request): FakeResponse | undefined => {
    let sent: Dict;
    try {
      sent = dict(JSON.parse(String(request.body ?? "")));
    } catch {
      return { status: 400, headers: { "content-type": "text/plain" }, body: "Bad request" };
    }
    if (!ours(sent.nid)) return undefined;
    state.exports.push({ api: sent.api, name: sent.name, nid: sent.nid, params: dict(sent.params), contentType: String(request.headers["content-type"] ?? "") });
    if (!teaches(sent.nid) || !licensed(sent.nid)) return { status: 403, headers: { "content-type": "text/plain" }, body: "This feature is not available in your class" };
    const base = `${String(networkOf(sent.nid)?.course_number ?? "").toLowerCase().replace(/\s+/g, "")}_${String(sent.name)}`;
    if (state.exportAnswer === "csv") {
      return { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${base}.csv"` }, body: "name,email,posts\nSample Student 6,student6@example.edu,5\nSample Student 5,student5@example.edu,4\n" };
    }
    return { status: 200, headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${base}.zip"` }, body: Buffer.from("PK\u0003\u0004invented zip bytes\u0000\u0001", "latin1") };
  });

  fake.handle("instr-stats.bulk_poll_statistics", (request): FakeResponse | undefined => {
    const nid = nidOf(request);
    if (!ours(nid)) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    state.pollDays.push(String(request.query.day ?? ""));
    return { status: 200, headers: { "content-type": "text/csv", "content-disposition": `attachment; filename="${nid}_polls.csv"` }, body: "poll,question,answer,votes\n@4,deneme hoca anket,A,3\n" };
  });

  fake.handle("instr-stats.stats_report", (request): FakeResponse | undefined => {
    const nid = nidOf(request);
    if (!ours(nid)) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    const net = networkOf(nid);
    return html(
      [
        "<!DOCTYPE html><html><head><title>Class Report</title><style>td{padding:2px}</style></head><body>",
        `<h1>${String(net?.course_number)} Class Report</h1>`,
        "<p>Total posts: 3</p>",
        "<table><tr><th>Name</th><th>Posts</th></tr><tr><td>Sample Student 6</td><td>5</td></tr></table>",
        "<script>var hidden = 1;</script>",
        "</body></html>",
      ].join("\n"),
    );
  });

  return state;
}
