import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { feedOf, rpcError, signedIn, siteFiles } from "../../../test/e2e/harness.ts";

/**
 * The instr-live group's part of the fake Piazza: four invented classes with their Live Q&A sessions
 * and live questions, answering as the real site was seen answering in the write class on
 * 2026-12-21 and 2026-12-22 (docs/api-notes.md):
 *
 * - the class page's `window.USER.feed_prefetch.live` and `network.filter_feed {live: 1}` hold the
 *   sessions (`{sessions: {l0: {id, uid, start, end}, ...}, current}`; no `current` while none runs);
 *   the filter lists the questions of every session;
 * - `network.set_live_state` starts the next session (`l<n>`, `end` = now + hours) or takes `current`
 *   away; a stopped session keeps its `end`; both answer the whole object;
 * - `content.create` with `config.live` answers the new post with that config, tagged "live";
 * - `content.upvote_close` sets `live_closed`; `content.convert_live_to_regular` takes `live` off the
 *   post, which then leaves the filter; both answer "OK";
 * - a request about another group's class or post is left to the fixture's own answer.
 *
 * Every value here is invented. A test reads the state with `world.stateOf<LiveState>("instr-live")`.
 */

type Dict = Record<string, unknown>;

/** The account is the professor here and session l2 runs; l1 and l0 ended. */
export const CLASS = "kilclass00001";
/** The account is the professor here; one session ended, none runs. */
export const IDLE = "kilclass00002";
/** The account is a student here and session l0 runs. */
export const STUDENT_CLASS = "kilclass00003";
/** The account is a TA here; no session was ever started, and the class has no folders. */
export const EMPTY = "kilclass00004";
export const ME = "ktest0000000001";
const STUDENT = "kilstud0000001";
/** Ids of this group's posts, by number. */
export const ID = (nr: number): string => `kilpost0000${nr}`;

export interface LivePost {
  nid: string;
  id: string;
  nr: number;
  type: string;
  subject: string;
  content: string;
  uid: string;
  folders: string[];
  created: string;
  live?: string;
  live_closed?: boolean;
  upvotes: number;
  unread?: boolean;
}

interface Sessions {
  sessions: Record<string, { uid: string; start: string; end: number; id: string }>;
  current?: string;
}

export interface LiveState {
  posts: LivePost[];
  live: Record<string, Sessions>;
}

const one = (id: string, start: string, hours: number) => ({ uid: ME, start, end: Date.parse(start) + hours * 3_600_000, id });

export function freshState(): LiveState {
  const post = (nid: string, nr: number, subject: string, extra: Partial<LivePost> = {}): LivePost => ({
    nid, id: ID(nr), nr, type: "question", subject, content: `<p>Details of ${subject.toLowerCase()}.</p>`, uid: STUDENT, folders: ["hw1"], created: "2026-12-03T10:05:00Z", upvotes: 0, ...extra,
  });
  return {
    posts: [
      post(CLASS, 41, "Sample live question", { live: "l2", upvotes: 1, created: "2026-12-03T10:05:00Z" }),
      post(CLASS, 42, "Sample popular question", { live: "l2", upvotes: 4, unread: true, created: "2026-12-03T10:04:00Z" }),
      post(CLASS, 43, "Sample closed question", { live: "l2", upvotes: 7, live_closed: true, created: "2026-12-03T10:03:00Z" }),
      post(CLASS, 44, "Sample question of an ended session", { live: "l0", upvotes: 2, uid: ME, created: "2026-12-01T09:10:00Z" }),
      post(CLASS, 45, "Sample class question", { created: "2026-12-01T09:20:00Z" }),
      post(IDLE, 51, "Sample idle class question", { live: "l0", created: "2026-12-02T14:10:00Z" }),
    ],
    live: {
      [CLASS]: { sessions: { l0: one("l0", "2026-12-01T09:00:00Z", 1), l1: one("l1", "2026-12-02T09:00:00Z", 2), l2: one("l2", "2026-12-03T10:00:00Z", 168) }, current: "l2" },
      [IDLE]: { sessions: { l0: one("l0", "2026-12-02T14:00:00Z", 1) } },
      [STUDENT_CLASS]: { sessions: { l0: one("l0", "2026-12-03T08:00:00Z", 24) }, current: "l0" },
      // A class that never had a session: the site answers an empty object.
      [EMPTY]: {} as Sessions,
    },
  };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000301" } });
const notFound = rpcError("The post you are looking for cannot be found");
const isOurs = (cid: unknown): boolean => typeof cid === "string" && cid.startsWith("kilpost");

/** window.USER of the class page of `nid`: the account's classes and its role in each, and this class's sessions. */
function userObject(state: LiveState, nid: string): Dict {
  const network = (id: string, course: string, config: Dict = {}, folders = ["hw1", "hw2", "other"]) => ({
    id, course_number: course, name: "Sample Live Class", term: "Fall 2026", status: "active", type: "open", user_count: 3, folders,
    licensing: { type: "donation" }, prof_hash: { [ME]: 1 }, config: { class_sections: { section_list: [], allow_enroll: 0 }, ...config },
  });
  return {
    id: ME,
    name: "Sample Instructor",
    email: "instructor@example.com",
    can_admin: { [CLASS]: 15, [IDLE]: 10, [EMPTY]: 5 },
    config: { feed: { sort: "date_desc", icons: 1 }, default_editor: "md" },
    last_network: nid,
    networks: [network(CLASS, "TEST 601"), network(IDLE, "TEST 602"), network(STUDENT_CLASS, "TEST 603"), network(EMPTY, "TEST 604", { disable_folders: true }, [])],
    feed_prefetch: { feed: [], live: state.live[nid] ?? {} },
  };
}

/** A live question as the feed lists it. */
function feedItem(post: LivePost): Dict {
  return {
    fol: `${post.folders.join("|")}|`, m: Date.parse(post.created), rq: 0, id: post.id, log: [{ t: post.created, u: post.uid, n: "create" }], unique_views: 1, score: 0, nid: post.nid,
    is_new: post.unread === true, bucket_name: "This week", bucket_order: 3, folders: post.folders, nr: post.nr, main_version: 1, ...(post.unread ? {} : { version: 1 }), request_instructor: 0,
    subject: post.subject, no_answer_followup: 0, type: post.type, content_snipet: post.content.replace(/<[^>]+>/g, ""), modified: post.created, num_favorites: 0,
    tags: [...post.folders, post.uid === ME ? `instructor-${post.type}` : "student", "live"], gd_f: 0, view_adjust: 0, no_answer: 1, updated: post.created, status: "active",
    upvotes: post.upvotes, l: post.live, live: post.live, ...(post.live_closed ? { live_closed: true } : {}),
  };
}

export default function install(fake: Fake): LiveState {
  const state = freshState();
  feedOf(fake, (nid) => { const posts = state.posts.filter((post) => post.nid === nid); return posts.length ? (posts as unknown as Dict[]) : undefined; }, () => ({}), (_nid, post) => (post.unread === true ? "unread" : undefined));
    const byId = (cid: unknown): LivePost | undefined => state.posts.find((post) => post.id === cid);

  // The class pages carry window.USER; a signed-out visitor is sent to the start page.
  fake.handle(["instr-live.class-page", "instr-live.class-page-idle", "instr-live.class-page-student", "instr-live.class-page-empty"], (request, fixture) => {
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    const html = String(fixture.response.body);
    const script = `<script>\n    USER = ${JSON.stringify(userObject(state, request.path.split("/").at(-1) ?? ""))};\n    const PAGE = "qa";\n</script>\n`;
    return { body: html.includes("</head>") ? html.replace("</head>", `${script}</head>`) : `${script}${html}` };
  });

  fake.handle("network.filter_feed", (request) => {
    const p = params(request);
    const live = state.live[String(p.nid)];
    if (!live || p.live !== 1) return undefined;
    const posts = state.posts.filter((post) => post.nid === p.nid && post.live).sort((a, b) => b.created.localeCompare(a.created));
    return ok({ feed: posts.map(feedItem), t: 1790000000000, more: false, sort: String(p.sort), live: structuredClone(live) });
  });

  fake.handle("instr-live.network.set_live_state", (request) => {
    const p = params(request);
    const live = state.live[String(p.nid)];
    if (!live) return undefined;
    if (p.new_state === true) {
      live.sessions ??= {};
      const id = `l${Object.keys(live.sessions).length}`;
      // The site's own clock: the session runs from now.
      live.sessions[id] = one(id, new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), Number(p.hours));
      live.current = id;
    } else delete live.current;
    return ok(structuredClone(live));
  });

  fake.handle("instr-live.content.create", (request) => {
    const p = params(request);
    const live = state.live[String(p.nid)];
    if (!live) return undefined;
    const created = "2026-12-03T10:30:00Z";
    const nr = 60 + state.posts.length;
    const into = (p.config as Dict).live;
    const folders = siteFiles(p.folders);
    const post: LivePost = { nid: String(p.nid), id: ID(nr), nr, type: String(p.type), subject: String(p.subject), content: String(p.content), uid: ME, folders, created, live: String(into), upvotes: 0 };
    state.posts.push(post);
    return ok({
      history_size: 1, folders, nr, upvotes: 0, data: { embed_links: [] }, created, bucket_order: 3, no_answer_followup: 0,
      change_log: [{ anon: p.anonymous, uid: ME, data: `${post.id}c`, v: "all", type: "create", when: created }], bucket_name: "Today",
      history: [{ anon: p.anonymous, uid: ME, subject: post.subject, created, content: post.content }], type: post.type, anon_map: {}, tags: [...folders, `instructor-${post.type}`, "live"], tag_good: [],
      unique_views: 0, children: [], followup_summary: {}, tag_good_arr: [], no_answer: 1, anon_icons: true, id: post.id, config: { editor: p.editor, live: into }, status: "active",
    });
  });

  fake.handle("instr-live.content.upvote_close", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    const post = byId(cid);
    if (!post) return notFound;
    post.live_closed = true;
    return ok("OK");
  });

  fake.handle("instr-live.content.convert_live_to_regular", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    const post = byId(cid);
    if (!post) return notFound;
    delete post.live;
    return ok("OK");
  });

  return state;
}
