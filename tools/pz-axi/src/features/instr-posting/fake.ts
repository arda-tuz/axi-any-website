import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { feedOf, rpcError, signedIn, siteKeeps, siteTitle, siteFiles } from "../../../test/e2e/harness.ts";

/**
 * The instr-posting group's part of the fake Piazza: three invented classes, their class pages
 * (window.USER), their members, and the instructor's New Post, the Scheduled bin and Post To on
 * edit, answering as the real site was seen answering in the write class on 2026-12-21
 * (docs/api-notes.md):
 *
 * - `content.create` answers the new post; with `config.schedule_later` and a `draftId` it answers
 *   `{scheduled: true}` and marks that draft `scheduled` (its time) instead of posting;
 *   `config.feed_groups` of one group also files the post under the group's name (seen live);
 * - `network.save_draft` keeps the form and answers its id; `network.unschedule_post` takes
 *   `scheduled` away and answers "OK", also for an id that is not there;
 * - `content.update` needs `revision` = the post's number of versions, takes `visibility` ("all",
 *   a group id or user ids) as the post's new audience and `must_read: false` off the reading list;
 * - `content.get` takes a number or an id;
 * - a request about a class that is not one of this group's (`kip...`) is left to the fixture's own
 *   answer, for another group.
 *
 * Every value here is invented. The signed-in test account is ktest0000000001, as the shared profile
 * fixture answers. A test reads the state with `world.stateOf<PostingState>("instr-posting")`.
 */

type Dict = Record<string, unknown>;

/** The account is a professor here, in group A of the two groups; polls are licensed, the reading list is on. */
export const CLASS = "kipclass00001";
/** The account is a professor here, in no group; no polls, the reading list off, nothing scheduled. */
export const PLAIN = "kipclass00002";
/** The account is a student here. */
export const STUDENT_CLASS = "kipclass00003";
export const ME = "ktest0000000001";
export const STUDENT = "ktest0000000002";
export const TA = "ktest0000000003";
export const GROUP_A = `kipgroupaaaa1_${CLASS}`;
export const GROUP_B = `kipgroupbbbb1_${CLASS}`;

const T0 = "2026-12-01T09:00:00Z";
const T1 = "2026-12-02T10:30:00Z";
const NOW = "2026-12-21T12:00:00Z";
/** A year that stays in the future whenever the tests run (the page's time pickers start today): two years ahead. */
export const YEAR = new Date().getUTCFullYear() + 2;
/** 15 January of YEAR, 09:30 UTC and 10:00 UTC: send times of the two scheduled posts of CLASS. */
export const SEND_1 = Date.parse(`${YEAR}-01-15T09:30:00Z`);
export const SEND_2 = Date.parse(`${YEAR}-01-15T10:00:00Z`);

export interface PostingState {
  posts: Dict[];
  /** Saved drafts by class and id; a scheduled post is a draft with `scheduled` (ms). */
  drafts: Record<string, Record<string, Dict>>;
  /** The posts the account sees in the feed after a write (ids). */
  nextNr: number;
  nextId: number;
}

const version = (subject: string, content: string, created: string, uid = ME): Dict => ({ anon: "no", uid, subject, created, content });

function post(nid: string, nr: number, id: string, type: string, versions: Dict[], extra: Dict = {}): Dict {
  return {
    history_size: versions.length, folders: ["other"], nr, data: { embed_links: [] }, created: String(versions.at(-1)?.created), bucket_order: 3, no_answer_followup: 0,
    change_log: [{ anon: "no", uid: ME, data: `${id}c`, v: "all", type: "create", when: String(versions.at(-1)?.created) }], bucket_name: "This week", history: versions, type,
    tags: ["other", `instructor-${type}`], tag_good: [], unique_views: 2, children: [], tag_good_arr: [], id, config: { editor: "md" }, status: "active", drafts: {},
    request_instructor: 0, request_instructor_me: false, bookmarked: 1, num_favorites: 0, my_favorite: false, is_bookmarked: false, is_pinned: false, is_tag_good: false,
    q_edits: [], i_edits: [], s_edits: [], t: 1790000000000, default_anonymity: "no", my_post: true, nid, ...extra,
  };
}

/** A saved New Post form, as `network.save_draft` keeps it. */
function draft(id: string, summary: string, text: string, type: string, created: string, extra: Dict = {}, btn: Dict = {}): Dict {
  return {
    content: text, editorType: "plain", selectedPrivateUsers: {}, folders: ["other"],
    btn: {
      post_type_note: type === "note", post_type_poll: false, post_type_question: type === "question", class_live: false, entire_group: true, class_subgroup: false, individual_members: false,
      selections_allowed_one: true, selections_allowed_more: false, poll_close_date_after: true, poll_close_date_never: 0, show_poll_results_before_member_votes: true,
      show_poll_results_after_member_votes: false, show_poll_results_after_poll_closes: false, show_poll_results_keep_private: false, revotes_no: true, revotes_yes: false,
      poll_anonymity_everyone: true, poll_anonymity_nobody: false, poll_anonymity_students: false, publish_later: false, publish_now: true, posting_options_bypass_email: false,
      notify_mobile_update_input: false, must_read: 0, must_read_manual: true, must_read_to_post: false, must_read_expire: null, schedule_later: false, schedule_later_time: null, ...btn,
    },
    txt: { subgroup_dropdown: `instr_${CLASS}`, post_summary: summary, input_poll_explanation: "", poll_close_date_menu: 48, new_post_anonymity: "no" },
    questions: [{ answers: [], explanation: "" }], id, created_at: created, ...extra,
  };
}

export function freshState(): PostingState {
  return {
    posts: [
      post(CLASS, 11, "kippost000011", "note", [version("Sample note for everyone", "<md>Read this.</md>", T0)]),
      post(CLASS, 12, "kippost000012", "note", [version("Sample reading-list note", "Plain text to read.", T1)], {
        config: { editor: "plain", must_read: true, must_read_version: 1, must_read_to_post: true },
      }),
      post(CLASS, 13, "kippost000013", "question", [version("Sample private question", "<p>Only for instructors.</p>", T1, STUDENT)], {
        config: { editor: "rte", feed_groups: `instr_${CLASS},${STUDENT}` }, status: "private", my_post: false,
      }),
      post(CLASS, 14, "kippost000014", "note", [version("Sample deleted note", "<md>Gone.</md>", T0)], { status: "deleted" }),
    ],
    drafts: {
      [CLASS]: {
        kipdraft00001: draft("kipdraft00001", "Sample scheduled note", "Sent in January.", "note", "2026-12-20T08:00:00Z", { scheduled: SEND_1 }, { schedule_later: true, schedule_later_time: SEND_1 }),
        kipdraft00002: draft("kipdraft00002", "Sample scheduled question", "Also sent in January.", "question", "2026-12-21T08:00:00Z", { scheduled: SEND_2 }, { schedule_later: true, schedule_later_time: SEND_2 }),
        kipdraft00003: draft("kipdraft00003", "Sample unscheduled draft", "Not scheduled.", "note", "2026-12-19T08:00:00Z"),
      },
      [PLAIN]: {},
    },
    nextNr: 30,
    nextId: 1,
  };
}

const params = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000101" } });
const notFound = rpcError("The post you are looking for cannot be found");
const unknownNetwork = rpcError("Unknown network");
const ours = (nid: unknown): boolean => typeof nid === "string" && nid.startsWith("kipclass");
const known = (nid: unknown): boolean => nid === CLASS || nid === PLAIN || nid === STUDENT_CLASS;

/** window.USER of the class pages: the account's three classes, its role in each, its groups and editor. */
function userObject(): Dict {
  const network = (nid: string, course: string, extra: Dict) => ({
    id: nid,
    course_number: course,
    name: "Sample Posting Class",
    term: "Fall 2026",
    status: "active",
    user_count: 3,
    folders: ["hw1", "other", "exam"],
    licensing: {},
    config: { class_sections: { section_list: [], allow_enroll: 0 } },
    ...extra,
  });
  return {
    id: ME,
    name: "Sample Instructor",
    email: "instructor@example.com",
    can_admin: { [CLASS]: 15, [PLAIN]: 10 },
    config: { feed_groups: [GROUP_A, ME, `instr_${CLASS}`, ME], default_editor: "plain", feed: { sort: "date_desc" } },
    networks: [
      network(CLASS, "TEST 401", {
        licensing: { allow_new_polls: true, allow_locking: true, allow_stats: true },
        config: { class_sections: { section_list: [{ id: GROUP_A, name: "Sample Group A" }, { id: GROUP_B, name: "Sample Group B" }], allow_enroll: 0 }, must_read: true },
      }),
      network(PLAIN, "TEST 402", { folders: ["other"], config: { class_sections: { section_list: [], allow_enroll: 0 }, must_read: false } }),
      network(STUDENT_CLASS, "TEST 403", {}),
    ],
    feed_prefetch: { feed: [], live: {} },
  };
}

/** The members of each class, as `network.get_all_users` answers them. */
const MEMBERS: Record<string, Dict[]> = {
  [CLASS]: [
    { role: "professor", name: "Sample Instructor", endorser: {}, admin: true, photo: null, id: ME, photo_url: null, email: "instructor@example.com", us: false, class_sections: [GROUP_A], admin_permission: 15, facebook_id: null },
    { role: "ta", name: "Sample Assistant", endorser: {}, admin: true, photo: null, id: TA, photo_url: null, email: "assistant@example.com", us: false, admin_permission: 5, facebook_id: null },
    { role: "student", name: "Sample Student", endorser: {}, admin: false, photo: null, id: STUDENT, photo_url: null, email: "student@example.com", us: false, class_sections: [GROUP_B], admin_permission: 0, facebook_id: null },
  ],
  [PLAIN]: [{ role: "professor", name: "Sample Instructor", endorser: {}, admin: true, photo: null, id: ME, photo_url: null, email: "instructor@example.com", us: false, admin_permission: 10, facebook_id: null }],
  [STUDENT_CLASS]: [{ role: "student", name: "Sample Instructor", endorser: {}, admin: false, photo: null, id: ME, photo_url: null, email: "instructor@example.com", us: false, admin_permission: 0, facebook_id: null }],
};

export default function install(fake: Fake): PostingState {
  const state = freshState();
    const newId = (prefix: string) => `${prefix}${String(state.nextId++).padStart(13 - prefix.length, "0")}`;
  const find = (nid: unknown, cid: unknown): Dict | undefined => state.posts.find((one) => one.nid === nid && (one.id === cid || String(one.nr) === String(cid)));
  const byId = (cid: unknown): Dict | undefined => state.posts.find((one) => one.id === cid && one.status !== "deleted");

  // The class pages carry window.USER; a signed-out visitor is sent to the start page.
  fake.handle(["instr-posting.class-page", "instr-posting.class-page-plain", "instr-posting.class-page-student"], (request, fixture) => {
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    const html = String(fixture.response.body);
    const script = `<script>\n    USER = ${JSON.stringify(userObject())};\n    const PAGE = "qa";\n</script>\n`;
    return { body: html.includes("</head>") ? html.replace("</head>", `${script}</head>`) : `${script}${html}` };
  });

  fake.handle("network.get_all_users", (request) => {
    const { nid } = params(request);
    if (!ours(nid)) return undefined;
    if (!known(nid)) return unknownNetwork;
    return ok(MEMBERS[String(nid)] ?? []);
  });

  fake.handle("instr-posting.content.create", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!known(p.nid)) return unknownNetwork;
    const nid = String(p.nid);
    const config = { ...((p.config ?? {}) as Dict) };
    // A scheduled post: the draft the form saved first waits in the Scheduled bin (seq 403).
    if (config.schedule_later === true) {
      const saved = state.drafts[nid]?.[String(p.draftId)];
      if (!saved) return rpcError("Draft not found");
      saved.scheduled = config.schedule_later_time;
      return ok({ scheduled: true });
    }
    if (p.draftId) delete state.drafts[nid]?.[String(p.draftId)];
    const nr = state.nextNr++;
    const id = newId("kipnew");
    const groups = String(config.feed_groups ?? "");
    const group = groups && !groups.includes(",") && groups.includes("_") && !groups.startsWith("instr_") ? (userObject().networks as Dict[]).flatMap((n) => ((n.config as Dict).class_sections as Dict).section_list as Dict[]).find((g) => g.id === groups) : undefined;
    const folders = [...siteFiles(p.folders), ...(group ? [String(group.name)] : [])];
    const stored: Dict = { editor: String(p.editor ?? "rte") };
    for (const key of ["feed_groups", "is_announcement", "bypass_email", "must_read", "must_read_to_post", "must_read_expire"]) if (config[key] !== undefined) stored[key] = config[key];
    if (stored.must_read) stored.must_read_version = 1;
    if (p.type === "poll") for (const key of ["always_open", "anonymous", "close_after", "publish_later", "revote", "show_results", "multiple_selections", "unpublished"]) if (config[key] !== undefined) stored[key] = config[key];
    const item = post(nid, nr, id, String(p.type), [version(siteTitle(p.subject), siteKeeps(p.content), NOW)], {
      folders, tags: [...folders, `instructor-${String(p.type)}`], config: stored, unique_views: 0,
      change_log: [{ anon: "no", uid: ME, data: `${id}c`, v: groups ? "private" : "all", type: "create", when: NOW }],
      ...(p.type === "poll" ? { questions: p.questions } : {}),
    });
    state.posts.push(item);
    return ok(item);
  });

  fake.handle("network.save_draft", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!known(p.nid)) return unknownNetwork;
    const form = p.draft as Dict;
    const id = String(form.id ?? newId("kipdraft"));
    // Each save a second after the one before: the bins order by it.
    const created = new Date(Date.parse(NOW) + state.nextId * 1000).toISOString();
    (state.drafts[String(p.nid)] ??= {})[id] = { ...form, id, created_at: created };
    return ok(id);
  });

  fake.handle("network.get_my_feed-drafts", (request) => (ours(params(request).nid) ? unknownNetwork : undefined));
  feedOf(fake, (nid) => (ours(nid) && known(nid) ? state.posts.filter((post) => post.nid === nid) : undefined), (nid) => state.drafts[nid] ?? {});

  fake.handle("instr-posting.network.unschedule_post", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const saved = state.drafts[String(p.nid)]?.[String(p.id)];
    if (saved) {
      delete saved.scheduled;
      (saved.btn as Dict).schedule_later = false;
    }
    return ok("OK");
  });

  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    if (!ours(nid)) return undefined;
    const item = find(nid, cid);
    if (!item) return notFound;
    // A deleted post: the site answers only its number and status.
    if (item.status === "deleted") return { ...ok({ nr: item.nr, status: "deleted" }), unchecked: true };
    return ok(item);
  });

  fake.handle("instr-posting.content.update", (request) => {
    const p = params(request);
    const item = byId(p.cid);
    if (!item) return String(p.cid).startsWith("kip") ? notFound : undefined;
    if (p.revision !== item.history_size) return { ...ok({ bad: item }), unchecked: true };
    (item.history as Dict[]).unshift(version(siteTitle(p.subject), siteKeeps(p.content), NOW));
    item.history_size = (item.history as Dict[]).length;
    const config = item.config as Dict;
    config.editor = p.editor;
    if (p.visibility === "all") {
      delete config.feed_groups;
      item.status = "active";
    } else if (typeof p.visibility === "string") {
      config.feed_groups = p.visibility;
      item.status = "private";
    }
    if (p.must_read === true) {
      config.must_read = true;
      config.must_read_version = Number(config.must_read_version ?? 0) + 1;
      if (p.must_read_to_post === true) config.must_read_to_post = true;
      else delete config.must_read_to_post;
      if (typeof p.must_read_expire === "number") config.must_read_expire = p.must_read_expire;
      else delete config.must_read_expire;
    } else {
      // An instructor's edit without the reading list takes the post off it.
      delete config.must_read;
      delete config.must_read_to_post;
      delete config.must_read_expire;
    }
    return ok(item);
  });

  return state;
}
