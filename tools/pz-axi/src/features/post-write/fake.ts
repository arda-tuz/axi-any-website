import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { feedOf, rpcError, signedIn, siteKeeps, siteTitle, siteFiles } from "../../../test/e2e/harness.ts";

/**
 * The post-write group's part of the fake Piazza: one invented class whose posts, saved drafts and
 * uploads change the way the real site was seen changing them (docs/api-notes.md):
 *
 * - `content.get` takes a post's number or id and answers a deleted post `{nr, status: "deleted"}`;
 *   every write takes the id only (a number is "cannot be found");
 * - `content.update` needs `revision` = the post's number of versions and answers a stale one
 *   `{bad: <the post>}` without changing it; `visibility: "all"` makes a private post public;
 * - `content.update` with `must_read: false` takes a post off the reading list with its options;
 * - `content.delete`, `network.delete_draft` and `user.remove_file` answer "OK" also for what is not there;
 * - `content.duplicate` turns the duplicate into a followup of the other post;
 * - `content.create` with `draftId` removes that draft;
 * - a post to a class group (`config.feed_groups` = the group's id) is filed under a folder with the
 *   group's name too; an edit without `visibility: <group id>` takes that folder away (seen live).
 *
 * Every value here is invented, and the ids are this group's own (`kpw...`). A test reads the state
 * with `world.stateOf<PostWriteState>("post-write")`.
 */

type Dict = Record<string, unknown>;

export const CLASS = "kpwclass00001";
/** A class where the account has uploaded nothing and saved no draft. */
export const EMPTY = "kpwclass00002";
/** The account the shared profile fixture answers. */
export const ME = "ktest0000000001";

/** The class's groups; the account is in the first two. */
export const GROUPS = [
  { id: `kpwgroupaaa1_${CLASS}`, name: "project-a" },
  { id: `kpwgroupbbb1_${CLASS}`, name: "project-b" },
  { id: `kpwgroupccc1_${CLASS}`, name: "project-c" },
];

export interface PostWriteState {
  /** The account's `config.feed_groups`: its groups and other audiences. */
  feedGroups: string[];
  posts: Dict[];
  drafts: Record<string, Record<string, Dict>>;
  files: Record<string, Record<string, Dict>>;
  /** Post ids whose next `content.update` meets a newer version (another edit got there first). */
  stale: Set<string>;
  /** The class's folders, as the site lists them (a subfolder is `parent\u2215child`). */
  folders: string[];
  /** Folders the site takes from the form and does not file the post under. */
  loses: string[];
  nextNr: number;
  nextId: number;
}

const T0 = "2026-12-01T09:00:00Z";
const T1 = "2026-12-02T10:30:00Z";
const NOW = "2026-12-21T12:00:00Z";

const version = (subject: string, content: string, created: string, anon = "no"): Dict => ({ anon, uid: ME, subject, created, content });

function post(nid: string, nr: number, id: string, type: string, versions: Dict[], extra: Dict = {}): Dict {
  return {
    history_size: versions.length, folders: ["hw1"], nr, data: { embed_links: [] }, created: String(versions.at(-1)?.created), bucket_order: 3, no_answer_followup: 0,
    change_log: [{ anon: "no", uid: ME, data: `${id}c`, v: "all", type: "create", when: String(versions.at(-1)?.created) }], bucket_name: "This week", history: versions, type,
    tags: ["hw1", "instructor-question"], tag_good: [], unique_views: 3, children: [], tag_good_arr: [], no_answer: 0, id, config: { editor: "md" }, status: "active", drafts: {},
    request_instructor: 0, request_instructor_me: false, bookmarked: 1, num_favorites: 0, my_favorite: false, is_bookmarked: false, is_pinned: false, is_tag_good: false,
    q_edits: [], i_edits: [], s_edits: [], t: 1790000000000, default_anonymity: "no", my_post: true, nid, ...extra,
  };
}

function draft(id: string, summary: string, content: string, type: string, folders: string[], group = ""): Dict {
  return {
    content, editorType: "md", selectedPrivateUsers: {}, folders,
    btn: {
      post_type_note: type === "note", post_type_poll: false, post_type_question: type === "question", class_live: false, entire_group: !group, class_subgroup: Boolean(group), individual_members: false,
      selections_allowed_one: true, selections_allowed_more: false, poll_close_date_after: true, poll_close_date_never: 0, show_poll_results_before_member_votes: true,
      show_poll_results_after_member_votes: false, show_poll_results_after_poll_closes: false, show_poll_results_keep_private: false, revotes_no: true, revotes_yes: false,
      poll_anonymity_everyone: true, poll_anonymity_nobody: false, poll_anonymity_students: false, publish_later: false, publish_now: true, posting_options_bypass_email: false,
      notify_mobile_update_input: false, must_read: 0, must_read_manual: true, must_read_to_post: false, must_read_expire: null, schedule_later: false, schedule_later_time: null,
    },
    txt: { subgroup_dropdown: group, post_summary: summary, input_poll_explanation: "", poll_close_date_menu: 48, new_post_anonymity: "no" },
    questions: [{ answers: [], explanation: "" }], id, created_at: T1,
  };
}

const s3 = (name: string) => `/redirect/s3?bucket=uploads&prefix=paste%2F${ME}%2F00aa11bb22cc33dd%2F${encodeURIComponent(name)}`;

export function freshState(): PostWriteState {
  return {
    posts: [
      post(CLASS, 21, "kpwpost000021", "question", [version("Sample question to edit", "<md>How do I **sort** a list?</md>", T0)]),
      post(CLASS, 22, "kpwpost000022", "note", [version("Sample private note", "<p>Only for instructors.</p>", T1), version("Sample private note", "<p>First text.</p>", T0)], {
        config: { editor: "rte", feed_groups: `instr_${CLASS},${ME}` }, folders: ["other"], tags: ["other", "instructor-note"],
      }),
      post(CLASS, 23, "kpwpost000023", "question", [version("Sample duplicate question", "<md>How do I sort?</md>", T1)]),
      post(CLASS, 24, "kpwpost000024", "question", [version("Sample deleted question", "<md>Gone.</md>", T0)], { status: "deleted" }),
      post(CLASS, 25, "kpwpost000025", "note", [version("Sample required reading", "<md>Read this first.</md>", T0)], {
        config: { editor: "md", must_read: true, must_read_to_post: true, must_read_expire: 1800000000000, must_read_version: 1 },
      }),
      post(CLASS, 26, "kpwpost000026", "note", [version("Sample group note", "<md>For the group.</md>", T0)], {
        config: { editor: "md", feed_groups: GROUPS[0]?.id }, folders: ["hw1", "project-a"], tags: ["hw1", "project-a", "instructor-note"],
      }),
    ],
    drafts: { [CLASS]: { kpwdraft00001: draft("kpwdraft00001", "Sample saved draft", "<md>Draft text.</md>", "note", ["hw2"]), kpwdraft00002: draft("kpwdraft00002", "Sample group draft", "<md>For the group.</md>", "question", ["hw1"], GROUPS[1]?.id) }, [EMPTY]: {} },
    files: {
      [CLASS]: {
        kpwfile000001: { size: "48", created: T0, name: "sample-notes.txt", url: s3("sample-notes.txt") },
        kpwfile000002: { size: "2048", created: T1, name: "sample-plot.png", url: s3("sample-plot.png") },
      },
      [EMPTY]: {},
    },
    feedGroups: [`instr_${CLASS}`, ME, String(GROUPS[0]?.id), String(GROUPS[1]?.id), String(GROUPS[0]?.id)],
    stale: new Set(),
    folders: ["hw1", "hw2", "other"],
    loses: [],
    nextNr: 30,
    nextId: 1,
  };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000003" } });
const notFound = rpcError("The post you are looking for cannot be found");
const current = (item: Dict): Dict => ((item.history as Dict[])[0] ?? {}) as Dict;

/** The folder the site files a group post under: the group's name. */
const groupName = (feedGroups: unknown): string[] => GROUPS.filter((one) => one.id === feedGroups).map((one) => one.name);

export default function install(fake: Fake): PostWriteState {
  const state = freshState();
  const known = (nid: unknown) => nid === CLASS || nid === EMPTY;
  const byId = (cid: unknown): Dict | undefined => state.posts.find((one) => one.id === cid);
  const live = (cid: unknown): Dict | undefined => {
    const item = byId(cid);
    return item && item.status !== "deleted" ? item : undefined;
  };
  /** The folders of a form the site files the post under: it leaves out one it does not know, without a word. */
  const filed = (names: unknown): string[] => siteFiles((names as string[]).filter((name) => state.folders.includes(name) && !state.loses.includes(name)));
  const newId = (prefix: string) => `${prefix}${String(state.nextId++).padStart(13 - prefix.length, "0")}`;

  fake.handle("post-write.class-page", (request, fixture) => {
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    const user = {
      id: ME, name: "Sample Student", email: "student@example.com", can_admin: { [CLASS]: 15 }, config: { feed_groups: state.feedGroups },
      networks: [{ id: CLASS, course_number: "SAMPLE 101", folders: state.folders, licensing: {}, config: { class_sections: { allow_enroll: 0, section_list: GROUPS } } }],
    };
    return { body: String(fixture.response.body).replace("</head>", `<script>USER = ${JSON.stringify(user)};</script>\n</head>`) };
  });

  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    // Another group's class: left to the fixture's own answer (this group handles its own ids only).
    if (!known(nid)) return undefined;
    const item = state.posts.find((one) => one.nid === nid && (one.id === cid || String(one.nr) === String(cid)));
    if (!item) return notFound;
    // A deleted post: the site answers only its number and status (probed 2026-12-21).
    if (item.status === "deleted") return { ...ok({ nr: item.nr, status: "deleted" }), unchecked: true };
    return ok(item);
  });

  fake.handle("post-write.content.create", (request) => {
    const p = params(request);
    if (!known(p.nid)) return rpcError("Unknown network");
    const nr = state.nextNr++;
    const id = newId("kpwnew");
    const config: Dict = { editor: String(p.editor ?? "rte"), ...((p.config as Dict | undefined)?.feed_groups ? { feed_groups: (p.config as Dict).feed_groups } : {}) };
    const folders = [...filed(p.folders), ...groupName(config.feed_groups)];
    const item = post(String(p.nid), nr, id, String(p.type), [version(siteTitle(p.subject), siteKeeps(p.content), NOW, String(p.anonymous))], {
      folders, tags: [...folders, `instructor-${String(p.type)}`], config, unique_views: 0,
    });
    state.posts.push(item);
    if (p.draftId) delete state.drafts[String(p.nid)]?.[String(p.draftId)];
    return ok(item);
  });

  fake.handle("post-write.content.update", (request) => {
    const p = params(request);
    const item = live(p.cid);
    if (!item) return notFound;
    if (state.stale.delete(String(item.id))) {
      // Another edit got there first: the site keeps the post and answers it as it is now.
      (item.history as Dict[]).unshift(version(String(current(item).subject), "<md>Someone else's edit.</md>", NOW));
      item.history_size = (item.history as Dict[]).length;
    }
    if (p.revision !== item.history_size) return { ...ok({ bad: item }), unchecked: true };
    (item.history as Dict[]).unshift(version(siteTitle(p.subject), siteKeeps(p.content), NOW, String(p.anonymous)));
    item.history_size = (item.history as Dict[]).length;
    item.type = p.type;
    const config = item.config as Dict;
    if (Array.isArray(p.folders)) {
      // The group's own folder stays only when the edit says the post is for the group.
      const own = groupName(config.feed_groups);
      const kept = filed((p.folders as string[]).filter((name) => !own.includes(name)));
      item.folders = p.visibility === config.feed_groups ? [...kept, ...own] : kept;
    }
    config.editor = p.editor;
    if (p.visibility === "all") delete config.feed_groups;
    // An edit says each time whether the post is on the reading list; Convert (no must_read) leaves it (seen live 2026-12-22).
    if (p.must_read !== undefined) {
      for (const key of ["must_read", "must_read_to_post", "must_read_expire"]) delete config[key];
      if (p.must_read === true) {
        config.must_read = true;
        config.must_read_version = Number(config.must_read_version ?? 0) + 1;
        if (p.must_read_to_post === true) config.must_read_to_post = true;
        if (typeof p.must_read_expire === "number") config.must_read_expire = p.must_read_expire;
      }
    }
    return ok(item);
  });

  fake.handle("post-write.content.delete", (request) => {
    const item = byId(params(request).cid);
    if (item) item.status = "deleted";
    return ok("OK");
  });

  fake.handle("post-write.content.auto_save", (request) => {
    const p = params(request);
    const item = live(p.cid);
    if (!item) return notFound;
    const drafts = item.drafts as Dict;
    if (p.body === null) delete drafts[String(p.type)];
    else drafts[String(p.type)] = { editor: p.editor, created_at: NOW, body: p.body, revision: p.revision };
    return ok("OK");
  });

  fake.handle("post-write.content.show_hide_history", (request) => {
    const p = params(request);
    const item = live(p.cid);
    if (!item) return notFound;
    const tags = (item.tags as string[]).filter((tag) => tag !== "no_history");
    item.tags = p.hide === "yes" ? [...tags, "no_history"] : tags;
    return ok("OK");
  });

  fake.handle("post-write.content.duplicate", (request) => {
    const p = params(request);
    const dupe = live(p.cid_dupe);
    const into = live(p.cid_to);
    if (!dupe || !into) return notFound;
    const top = current(dupe);
    (into.children as Dict[]).push({
      anon: "no", folders: [], data: { embed_links: [] }, no_upvotes: 0, subject: `${String(top.subject)}\n${String(top.content)}`, created: NOW, bucket_order: 3, bucket_name: "Today",
      type: "followup", tag_good: [], uid: ME, children: [], tag_good_arr: [], no_answer: 1, id: newId("kpwfu"), updated: NOW, config: {},
    });
    // The duplicate leaves the feed; opened directly it still answers (seen live).
    dupe.duplicate_of = into.id;
    return ok("OK");
  });

  fake.handle("network.save_draft", (request) => {
    const p = params(request);
    if (!known(p.nid)) return rpcError("Unknown network");
    const form = p.draft as Dict;
    const id = String(form.id ?? newId("kpwdraft"));
    (state.drafts[String(p.nid)] ??= {})[id] = { ...form, id, created_at: NOW };
    return ok(id);
  });

  fake.handle("post-write.network.delete_draft", (request) => {
    const p = params(request);
    delete state.drafts[String(p.nid)]?.[String(p.id)];
    return ok("OK");
  });

  feedOf(fake, (nid) => (known(nid) ? state.posts.filter((post) => post.nid === nid) : undefined), (nid) => state.drafts[nid] ?? {});

  fake.handle("generic.upload_paste_file", (request) => {
    const p = params(request);
    if (!known(p.nid)) return rpcError("Unknown network");
    const name = String(p.name);
    const url = s3(name);
    (state.files[String(p.nid)] ??= {})[newId("kpwfile")] = { size: String(Buffer.from(String(p.file), "base64").length), created: NOW, name, url };
    return ok({ name, url });
  });

  fake.handle("post-write.user.get_files", (request) => {
    const nid = String(params(request).nid);
    const files = state.files[nid] ?? {};
    // No upload in the class: the site answers `{<nid>: null}` (seen live).
    if (!Object.keys(files).length) return { ...ok({ [nid]: null }), unchecked: true };
    return ok({ [nid]: files });
  });

  fake.handle("post-write.user.remove_file", (request) => {
    const p = params(request);
    delete state.files[String(p.nid)]?.[String(p.fid)];
    return ok("OK");
  });

  return state;
}
