import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { rpcError, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The instr-post-actions group's part of the fake Piazza: five invented classes (window.USER of
 * their pages), their posts, and what an instructor does to a post, answering as the real site was
 * seen answering in the write class on 2026-12-21 and 2026-12-22 (docs/api-notes.md):
 *
 * - `content.get` takes a number or an id and marks the post read (unread and updated marks go);
 *   `content.mark_unread` puts the unread mark back; `network.filter_feed` with `unread: 1` or
 *   `updated: 1` lists the marked posts (the Unread and Updated lists the guard reads);
 * - `content.pin` / `content.unpin` answer `{item}`, the post's feed item, its tags with "pin";
 * - `content.update` (an instructor's edit) needs `revision` = the post's number of versions and
 *   takes the reading-list keys; `content.update_timer` sets `config.timer` (delay in half hours,
 *   `expire` in seconds) or takes it away with `delay: false`; both answer "OK" or the post;
 * - `content.set_config {key: "locked"}`, `content.ban_user_from_network`,
 *   `network.clone_single_content` and `content.delete_student_answer` were never seen live (the
 *   qa bundle's requests): they answer as the hand-written fixtures say;
 * - `content.answer`, `content.add_feedback` / `remove_feedback`, `content.create` (a followup)
 *   and `network.get_my_feed {student_view: true}` (no private or group post) as the real site;
 * - a request about another group's class or post is left to the fixture's own answer.
 *
 * Every value here is invented. The signed-in test account is ktest0000000001, as the shared profile
 * fixture answers. A test reads the state with `world.stateOf<ActionsState>("instr-post-actions")`.
 */

type Dict = Record<string, unknown>;

/** The account is the professor here: the reading list and Timer Delays (2 hours) on, no post locks, two groups. */
export const CLASS = "kpaclass00001";
/** The account is a professor here: post locks licensed, the reading list and Timer Delays off. */
export const PLAIN = "kpaclass00002";
/** The account is a student here. */
export const STUDENT_CLASS = "kpaclass00003";
/** Another active class the account teaches: "Copy to Another Class..." offers it. */
export const OTHER = "kpaclass00004";
/** A class the account taught, now inactive: not offered. */
export const OLD = "kpaclass00005";
/** A class of another kind (`type`) the account teaches: "Copy to Another Class..." has nothing to offer there. */
export const LONE = "kpaclass00006";
export const ME = "ktest0000000001";
export const STUDENT = "kpastud0000001";
export const TA = "kpata00000001";
export const GROUP = `kpagroupaaaa1_${CLASS}`;
/** Ids of this group's posts, by number. */
export const ID = (nr: number): string => `kpapost0000${nr}`;

const T0 = "2026-12-01T09:00:00Z";
const T1 = "2026-12-02T10:30:00Z";
const NOW = "2026-12-22T12:00:00Z";
/** A year that stays in the future whenever the tests run (the page's time pickers start today): two years ahead. */
export const YEAR = new Date().getUTCFullYear() + 2;
/** 15 January of YEAR: when @39's timer runs out, and the times the tests give. */
export const DAY = `${YEAR}-01-15`;

export interface ActionsState {
  posts: Dict[];
  /** Ids with the unread mark, and with the updated mark. */
  unread: Set<string>;
  updated: Set<string>;
  bans: Dict[];
  clones: Dict[];
  /** Posts read (`content.get`), as `<nid> <cid>`. */
  opened: string[];
  nextId: number;
}

const version = (subject: string, content: string, created: string, uid = ME): Dict => ({ anon: "no", uid, subject, created, content });
const log = (type: string, uid: string, when: string, extra: Dict = {}): Dict => ({ anon: "no", uid, type, when, ...extra });

function post(nid: string, nr: number, type: string, versions: Dict[], extra: Dict = {}): Dict {
  const id = ID(nr);
  const created = String(versions.at(-1)?.created);
  return {
    history_size: versions.length, folders: ["hw1"], nr, data: { embed_links: [] }, created, bucket_order: 3, no_answer_followup: 0,
    change_log: [log("create", String(versions.at(-1)?.uid), created, { data: `${id}c`, v: "all" })], bucket_name: "This week", history: versions, type,
    tags: ["hw1", `${String(versions.at(-1)?.uid) === ME ? "instructor" : "student"}-${type}`], tag_good: [], unique_views: 2, children: [], tag_good_arr: [], id,
    config: { editor: "md" }, status: "active", drafts: {}, request_instructor: 0, request_instructor_me: false, bookmarked: 1, num_favorites: 0, my_favorite: false,
    is_bookmarked: false, is_pinned: false, is_tag_good: false, q_edits: [], i_edits: [], s_edits: [], t: 1790000000000, default_anonymity: "no", my_post: false, nid, ...extra,
  };
}

function answerItem(id: string, type: string, versions: Dict[], extra: Dict = {}): Dict {
  return { history_size: versions.length, folders: [], data: { embed_links: [] }, created: String(versions.at(-1)?.created), bucket_order: 3, tag_endorse: [], bucket_name: "This week", history: versions, type, tag_endorse_arr: [], children: [], id, config: { editor: "rte" }, is_tag_endorse: false, ...extra };
}

function followupItem(id: string, uid: string, text: string, created: string, only = false): Dict {
  return { anon: "no", folders: [], data: { embed_links: [] }, no_upvotes: 0, subject: `<md>${text}</md>`, created, bucket_order: 3, bucket_name: "This week", type: "followup", tag_good: [], uid, children: [], tag_good_arr: [], no_answer: 1, id, updated: created, config: only ? { editor: "md", ionly: true } : { editor: "md" } };
}

export function freshState(): ActionsState {
  const q31 = post(CLASS, 31, "question", [version("Sample student question", "<p>How is the variance found?</p>", T0, STUDENT)], {
    is_bookmarked: true,
    config: { editor: "rte", timer: { user_id: ME, enabled: false } },
    children: [
      answerItem(`${ID(31)}s`, "s_answer", [version("", "<p>Square the deviations, take the mean.</p>", T1, STUDENT), version("", "<p>Square them.</p>", T0, STUDENT)]),
      followupItem(`${ID(31)}f1`, STUDENT, "Is the sample variance different?", T1),
    ],
    change_log: [
      log("create", STUDENT, T0, { data: `${ID(31)}c`, v: "all" }),
      log("s_answer", STUDENT, T0, { data: `${ID(31)}s1`, to: ID(31) }),
      log("s_answer_update", STUDENT, T1, { data: `${ID(31)}s2`, to: ID(31) }),
      log("followup", STUDENT, T1, { to: ID(31), cid: `${ID(31)}f1` }),
    ],
    no_answer_followup: 1,
  });
  const n32 = post(CLASS, 32, "note", [version("Sample pinned note", "Read this first.", T1)], {
    is_pinned: true,
    archived: true,
    tags: ["hw1", "instructor-note", "pin", "no_history"],
    config: { editor: "plain", must_read: true, must_read_version: 1, must_read_to_post: true },
    my_post: true,
  });
  const q33 = post(CLASS, 33, "question", [version("Sample answered question", "<md>Which test applies?</md>", T0)], {
    my_post: true,
    tag_good_arr: [STUDENT],
    config: { editor: "md", timer: { user_id: ME, enabled: false } },
    children: [
      answerItem(`${ID(33)}i`, "i_answer", [version("", "<md>The t test.</md>", T1)], { tag_endorse_arr: [TA], config: { editor: "md" } }),
      followupItem(`${ID(33)}f1`, STUDENT, "Why not z?", T1),
      followupItem(`${ID(33)}if1`, TA, "Note for instructors.", T1, true),
    ],
    change_log: [
      log("create", ME, T0, { data: `${ID(33)}c`, v: "all" }),
      log("i_answer", ME, T1, { data: `${ID(33)}i1`, to: ID(33) }),
      log("followup", STUDENT, T1, { to: ID(33), cid: `${ID(33)}f1` }),
      log("followup", TA, T1, { to: ID(33), cid: `${ID(33)}if1`, ionly: true }),
    ],
    no_answer_followup: 1,
  });
  const p34 = post(CLASS, 34, "poll", [version("Sample poll", "<md>Pick one.</md>", T0)], { my_post: true });
  const q35 = post(CLASS, 35, "question", [version("Sample updated question", "<p>Edited since read.</p>", T1, STUDENT), version("Sample updated question", "<p>First text.</p>", T0, STUDENT)]);
  const n36 = post(CLASS, 36, "note", [version("Sample deleted note", "Gone.", T0)], { status: "deleted" });
  const q37 = post(CLASS, 37, "question", [version("Sample private question", "<p>Only for instructors.</p>", T1, STUDENT)], { status: "private", config: { editor: "rte", feed_groups: `instr_${CLASS},${STUDENT}` } });
  const n38 = post(CLASS, 38, "note", [version("Sample group note", "<md>For group A.</md>", T1)], { status: "private", my_post: true, folders: ["hw1", "Sample Group A"], config: { editor: "md", feed_groups: GROUP } });
  const q39 = post(CLASS, 39, "question", [version("Sample timed question", "<md>Try it first.</md>", T1)], {
    my_post: true,
    config: { editor: "md", timer: { delay: 4, user_id: ME, expire: Date.parse(`${DAY}T09:30:00Z`) / 1000, when: NOW, enabled: true } },
  });
  const q41 = post(PLAIN, 41, "question", [version("Sample plain question", "<p>No reading list here.</p>", T0, STUDENT)]);
  // In the class where the account is a student: a question of its own, and somebody else's note.
  const own = post(STUDENT_CLASS, 51, "question", [version("My own question", "<p>Asked by me, a student here.</p>", T0, ME)]);
  const others = post(STUDENT_CLASS, 52, "note", [version("Somebody else's note", "<p>Not mine.</p>", T0, STUDENT)]);
  return { posts: [q31, n32, q33, p34, q35, n36, q37, n38, q39, q41, own, others], unread: new Set([ID(32)]), updated: new Set([ID(35)]), bans: [], clones: [], opened: [], nextId: 1 };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000201" } });
const notFound = rpcError("The post you are looking for cannot be found");
const ours = (nid: unknown): boolean => typeof nid === "string" && nid.startsWith("kpaclass");
const isOurs = (cid: unknown): boolean => typeof cid === "string" && cid.startsWith("kpapost");
const children = (item: Dict): Dict[] => (Array.isArray(item.children) ? (item.children as Dict[]) : []);

/** The users these posts show, as `network.get_users` answers them. */
const USERS: Dict[] = [
  { id: ME, name: "Sample Instructor", role: "professor" },
  { id: TA, name: "Sample Assistant", role: "ta" },
  { id: STUDENT, name: "Sample Student", role: "student" },
];

/** window.USER of the class pages: the account's five classes, its role in each. */
function userObject(): Dict {
  const network = (nid: string, course: string, extra: Dict) => ({
    id: nid, course_number: course, name: "Sample Actions Class", term: "Fall 2026", status: "active", type: "open", user_count: 3, folders: ["hw1", "other"],
    licensing: { type: "donation" }, prof_hash: { [ME]: 1 }, config: { class_sections: { section_list: [], allow_enroll: 0 }, timer: {}, must_read: false, disable_folders: false }, ...extra,
  });
  return {
    id: ME,
    name: "Sample Instructor",
    email: "instructor@example.com",
    can_admin: { [CLASS]: 15, [PLAIN]: 10, [OTHER]: 10, [OLD]: 10, [LONE]: 10 },
    config: { feed: { sort: "date_desc", icons: 1 }, default_editor: "md" },
    networks: [
      network(CLASS, "TEST 501", {
        prof_hash: { [ME]: 1, [TA]: 1 },
        config: { class_sections: { section_list: [{ id: GROUP, name: "Sample Group A" }], allow_enroll: 0 }, timer: { enabled: true, default: false, delay: 4 }, must_read: true, disable_folders: false },
      }),
      network(PLAIN, "TEST 502", { licensing: { type: "paid", allow_locking: true } }),
      network(STUDENT_CLASS, "TEST 503", { prof_hash: { kpaprof000001: 1 } }),
      network(OTHER, "TEST 504", { term: "Spring 2027" }),
      network(OLD, "TEST 505", { status: "inactive", term: "Spring 2026" }),
      network(LONE, "TEST 506", { type: "closed" }),
    ],
    feed_prefetch: { feed: [], live: {} },
  };
}

/** A post as the feed lists it (`network.filter_feed`, `network.get_my_feed`). */
function feedItem(item: Dict, isNew: boolean, changed: boolean): Dict {
  const top = ((item.history as Dict[])[0] ?? {}) as Dict;
  const groups = String((item.config as Dict).feed_groups ?? "");
  return {
    fol: "hw1|", m: 1790000000000, rq: 0, id: item.id, unique_views: item.unique_views, score: 1, nid: item.nid, is_new: isNew, bucket_name: item.is_pinned ? "Pinned" : "This week", bucket_order: 3,
    folders: item.folders, nr: item.nr, main_version: changed ? 2 : 1, request_instructor: 0, log: [{ t: String(item.created), n: "create" }], subject: top.subject,
    no_answer_followup: item.no_answer_followup, type: item.type, content_snipet: String(top.content).replace(/<[^>]+>/g, ""), modified: String(item.created), num_favorites: 0, tags: item.tags,
    gd_f: 0, view_adjust: 0, updated: String(top.created), status: item.status, ...(isNew ? {} : { version: 1 }), ...(groups ? { feed_groups: groups } : {}),
    ...(item.type === "question" ? { no_answer: children(item).some((c) => c.type === "i_answer" || c.type === "s_answer") ? 0 : 1 } : {}),
    ...(children(item).some((c) => c.type === "i_answer") ? { has_i: true } : {}),
    ...(children(item).some((c) => c.type === "s_answer") ? { has_s: true } : {}),
    ...(item.is_bookmarked ? { book: 1 } : {}),
  };
}

export default function install(fake: Fake): ActionsState {
  const state = freshState();
  const inClass = (nid: unknown) => state.posts.filter((one) => one.nid === nid);
  const find = (nid: unknown, cid: unknown): Dict | undefined => inClass(nid).find((one) => one.id === cid || String(one.nr) === String(cid));
  /** The post with this id, or the post holding the answer or followup with it. */
  const byId = (cid: unknown): { post: Dict; item: Dict } | undefined => {
    for (const one of state.posts) {
      if (one.id === cid) return { post: one, item: one };
      for (const child of children(one)) if (child.id === cid) return { post: one, item: child };
    }
    return undefined;
  };
  const markRead = (one: Dict) => {
    state.unread.delete(String(one.id));
    state.updated.delete(String(one.id));
  };
  const live = (cid: unknown): Dict | undefined => {
    const hit = byId(cid);
    return hit && hit.post.status !== "deleted" ? hit.post : undefined;
  };

  // The class pages carry window.USER; a signed-out visitor is sent to the start page.
  fake.handle(["instr-post-actions.class-page", "instr-post-actions.class-page-plain", "instr-post-actions.class-page-student", "instr-post-actions.class-page-other", "instr-post-actions.class-page-lone"], (request, fixture) => {
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    const html = String(fixture.response.body);
    const script = `<script>\n    USER = ${JSON.stringify(userObject())};\n    const PAGE = "qa";\n</script>\n`;
    return { body: html.includes("</head>") ? html.replace("</head>", `${script}</head>`) : `${script}${html}` };
  });

  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    if (!ours(nid)) return undefined;
    const item = find(nid, cid);
    if (!item) return notFound;
    state.opened.push(`${String(nid)} ${String(cid)}`);
    // A deleted post: the site answers only its number and status.
    if (item.status === "deleted") return { ...ok({ nr: item.nr, status: "deleted" }), unchecked: true };
    markRead(item);
    return ok(structuredClone(item));
  });

  fake.handle("network.filter_feed", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const posts = inClass(p.nid).filter((one) => one.status !== "deleted");
    const unread = (one: Dict) => state.unread.has(String(one.id));
    const updated = (one: Dict) => state.updated.has(String(one.id));
    const listed = p.unread === 1 ? posts.filter(unread) : p.updated === 1 ? posts.filter((one) => unread(one) || updated(one)) : undefined;
    if (!listed) return undefined;
    return ok({ feed: listed.map((one) => feedItem(one, unread(one), updated(one))), t: 1790000000000, more: false, sort: "date_desc", live: {} });
  });

  fake.handle("content.mark_unread", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    const one = live(cid);
    if (!one) return notFound;
    state.unread.add(String(one.id));
    return ok("OK");
  });

  fake.handle(["instr-post-actions.content.pin", "instr-post-actions.content.unpin"], (request, fixture) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    const one = live(cid);
    if (!one) return notFound;
    const on = fixture.id.endsWith(".pin");
    one.is_pinned = on;
    one.tags = on ? [...(one.tags as string[]).filter((tag) => tag !== "pin"), "pin"] : (one.tags as string[]).filter((tag) => tag !== "pin");
    const item = feedItem(one, state.unread.has(String(one.id)), false);
    return ok({ item: { ...item, log: [{ t: String(one.created), u: ME, n: "create" }], log_p: [{ t: NOW, u: ME, n: on ? "pin" : "unpin" }], uid: ME, no_answer: Number(item.no_answer ?? 0), bucket_name: on ? "Pinned" : "This week" } });
  });

  fake.handle("instr-post-actions.content.update", (request) => {
    const p = params(request);
    if (!isOurs(p.cid)) return undefined;
    const one = live(p.cid);
    if (!one) return notFound;
    if (p.revision !== one.history_size) return { ...ok({ bad: structuredClone(one) }), unchecked: true };
    (one.history as Dict[]).unshift(version(String(p.subject), String(p.content), NOW));
    one.history_size = (one.history as Dict[]).length;
    const config = one.config as Dict;
    if (p.must_read === true) {
      config.must_read = true;
      config.must_read_version = Number(config.must_read_version ?? 0) + 1;
      if (p.must_read_to_post === true) config.must_read_to_post = true;
      else delete config.must_read_to_post;
      if (typeof p.must_read_expire === "number") config.must_read_expire = p.must_read_expire;
      else delete config.must_read_expire;
    } else {
      delete config.must_read;
      delete config.must_read_to_post;
      delete config.must_read_expire;
    }
    markRead(one);
    return ok(structuredClone(one));
  });

  fake.handle("instr-post-actions.content.update_timer", (request) => {
    const { cid, delay } = params(request);
    if (!isOurs(cid)) return undefined;
    const one = live(cid);
    if (!one) return notFound;
    const config = one.config as Dict;
    // The site's own clock: the timer runs from now.
    const now = Date.now();
    // As the site stores it (seen live 2026-12-21): `when` an ISO time, `expire` in seconds; off keeps only who and `enabled: false`.
    config.timer = typeof delay === "number" && delay > 0 ? { delay, user_id: ME, expire: Math.round(now / 1000) + 30 * delay * 60, when: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"), enabled: true } : { user_id: ME, enabled: false };
    return ok("OK");
  });

  fake.handle("instr-post-actions.content.set_config", (request) => {
    const { cid, key, val } = params(request);
    if (!isOurs(cid)) return undefined;
    const one = live(cid);
    if (!one) return notFound;
    if (one.nid !== PLAIN) return rpcError("This feature requires a paid license");
    if (key === "locked") {
      if (val === false) delete (one.config as Dict).locked;
      else (one.config as Dict).locked = val;
    }
    return ok("OK");
  });

  fake.handle("instr-post-actions.content.delete", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    const hit = byId(cid);
    if (!hit) return notFound;
    hit.post.status = "deleted";
    return ok("OK");
  });

  fake.handle("instr-post-actions.content.ban_user_from_network", (request) => {
    const p = params(request);
    if (!isOurs(p.cid)) return undefined;
    const one = live(p.cid);
    if (!one) return notFound;
    state.bans.push({ ...p });
    const days = Number(p.days);
    return ok({ expires: days > 0 ? Math.round(Date.now() / 1000) + days * 86400 : null });
  });

  fake.handle("instr-post-actions.network.clone_single_content", (request) => {
    const p = params(request);
    if (!isOurs(p.content_id)) return undefined;
    if (!live(p.content_id)) return notFound;
    state.clones.push({ ...p });
    return ok("OK");
  });

  fake.handle("instr-post-actions.content.delete_student_answer", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    const one = live(cid);
    if (!one) return notFound;
    one.children = children(one).filter((child) => child.type !== "s_answer");
    one.change_log = (one.change_log as Dict[]).filter((entry) => !String(entry.type).startsWith("s_answer"));
    return ok("OK");
  });

  fake.handle(["instr-post-actions.content.add_feedback", "instr-post-actions.content.remove_feedback"], (request, fixture) => {
    const { cid, type } = params(request);
    if (!isOurs(cid)) return undefined;
    const hit = byId(cid);
    if (!hit || hit.post.status === "deleted") return notFound;
    const key = type === "tag_endorse" ? "tag_endorse_arr" : "tag_good_arr";
    const ids = (hit.item[key] as string[] | undefined) ?? [];
    const on = fixture.id.endsWith("add_feedback");
    hit.item[key] = on ? [ME, ...ids.filter((id) => id !== ME)] : ids.filter((id) => id !== ME);
    if (hit.item === hit.post) hit.post.is_tag_good = on;
    return ok(on ? "OK" : "OK");
  });

  // Display student feed: private and group posts are not in it; newest first.
  fake.handle("instr-post-actions.network.get_my_feed", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const posts = inClass(p.nid)
      .filter((one) => one.status === "active" && (p.student_view !== true || !(one.config as Dict).feed_groups))
      .sort((a, b) => String(b.created).localeCompare(String(a.created)) || Number(b.nr) - Number(a.nr));
    const offset = Number(p.offset ?? 0);
    const limit = Number(p.limit ?? 170);
    const page = posts.slice(offset, offset + limit).map((one) => {
      const item = feedItem(one, state.unread.has(String(one.id)), state.updated.has(String(one.id)));
      return { ...item, log: [{ [ME]: "create" }] };
    });
    return ok({ more: offset + limit < posts.length, sort: String(p.sort ?? "date_desc"), feed: page, t: 1790000000000, unseen_items: 0, draft: {}, drafts: {} });
  });

  // Names and roles of the users these posts show; other ids are left to the fixture's own answer.
  fake.handle("instr-post-actions.network.get_users", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const ids = (p.ids as unknown[] | undefined) ?? [];
    return ok(USERS.filter((user) => ids.includes(user.id)).map((user) => ({ ...user, endorser: {}, admin: user.role !== "student", photo: null, photo_url: null, us: false, facebook_id: null })));
  });

  return state;
}
