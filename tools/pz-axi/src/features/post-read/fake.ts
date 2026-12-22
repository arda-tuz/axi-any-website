import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { FILES, classPages, feedOf, rpcError } from "../../../test/e2e/harness.ts";

/**
 * The post-read group's part of the fake Piazza: two invented classes with posts whose answers have
 * the structure `content.get` was seen returning (versions, answers, followups with replies, a
 * duplicate marker, files), and the read state that the real site keeps per account:
 *
 * - `content.get` marks a post read, `content.mark_unread` / `content.view` (post id only, as on the
 *   site: a post number is "cannot be found") mark it unread / read;
 * - the feed's Unread filter (`network.filter_feed {unread: 1}`) lists the unread posts, its Updated
 *   filter (`{updated: 1}`) the unread ones and the read ones changed since (`version` < `main_version`);
 * - the inactive class refuses `content.mark_unread` with "Class is no longer active", as the real
 *   inactive class does.
 *
 * Every value here is invented. A test reads the state with `world.stateOf<PostReadState>("post-read")`.
 */

type Dict = Record<string, unknown>;

export const ACTIVE = "kfakeclass0001";
export const INACTIVE = "kfakeclass0002";
export const STUDENT = "ktest0000000001";
export const OTHER = "ktest0000000002";
export const INSTRUCTOR = "ktest0000000009";

const USERS: Dict[] = [
  { id: STUDENT, name: "Sample Student", role: "student" },
  { id: OTHER, name: "Other Student", role: "student" },
  { id: INSTRUCTOR, name: "Sample Instructor", role: "professor" },
];

export interface FakeClass {
  nid: string;
  active: boolean;
  posts: Dict[];
  unread: Set<string>;
  /** Posts read before and changed since (the feed's Updated filter). */
  updated: Set<string>;
  /** The lists say `more: true` (a list the site cut short). */
  more?: boolean;
}

export interface PostReadState {
  classes: Record<string, FakeClass>;
  /** The bytes of each file, by its path on the file host. */
  files: Record<string, string>;
  /** Every `content.get`, as `<nid> <cid>`: which posts were opened. */
  opened: string[];
}

const T0 = "2026-11-02T09:00:00Z";
const T1 = "2026-11-02T10:30:00Z";
const T2 = "2026-11-03T08:15:00Z";
const T3 = "2026-11-04T12:00:00Z";

const filePath = (name: string) => `paste/${STUDENT}/0f1e2d3c4b5a69788796a5b4c3d2e1f0/${name}`;
const s3 = (name: string) => `/redirect/s3?bucket=uploads&amp;prefix=${encodeURIComponent(filePath(name))}`;

const version = (uid: string, subject: string, content: string, created: string, anon = "no") => ({ anon, uid, subject, created, content });

function reply(id: string, uid: string, subject: string, created: string, extra: Dict = {}): Dict {
  return { anon: "no", folders: [], data: { embed_links: null }, subject, created, bucket_order: 5, bucket_name: "This week", type: "feedback", tag_good: [], uid, children: [], tag_good_arr: [], id, updated: created, config: { editor: "rte" }, ...extra };
}

function followup(id: string, subject: string, created: string, extra: Dict = {}): Dict {
  return { anon: "no", folders: [], data: { embed_links: [] }, no_upvotes: 0, subject, created, bucket_order: 5, bucket_name: "This week", type: "followup", tag_good: [], uid: STUDENT, children: [], tag_good_arr: [], no_answer: 0, id, updated: created, config: { editor: "rte" }, ...extra };
}

function answer(id: string, type: "s_answer" | "i_answer", versions: Dict[], endorsers: string[]): Dict {
  return { history_size: versions.length, folders: [], data: { embed_links: [] }, created: String(versions.at(-1)?.created), bucket_order: 3, tag_endorse: [], bucket_name: "This week", history: versions, type, tag_endorse_arr: endorsers, children: [], id, config: { editor: "rte" }, is_tag_endorse: false };
}

function post(nid: string, nr: number, id: string, type: string, versions: Dict[], children: Dict[], extra: Dict = {}): Dict {
  const log: Dict[] = [{ anon: "no", uid: String(versions.at(-1)?.uid), data: `${id}c`, v: "all", type: "create", when: String(versions.at(-1)?.created) }];
  for (const v of versions.slice(0, -1).reverse()) log.push({ anon: "no", uid: String(v.uid), data: `${id}u`, v: "all", type: "update", when: String(v.created) });
  for (const child of children) {
    if (child.type === "followup") {
      log.push({ anon: String(child.anon), ...(child.uid ? { uid: String(child.uid) } : { uid_a: String(child.uid_a) }), to: id, type: "followup", when: String(child.created), cid: String(child.id) });
      for (const sub of child.children as Dict[]) if (sub.type === "feedback") log.push({ anon: String(sub.anon), uid: String(sub.uid), to: String(child.id), type: "feedback", when: String(sub.created), cid: String(sub.id) });
    } else {
      log.push({ anon: "no", uid: String(dictAt(child, "history", 0).uid), data: `${child.id}d`, to: id, type: String(child.type), when: String(child.created) });
    }
  }
  return {
    history_size: versions.length, folders: ["hw1"], nr, data: { embed_links: [] }, created: String(versions.at(-1)?.created), bucket_order: 3, no_answer_followup: 0,
    change_log: log, bucket_name: "This week", history: versions, type, tags: ["hw1", "student"], tag_good: [], unique_views: 12, children, tag_good_arr: [],
    id, config: { editor: "rte" }, status: "active", drafts: {}, request_instructor: 0, request_instructor_me: false, bookmarked: 1, num_favorites: 0,
    my_favorite: false, is_bookmarked: false, is_pinned: false, is_tag_good: false, q_edits: [], i_edits: [], s_edits: [], t: 1790000000000,
    default_anonymity: "no", my_post: false, nid, ...extra,
  };
}

const dictAt = (item: Dict, key: string, i: number): Dict => ((item[key] as Dict[] | undefined)?.[i] ?? {}) as Dict;

export function freshState(): PostReadState {
  const rich = post(ACTIVE, 12, "kfakepost00012", "question", [
    version(OTHER, "Sample question about lists (edited)", "<p>How do I sort a list? <b>Edited</b> to add details.</p>", T1),
    version(STUDENT, "Sample question about lists", "<p>How do I sort a list?</p>", T0),
  ], [
    answer("kfakeans00012s", "s_answer", [version(OTHER, "", "<p>Use sorted(), second version.</p>", T2), version(OTHER, "", "<p>Use sorted().</p>", T1)], [INSTRUCTOR, STUDENT]),
    answer("kfakeans00012i", "i_answer", [version(INSTRUCTOR, "", "<md>Use `list.sort()` for **in place**.</md>", T2)], []),
    followup("kfakefu00012a", "<p>Does it work on tuples?</p>", T1, {
      tag_good_arr: [INSTRUCTOR],
      children: [reply("kfakefb00012a", INSTRUCTOR, "<p>Only with sorted().</p>", T2, { tag_good_arr: [STUDENT] })],
    }),
    followup("kfakefu00012b", "<md>Anonymous question: a < b?</md>", T2, { anon: "stud", uid: undefined, uid_a: "a_0", no_answer: 1, config: { editor: "md" } }),
    followup("kfakefu00012c", `<p>See the files</p><p><img src="${s3("plot.png")}" alt="plot.png" /></p><p><a href="${s3("notes.pdf")}" target="_blank" rel="noopener noreferrer">notes.pdf</a></p>`, T2),
    followup("kfakefu00012d", "<p>Staff only note</p>", T3, { uid: INSTRUCTOR, config: { editor: "rte", ionly: true } }),
    followup("kfakefu00012e", "Old duplicate\n<p>Merged text of the duplicate.</p>", T3, {
      config: {},
      children: [{ anon: "no", folders: [], data: { embed_links: null }, subject: "", created: T3, bucket_order: 5, bucket_name: "This week", type: "dupe", uid: STUDENT, children: [], id: "kfakedupe0012", updated: T3, config: {} }],
    }),
  ], { tag_good_arr: [INSTRUCTOR, OTHER], unique_views: 31 });
  // JSON has no `undefined`: the anonymous followup carries no uid at all, as on the site.
  delete (rich.children as Dict[])[3]?.uid;
  const note = post(ACTIVE, 13, "kfakepost00013", "note", [version(INSTRUCTOR, "Sample note", "<md>Exam rules: a < b & c.\n\n- bring a pen</md>", T2)], [], { status: "private", unique_views: 1 });
  const bare = post(ACTIVE, 14, "kfakepost00014", "question", [version(STUDENT, "Sample unanswered question", "<p>Nobody answered this yet.</p>", T3)], [], { unique_views: 0 });
  const asked = post(ACTIVE, 16, "kfakepost00016", "question", [version(STUDENT, "Sample live question", "<p>Asked during the session.</p>", T3)], [], { config: { editor: "rte", live: "l2", live_closed: true }, upvotes: 3, my_upvote: true });
  const changed = post(ACTIVE, 15, "kfakepost00015", "note", [version(INSTRUCTOR, "Sample changed note", "<p>Changed after it was read.</p>", T3), version(INSTRUCTOR, "Sample changed note", "<p>First text.</p>", T0)], []);
  const old = post(INACTIVE, 5, "kfakepost00105", "question", [version(STUDENT, "Old read question", "<p>Read already.</p>", T0)], []);
  const oldUnread = post(INACTIVE, 6, "kfakepost00106", "question", [version(OTHER, "Old unread question", "<p>Never opened.</p>", T0)], []);
  return {
    classes: {
      [ACTIVE]: { nid: ACTIVE, active: true, posts: [rich, note, bare, changed, asked], unread: new Set(["kfakepost00013"]), updated: new Set(["kfakepost00015"]) },
      [INACTIVE]: { nid: INACTIVE, active: false, posts: [old, oldUnread], unread: new Set(["kfakepost00106"]), updated: new Set() },
    },
    files: { [filePath("plot.png")]: "fake png bytes\n", [filePath("notes.pdf")]: "%PDF-1.4 fake notes\n" },
    opened: [],
  };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000001" } });
const notFound = rpcError("The post you are looking for cannot be found");

function feedItem(nid: string, item: Dict, isNew: boolean, changed: boolean): Dict {
  const current = dictAt(item, "history", 0);
  return {
    fol: "hw1|", m: 1790000000000, rq: 0, id: item.id, unique_views: item.unique_views, score: 1, nid, is_new: isNew, bucket_name: "This week", bucket_order: 3,
    folders: item.folders, nr: item.nr, main_version: changed ? 2 : 1, request_instructor: 0, log: [{ t: String(item.created), n: "create" }], subject: current.subject,
    no_answer_followup: 0, type: item.type, content_snipet: String(current.content).replace(/<[^>]+>/g, "").slice(0, 120), modified: String(item.created),
    num_favorites: 0, tags: item.tags, gd_f: 0, view_adjust: 0, updated: String(item.created), status: item.status, ...(isNew ? {} : { version: 1 }),
  };
}

export default function install(fake: Fake): PostReadState {
  const state = freshState();
  feedOf(fake, (nid) => state.classes[nid]?.posts as unknown as Dict[] | undefined, () => ({}), (nid, post) => (state.classes[nid]?.unread.has(String(post.id)) ? "unread" : state.classes[nid]?.updated.has(String(post.id)) ? "updated" : undefined));
  classPages(fake, Object.fromEntries(Object.keys(state.classes).map((nid, index) => [nid, `SAMPLE 10${index + 1}`])), (nid) => state.classes[nid]?.active === false);
  const classOf = (nid: unknown): FakeClass | undefined => state.classes[String(nid)];
  const byId = (cid: unknown): { cls: FakeClass; item: Dict } | undefined => {
    for (const cls of Object.values(state.classes)) {
      const item = cls.posts.find((one) => one.id === cid);
      if (item) return { cls, item };
    }
    return undefined;
  };
  // The redirect and the file host answer without a session (and without the csrf header of API
  // calls), as the real ones do (probed 2026-12-21).
  fake.allowAnonymous(["post-read.redirect-s3", "post-read.file-bytes"]);
  // The redirect to the file host is the endpoint's normal answer (302), but the fake takes a fixture
  // outside 2xx for an error case that a test selects; so it is selected for every request here.
  fake.select("post-read.redirect-s3", Number.MAX_SAFE_INTEGER);

  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    const cls = classOf(nid);
    const item = cls?.posts.find((one) => one.id === cid || String(one.nr) === String(cid));
    if (!cls || !item) return notFound;
    state.opened.push(`${cls.nid} ${String(cid)}`);
    cls.unread.delete(String(item.id));
    cls.updated.delete(String(item.id));
    return ok(item);
  });

  fake.handle("network.filter_feed", (request) => {
    const p = params(request);
    const cls = classOf(p.nid);
    if (!cls) return rpcError("Unknown network");
    const unread = (item: Dict) => cls.unread.has(String(item.id));
    const updated = (item: Dict) => cls.updated.has(String(item.id));
    const listed = p.unread === 1 ? cls.posts.filter(unread) : p.updated === 1 ? cls.posts.filter((item) => unread(item) || updated(item)) : undefined;
    if (!listed) return undefined;
    return ok({ feed: listed.map((item) => feedItem(cls.nid, item, unread(item), updated(item))), t: 1790000000000, more: cls.more === true, sort: "date_desc", live: {} });
  });

  fake.handle("content.mark_unread", (request) => {
    const found = byId(params(request).cid);
    if (!found) return notFound;
    if (!found.cls.active) return rpcError("Class is no longer active");
    found.cls.unread.add(String(found.item.id));
    found.cls.updated.delete(String(found.item.id));
    return ok("OK");
  });

  fake.handle("post-read.content.view", (request) => {
    const found = byId(params(request).cid);
    if (!found) return notFound;
    found.cls.unread.delete(String(found.item.id));
    found.cls.updated.delete(String(found.item.id));
    return ok("OK");
  });

  fake.handle("post-read.network.find_similar", (request) => {
    const p = params(request);
    const cls = classOf(p.nid);
    if (!cls) return rpcError("Unknown network");
    const words = String(p.query).toLowerCase().replace(/<[^>]+>/g, " ").split(/[^a-z0-9]+/).filter((word) => word.length > 2);
    const list = cls.posts
      .filter((item) => item.nr !== p.to_nr)
      .map((item) => {
        const current = dictAt(item, "history", 0);
        const text = `${String(current.subject)} ${String(current.content)}`.toLowerCase();
        const hits = words.filter((word) => text.includes(word));
        return { item, current, hits };
      })
      .filter(({ hits }) => hits.length > 0)
      .sort((a, b) => b.hits.length - a.hits.length)
      .map(({ item, current, hits }) => ({ highlight: `Sample: ___bold_start___${hits[0]}___bold_end___ in ${String(current.subject)}`, score: hits.length * 3.25, nr: item.nr, subject: current.subject, id: item.id }));
    return ok({ query: words.join(" "), list });
  });

  fake.handle("post-read.content.get_followup_summary", (request) => {
    const found = byId(params(request).cid);
    if (!found) return notFound;
    const summary = { summary: "Students asked how to sort.\nAn instructor answered.", when: T3 };
    found.item.followup_summary = summary;
    return ok(summary);
  });

  fake.handle("post-read.redirect-s3", (request) => {
    const prefix = String(request.query.prefix ?? "");
    if (!(prefix in state.files)) return { status: 404, body: "", unchecked: true };
    return { status: 302, headers: { location: `${FILES}/${prefix}` }, body: "" };
  });

  fake.handle("post-read.file-bytes", (request) => {
    const path = request.path.replace(/^\//, "");
    const bytes = state.files[path];
    return bytes === undefined ? { status: 404, body: "", unchecked: true } : { status: 200, headers: { "content-type": "text/plain" }, body: bytes };
  });

  // Names of the users these posts show. Ids the group does not know are left to the site's own fixture.
  fake.handle("post-logic-api-network.get_users-8e4b77", (request) => {
    const ids = (params(request).ids as unknown[] | undefined) ?? [];
    if (!ids.every((id) => USERS.some((user) => user.id === id))) return undefined;
    return ok(USERS.filter((user) => ids.includes(user.id)).map((user) => ({ ...user, endorser: {}, admin: user.role !== "student", photo: null, photo_url: null, us: false, facebook_id: null })));
  });

  return state;
}
