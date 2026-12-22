import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { feedOf, rpcError, signedIn, siteKeeps } from "../../../test/e2e/harness.ts";

/**
 * The discussion group's part of the fake Piazza: three invented classes whose posts carry answers,
 * followups and replies as `content.get` was seen returning them, and the writes of the discussion
 * changing them as the real site does (seen live in the write class, 2026-12-21):
 *
 * - every write takes the item's id; a post number is "The post you are looking for cannot be found",
 *   and so is an unknown id;
 * - `content.answer` saves a new version when `revision` is the answer's number of versions and
 *   answers the answer; another revision is answered `{bad: <the answer as it is>}`; the professor's
 *   students' answer (none written yet) is "No permission";
 * - `content.create` adds a followup (cid: the post) or a reply (cid: the followup) and answers it, and
 *   discards the matching draft; `content.update` answers the followup (with its replies) or the reply;
 *   `content.mark_resolved` sets `no_answer` and answers the followup; `content.delete` answers "OK",
 *   again for what it deleted before;
 * - `content.auto_save` keeps the post's `drafts` ("followup", "<followup id>_feedback"); body null
 *   discards; `content.edit` answers a new id and is not listed to the account itself;
 *   `content.cancel_edit` takes the class;
 * - `content.get` marks a post read; so do an answer, a followup and a reply; `content.mark_unread`
 *   puts the mark back; the Unread and Updated lists of the feed show the marks;
 * - the inactive class refuses the content writes and `mark_unread` with "Class is no longer active",
 *   and takes `auto_save` and `cancel_edit` (as the real inactive class does; its `content.delete` was
 *   never tried and is refused here like the other content writes).
 *
 * Every value here is invented; the three users are the ones post-read and post-marks use (the
 * signed-in test account is ktest0000000001). Handlers answer `undefined` for ids that are not this
 * group's. A test reads the state with `world.stateOf<DiscussionState>("discussion")`.
 */

type Dict = Record<string, unknown>;

/** The account is a student here. */
export const STUDENT_CLASS = "kfakedisc0001";
/** The account is the professor here (as in the live write class). */
export const TEACHING_CLASS = "kfakedisc0002";
/** An inactive class: content writes and mark-unread are refused. */
export const INACTIVE_CLASS = "kfakedisc0003";
export const ME = "ktest0000000001";
export const OTHER = "ktest0000000002";
export const INSTRUCTOR = "ktest0000000009";

export interface DiscussionClass {
  nid: string;
  active: boolean;
  role: "student" | "professor";
  posts: Dict[];
  unread: Set<string>;
  updated: Set<string>;
}

export interface DiscussionState {
  classes: Record<string, DiscussionClass>;
  /** Answer editors this account opened (`content.edit`), as `<nid> <post id> <type>`; `cancel_edit` removes a class's. */
  editing: string[];
  /** Ids the site deleted (a second delete answers "OK" again). */
  deleted: Set<string>;
  /** Files uploaded with `generic.upload_paste_file`, by name. */
  uploads: string[];
  /** Every `content.get`, as `<nid> <cid>`. */
  opened: string[];
  /** Test hook: after the next `content.get` of the post holding this answer, someone else saves a version of it. */
  saveAfterRead?: string;
}

const T0 = "2026-11-02T09:00:00Z";
const T1 = "2026-11-03T10:30:00Z";
const T2 = "2026-11-04T08:15:00Z";
const NOW = "2026-12-21T15:00:00Z";

const version = (uid: string, subject: string, content: string, created = T0) => ({ anon: "no", uid, subject, created, content });

function reply(id: string, uid: string, text: string, editor = "rte"): Dict {
  return { anon: "no", folders: [], data: null, subject: text, created: T2, bucket_order: 5, bucket_name: "This week", type: "feedback", tag_good: [], uid, children: [], tag_good_arr: [], id, updated: T2, config: { editor } };
}

function followup(id: string, uid: string, text: string, opts: { replies?: Dict[]; resolved?: boolean; editor?: string; only?: boolean } = {}): Dict {
  return {
    anon: "no", folders: [], data: null, no_upvotes: 0, subject: text, created: T1, bucket_order: 5, bucket_name: "This week", type: "followup", tag_good: [], uid,
    children: opts.replies ?? [], tag_good_arr: [], no_answer: opts.resolved ? 0 : 1, id, updated: T1, config: { editor: opts.editor ?? "rte", ...(opts.only ? { ionly: true } : {}) },
  };
}

function answer(id: string, type: "s_answer" | "i_answer", history: Array<ReturnType<typeof version>>, editor: string): Dict {
  return { history_size: history.length, folders: [], data: { embed_links: [] }, created: T1, bucket_order: 3, tag_endorse: [], bucket_name: "This week", history, type, tag_endorse_arr: [], children: [], id, config: { editor }, is_tag_endorse: false };
}

function post(nid: string, nr: number, id: string, type: string, uid: string, subject: string, children: Dict[], extra: Dict = {}): Dict {
  return {
    history_size: 1, folders: ["hw1"], nr, data: { embed_links: [] }, created: T0, bucket_order: 3, no_answer_followup: children.filter((c) => c.type === "followup" && c.no_answer === 1).length,
    change_log: [{ anon: "no", uid, data: `${id}c`, v: "all", type: "create", when: T0 }], bucket_name: "This week",
    history: [version(uid, subject, `<p>${subject}, sample text.</p>`)], type, tags: ["hw1"], tag_good: [], unique_views: 4, children, tag_good_arr: [],
    id, config: { editor: "rte" }, status: "active", drafts: {}, request_instructor: 0, request_instructor_me: false, bookmarked: 1, num_favorites: 0,
    my_favorite: false, is_bookmarked: false, is_pinned: false, is_tag_good: false, q_edits: [], i_edits: [], s_edits: [], t: 1790000000000,
    default_anonymity: "no", my_post: uid === ME, nid, ...extra,
  };
}

export function freshState(): DiscussionState {
  const discussed = post(STUDENT_CLASS, 31, "kfakedq0031", "question", OTHER, "Sample question with a discussion", [
    answer("kfakedq031s", "s_answer", [version(OTHER, "", "<p>The students' answer, second version.</p>", T2), version(OTHER, "", "<p>The students' answer.</p>", T1)], "rte"),
    answer("kfakedq031i", "i_answer", [version(INSTRUCTOR, "", "<md>The instructors' answer.</md>", T1)], "md"),
    followup("kfakedq031a", OTHER, "<p>A student's followup.</p>", { replies: [reply("kfakedq031r", INSTRUCTOR, "<p>An instructor's reply.</p>"), reply("kfakedq031q", ME, "<md>My reply.</md>", "md")] }),
    followup("kfakedq031b", ME, "<md>My own followup.</md>", { resolved: true, editor: "md" }),
    followup("kfakedq031c", INSTRUCTOR, "<p>Only instructors see this.</p>", { only: true }),
  ], { s_edits: [OTHER] });
  const bare = post(STUDENT_CLASS, 32, "kfakedq0032", "question", ME, "Sample question nobody answered", []);
  const note = post(STUDENT_CLASS, 33, "kfakedq0033", "note", INSTRUCTOR, "Sample unread note", [followup("kfakedq033a", OTHER, "<p>A followup on the note.</p>")]);
  const changed = post(STUDENT_CLASS, 34, "kfakedq0034", "question", OTHER, "Sample updated question", [followup("kfakedq034a", OTHER, "<p>A followup.</p>")]);
  const gone = post(STUDENT_CLASS, 35, "kfakedq0035", "question", OTHER, "Sample deleted question", [], { status: "deleted" });
  const taught = post(TEACHING_CLASS, 7, "kfakedq0207", "question", ME, "Sample question in a class this account teaches", [
    answer("kfakedq207i", "i_answer", [version(ME, "", "<md>An instructors' answer.</md>", T1)], "md"),
    followup("kfakedq207a", OTHER, "<p>A student's followup.</p>", { replies: [reply("kfakedq207r", OTHER, "<p>A student's reply.</p>")] }),
  ]);
  const timed = post(TEACHING_CLASS, 8, "kfakedq0208", "question", OTHER, "Sample question on a timer", []);
  timed.config = { ...(timed.config as Dict), timer: { user_id: ME, enabled: true, delay: 4, expire: 1893456000 } };
  const poll = post(TEACHING_CLASS, 9, "kfakedq0209", "poll", ME, "Sample poll", []);
  const old = post(INACTIVE_CLASS, 5, "kfakedq0305", "question", ME, "Old question in an inactive class", [followup("kfakedq305a", ME, "<p>An old followup.</p>")]);
  const oldUnread = post(INACTIVE_CLASS, 6, "kfakedq0306", "note", INSTRUCTOR, "Unread note in an inactive class", []);
  return {
    classes: {
      [STUDENT_CLASS]: { nid: STUDENT_CLASS, active: true, role: "student", posts: [discussed, bare, note, changed, gone], unread: new Set(["kfakedq0033"]), updated: new Set(["kfakedq0034"]) },
      [TEACHING_CLASS]: { nid: TEACHING_CLASS, active: true, role: "professor", posts: [taught, timed, poll], unread: new Set(), updated: new Set() },
      [INACTIVE_CLASS]: { nid: INACTIVE_CLASS, active: false, role: "student", posts: [old, oldUnread], unread: new Set(["kfakedq0306"]), updated: new Set() },
    },
    editing: [],
    deleted: new Set(),
    uploads: [],
    opened: [],
  };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000004" } });
const notFound = rpcError("The post you are looking for cannot be found");
const inactive = rpcError("Class is no longer active");

const isOurs = (cid: unknown): boolean => typeof cid === "string" && cid.startsWith("kfakedq");
const isOurClass = (nid: unknown): boolean => typeof nid === "string" && nid.startsWith("kfakedisc");
const children = (item: Dict): Dict[] => (Array.isArray(item.children) ? (item.children as Dict[]) : []);

function feedItem(nid: string, item: Dict, isNew: boolean, changed: boolean): Dict {
  const current = ((item.history as Dict[])[0] ?? {}) as Dict;
  return {
    fol: "hw1|", m: 1790000000000, rq: 0, id: item.id, unique_views: item.unique_views, score: 1, nid, is_new: isNew, bucket_name: "This week", bucket_order: 3,
    folders: item.folders, nr: item.nr, main_version: changed ? 2 : 1, request_instructor: 0, log: [{ t: T0, n: "create" }], subject: current.subject,
    no_answer_followup: item.no_answer_followup, type: item.type, content_snipet: String(current.content).replace(/<[^>]+>/g, ""), modified: T0, num_favorites: 0, tags: item.tags,
    gd_f: 0, view_adjust: 0, updated: T0, status: item.status, ...(isNew ? {} : { version: 1 }),
  };
}

export default function install(fake: Fake): DiscussionState {
  const state = freshState();
  feedOf(fake, (nid) => state.classes[nid]?.posts as unknown as Dict[] | undefined, () => ({}), (nid, post) => (state.classes[nid]?.unread.has(String(post.id)) ? "unread" : state.classes[nid]?.updated.has(String(post.id)) ? "updated" : undefined));
  let next = 0;
  const newId = (kind: string) => `kfakedq${kind}${String(++next).padStart(4, "0")}`;

  /** The post with this id, or the post holding the answer, followup or reply with it. */
  const find = (cid: unknown): { cls: DiscussionClass; post: Dict; item: Dict; parent?: Dict } | undefined => {
    for (const cls of Object.values(state.classes)) {
      for (const one of cls.posts) {
        if (one.id === cid) return { cls, post: one, item: one };
        for (const child of children(one)) {
          if (child.id === cid) return { cls, post: one, item: child, parent: one };
          for (const sub of children(child)) if (sub.id === cid) return { cls, post: one, item: sub, parent: child };
        }
      }
    }
    return undefined;
  };
  const markRead = (cls: DiscussionClass, one: Dict) => {
    cls.unread.delete(String(one.id));
    cls.updated.delete(String(one.id));
  };
  const recount = (one: Dict) => {
    one.no_answer_followup = children(one).filter((c) => c.type === "followup" && c.no_answer === 1).length;
  };

  // The class page: who the account is in each class.
  fake.handle("page-class", (request, fixture) => {
    const cls = state.classes[request.path.replace("/class/", "")];
    if (!cls || !signedIn(request)) return undefined;
    const user = {
      id: ME, name: "Sample Student", email: "student@example.com", config: {}, can_admin: { [cls.nid]: cls.role === "professor" ? 10 : 0 },
      networks: [{ id: cls.nid, course_number: "SAMPLE 101", folders: ["hw1"], licensing: {}, config: {} }],
    };
    return { body: String(fixture.response.body).replace("</head>", `<script>USER = ${JSON.stringify(user)};</script>\n</head>`) };
  });

  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    if (!isOurClass(nid)) return undefined;
    const cls = state.classes[String(nid)];
    // By number or by id (as the site takes both); the id of a followup gives its post, as on the site.
    const hit = cls?.posts.find((one) => one.id === cid || String(one.nr) === String(cid)) ?? (cls ? find(cid)?.post : undefined);
    if (!cls || !hit || hit.nid !== cls.nid) return notFound;
    state.opened.push(`${cls.nid} ${String(cid)}`);
    markRead(cls, hit);
    const answerOut = ok(structuredClone(hit));
    if (state.saveAfterRead) {
      const target = children(hit).find((child) => child.id === state.saveAfterRead);
      if (target) {
        (target.history as Dict[]).unshift(version(OTHER, "", "<p>Someone else's newer text.</p>", NOW));
        target.history_size = (target.history as Dict[]).length;
        state.saveAfterRead = undefined;
      }
    }
    return answerOut;
  });

  fake.handle("network.filter_feed", (request) => {
    const p = params(request);
    if (!isOurClass(p.nid)) return undefined;
    const cls = state.classes[String(p.nid)];
    if (!cls) return rpcError("Unknown network");
    const unread = (item: Dict) => cls.unread.has(String(item.id));
    const updated = (item: Dict) => cls.updated.has(String(item.id));
    const listed = p.unread === 1 ? cls.posts.filter(unread) : p.updated === 1 ? cls.posts.filter((item) => unread(item) || updated(item)) : undefined;
    if (!listed) return undefined;
    return ok({ feed: listed.map((item) => feedItem(cls.nid, item, unread(item), updated(item))), t: 1790000000000, more: false, sort: "date_desc", live: {} });
  });

  fake.handle("content.mark_unread", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    const found = find(cid);
    if (!found || found.item !== found.post) return notFound;
    if (!found.cls.active) return inactive;
    found.cls.unread.add(String(found.post.id));
    found.cls.updated.delete(String(found.post.id));
    return ok("OK");
  });

  fake.handle("discussion.content.answer", (request) => {
    const p = params(request);
    if (!isOurs(p.cid) && !/^\d+$/.test(String(p.cid))) return undefined;
    const found = find(p.cid);
    if (!found || found.item !== found.post) return notFound;
    if (!found.cls.active) return inactive;
    const type = String(p.type);
    const existing = children(found.post).find((child) => child.type === type);
    if (!existing && type === "s_answer" && found.cls.role === "professor") return rpcError("No permission");
    const revision = Number(p.revision);
    if (existing && revision !== existing.history_size) return { ...ok({ bad: structuredClone(existing) }), unchecked: true };
    const entry = { anon: String(p.anonymous ?? "no"), uid: ME, subject: "", created: NOW, content: siteKeeps(p.content) };
    let item = existing;
    if (item) {
      (item.history as Dict[]).unshift(entry);
      item.history_size = (item.history as Dict[]).length;
      item.config = { editor: String(p.editor) };
    } else {
      item = { history_size: 1, folders: [], data: { embed_links: [] }, created: NOW, bucket_order: 3, tag_endorse: [], bucket_name: "Today", history: [entry], type, tag_endorse_arr: [], children: [], id: newId("ans"), config: { editor: String(p.editor) } };
      children(found.post).push(item);
    }
    markRead(found.cls, found.post);
    const { is_tag_endorse: _endorse, ...out } = item;
    return ok(structuredClone(out));
  });

  fake.handle("discussion.content.edit", (request) => {
    const p = params(request);
    if (!isOurs(p.cid)) return undefined;
    const found = find(p.cid);
    if (!found || found.item !== found.post) return notFound;
    if (!found.cls.active) return inactive;
    state.editing.push(`${found.cls.nid} ${String(found.post.id)} ${String(p.type)}`);
    return ok(newId("edt"));
  });

  fake.handle("discussion.content.cancel_edit", (request) => {
    const { nid } = params(request);
    if (!isOurClass(nid)) return undefined;
    state.editing = state.editing.filter((one) => !one.startsWith(`${String(nid)} `));
    return ok("OK");
  });

  fake.handle("discussion.content.create", (request) => {
    const p = params(request);
    if (!isOurClass(p.nid)) return undefined;
    const cls = state.classes[String(p.nid)];
    const found = find(p.cid);
    if (!cls || !found || found.cls !== cls) return notFound;
    if (!cls.active) return inactive;
    const base = { anon: String(p.anonymous ?? "no"), folders: [], data: null, subject: siteKeeps(p.subject), created: NOW, bucket_order: 3, bucket_name: "Today", tag_good: [], uid: ME, children: [], tag_good_arr: [], updated: NOW };
    const drafts = found.post.drafts as Dict;
    let item: Dict;
    if (p.type === "followup") {
      if (found.item !== found.post) return notFound;
      const config = (p.config ?? {}) as Dict;
      item = { ...base, no_upvotes: 0, type: "followup", no_answer: 1, id: newId("fol"), config: { editor: String(p.editor), ...(config.ionly ? { ionly: true } : {}) } };
      children(found.post).push(item);
      delete drafts.followup;
      recount(found.post);
    } else if (p.type === "feedback") {
      if (found.item.type !== "followup") return notFound;
      item = { ...base, type: "feedback", id: newId("rep"), config: { editor: String(p.editor) } };
      children(found.item).push(item);
      delete drafts[`${String(found.item.id)}_feedback`];
    } else return undefined;
    markRead(cls, found.post);
    return ok(structuredClone(item));
  });

  fake.handle("discussion.content.update", (request) => {
    const p = params(request);
    if (!isOurs(p.cid)) return undefined;
    const found = find(p.cid);
    if (!found || (found.item.type !== "followup" && found.item.type !== "feedback")) return found ? undefined : notFound;
    if (!found.cls.active) return inactive;
    found.item.subject = siteKeeps(p.subject);
    found.item.config = { ...(found.item.config as Dict), editor: String(p.editor) };
    found.item.updated = NOW;
    return ok(structuredClone(found.item));
  });

  fake.handle("discussion.content.mark_resolved", (request) => {
    const p = params(request);
    if (!isOurs(p.cid)) return undefined;
    const found = find(p.cid);
    if (!found || found.item.type !== "followup") return notFound;
    if (!found.cls.active) return inactive;
    found.item.no_answer = p.resolved === true ? 0 : 1;
    found.item.updated = NOW;
    recount(found.post);
    return ok(structuredClone(found.item));
  });

  fake.handle("discussion.content.delete", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid)) return undefined;
    if (state.deleted.has(String(cid))) return ok("OK");
    const found = find(cid);
    if (!found || !found.parent) return found ? undefined : notFound;
    if (!found.cls.active) return inactive;
    found.parent.children = children(found.parent).filter((child) => child !== found.item);
    state.deleted.add(String(cid));
    recount(found.post);
    return ok("OK");
  });

  fake.handle("discussion.content.auto_save", (request) => {
    const p = params(request);
    if (!isOurClass(p.network_id)) return undefined;
    const found = find(p.cid);
    if (!found) return notFound;
    const answers = p.type === "s_answer" || p.type === "i_answer";
    const key = p.type === "feedback" ? `${String(p.cid)}_feedback` : p.type === "followup" || answers ? String(p.type) : p.type === "self" ? (found.item === found.post ? "self" : String(p.cid)) : undefined;
    if (answers && (found.item !== found.post || found.post.type !== "question")) return undefined;
    if (!key || (p.type === "followup" && found.item !== found.post) || (p.type === "feedback" && found.item.type !== "followup")) return undefined;
    const drafts = found.post.drafts as Dict;
    if (p.body === null) delete drafts[key];
    else drafts[key] = { editor: String(p.editor), created_at: NOW, body: String(p.body) };
    return ok("OK");
  });

  fake.handle("generic.upload_paste_file", (request) => {
    const p = params(request);
    if (!isOurClass(p.nid)) return undefined;
    const name = String(p.name);
    state.uploads.push(name);
    return ok({ name, url: `/redirect/s3?bucket=uploads&prefix=paste%2F${ME}%2F0f1e2d3c4b5a69788796a5b4c3d2e1f0%2F${encodeURIComponent(name)}` });
  });

  return state;
}
