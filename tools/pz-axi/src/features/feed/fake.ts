import type { Fake, FakeRequest } from "axi-site-kit/testing";
import { rpcError, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The feed group's part of the fake Piazza: one invented class with 45 posts over several weeks
 * (so that paging, the headings, filters, folders and search have something to show), the
 * account's feed preferences, saved drafts and the class's landing numbers. Every answer is built
 * from this state on top of the fixture's own body, so it keeps the shape the site was seen
 * sending; writes change the state and the next read shows it.
 *
 * The class page of the invented class (the site's `page-class`
 * fixture) is answered with that document plus a `USER = {...};` script, as the real page carries it.
 */
export const CLASS = "kfeedclass0001";
export const OTHER_CLASS = "kfeedother0002";
export const ME = "ktest0000000001";
const PROF = "kprof000000001";
export const GROUP = { id: `kfeedgroup1_${CLASS}`, name: "deneme-lab-a" };

export interface Post {
  id: string;
  nr: number;
  type: "note" | "question" | "poll";
  subject: string;
  snippet: string;
  folders: string[];
  bucket: string;
  bucketOrder: number;
  updated: string;
  m: number;
  isNew: boolean;
  mainVersion: number;
  version?: number;
  status: "active" | "private";
  instructor: boolean;
  mine: boolean;
  following: boolean;
  hidden: boolean;
  pinned: boolean;
  hasI: boolean;
  hasS: boolean;
  noAnswer: boolean;
  unresolved: number;
  log: number;
  /** Members a site item carries only in some states: group, reading list, live question. */
  extra?: Record<string, unknown>;
}

export interface Draft {
  id: string;
  type: "note" | "question";
  summary: string;
  content: string;
  folders: string[];
  toInstructors: boolean;
  created: string;
  /** A draft for this group (`class_subgroup`). */
  group?: string;
  /** A scheduled post: its send time in ms. */
  scheduled?: number;
}

export interface FeedState {
  posts: Post[];
  drafts: Draft[];
  folders: string[];
  config: Record<string, unknown>;
  network: { status: string; userCount: number; summarize: boolean; licensing: Record<string, unknown> };
  online: number;
  stats: { unansweredQuestions: number; responseTime: number | null };
  summaries: Record<string, string>;
  /** The account's role in the class (`can_admin`). */
  role: number;
  /** The Live Q&A sessions as a feed answer carries them. */
  live: Record<string, unknown>;
}

const FOLDERS = ["hw1", "hw2", "exam", "logistics", "lab", "other"];
const WEEKS = ["Week 12/7 - 12/13", "Week 11/30 - 12/6", "Week 11/23 - 11/29", "Week 11/16 - 11/22", "Week 11/9 - 11/15", "Week 11/2 - 11/8"];

export function freshState(): FeedState {
  const posts: Post[] = [];
  const base = Date.parse("2026-12-14T09:00:00Z");
  for (let i = 0; i < 45; i++) {
    const nr = 45 - i;
    // Newest first: the first 3 in "Today", 4 in "Last week", then 6 per week.
    const bucket = i === 0 ? "Pinned" : i < 3 ? "Today" : i < 7 ? "Last week" : (WEEKS[Math.min(WEEKS.length - 1, Math.floor((i - 7) / 7))] as string);
    const bucketOrder = i === 0 ? 1 : i < 3 ? 3 : i < 7 ? 6 : 20 + Math.floor((i - 7) / 7);
    const t = base - i * 26 * 3600 * 1000;
    const question = i % 3 === 1;
    posts.push({
      id: `kfeedpost${String(nr).padStart(5, "0")}`,
      nr,
      type: question ? "question" : "note",
      subject: i === 0 ? "deneme pinned: course rules" : question ? `deneme question ${nr} about hw${(i % 2) + 1}` : `deneme note ${nr}`,
      snippet: i === 4 ? "deneme body with a &lt; b &amp; c and **markdown**" : `deneme body of post ${nr}, invented for the tests of the feed`,
      folders: [FOLDERS[i % FOLDERS.length] as string],
      bucket,
      bucketOrder,
      updated: new Date(t).toISOString().replace(/\.\d+Z$/, "Z"),
      m: t + (i === 10 ? 40 * 24 * 3600 * 1000 : 0),
      isNew: i === 2 || i === 9 || i === 20,
      mainVersion: i === 9 ? 3 : 1,
      ...(i === 2 || i === 9 || i === 20 ? {} : { version: i === 5 ? 1 : i === 6 ? 0 : 1 }),
      status: i === 3 ? "private" : "active",
      instructor: !question && i % 2 === 0,
      mine: i === 3 || i === 4,
      following: i === 3 || i === 4 || i === 13,
      hidden: false,
      pinned: i === 0,
      hasI: question && i % 2 === 1,
      hasS: question && i === 4,
      noAnswer: question && i % 2 === 0,
      unresolved: i === 7 ? 1 : 0,
      log: i === 13 ? 9 : 1 + (i % 4),
    });
  }
  return {
    posts,
    drafts: [{ id: "kfeeddraft0001", type: "question", summary: "deneme draft question", content: "<md>deneme draft body</md>", folders: ["hw1"], toInstructors: false, created: "2026-12-13T10:00:00Z" }],
    folders: FOLDERS,
    config: { feed_details: "yes", feed: { sort: "date_desc", icons: 1, followup_count: 0, compact_mode: 0 } },
    network: { status: "active", userCount: 31, summarize: false, licensing: { type: "donation", how: {}, license_required: true, days_to_expire: 0, show_contribution: true } },
    online: 2,
    stats: { unansweredQuestions: 0, responseTime: null },
    summaries: {},
    role: 0,
    live: {},
  };
}

const params = (request: FakeRequest): Record<string, unknown> => ((request.body as { params?: Record<string, unknown> }).params ?? {});

function item(post: Post, nid: string): Record<string, unknown> {
  const tags = [...post.folders, post.instructor ? "instructor-note" : "student", ...(post.pinned ? ["pin"] : [])];
  const out: Record<string, unknown> = {
    fol: `${post.folders.join("|")}|`,
    m: post.m,
    rq: 0,
    id: post.id,
    status: post.status,
    unique_views: 10 + post.nr,
    score: 10 + post.nr,
    nid,
    is_new: post.isNew,
    bucket_name: post.bucket,
    bucket_order: post.bucketOrder,
    folders: post.folders,
    nr: post.nr,
    main_version: post.mainVersion,
    request_instructor: 0,
    log: Array.from({ length: post.log }, (_v, k) => ({ t: post.updated, ...(k === 0 && post.mine ? { u: ME } : {}), n: k === 0 ? "create" : "followup" })),
    subject: post.subject,
    no_answer_followup: post.unresolved,
    num_favorites: 0,
    type: post.type,
    tags,
    gd_f: 0,
    content_snipet: post.snippet,
    view_adjust: 0,
    modified: post.updated,
    updated: post.updated,
  };
  if (post.version !== undefined) out.version = post.version;
  if (post.mine) out.my_post = true;
  if (post.status === "private") out.feed_groups = `instr_${nid},${ME}`;
  if (post.type === "question") out.no_answer = post.noAnswer ? 1 : 0;
  if (post.hasI) out.has_i = true;
  if (post.hasS) out.has_s = true;
  if (post.hidden) out.hidden = 1;
  return { ...out, ...post.extra };
}

/** The site's order: Pinned first, then newest first (or oldest first, or by last activity); the activity orders come back in date order. */
function ordered(posts: Post[], sort: string): Post[] {
  const byTime = (a: Post, b: Post): number => Date.parse(b.updated) - Date.parse(a.updated);
  if (sort === "updated_desc") return [...posts].sort((a, b) => b.m - a.m);
  if (sort === "date_asc" || sort === "activity_desc" || sort === "activity_asc") return [...posts].sort((a, b) => -byTime(a, b));
  return [...posts].sort((a, b) => Number(b.pinned) - Number(a.pinned) || byTime(a, b));
}

/** A saved draft as the site keeps it: the New Post form's buttons and text fields, as they were when it was saved. */
const DRAFT_BTN = {
  post_type_note: false, post_type_poll: false, post_type_question: true, class_live: false, entire_group: true, class_subgroup: false, individual_members: false,
  selections_allowed_one: true, selections_allowed_more: false, poll_close_date_after: false, poll_close_date_never: 1,
  show_poll_results_before_member_votes: false, show_poll_results_after_member_votes: true, show_poll_results_after_poll_closes: false, show_poll_results_keep_private: false,
  revotes_no: true, revotes_yes: false, poll_anonymity_everyone: false, poll_anonymity_nobody: true, poll_anonymity_students: false,
  publish_later: false, publish_now: true, posting_options_bypass_email: false, notify_mobile_update_input: false,
  must_read: false, must_read_manual: false, must_read_to_post: false, must_read_expire: null, schedule_later: false, schedule_later_time: null,
};
const DRAFT_TXT = { subgroup_dropdown: "", post_summary: "", input_poll_explanation: "", poll_close_date_menu: 0, new_post_anonymity: "no" };

function draftsOf(state: FeedState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const d of state.drafts) {
    out[d.id] = {
      content: d.content,
      editorType: "md",
      selectedPrivateUsers: d.toInstructors ? { [`instr_${CLASS}`]: 1 } : {},
      folders: d.folders,
      btn: { ...DRAFT_BTN, post_type_note: d.type === "note", post_type_question: d.type === "question", entire_group: !d.toInstructors && !d.group, class_subgroup: Boolean(d.group), individual_members: d.toInstructors },
      txt: { ...DRAFT_TXT, post_summary: d.summary, ...(d.group ? { subgroup_dropdown: d.group } : {}) },
      questions: [{ answers: [], explanation: "" }],
      id: d.id,
      created_at: d.created,
      ...(d.scheduled ? { scheduled: d.scheduled } : {}),
    };
  }
  return out;
}

function userObject(state: FeedState): Record<string, unknown> {
  return {
    id: ME,
    name: "Sample Student",
    config: { ...state.config, feed_groups: [GROUP.id, ME] },
    can_admin: { [CLASS]: state.role },
    networks: [
      {
        id: CLASS,
        course_number: "TEST 201",
        name: "Sample Feed Class",
        term: "Fall 2026",
        my_name: "TEST 201: Sample Feed Class",
        status: state.network.status,
        user_count: state.network.userCount,
        prof_hash: { [PROF]: 1 },
        folders: state.folders,
        licensing: state.network.licensing,
        config: { summarize_folders: state.network.summarize, disable_followup_resolve: false, inactive_private: false, class_sections: { section_list: [GROUP] } },
      },
    ],
    feed_prefetch: { feed: [] },
  };
}

export default function install(fake: Fake): FeedState {
  const state = freshState();
  const known = (nid: unknown): boolean => nid === CLASS;
  const refused = (nid: unknown) => (nid === OTHER_CLASS ? rpcError("Not enrolled") : rpcError("Unknown network"));

  fake.handle("feed-my-feed", (request, fixture) => {
    const p = params(request);
    if (!known(p.nid)) return refused(p.nid);
    const sort = String(p.sort ?? "date_desc");
    const offset = Number(p.offset ?? 0);
    const limit = Number(p.limit ?? 170);
    const visible = ordered(state.posts.filter((post) => !post.hidden), sort);
    const body = fixture.response.body as { result: Record<string, unknown> };
    const count = (pick: (post: Post) => boolean): Record<string, number> => Object.fromEntries(state.folders.map((f) => [f, state.posts.filter((post) => post.folders.includes(f) && pick(post)).length]).filter(([, n]) => (n as number) > 0));
    const more = offset + limit < visible.length;
    const rows = visible.slice(offset, offset + limit).map((post) => item(post, CLASS));
    // A page after the first carries the rows alone: no folders, no drafts.
    if (offset > 0) {
      const { draft, t, token_data, unseen_items } = body.result;
      return { body: { ...body, result: { draft, feed: rows, more, sort, t, token_data, unseen_items } } };
    }
    return {
      body: {
        ...body,
        result: {
          ...body.result,
          sort,
          more,
          users: state.online,
          feed: rows,
          drafts: draftsOf(state),
          live: state.live,
          folder_data: Object.fromEntries(Object.entries(count(() => true)).map(([name, n]) => [name, { post_count: n }])),
          tags: { instructor: state.folders, instructor_upd: Object.fromEntries(state.folders.map((f) => [f, 1797000000000])), popular_count: count(() => true), popular: state.folders, instructor_count: count((post) => post.isNew) },
        },
      },
    };
  });

  fake.handle("network.filter_feed", (request, fixture) => {
    const p = params(request);
    if (!known(p.nid)) return p.nid === OTHER_CLASS ? refused(p.nid) : undefined;
    const sort = String(p.sort ?? "date_desc");
    const both = p.hidden === "both";
    const pick = (post: Post): boolean => {
      if (p.folder) return post.folders.includes(String(p.filter_folder));
      if (p.unread) return post.isNew;
      if (p.updated) return post.isNew || post.mainVersion - (post.version ?? 0) > 0;
      if (p.unanswered) return post.noAnswer;
      if (p.unresolved) return post.unresolved > 0;
      if (p.due) return false;
      if (p.following) return post.following;
      if (p.hidden === 1) return post.hidden;
      if (p.my_posts) return post.mine;
      if (p.instructors) return post.instructor;
      if (p["must-reads"]) return post.extra?.mr === 1;
      return true;
    };
    const found = ordered(state.posts.filter((post) => (both || p.hidden === 1 || !post.hidden) && pick(post)), sort);
    const body = fixture.response.body as { result: Record<string, unknown> };
    return { body: { ...body, result: { ...body.result, sort, more: false, live: state.live, feed: found.map((post) => item(post, CLASS)) } } };
  });

  fake.handle("feed-search", (request) => {
    const p = params(request);
    if (!known(p.nid)) return refused(p.nid);
    const words = String(p.query ?? "").toLowerCase();
    const found = ordered(state.posts.filter((post) => `${post.subject} ${post.snippet}`.toLowerCase().includes(words)), "date_desc");
    return {
      body: {
        result: found.map((post, k) => {
          const base = item(post, CLASS);
          // The site's highlight: the subject and the start of the body, each match between bold markers.
          const text = `${post.subject} ${post.snippet}`;
          const at = text.toLowerCase().indexOf(words);
          const highlighted = `${text.slice(0, at)}___bold_start___${text.slice(at, at + words.length)}___bold_end___${text.slice(at + words.length)}...`;
          return { ...base, version: post.version ?? null, book: null, labels: null, uv: 10 + post.nr, naf: post.unresolved, na: post.type === "question" ? Number(post.noAnswer) : null, u: post.updated, v: post.mainVersion, va: 0, m: post.updated, sort_order: k, highlighted_snipet: highlighted };
        }),
        error: null,
        aid: "fake0000000003",
      },
    };
  });

  const setStat = (stat: string, value: unknown): void => {
    const [head, tail] = stat.split(".") as [string, string | undefined];
    if (tail === undefined) {
      if (value === undefined) delete state.config[head];
      else state.config[head] = value;
      return;
    }
    const inner = { ...((state.config[head] as Record<string, unknown> | undefined) ?? {}) };
    if (value === undefined) delete inner[tail];
    else inner[tail] = value;
    state.config[head] = inner;
  };
  fake.handle("feed-pref-set", (request) => {
    const p = params(request);
    setStat(String(p.stat), p.val);
    return { body: { result: "OK", error: null, aid: "fake0000000004" } };
  });
  fake.handle("feed-pref-unset", (request) => {
    setStat(String(params(request).stat), undefined);
    return { body: { result: "OK", error: null, aid: "fake0000000005" } };
  });

  fake.handle("feed-mark-all", (request) => {
    const p = params(request);
    if (!known(p.nid)) return refused(p.nid);
    for (const post of state.posts) {
      post.isNew = false;
      post.version = post.mainVersion;
    }
    return { body: { result: "OK", error: null, aid: "fake0000000006" } };
  });

  fake.handle("feed-class-stats", (request) => {
    const p = params(request);
    if (!known(p.nid)) return refused(p.nid);
    return {
      body: {
        result: {
          total_posts: state.posts.length + 2,
          unanswered_questions_on_timer: 0,
          unanswered_questions: state.stats.unansweredQuestions,
          unanswered_questions_on_timer_due: 0,
          total_contributions: 120,
          instructors_response: 14,
          response_time: state.stats.responseTime,
          students_response: 5,
          unanswered_followups: state.posts.reduce((n, post) => n + post.unresolved, 0),
        },
        error: null,
        aid: "fake0000000007",
      },
    };
  });


  fake.handle("feed-folder-summary", (request) => {
    const p = params(request);
    if (!known(p.nid)) return refused(p.nid);
    const text = state.summaries[String(p.folder)];
    if (text === undefined) return rpcError("Summaries are not enabled for this class");
    return { body: { result: { text, when: "2026-12-14T08:00:00Z", stale: false }, error: null, aid: "fake0000000009" } };
  });

  // The class page of the invented class carries window.USER; a signed-out visitor is sent to the start page.
  fake.handle("page-class", (request, fixture) => {
    if (request.path !== `/class/${CLASS}`) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    const html = String(fixture.response.body);
    const script = `<script>\n    USER = ${JSON.stringify(userObject(state))};\n    const PAGE = "qa";\n</script>\n`;
    return { body: html.includes("</head>") ? html.replace("</head>", `${script}</head>`) : `${script}${html}` };
  });

  return state;
}
