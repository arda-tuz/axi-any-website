import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { feedOf, rpcError, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The class-extra group's part of the fake Piazza: three invented classes and the requests of
 * statistics, groups, polls, the reading list, Live Q&A and the teammate search, answering as the
 * real site does (seen live in the write class on 2026-12-21, or read from the qa and
 * class_profile bundles where no live instance exists; docs/api-notes.md says which):
 *
 * - the class pages carry `USER = {...};` with the account's classes (their groups, whether
 *   students may join them, their licence), its role in each (`can_admin`) and its groups
 *   (`config.feed_groups`, holding other audiences too, with repeats, as the real one does);
 * - `network.filter_feed` answers the Live Q&A filter with the class's sessions, the Reading List
 *   with each entry's `mr`/`mrp`/`mrx`/`mru`, and the Unread and Updated lists of the read guard;
 * - `content.get` marks a post read (it leaves both lists), `content.mark_unread` puts it back;
 * - a vote answers the poll's new data; an upvote, a confirmation and the teammate writes "OK"
 *   (add_group the new id, add_response the response's id); Join and Drop Group answer {};
 * - a class this group does not know is refused with "Unknown network"; a request about an id that
 *   is not one of this group's (`kcx...`) is left to the fixture's own answer, for another group.
 *
 * Every value here is invented. The user ids are the site's users fixture's (the signed-in test
 * account is ktest0000000001). A test reads the state with `world.stateOf<ExtraState>("class-extra")`.
 */

type Dict = Record<string, unknown>;

export const STUDENT = "kcxstudclass1";
export const INSTRUCTOR = "kcxinstclass1";
export const EMPTY = "kcxemptclass1";
export const OTHER_CLASS = "kcxothrclass1";
export const ME = "ktest0000000001";
export const OTHER = "ktest0000000002";
export const PROF = "ktest0000000009";

/** Group ids are `<random>_<class id>`, as the real ones. */
export const GROUP_A = `kcxgroupaaaa1_${STUDENT}`;
export const GROUP_B = `kcxgroupbbbb1_${STUDENT}`;
export const GROUP_C = `kcxgroupcccc1_${STUDENT}`;
export const GROUP_I = `kcxgroupiiii1_${INSTRUCTOR}`;

const T0 = "2026-12-01T09:00:00Z";
const T1 = "2026-12-02T10:30:00Z";

export interface Poll {
  answers: Array<{ id: string; text: string; deleted?: boolean }>;
  explanation: string;
  has_voted: string[];
  /** Per choice: the number of votes, or the voters' ids when the poll names them (not anonymous). */
  result: Record<string, number | string[]>;
  total_votes: number;
  config: Dict;
}

export interface Post {
  id: string;
  nr: number;
  type: string;
  subject: string;
  content: string;
  folders: string[];
  uid: string;
  created: string;
  updated: string;
  feed_groups?: string;
  live?: string;
  upvotes?: number;
  my_upvote?: boolean;
  live_closed?: boolean;
  mr?: number;
  mrp?: number | null;
  mrx?: number | null;
  mru?: number | null;
  poll?: Poll;
}

export interface ExtraClass {
  nid: string;
  /** `can_admin` of the account in this class: 0 student, 15 professor. */
  role: number;
  sections: Array<{ id: string; name: string }>;
  allowEnroll: number;
  licensing: Dict;
  stats: Dict;
  posts: Post[];
  unread: Set<string>;
  updated: Set<string>;
  live: { sessions: Record<string, { uid: string; start: string; end: number; id: string }>; current?: string };
  teammates: Dict[];
}

export interface ExtraState {
  classes: Record<string, ExtraClass>;
  /** The account's `config.feed_groups`: its groups and other audiences, with a repeat, as the real one. */
  feedGroups: string[];
  sort: string;
  /** Every `content.get`, as `<nid> <cid>`. */
  opened: string[];
  nextId: number;
}

const HOUR = 3_600_000;

function stats(): Dict {
  return {
    network: { total_content_stud: 6 },
    total: { questions: 12, posts: 40, anon_pool: 2, i_answers: 7, response_time: 5400 },
    daily: [
      { raw_day: "20261201", users: 3, posts: 2 },
      { raw_day: "20261202", users: 5, posts: 4 },
      { raw_day: "20261203", users: 4, posts: 1 },
      { raw_day: "20261204", users: 2, posts: 0 },
    ],
    top_users: [
      { name: "Sample Student", posts: 9, days: 4 },
      { name: "Other Student", posts: 5, days: 3 },
    ],
    top_askers: [
      { name: "Other Student", email: "other@example.com", asks: 3 },
      { name: "Sample Student", email: "student@example.com", asks: 4 },
    ],
    top_good_q: [{ name: "Sample Student", email: "student@example.com", good_q: 2 }],
    top_answerers: [{ name: "Other Student", email: "other@example.com", answers: 6 }],
    top_good_a: [],
    top_listeners: [{ name: "Sample Student", email: "student@example.com", views: 30 }],
    profs: [{ name: "Sample Instructor", email: "instructor@example.com", days: 4, views: 25, posts: 8 }],
    users: [
      { name: "Sample Student", email: "student@example.com", days: 4, views: 30, posts: 9 },
      { name: "Other Student", email: "other@example.com", days: 3, views: 12, posts: 5 },
    ],
  };
}

export function freshState(now = Date.now()): ExtraState {
  const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  const recent = iso(now - 2 * HOUR);
  // Live questions are asked while their session runs (l1 started half an hour ago).
  const inSession = iso(now - 10 * 60_000);
  const poll = (open: boolean, extra: Dict = {}): Poll => ({
    answers: [
      { id: "kcxchoice0001", text: "Monday" },
      { id: "kcxchoice0002", text: "Tuesday" },
      { id: "kcxchoice0003", text: "Dropped day", deleted: true },
      { id: "kcxchoice0004", text: "Friday" },
    ],
    explanation: "<p>Monday won.</p>",
    has_voted: [],
    result: { kcxchoice0001: 3, kcxchoice0002: 1, kcxchoice0004: 0 },
    total_votes: 4,
    config: { multiple_selections: 0, revote: 1, close_after: 48, always_open: 0, show_results: "", anonymous: "yes", unpublished: 0, poll_is_closed: open ? 0 : 1, ...extra },
  });
  const post = (nr: number, type: string, subject: string, extra: Partial<Post> = {}): Post => ({
    id: `kcxpost${String(nr).padStart(6, "0")}`,
    nr,
    type,
    subject,
    content: `<p>${subject}: sample text.</p>`,
    folders: ["other"],
    uid: PROF,
    created: T0,
    updated: T1,
    ...extra,
  });
  const student: ExtraClass = {
    nid: STUDENT,
    role: 0,
    sections: [
      { id: GROUP_A, name: "project-a" },
      { id: GROUP_B, name: "project-b" },
      { id: GROUP_C, name: "project-c" },
    ],
    allowEnroll: 1,
    licensing: { type: "licensed", allow_stats: true, allow_new_polls: true },
    stats: stats(),
    posts: [
      post(3, "poll", "Which day for the review session?", { created: recent, updated: recent, poll: poll(true) }),
      post(4, "poll", "Closed poll on the exam room", { poll: { ...poll(false), has_voted: ["kcxchoice0002"] } }),
      post(5, "poll", "Poll nobody answered yet", { created: recent, updated: recent, poll: { ...poll(true, { multiple_selections: 1 }), result: {}, total_votes: 0 } }),
      post(6, "note", "Syllabus (on the reading list)", { mr: 1, mrp: null, mrx: null, mru: null }),
      post(7, "note", "Lab safety rules (required reading)", { mr: 2, mrp: 1, mrx: null, mru: 2 }),
      post(8, "note", "Old reading (expired)", { mr: 1, mrp: null, mrx: Date.parse(T1) - HOUR, mru: null }),
      post(9, "question", "Live question with two upvotes", { live: "l1", upvotes: 2, created: inSession, updated: inSession }),
      post(10, "question", "Live question nobody upvoted", { live: "l1", upvotes: 0, uid: OTHER, created: inSession, updated: inSession }),
      post(11, "question", "Live question with upvotes closed", { live: "l1", upvotes: 5, live_closed: true, created: inSession, updated: inSession }),
      post(12, "question", "Question of the earlier session", { live: "l0", upvotes: 1 }),
      post(13, "note", "Note to project-a", { feed_groups: GROUP_A, folders: ["other", "project-a"] }),
    ],
    unread: new Set(["kcxpost000003", "kcxpost000010"]),
    updated: new Set(),
    live: {
      sessions: {
        l0: { uid: PROF, start: "2026-12-01T15:50:11Z", end: Date.parse("2026-12-01T16:50:11Z"), id: "l0" },
        l1: { uid: PROF, start: iso(now - HOUR / 2), end: now + HOUR / 2, id: "l1" },
      },
      current: "l1",
    },
    teammates: [
      { _id: "kcxteam000001", created_at: "2026-12-02T08:00:00Z", network_id: STUDENT, user_id: OTHER, status: 1, seekers: "5", sought: "", name: "Other Student", email: "other@example.com", about_us: "Two of us, looking for a third for the project.", teammates: "Sample Friend", responses: { kcxresp000001: { user_id: ME, date: "12/2/26", email: "student@example.com", name: "Sample Student", response_text: "I would like to join your team." } } },
      { _id: "kcxteam000002", created_at: "2026-12-03T08:00:00Z", network_id: STUDENT, user_id: ME, status: 1, seekers: "1", sought: "", name: "Sample Student", email: "student@example.com", about_me: "Looking for a partner for the lab work.", teammates: "", responses: {} },
      { _id: "kcxteam000003", created_at: "2026-12-04T08:00:00Z", network_id: STUDENT, user_id: OTHER, status: 0, seekers: "1", sought: "", name: "Other Student", email: "other@example.com", about_me: "Found a team already, thanks.", teammates: "", responses: {} },
    ],
  };
  const instructor: ExtraClass = {
    nid: INSTRUCTOR,
    role: 15,
    sections: [{ id: GROUP_I, name: "section-1" }],
    allowEnroll: 0,
    licensing: { type: "donation", license_required: true, days_to_expire: 21 },
    stats: {},
    posts: [
      post(21, "note", "Reading for week one", { mr: 1, mrp: null, mrx: null, mru: null }),
      post(23, "poll", "Poll with the voters listed", { created: recent, updated: recent, poll: { ...poll(true, { anonymous: "no" }), has_voted: ["kcxchoice0001"], result: { kcxchoice0001: [ME], kcxchoice0002: [], kcxchoice0004: [] }, total_votes: 1 } }),
      post(22, "question", "Question of the ended session", { live: "l0", upvotes: 0, uid: OTHER }),
    ],
    unread: new Set(),
    updated: new Set(),
    live: { sessions: { l0: { uid: ME, start: "2026-12-05T10:00:00Z", end: Date.parse("2026-12-05T11:00:00Z"), id: "l0" } } },
    teammates: [],
  };
  const empty: ExtraClass = {
    nid: EMPTY,
    role: 0,
    sections: [],
    allowEnroll: 0,
    licensing: { type: "licensed", allow_stats: true },
    stats: { network: { total_content_stud: 0 }, total: {}, daily: [], top_users: [], users: [], top_askers: [], top_good_q: [], top_answerers: [], top_good_a: [], top_listeners: [], profs: [] },
    posts: [post(31, "note", "A plain note")],
    unread: new Set(),
    updated: new Set(),
    live: { sessions: {} },
    teammates: [],
  };
  return {
    classes: { [STUDENT]: student, [INSTRUCTOR]: instructor, [EMPTY]: empty },
    feedGroups: [GROUP_A, ME, GROUP_B, `instr_${INSTRUCTOR}`, GROUP_I, GROUP_A],
    sort: "date_desc",
    opened: [],
    nextId: 100,
  };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000004" } });
const ours = (nid: unknown): boolean => typeof nid === "string" && nid.startsWith("kcx");
const unknownNetwork = rpcError("Unknown network");

function userObject(state: ExtraState): Dict {
  const network = (cls: ExtraClass, course: string) => ({
    id: cls.nid,
    course_number: course,
    name: "Sample Extra Class",
    term: "Fall 2026",
    my_name: `${course}: Sample Extra Class`,
    status: "active",
    user_count: 12,
    prof_hash: { [PROF]: 1 },
    folders: ["other", "hw1"],
    licensing: cls.licensing,
    config: { class_sections: { section_list: cls.sections, allow_enroll: cls.allowEnroll } },
  });
  const s = state.classes[STUDENT] as ExtraClass;
  const i = state.classes[INSTRUCTOR] as ExtraClass;
  const e = state.classes[EMPTY] as ExtraClass;
  return {
    id: ME,
    name: "Sample Student",
    email: "student@example.com",
    can_admin: { [INSTRUCTOR]: i.role, [STUDENT]: s.role },
    config: { feed_groups: state.feedGroups, feed: { sort: state.sort } },
    networks: [network(s, "TEST 301"), network(i, "TEST 302"), network(e, "TEST 303")],
    feed_prefetch: { feed: [] },
  };
}

/** A feed item as `network.filter_feed` answers it. */
function feedItem(cls: ExtraClass, post: Post): Dict {
  const isNew = cls.unread.has(post.id);
  const changed = cls.updated.has(post.id);
  return {
    fol: `${post.folders.join("|")}|`,
    m: Date.parse(post.updated),
    rq: 0,
    id: post.id,
    log: [{ t: post.created, u: post.uid, n: "create" }],
    unique_views: 3,
    score: 1,
    nid: cls.nid,
    is_new: isNew,
    bucket_name: "This week",
    bucket_order: 3,
    folders: post.folders,
    nr: post.nr,
    main_version: changed ? 2 : 1,
    request_instructor: 0,
    subject: post.subject,
    no_answer_followup: 0,
    type: post.type,
    content_snipet: post.content.replace(/<[^>]+>/g, ""),
    modified: post.updated,
    num_favorites: 0,
    tags: [...post.folders, post.uid === PROF ? `instructor-${post.type === "poll" ? "poll" : post.type}` : "student", ...(post.live ? ["live"] : [])],
    gd_f: 0,
    view_adjust: 0,
    updated: post.updated,
    status: "active",
    ...(isNew ? {} : { version: 1 }),
    ...(post.feed_groups ? { feed_groups: post.feed_groups } : {}),
    ...(post.live ? { live: post.live, l: post.live, upvotes: post.upvotes ?? 0, live_closed: post.live_closed ?? null } : {}),
    ...(post.mr ? { mr: post.mr, mrp: post.mrp ?? null, mrx: post.mrx ?? null, mru: post.mru ?? null } : {}),
  };
}

/** The post as `content.get` answers it. */
function postObject(cls: ExtraClass, post: Post): Dict {
  const config: Dict = { editor: "rte" };
  if (post.feed_groups) config.feed_groups = post.feed_groups;
  if (post.live) config.live = post.live;
  if (post.live_closed) config.live_closed = true;
  if (post.mr) {
    config.must_read = true;
    config.must_read_version = post.mr;
  }
  const out: Dict = {
    history_size: 1,
    folders: post.folders,
    nr: post.nr,
    data: post.poll ? { embed_links: [], has_voted: post.poll.has_voted, result: post.poll.result, total_votes: post.poll.total_votes } : { embed_links: [] },
    created: post.created,
    bucket_order: 3,
    no_answer_followup: 0,
    change_log: [{ anon: "no", uid: post.uid, data: `${post.id}c`, v: "all", type: "create", when: post.created }],
    bucket_name: "This week",
    history: [{ anon: "no", uid: post.uid, subject: post.subject, created: post.created, content: post.content }],
    type: post.type,
    tags: post.folders,
    tag_good: [],
    unique_views: 3,
    children: [],
    tag_good_arr: [],
    id: post.id,
    config: post.poll ? { ...config, ...post.poll.config } : config,
    status: "active",
    drafts: {},
    request_instructor: 0,
    request_instructor_me: false,
    bookmarked: 1,
    num_favorites: 0,
    my_favorite: false,
    is_bookmarked: false,
    is_pinned: false,
    is_tag_good: false,
    q_edits: [],
    i_edits: [],
    s_edits: [],
    t: 1790000000000,
    default_anonymity: "no",
    my_post: post.uid === ME,
    nid: cls.nid,
  };
  if (post.poll) out.questions = [{ answers: post.poll.answers, explanation: post.poll.explanation }];
  if (post.live) {
    out.upvotes = post.upvotes ?? 0;
    out.my_upvote = post.my_upvote === true;
  }
  return out;
}

export default function install(fake: Fake): ExtraState {
  const state = freshState();
  feedOf(fake, (nid) => state.classes[nid]?.posts as unknown as Dict[] | undefined, () => ({}), (nid, post) => (state.classes[nid]?.unread.has(String(post.id)) ? "unread" : state.classes[nid]?.updated.has(String(post.id)) ? "updated" : undefined));
  const classOf = (nid: unknown): ExtraClass | undefined => state.classes[String(nid)];
  const find = (cid: unknown): { cls: ExtraClass; post: Post } | undefined => {
    for (const cls of Object.values(state.classes)) {
      const post = cls.posts.find((one) => one.id === cid);
      if (post) return { cls, post };
    }
    return undefined;
  };
  const newId = (prefix: string): string => `${prefix}${String(state.nextId++).padStart(13 - prefix.length, "0")}`;

  // The class pages carry window.USER; a signed-out visitor is sent to the start page.
  fake.handle(["class-extra.class-page-student", "class-extra.class-page-instructor", "class-extra.class-page-empty", "class-extra.class-page-other"], (request, fixture) => {
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    const html = String(fixture.response.body);
    const script = `<script>\n    USER = ${JSON.stringify(userObject(state))};\n    const PAGE = "qa";\n</script>\n`;
    return { body: html.includes("</head>") ? html.replace("</head>", `${script}</head>`) : `${script}${html}` };
  });

  fake.handle("network.filter_feed", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const cls = classOf(p.nid);
    if (!cls) return unknownNetwork;
    const feed = (posts: Post[]) => ({ feed: posts.map((post) => feedItem(cls, post)), t: 1790000000000, more: false, sort: String(p.sort ?? "date_desc") });
    if (p.live === 1) return ok({ ...feed(cls.posts.filter((post) => post.live)), live: cls.live });
    if (p["must-reads"] === 1) return ok({ ...feed(cls.posts.filter((post) => (post.mr ?? 0) > 0)), live: {} });
    if (p.unread === 1) return ok({ ...feed(cls.posts.filter((post) => cls.unread.has(post.id))), live: {} });
    if (p.updated === 1) return ok({ ...feed(cls.posts.filter((post) => cls.unread.has(post.id) || cls.updated.has(post.id))), live: {} });
    return undefined;
  });

  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    if (!ours(nid)) return undefined;
    const cls = classOf(nid);
    if (!cls) return unknownNetwork;
    const post = cls.posts.find((one) => one.id === cid || String(one.nr) === String(cid));
    if (!post) return rpcError("The post you are looking for cannot be found");
    state.opened.push(`${cls.nid} ${String(cid)}`);
    cls.unread.delete(post.id);
    cls.updated.delete(post.id);
    return ok(postObject(cls, post));
  });

  fake.handle("content.mark_unread", (request) => {
    const { cid } = params(request);
    if (!ours(cid)) return undefined;
    const found = find(cid);
    if (!found) return rpcError("The post you are looking for cannot be found");
    found.cls.unread.add(found.post.id);
    return ok("OK");
  });

  fake.handle("class-extra.content.vote", (request) => {
    const { cid, votes } = params(request);
    if (!ours(cid)) return undefined;
    const found = find(cid);
    if (!found) return rpcError("The post you are looking for cannot be found");
    const poll = found.post.poll;
    if (!poll) return rpcError("Not a poll");
    const chosen = Array.isArray(votes) ? votes.map(String) : [];
    if (!poll.has_voted.length) poll.total_votes += 1;
    // A vote replaces the account's earlier one: off the old choices, onto the new ones.
    const count = (id: string, by: number) => {
      const value = poll.result[id] ?? 0;
      poll.result[id] = Array.isArray(value) ? (by > 0 ? [...value, ME] : value.filter((uid) => uid !== ME)) : Math.max(0, value + by);
    };
    for (const id of poll.has_voted) count(id, -1);
    for (const id of chosen) count(id, 1);
    poll.has_voted = chosen;
    return ok({ has_voted: poll.has_voted, result: poll.result, total_votes: poll.total_votes });
  });

  fake.handle("class-extra.content.confirm_read", (request) => {
    const { cid, ver } = params(request);
    if (!ours(cid)) return undefined;
    const found = find(cid);
    if (!found) return rpcError("The post you are looking for cannot be found");
    // I've read this sends the post's version; Add back to reading list bin sends no version, and the site then keeps 0.
    found.post.mru = typeof ver === "number" ? ver : 0;
    return ok("OK");
  });

  fake.handle("class-extra.content.upvote", (request) => {
    const { cid } = params(request);
    if (!ours(cid)) return undefined;
    const found = find(cid);
    if (!found) return rpcError("The post you are looking for cannot be found");
    if (!found.post.my_upvote) found.post.upvotes = (found.post.upvotes ?? 0) + 1;
    found.post.my_upvote = true;
    return ok("OK");
  });

  fake.handle("class-extra.network.manage_users_to_sections", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const cls = classOf(p.nid);
    if (!cls) return unknownNetwork;
    if (!cls.sections.some((one) => one.id === p.section)) return rpcError("Section does not exist");
    if (p.join === 1 && !state.feedGroups.includes(String(p.section))) state.feedGroups.push(String(p.section));
    if (p.leave === 1) state.feedGroups = state.feedGroups.filter((id) => id !== p.section);
    return ok({});
  });

  const teamClass = (request: FakeRequest): ExtraClass | undefined => classOf(params(request).network_id);
  const team = (id: unknown): Dict | undefined => {
    for (const cls of Object.values(state.classes)) {
      const hit = cls.teammates.find((one) => one._id === id);
      if (hit) return hit;
    }
    return undefined;
  };

  fake.handle("class-extra.network.get_groups", (request) => {
    if (!ours(params(request).network_id)) return undefined;
    const cls = teamClass(request);
    if (!cls) return unknownNetwork;
    return ok({ groups: cls.teammates, num_groups: cls.teammates.length });
  });

  fake.handle("class-extra.network.add_group", (request) => {
    if (!ours(params(request).network_id)) return undefined;
    const cls = teamClass(request);
    if (!cls) return unknownNetwork;
    const group = (params(request).group ?? {}) as Dict;
    const id = newId("kcxteam");
    cls.teammates.push({ ...group, _id: id, created_at: "2026-12-05T08:00:00Z", network_id: cls.nid, user_id: ME, seekers: String(group.seekers), sought: "", responses: {} });
    return ok({ group_id: id });
  });

  fake.handle("class-extra.network.update_group_status", (request) => {
    const { group_id, status } = params(request);
    if (!ours(group_id)) return undefined;
    const hit = team(group_id);
    if (!hit) return rpcError("Group not found");
    hit.status = status;
    return ok("OK");
  });

  fake.handle("class-extra.network.update_group", (request) => {
    const { group_id, group } = params(request);
    if (!ours(group_id)) return undefined;
    const hit = team(group_id);
    if (!hit) return rpcError("Group not found");
    const g = (group ?? {}) as Dict;
    Object.assign(hit, g, { seekers: String(g.seekers) });
    if (g.about_us === undefined) delete hit.about_us;
    if (g.about_me === undefined) delete hit.about_me;
    return ok("OK");
  });

  fake.handle("class-extra.network.add_response", (request) => {
    const { group_id, response } = params(request);
    if (!ours(group_id)) return undefined;
    const hit = team(group_id);
    if (!hit) return rpcError("Group not found");
    const id = newId("kcxresp");
    hit.responses = { ...(hit.responses as Dict), [id]: response };
    return ok({ response_id: id });
  });

  fake.handle("class-extra.network.delete_response", (request) => {
    const { group_id, response_id } = params(request);
    if (!ours(group_id)) return undefined;
    const hit = team(group_id);
    if (!hit) return rpcError("Group not found");
    const responses = { ...(hit.responses as Dict) };
    delete responses[String(response_id)];
    hit.responses = responses;
    return ok("OK");
  });

  fake.handle("class-extra.network.get_stats", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const cls = classOf(p.nid);
    if (!cls) return unknownNetwork;
    return ok(cls.stats);
  });

  return state;
}
