import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { classPages, feedOf, rpcError } from "../../../test/e2e/harness.ts";

/**
 * The post-marks group's part of the fake Piazza: two invented classes whose posts carry the marks
 * the real site keeps per account, and the marks' requests changing them as the real site does
 * (seen live in the write class, 2026-12-21):
 *
 * - every mark takes the item's id; a post number is refused ("cannot be found", and "Content does
 *   not exist" for archive); every mark answers "OK", also when nothing changes (marking twice keeps
 *   one mark);
 * - thumbs: `content.add_feedback` / `remove_feedback {cid, type}` add or remove the account's user id
 *   in `tag_endorse_arr` of an answer, `tag_good_arr` of the post, a followup or a reply; the post's
 *   `is_tag_good` and an answer's `is_tag_endorse` say whether the account's id is among them;
 * - follow: the post's `is_bookmarked`; favorite: `my_favorite` (and `num_favorites`); archive: the
 *   post's `archived: true` (absent when not archived);
 * - `content.get` marks a post read (it leaves the Unread and Updated lists); `content.mark_unread`
 *   (post id only) puts it back on the Unread list;
 * - the inactive class refuses the thumbs, follow and mark-unread with "Class is no longer active",
 *   and takes favorites and archive (as the real inactive class does).
 *
 * Every value here is invented. The user ids and names are the site's users fixture's (the signed-in
 * test account is ktest0000000001), so that whichever group's handler of that fixture answers, the
 * names agree. A test reads the state with `world.stateOf<MarksState>("post-marks")`.
 */

type Dict = Record<string, unknown>;

export const ACTIVE = "kfakemarks0001";
export const INACTIVE = "kfakemarks0002";
export const ME = "ktest0000000001";
export const OTHER = "ktest0000000002";
export const INSTRUCTOR = "ktest0000000009";

const USERS: Dict[] = [
  { id: ME, name: "Sample Student", role: "student" },
  { id: OTHER, name: "Other Student", role: "student" },
  { id: INSTRUCTOR, name: "Sample Instructor", role: "professor" },
];

export interface MarksClass {
  nid: string;
  active: boolean;
  posts: Dict[];
  unread: Set<string>;
  updated: Set<string>;
}

export interface MarksState {
  classes: Record<string, MarksClass>;
  /** Every `content.get`, as `<nid> <cid>`. */
  opened: string[];
  /** Ids sent to `content.report_spam`. */
  flagged: string[];
}

const T0 = "2026-11-02T09:00:00Z";
const T1 = "2026-11-03T10:30:00Z";

const version = (uid: string, subject: string, content: string) => ({ anon: "no", uid, subject, created: T0, content });

function reply(id: string, uid: string, text: string, good: string[] = []): Dict {
  return { anon: "no", folders: [], data: { embed_links: null }, subject: text, created: T1, bucket_order: 5, bucket_name: "This week", type: "feedback", tag_good: [], uid, children: [], tag_good_arr: good, id, updated: T1, config: { editor: "rte" } };
}

function followup(id: string, uid: string, text: string, children: Dict[] = [], extra: Dict = {}): Dict {
  return { anon: "no", folders: [], data: { embed_links: [] }, no_upvotes: 0, subject: text, created: T1, bucket_order: 5, bucket_name: "This week", type: "followup", tag_good: [], uid, children, tag_good_arr: [], no_answer: 0, id, updated: T1, config: { editor: "rte" }, ...extra };
}

function answer(id: string, type: "s_answer" | "i_answer", uid: string, text: string, endorsers: string[] = []): Dict {
  return { history_size: 1, folders: [], data: { embed_links: [] }, created: T1, bucket_order: 3, tag_endorse: [], bucket_name: "This week", history: [version(uid, "", text)], type, tag_endorse_arr: endorsers, children: [], id, config: { editor: "rte" }, is_tag_endorse: false };
}

function post(nid: string, nr: number, id: string, type: string, uid: string, subject: string, children: Dict[], extra: Dict = {}): Dict {
  return {
    history_size: 1, folders: ["hw1"], nr, data: { embed_links: [] }, created: T0, bucket_order: 3, no_answer_followup: 0,
    change_log: [{ anon: "no", uid, data: `${id}c`, v: "all", type: "create", when: T0 }], bucket_name: "This week",
    history: [version(uid, subject, `<p>${subject}, sample text.</p>`)], type, tags: ["hw1"], tag_good: [], unique_views: 4, children, tag_good_arr: [],
    id, config: { editor: "rte" }, status: "active", drafts: {}, request_instructor: 0, request_instructor_me: false, bookmarked: 1, num_favorites: 0,
    my_favorite: false, is_bookmarked: false, is_pinned: false, is_tag_good: false, q_edits: [], i_edits: [], s_edits: [], t: 1790000000000,
    default_anonymity: "no", my_post: uid === ME, nid, ...extra,
  };
}

export function freshState(): MarksState {
  const question = post(ACTIVE, 21, "kfakemark0021", "question", OTHER, "Sample question with every part", [
    answer("kfakemark021s", "s_answer", OTHER, "<p>A students' answer.</p>", [ME]),
    answer("kfakemark021i", "i_answer", INSTRUCTOR, "<p>An instructors' answer.</p>"),
    followup("kfakemark021a", OTHER, "<p>A student's followup.</p>", [reply("kfakemark021r", INSTRUCTOR, "<p>An instructor's reply.</p>"), reply("kfakemark021q", OTHER, "<p>A student's reply.</p>", [OTHER])]),
    followup("kfakemark021b", INSTRUCTOR, "<p>An instructor's followup.</p>"),
    followup("kfakemark021c", INSTRUCTOR, "<p>Instructors only.</p>", [], { config: { editor: "rte", ionly: true } }),
  ], { tag_good_arr: [OTHER], is_bookmarked: true });
  const note = post(ACTIVE, 22, "kfakemark0022", "note", INSTRUCTOR, "Sample unread note", []);
  const changed = post(ACTIVE, 23, "kfakemark0023", "note", INSTRUCTOR, "Sample updated note", []);
  const bare = post(ACTIVE, 24, "kfakemark0024", "question", ME, "Sample question without answers", []);
  const old = post(INACTIVE, 5, "kfakemark0105", "question", ME, "Old question in an inactive class", []);
  return {
    classes: {
      [ACTIVE]: { nid: ACTIVE, active: true, posts: [question, note, changed, bare], unread: new Set(["kfakemark0022"]), updated: new Set(["kfakemark0023"]) },
      [INACTIVE]: { nid: INACTIVE, active: false, posts: [old], unread: new Set(), updated: new Set() },
    },
    opened: [],
    flagged: [],
  };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000003" } });
const notFound = rpcError("The post you are looking for cannot be found");
const inactive = rpcError("Class is no longer active");

const arr = (item: Dict, key: string): string[] => (Array.isArray(item[key]) ? (item[key] as string[]) : []);

/** The post as `content.get` answers it to the signed-in account: `is_tag_good`, `is_tag_endorse` and `archived` follow the marks. */
function asAnswered(item: Dict): Dict {
  const children = (item.children as Dict[]).map((child) => (child.type === "s_answer" || child.type === "i_answer" ? { ...child, is_tag_endorse: arr(child, "tag_endorse_arr").includes(ME) } : child));
  const out: Dict = { ...item, children, is_tag_good: arr(item, "tag_good_arr").includes(ME), num_favorites: item.my_favorite === true ? 1 : 0 };
  if (item.archived !== true) delete out.archived;
  return out;
}

function feedItem(nid: string, item: Dict, isNew: boolean, changed: boolean): Dict {
  const current = ((item.history as Dict[])[0] ?? {}) as Dict;
  return {
    fol: "hw1|", m: 1790000000000, rq: 0, id: item.id, unique_views: item.unique_views, score: 1, nid, is_new: isNew, bucket_name: "This week", bucket_order: 3,
    folders: item.folders, nr: item.nr, main_version: changed ? 2 : 1, request_instructor: 0, log: [{ t: T0, n: "create" }], subject: current.subject,
    no_answer_followup: 0, type: item.type, content_snipet: String(current.content).replace(/<[^>]+>/g, ""), modified: T0, num_favorites: 0, tags: item.tags,
    gd_f: 0, view_adjust: 0, updated: T0, status: item.status, ...(isNew ? {} : { version: 1 }),
  };
}

export default function install(fake: Fake): MarksState {
  const state = freshState();
  feedOf(fake, (nid) => state.classes[nid]?.posts as unknown as Dict[] | undefined, () => ({}), (nid, post) => (state.classes[nid]?.unread.has(String(post.id)) ? "unread" : state.classes[nid]?.updated.has(String(post.id)) ? "updated" : undefined));
  classPages(fake, Object.fromEntries(Object.keys(state.classes).map((nid, index) => [nid, `SAMPLE 10${index + 1}`])), (nid) => state.classes[nid]?.active === false);
  const classOf = (nid: unknown): MarksClass | undefined => state.classes[String(nid)];
  /** The post with this id (never a number: the marks take ids), or the post holding the answer, followup or reply with it. */
  const find = (cid: unknown): { cls: MarksClass; post: Dict; item: Dict } | undefined => {
    for (const cls of Object.values(state.classes)) {
      for (const post of cls.posts) {
        if (post.id === cid) return { cls, post, item: post };
        for (const child of post.children as Dict[]) {
          if (child.id === cid) return { cls, post, item: child };
          for (const sub of (child.children as Dict[] | undefined) ?? []) if (sub.id === cid) return { cls, post, item: sub };
        }
      }
    }
    return undefined;
  };
  const isOurs = (cid: unknown): boolean => typeof cid === "string" && cid.startsWith("kfakemark");
  const isOurClass = (nid: unknown): boolean => typeof nid === "string" && nid.startsWith("kfakemarks");

  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    if (!isOurClass(nid)) return undefined;
    const cls = classOf(nid);
    const item = cls?.posts.find((one) => one.id === cid || String(one.nr) === String(cid));
    if (!cls || !item) return notFound;
    state.opened.push(`${cls.nid} ${String(cid)}`);
    cls.unread.delete(String(item.id));
    cls.updated.delete(String(item.id));
    return ok(asAnswered(item));
  });

  fake.handle("network.filter_feed", (request) => {
    const p = params(request);
    if (!isOurClass(p.nid)) return undefined;
    const cls = classOf(p.nid);
    if (!cls) return rpcError("Unknown network");
    const unread = (item: Dict) => cls.unread.has(String(item.id));
    const updated = (item: Dict) => cls.updated.has(String(item.id));
    const listed = p.unread === 1 ? cls.posts.filter(unread) : p.updated === 1 ? cls.posts.filter((item) => unread(item) || updated(item)) : p.following === 1 ? cls.posts.filter((item) => item.is_bookmarked === true && item.archived !== true) : p.hidden === 1 ? cls.posts.filter((item) => item.archived === true) : undefined;
    if (!listed) return undefined;
    return ok({ feed: listed.map((item) => feedItem(cls.nid, item, unread(item), updated(item))), t: 1790000000000, more: false, sort: "date_desc", live: {} });
  });

  fake.handle("content.mark_unread", (request) => {
    const { cid } = params(request);
    if (!isOurs(cid) && !/^\d+$/.test(String(cid))) return undefined;
    const found = find(cid);
    if (!found || found.item !== found.post) return notFound;
    if (!found.cls.active) return inactive;
    found.cls.unread.add(String(found.post.id));
    found.cls.updated.delete(String(found.post.id));
    return ok("OK");
  });

  /** A mark on one item: refused for a number or an unknown id, and in the inactive class when the real one refuses it. */
  const mark = (fixtureId: string, opts: { posts: boolean; refusedWhenInactive: boolean; missing?: string }, change: (item: Dict, request: FakeRequest) => void) => {
    fake.handle(fixtureId, (request) => {
      const { cid } = params(request);
      if (!isOurs(cid) && !/^\d+$/.test(String(cid))) return undefined;
      const found = find(cid);
      if (!found || (opts.posts && found.item !== found.post)) return opts.missing ? rpcError(opts.missing) : notFound;
      if (opts.refusedWhenInactive && !found.cls.active) return inactive;
      change(found.item, request);
      return ok("OK");
    });
  };
  const thumbsKey = (item: Dict): string => (item.type === "s_answer" || item.type === "i_answer" ? "tag_endorse_arr" : "tag_good_arr");
  mark("post-marks.content.add_feedback", { posts: false, refusedWhenInactive: true }, (item) => {
    const key = thumbsKey(item);
    if (!arr(item, key).includes(ME)) item[key] = [ME, ...arr(item, key)];
  });
  mark("post-marks.content.remove_feedback", { posts: false, refusedWhenInactive: true }, (item) => {
    const key = thumbsKey(item);
    item[key] = arr(item, key).filter((id) => id !== ME);
  });
  mark("post-marks.content.bookmark", { posts: true, refusedWhenInactive: true }, (item) => {
    item.is_bookmarked = true;
  });
  mark("post-marks.content.unbookmark", { posts: true, refusedWhenInactive: true }, (item) => {
    item.is_bookmarked = false;
  });
  mark("post-marks.content.mark_favorite", { posts: true, refusedWhenInactive: false }, (item) => {
    item.my_favorite = true;
  });
  mark("post-marks.content.mark_unfavorite", { posts: true, refusedWhenInactive: false }, (item) => {
    item.my_favorite = false;
  });
  mark("post-marks.network.del_item", { posts: true, refusedWhenInactive: false, missing: "Content does not exist" }, (item) => {
    item.archived = true;
  });
  mark("post-marks.network.add_item", { posts: true, refusedWhenInactive: false, missing: "Content does not exist" }, (item) => {
    delete item.archived;
  });
  // A post, an answer or a followup (the menus that have the item); a reply has no Flag item.
  mark("post-marks.content.report_spam", { posts: false, refusedWhenInactive: false }, (item) => {
    state.flagged.push(String(item.id));
  });

  // Names and roles of the users these posts show; ids the group does not know are left to the site's own fixture.
  fake.handle("post-logic-api-network.get_users-8e4b77", (request) => {
    const ids = (params(request).ids as unknown[] | undefined) ?? [];
    if (!ids.every((id) => USERS.some((user) => user.id === id))) return undefined;
    return ok(USERS.filter((user) => ids.includes(user.id)).map((user) => ({ ...user, endorser: {}, admin: user.role !== "student", photo: null, photo_url: null, us: false, facebook_id: null })));
  });

  return state;
}
