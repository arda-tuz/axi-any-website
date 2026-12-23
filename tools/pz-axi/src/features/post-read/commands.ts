import { join, resolve } from "node:path";
import {
  asOf,
  defineWrite,
  dict,
  dicts,
  downloadAll,
  fail,
  flagBool,
  flagString,
  formatBytes,
  fullHint,
  head,
  isAxiError,
  listView,
  moves,
  num,
  paging,
  pagingFlags,
  preview,
  safeFilename,
  savedDefault,
  str,
  strings,
  truncate,
  uniqueNames,
  usage,
  view,
  type Action,
  type Command,
  type Dict,
  type Group,
  type Output,
  type Parsed,
} from "axi-site-kit";
import { classUrl, opensPost, placeIn, postTabs } from "../../around.ts";
import { keepFilesOf, postFileId } from "../../class-posts.ts";
import { wordDiff } from "../../diff.ts";
import { isPost, placeOf } from "../../feed.ts";
import { folderWords } from "../../folders.ts";
import { factsOf, knownInactive } from "../../known.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, people, postRef, postUrl, when, type Person } from "../../piazza.ts";
import { byline, contributors, followupsOf, happenings, instructorEndorsement, isInstructor, lastActivity, LEFT_OVER, myId, postFiles, richText, showsSlot, userIds, type Teller } from "../../post-view.ts";
import { answerOf, audienceWords, classArg, getPost, labelOf, MARK_READ_FLAG, marksFor, markOf, numberedFollowups, openPost, siteMessage, type Mark } from "../../post.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import { draw } from "./draw.ts";

/**
 * One post as the page shows it when it is opened, and its read state. Every command that reads the
 * post goes through `openPost` of src/post.ts, so its unread and updated marks stay as they were.
 */

const FULL_FLAG = { name: "full", type: "boolean" as const, desc: "Print long texts whole instead of cutting them" };
const POST_ARG = { name: "post", desc: "The post: its number (@59, 59), its id, or its address", required: true };

const BODY_MAX = 6000;
const PART_MAX = 2000;

/**
 * The id of a post without opening one that has a mark: from the feed; for a post the feed does not
 * hold from the lists of marked posts, or by reading a read one (which changes nothing). An unknown state stops here.
 */
async function postId(nid: string, ref: string, why: string): Promise<{ id: string; mark?: Mark }> {
  const marks = await marksFor(nid, ref);
  const hit = markOf(marks, ref);
  if (hit) return { id: hit.id, mark: hit.mark };
  const row = marks.feed.rows.find((item) => isPost(item, ref));
  if (row) return { id: str(row.id) };
  if (!/^\d+$/.test(ref)) return { id: ref };
  if (marks.more) fail("VALIDATION_ERROR", `the site's list of unread posts of this class was cut short and does not hold ${labelOf(ref)}, so whether it is unread is not known; ${why} needs the post id`, [`Pass the post id (\`${BIN} post-read link ${ref} --class ${nid} --mark-read\` prints it, and reads the post)`]);
  return { id: str((await getPost(nid, ref)).id) };
}

interface Context extends Teller {
  nr: number;
  /** ` --class <id>` of the commands it prints, or nothing when that class is the saved one. */
  at: string;
  full: boolean;
  help: string[];
  command: string;
}

/** A text of the post, cut at `max` unless --full; the help line names the command that prints it whole. */
function cut(text: string, max: number, what: string, ctx: Context): string {
  if (ctx.full) return text;
  const t = truncate(text, max);
  if (t.truncated && !ctx.help.some((line) => line.includes("--full"))) ctx.help.push(fullHint(`${ctx.command} --full`, what, t.total));
  return t.text;
}

// ---------------------------------------------------------------------------------------------
// Output parts

const TYPE_WORD: Record<string, string> = { question: "question", note: "note", poll: "poll" };

/** How many pressed a thumbs button, who they are (the site answers their ids), and whether this account did: `2 (A, B; yours among them)`. */
function markers(uids: unknown, ctx: Context, mine = false): string | number {
  const ids = strings(uids);
  if (!ids.length) return 0;
  const names = ids.map((id) => ctx.names.get(id)?.name ?? `user ${id}`);
  const shown = names.length > 10 && !ctx.full ? [...names.slice(0, 10), `${names.length - 10} more`] : names;
  return `${ids.length} (${shown.join(", ")}${mine || ids.includes(myId()) ? "; yours among them" : ""})`;
}

function header(post: Dict, ctx: Context): Output {
  const history = dicts(post.history);
  const type = TYPE_WORD[str(post.type)] ?? str(post.type);
  const out: Output = {
    number: `@${ctx.nr}`,
    id: ctx.postId,
    type: post.status === "private" ? `private ${type}` : type,
    subject: htmlText(dict(history[0]).subject),
    folders: folderWords(post.folders) || "(none)",
    updated: when(dict(history[0]).created),
    by: contributors(history, ctx),
    created: when(post.created),
    last_activity: when(lastActivity(post)),
    views: `${num(post.unique_views)} ${num(post.unique_views) === 1 ? "view" : "views"}`,
    visible_to: audienceWords(post, ctx.nid, factsOf(ctx.nid)?.groups, ctx.names),
    [`good_${type}`]: markers(post.tag_good_arr, ctx, post.is_tag_good === true),
    favorites: post.my_favorite === true ? `${num(post.num_favorites)} (yours among them)` : num(post.num_favorites),
  };
  const endorsed = instructorEndorsement(post.tag_good_arr, ctx);
  if (endorsed) out.endorsed = `Endorsed by Instructor (${endorsed})`;
  if (history.length > 1) out.versions = `${history.length} (Question History: \`${BIN} post-read history ${ctx.nr} --class ${ctx.nid}\`)`;
  const { live, live_closed: closed } = dict(post.config);
  if (str(live)) out.live_question = `of Live Q&A session ${str(live)}, ${num(post.upvotes) === 1 ? "1 upvote" : `${num(post.upvotes)} upvotes`}${post.my_upvote === true ? " (this account's among them)" : ""}`;
  if (closed) out.upvotes_closed = "yes";
  if (post.is_pinned === true) out.pinned = "yes";
  if (dict(post.config).must_read === true) out.reading_list = "yes: added to the reading list";
  if (post.is_bookmarked === true) out.following = "yes";
  return out;
}

function answers(post: Dict, ctx: Context): Output {
  // The page's order: the students' answer above the instructors'.
  const slots = ([["s_answer", "Students' Answer"], ["i_answer", "Instructors' Answer"]] as const).filter(([slot]) => showsSlot(post, slot));
  if (!slots.length) return {};
  const rows: Output[] = [];
  for (const [type, title] of slots) {
    const answer = dicts(post.children).find((child) => child.type === type);
    if (!answer) {
      rows.push({ slot: title, text: "(no answer yet)" });
      continue;
    }
    const history = dicts(answer.history);
    const row: Output = {
      slot: title,
      updated: when(dict(history[0]).created),
      by: contributors(history, ctx),
      endorsements: markers(answer.tag_endorse_arr, ctx, answer.is_tag_endorse === true),
    };
    if (post.type !== "question") row.note = LEFT_OVER;
    const endorsed = instructorEndorsement(answer.tag_endorse_arr, ctx);
    if (endorsed) row.endorsed = `~ Endorsed by Instructor (${endorsed})`;
    if (history.length > 1) row.versions = `${history.length} (\`${BIN} post-read history ${ctx.nr} --answer ${type === "i_answer" ? "instructors" : "students"}${ctx.at}\`)`;
    row.text = cut(richText(dict(history[0]).content), PART_MAX, `${title}`, ctx);
    rows.push(row);
  }
  return rows.some((row) => row.by !== undefined) ? { answers: rows } : { answers: "no answer yet: this question has neither a students' nor an instructors' answer" };
}

function followups(post: Dict, ctx: Context): Output {
  const total = dicts(post.change_log).filter((entry) => entry.type === "followup" || entry.type === "feedback").length;
  const numbered = followupsOf(post);
  const endorsedCount = numbered.filter(({ item }) => instructorEndorsement(item.tag_good_arr, ctx)).length;
  const out: Output = { followup_discussions: `${total} Followup Discussions${endorsedCount ? ` (${endorsedCount} endorsed followup ${endorsedCount === 1 ? "comment" : "comments"})` : ""}` };
  const summary = dict(post.followup_summary);
  if (str(summary.summary)) out.followup_summary = { updated: when(summary.when), text: richText(summary.summary) };
  if (!numbered.length) return out;
  out.followups = numbered.map(({ ref, item }) => {
    const row: Output = {
      ref,
      // The page draws a badge in place of the Unresolved / Resolved switch.
      state: dict(item.config).ionly ? "only visible to Instructors" : item.no_answer ? "Unresolved" : "Resolved",
      by: byline(item, ctx),
      when: when(item.created),
      helpful: markers(item.tag_good_arr, ctx),
    };
    const endorsed = instructorEndorsement(item.tag_good_arr, ctx);
    if (endorsed) row.endorsed = `Endorsed by Instructor (${endorsed})`;
    row.text = cut(richText(item.subject), PART_MAX, `${ref}`, ctx);
    const children = dicts(item.children);
    const dupe = children.find((child) => child.type === "dupe");
    if (dupe) row.duplicate = `This was marked a duplicate to the question/note above by ${byline(dupe, ctx)} ${when(dupe.created)}`;
    const replies = children.filter((child) => child.type === "feedback");
    if (replies.length) {
      row.replies = replies.map((reply, i) => ({ n: i + 1, by: byline(reply, ctx), when: when(reply.created), helpful: markers(reply.tag_good_arr, ctx), text: cut(richText(reply.subject), PART_MAX, `${ref} replies`, ctx) }));
    }
    return row;
  });
  return out;
}

/** What this account can do with the post now, each as a command, and what it cannot, by its role in the class, the post's state and the class's. */
function offers(post: Dict, ctx: Context, state: { unread: boolean; archived: boolean; files: boolean }): { can: Action[]; cannot: string[] } {
  const nr = ctx.nr;
  const at = ctx.at;
  const cmd = (text: string): string => `${BIN} ${text}${at}`;
  const me = ctx.names.get(myId());
  const staff = isInstructor(me);
  const creator = str(dicts(post.history).at(-1)?.uid);
  const mayEdit = staff || !isInstructor(ctx.names.get(creator));
  const type = str(post.type);
  const poll = type === "poll";
  const question = type === "question";
  const config = dict(post.config);
  const inactive = knownInactive(ctx.nid);
  const toggle = (on: boolean, off: [string, string], undo: [string, string]): Action => (on ? { action: undo[0], command: cmd(`post-marks ${undo[1]} ${nr}`) } : { action: off[0], command: cmd(`post-marks ${off[1]} ${nr}`) });
  const refs = (picked: Array<{ ref: string }>): string => (picked.length === 1 ? (picked[0]?.ref ?? "") : `<${picked.map((one) => one.ref).join("|")}>`);
  const followups = numberedFollowups(post);
  const open = followups.filter(({ item }) => item.no_answer && !dict(item.config).ionly);
  const settled = followups.filter(({ item }) => !item.no_answer && !dict(item.config).ionly);
  const good = `good ${TYPE_WORD[type] ?? type}`;

  // Everything the site takes in an active class only (it refuses these in an inactive one, seen live).
  const inClass: Action[] = [
    ...(question ? [{ action: staff ? "write or edit the instructors' answer" : "write or edit the students' answer", command: cmd(`discussion answer ${nr}${staff ? " --instructors" : ""} --body "<text>"`) }] : []),
    { action: "start a followup discussion", command: cmd(`discussion followup ${nr} --body "<text>"`) },
    ...(followups.length ? [{ action: "reply to a followup", command: cmd(`discussion reply @${nr}_${refs(followups)} --body "<text>"`) }] : []),
    ...(open.length ? [{ action: "mark a followup resolved", command: cmd(`discussion resolve @${nr}_${refs(open)}`) }] : []),
    ...(settled.length ? [{ action: "mark a followup unresolved", command: cmd(`discussion unresolve @${nr}_${refs(settled)}`) }] : []),
    ...(poll ? [{ action: "vote", command: cmd(`class-extra poll-vote ${nr} <choice>`) }] : []),
    ...(str(config.live) && !config.live_closed && post.my_upvote !== true ? [{ action: "upvote it while its Live Q&A session runs", command: cmd(`class-extra live-upvote ${nr}`) }] : []),
    ...(config.must_read === true && !staff ? [{ action: 'confirm it as read on the reading list ("I\'ve read this")', command: cmd(`class-extra reading-confirm ${nr}`) }] : []),
    toggle(post.is_tag_good === true, [`mark it "${good}"`, "good"], [`take back your "${good}"`, "undo-good"]),
    ...(["i_answer", "s_answer"] as const).flatMap((slot) => {
      const answer = answerOf(post, slot);
      if (!answer) return [];
      const [whose, flag] = slot === "i_answer" ? ["instructors'", "instructors"] : ["students'", "students"];
      return [{ action: answer.is_tag_endorse === true ? `take back your mark on the ${whose} answer` : `mark the ${whose} answer ${staff ? "a good answer" : "helpful (thanks!)"}`, command: cmd(`post-marks ${answer.is_tag_endorse === true ? "undo-good" : "good"} ${nr} --answer ${flag}`) }];
    }),
    ...(followups.length ? [{ action: "mark a followup helpful", command: cmd(`post-marks good @${nr}_${refs(followups)}`) }] : []),
    toggle(post.is_bookmarked === true, ["follow it", "follow"], ["stop following it", "unfollow"]),
    ...(mayEdit && !poll ? [{ action: "edit it", command: cmd(`post-write edit ${nr} --body "<text>"`) }] : []),
    ...(mayEdit && (question || type === "note") ? [{ action: `convert it to a ${question ? "note" : "question"}`, command: cmd(`post-write convert ${nr} --to ${question ? "note" : "question"}`) }] : []),
    ...(mayEdit && question ? [{ action: "merge it into another post as a duplicate", command: cmd(`post-write duplicate ${nr} --of <post>`) }] : []),
    ...(state.unread ? [{ action: "mark it read", command: cmd(`post-read mark-read ${nr}`) }] : [{ action: "mark it unread", command: cmd(`post-read mark-unread ${nr}`) }]),
    ...(staff
      ? [
          post.is_pinned === true ? { action: "unpin it", command: cmd(`instr-post-actions unpin ${nr}`) } : { action: "pin it to the top of everyone's feed", command: cmd(`instr-post-actions pin ${nr}`) },
          { action: "change who sees it", command: cmd(`instr-posting audience ${nr} --to <class|instructors|...>`) },
          { action: "delete it for everyone", command: cmd(`post-write delete ${nr}`) },
          { action: "see the rest of the instructor's menus (reading list, timer, lock, copy to another class, ban)", command: cmd(`instr-post-actions menu ${nr}`) },
        ]
      : []),
  ];
  // What the site takes in an inactive class too (seen live, 2026-12-21).
  const anywhere: Action[] = [
    toggle(post.my_favorite === true, ["add it to your favorites", "favorite"], ["remove it from your favorites", "unfavorite"]),
    toggle(state.archived, ["archive it (hide it from your feed)", "archive"], ["unarchive it (show it in your feed)", "unarchive"]),
    { action: "flag it as inappropriate (the site notifies the Piazza Team)", command: cmd(`post-marks flag ${nr}`) },
  ];
  const reads: Action[] = [
    ...(state.files ? [{ action: "open one of its files", command: cmd(`files view @${nr}:<n>`) }, { action: "download its files", command: cmd(`post-read download ${nr} --out <folder>`) }] : []),
    { action: "see every change and reply in time order", command: cmd(`post-read timeline ${nr}`) },
    ...(dicts(post.history).length > 1 ? [{ action: "see the Question History", command: cmd(`post-read history ${nr}`) }] : []),
    { action: "draw it as one HTML file", command: cmd(`post-read draw ${nr} --out <file.html>`) },
    ...(str(config.live) ? [{ action: "see the Live Q&A feed", command: cmd("class-extra live") }] : []),
    { action: "find posts similar to it", command: cmd(`post-read similar "<text>" --post ${nr}`) },
  ];
  const refusedByRole = [
    ...(mayEdit ? [] : ["edit it: an instructor wrote it, and only instructors edit such a post"]),
    ...(staff ? [] : ["delete it: the page offers Delete to instructors only"]),
  ];
  if (!me) return { can: [...anywhere, ...reads], cannot: ["answer, follow up, mark, edit, delete: the site did not say what role this account has in the class"] };
  if (!inactive) return { can: [...inClass, ...anywhere, ...reads], cannot: refusedByRole };
  const refused = [...(question ? ["answer"] : []), "follow up", ...(followups.length ? ["reply", "resolve a followup"] : []), ...(poll ? ["vote"] : []), `mark it "${good}"`, post.is_bookmarked === true ? "stop following it" : "follow it", ...(mayEdit && !poll ? ["edit it"] : []), "mark it unread"];
  return { can: [...anywhere.slice(0, 2), ...reads.filter((one) => !one.command.includes("post-read similar"))], cannot: [`${refused.join(", ")}: the class is inactive, and the site refuses these there ("Class is no longer active")`, ...refusedByRole] };
}

function contextOf(nid: string, post: Dict, parsed: Parsed, command: string, names: Map<string, Person>): Context {
  return {
    nid,
    postId: str(post.id),
    nr: num(post.nr),
    at: savedDefault(site, "class")?.value === nid ? "" : ` ${classArg(nid)}`,
    names,
    full: flagBool(parsed, "full"),
    help: [],
    command,
  };
}

const refOf = (parsed: Parsed): string => postRef(parsed.positionals[0] as string);

// ---------------------------------------------------------------------------------------------
// Commands

/** Names of everybody the post shows, and of this account (its role decides what it may do). */
const namesOf = (nid: string) => (post: Dict): Promise<Map<string, Person>> => people(nid, [...new Set([...userIds(post), myId()])]);

const show: Command = {
  spec: {
    path: "post-read view",
    screen: "item",
    summary: "Open one post as the page shows it: header, place in the feed, who sees it, body, answers, followups with replies, files, and what this account can do with it now; its unread mark stays as it was",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, MARK_READ_FLAG, FULL_FLAG],
    notes: [
      "Opening a post marks it read on Piazza. Without --mark-read the command keeps the marks as they were: 2 requests for a read post (the feed for its read state and place, the post), one more when nobody asked for the names of its people in the last day, 2 more for an unread one (it is marked unread again); an updated post, or an unread one in a class that refuses to mark posts unread, is not read at all",
      "Followup references are the page's: @59_f1 (Copy Followup Id); each has the address https://piazza.com/class/<class>/post/59_f1",
    ],
    examples: [`${BIN} post-read view 59`, `${BIN} post-read @59 --class <class>`, `${BIN} post-read view 59 --full`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const { post, wasUnread, readState, feed, extra: names } = await openPost(nid, ref, { markRead: flagBool(parsed, "mark-read"), alongside: namesOf(nid) });
    const ctx = contextOf(nid, post, parsed, `${BIN} post-read view ${num(post.nr)} ${classArg(nid)}`, names);
    const history = dicts(post.history);
    const files = postFiles(post);
    const nr = ctx.nr;
    const row = feed?.rows.find((item) => isPost(item, ctx.postId));
    // A post the whole feed does not hold is archived: the feed lists every other one.
    const archived = feed !== undefined && !feed.more && row === undefined;
    const { can, cannot } = offers(post, ctx, { unread: wasUnread, archived, files: files.length > 0 });
    keepFilesOf(nid, post, files);
    const seen = placeIn(nid, `@${nr}`);
    const inFeed = await placeOf(feed, nid, ctx.postId, `${BIN} feed --around ${nr}${ctx.at}`);
    const out: Output = {
      ...head(view(`post @${nr} in class ${nid}`), { page: postUrl(nid, nr, ctx.postId), tabs: `${postTabs(nr, ctx.at, "the post")}, Q&A: \`${BIN} feed${ctx.at}\`` }),
      read_state: readState,
      post: header(post, ctx),
      ...seen,
      // The list it was opened from names its neighbours already.
      feed_place: seen.place && typeof inFeed !== "string" ? { position: inFeed.position, around: inFeed.around } : inFeed,
      body: cut(richText(dict(history[0]).content), BODY_MAX, "body", ctx) || "(empty)",
      ...answers(post, ctx),
      ...followups(post, ctx),
      files: files.length ? files.map(({ name, in: where }, i) => ({ file: postFileId(nr, i), name, in: where })) : "none: no file is linked in this post, its answers or its followups",
      ...moves(can, cannot),
    };
    if (ctx.help.length) out.help = ctx.help;
    return out;
  },
};

const ANSWER_SLOT: Record<string, { slot: "i_answer" | "s_answer"; words: string }> = {
  instructors: { slot: "i_answer", words: "instructors' answer" },
  students: { slot: "s_answer", words: "students' answer" },
};

const history: Command = {
  spec: {
    path: "post-read history",
    screen: "list",
    summary: "The Question History of a post, or with --answer the history of one of its answers: every version, newest first, with who wrote it, when, and what changed from the version before",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, { name: "answer", type: "string", value: "<whose>", choices: Object.keys(ANSWER_SLOT), desc: "The versions of the instructors' or the students' answer instead of the post's own" }, MARK_READ_FLAG, FULL_FLAG],
    notes: ["Reads the post like `post-read view`: its unread mark stays as it was unless --mark-read", "`changed` marks the words that went as [-old-] and those that came as {+new+}; `...` stands for what stayed"],
    examples: [`${BIN} post-read history 59`, `${BIN} post-read history 59 --answer instructors --full`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const { post, readState, extra: names } = await openPost(nid, refOf(parsed), { markRead: flagBool(parsed, "mark-read"), alongside: namesOf(nid) });
    const which = ANSWER_SLOT[flagString(parsed, "answer") ?? ""];
    const nr = num(post.nr);
    const ctx = contextOf(nid, post, parsed, `${BIN} post-read history ${nr}${which ? ` --answer ${flagString(parsed, "answer")}` : ""} ${classArg(nid)}`, names);
    const item = which ? answerOf(post, which.slot) : post;
    if (!item) fail("NOT_FOUND", `@${nr} has no ${which?.words}${post.type === "question" ? " yet" : `: it is a ${str(post.type)}, and only a question has answers`}`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the post`]);
    const versions = dicts(item.history);
    const rows = versions.map((entry, i) => {
      const before = versions[i + 1];
      const parts = before
        ? [
            ["summary", wordDiff(htmlText(before.subject), htmlText(entry.subject))],
            ["text", wordDiff(richText(before.content), richText(entry.content))],
          ].filter(([, change]) => change).map(([what, change]) => (which ? change : `${what}: ${change}`)).join("; ")
        : "(first version)";
      return {
        version: `${versions.length - i} of ${versions.length}${i === 0 ? " (current)" : ""}`,
        by: byline(entry, ctx),
        when: when(entry.created),
        ...(which ? {} : { subject: htmlText(entry.subject) }),
        changed: cut(parts || "(the words are the same: only their formatting, or nothing)", PART_MAX, "changes", ctx),
        text: cut(richText(entry.content), PART_MAX, "versions", ctx),
      };
    });
    const others = Object.entries(ANSWER_SLOT).filter(([, one]) => one !== which && answerOf(post, one.slot));
    return listView({
      name: "versions",
      noun: "version",
      view: view(which ? `history of the ${which.words} of post @${nr} in class ${nid}` : `Question History of post @${nr} in class ${nid}`, "newest first"),
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: `in the history of post @${nr}`,
      page: postUrl(nid, nr),
      tabs: postTabs(nr, ctx.at, which ? "" : "Question History"),
      extra: { read_state: readState },
      help: [
        ...ctx.help,
        ...others.map(([name, one]) => `Run \`${BIN} post-read history ${nr} --answer ${name} ${classArg(nid)}\` for the versions of the ${one.words}`),
      ],
    });
  },
};

const timeline: Command = {
  spec: {
    path: "post-read timeline",
    screen: "list",
    summary: "Everything that happened on a post in time order: the post, its edits, the answers and their edits, followups, replies, merges, each with who, when and what; and its last activity",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, { name: "newest", type: "boolean", desc: "The newest first" }, MARK_READ_FLAG, FULL_FLAG, ...pagingFlags(100)],
    notes: [
      "Reads the post like `post-read view`: its unread mark stays as it was unless --mark-read",
      "The site tells the time of every new text, answer, followup, reply and merge. Of an edited followup or reply, or one marked resolved, it keeps only the time of the last change; marks (good question, follow) have no time",
    ],
    examples: [`${BIN} post-read timeline 59`, `${BIN} post-read timeline 59 --newest --limit 5`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const { limit, offset } = paging(parsed, 1000);
    const { post, readState, extra: names } = await openPost(nid, refOf(parsed), { markRead: flagBool(parsed, "mark-read"), alongside: namesOf(nid) });
    const nr = num(post.nr);
    const newest = flagBool(parsed, "newest");
    const command = `${BIN} post-read timeline ${nr}${newest ? " --newest" : ""}${limit === 100 ? "" : ` --limit ${limit}`} ${classArg(nid)}`;
    const ctx = contextOf(nid, post, parsed, command, names);
    const all = happenings(post, ctx);
    if (newest) all.reverse();
    const rows = all.slice(offset, offset + limit).map((one) => {
      const text = one.before === undefined ? richText(one.text) : wordDiff(richText(one.before), richText(one.text)) || "(the same words)";
      return { when: when(one.when), who: one.who, what: one.what, at: one.at, text: ctx.full ? text : preview(text, 200) };
    });
    return listView({
      name: "events",
      noun: "event",
      view: view(`timeline of post @${nr} in class ${nid}`, newest ? "newest first" : "oldest first"),
      rows,
      total: all.length,
      offset,
      emptyScope: `on post @${nr}`,
      page: postUrl(nid, nr),
      tabs: postTabs(nr, ctx.at, "timeline"),
      moreCommand: command,
      extra: { read_state: readState, last_activity: when(lastActivity(post)) },
    });
  },
};

const link: Command = {
  spec: {
    path: "post-read link",
    screen: { none: "an address asked for, to give to somebody: `post-read view` is the screen" },
    summary: "A post's id and address (Copy Post ID, Copy Post URL), and with --followups those of each followup",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, { name: "followups", type: "boolean", desc: "Also list each followup's id and address (reads the post; its unread mark stays as it was)" }, MARK_READ_FLAG],
    notes: ["For a post number without --followups nothing is sent: the address is made the way the page makes it"],
    examples: [`${BIN} post-read link 59`, `${BIN} post-read link 59 --followups`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    if (/^\d+$/.test(ref) && !flagBool(parsed, "followups")) {
      return { view: view(`address of post @${ref} in class ${nid}`), post: `@${ref}`, url: postUrl(nid, Number(ref)), help: [`Run \`${BIN} post-read view ${ref} ${classArg(nid)}\` to open it`] };
    }
    const { post, readState } = await openPost(nid, ref, { markRead: flagBool(parsed, "mark-read") });
    const nr = num(post.nr);
    const out: Output = { view: view(`addresses of post @${nr} in class ${nid}`), as_of: asOf(), read_state: readState, post: `@${nr}`, id: str(post.id), url: postUrl(nid, nr) };
    if (flagBool(parsed, "followups")) {
      const numbered = followupsOf(post);
      out.followups = numbered.length ? numbered.map(({ ref: fref, item }) => ({ ref: fref, id: str(item.id), url: `https://piazza.com/class/${nid}/post/${fref.slice(1)}` })) : `none: post @${nr} has no followup discussions`;
    }
    out.help = [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to open it`];
    return out;
  },
};

const downloadFiles: Command = {
  spec: {
    path: "post-read download",
    screen: { none: "files saved into a folder: `post-read view` is the screen that lists them" },
    summary: "Download the files linked in a post, its answers and its followups into a folder",
    positionals: [POST_ARG, { name: "name", desc: "Only the files with these names, as `post-read view` lists them", variadic: true }],
    flags: [CLASS_FLAG, { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }, MARK_READ_FLAG],
    notes: [
      "Reads the post like `post-read view` (its unread mark stays as it was), then each file: /redirect/s3 sends it on to the file host",
      "A file that exists is kept; manifest.json in the folder records every file with its size and SHA-256",
    ],
    examples: [`${BIN} post-read download 59 --out ./files`, `${BIN} post-read download 59 deneme-belge.pdf --out ./files`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = postRef(parsed.positionals[0] as string);
    const wanted = parsed.positionals.slice(1);
    const outDir = resolve(flagString(parsed, "out") ?? ".");
    const { post, readState } = await openPost(nid, ref, { markRead: flagBool(parsed, "mark-read") });
    const nr = num(post.nr);
    const all = postFiles(post);
    if (!all.length) return { view: view(`files of post @${nr} in class ${nid}`), as_of: asOf(), read_state: readState, files: `none: no file is linked in post @${nr}, its answers or its followups` };
    const missing = wanted.filter((name) => !all.some((file) => file.name === name));
    if (missing.length) fail("NOT_FOUND", `post @${nr} links no file named ${missing.map((name) => `'${name}'`).join(", ")}; it links ${all.map((file) => `'${file.name}'`).join(", ")}`, [`Run \`${BIN} post-read download ${nr} ${classArg(nid)} --out <folder>\` for all of them`]);
    const chosen = wanted.length ? all.filter((file) => wanted.includes(file.name)) : all;
    const paths = uniqueNames(chosen.map((file, i) => ({ id: file.url, group: "", name: safeFilename(file.name, "file"), created: String(i).padStart(4, "0") })));
    const items = chosen.map((file) => ({ id: file.url, source: file.url, path: paths.get(file.url) ?? safeFilename(file.name, "file") }));
    const { rows, manifest } = await downloadAll(api.client(), items, outDir);
    const failed = rows.filter((row) => row.status === "failed");
    if (failed.length) process.exitCode = 1;
    const saved = rows.length - failed.length;
    return {
      view: view(`files of post @${nr} in class ${nid}`),
      as_of: asOf(),
      read_state: readState,
      result: failed.length ? `${saved} of ${rows.length} saved, ${failed.length} failed` : rows.every((row) => row.status === "exists") ? `all ${rows.length} already downloaded (no-op)` : `${saved} saved`,
      folder: outDir,
      files: rows.map((row) => {
        const file = chosen.find((one) => one.url === row.id);
        return { file: row.path, in: file?.in ?? "", status: row.status, size: row.status === "failed" ? (row.detail ?? "") : formatBytes(row.bytes) };
      }),
      manifest: join(outDir, "manifest.json") === manifest ? "manifest.json" : manifest,
      ...(failed.length ? { help: ["Run the same command again: files that are complete are kept, a file that was cut off continues where it stopped"] } : {}),
    };
  },
};

/** A write on the read state: `mark-unread` and `mark-read` differ in the request and the wanted state. */
function markCommand(kind: "unread" | "read"): Command {
  const operation = kind === "unread" ? "post-mark-unread" : "post-read-mark-read";
  const other = kind === "unread" ? "read" : "unread";
  return defineWrite(api, {
    spec: {
      path: `post-read mark-${kind}`,
      summary: kind === "unread" ? "Mark a post unread (Post Actions, Mark as Unread)" : "Mark a post read without opening it (also clears an updated mark)",
      positionals: [POST_ARG],
      flags: [CLASS_FLAG],
      notes: [
        "The site takes the post id; for a post number the id comes from the class's Unread and Updated lists, or for a read post from reading it (which changes nothing on a read post)",
        `A post that is already ${kind} is left alone (no-op)`,
      ],
      examples: [`${BIN} post-read mark-${kind} 59`, `${BIN} post-read mark-${kind} <post id> --class <id>`, `${BIN} post-read mark-${kind} 59 --dry-run`],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const ref = refOf(parsed);
      const label = labelOf(ref);
      const dryRun = flagBool(parsed, "dry-run");
      // The state before is read once here (it gives the id of a marked post) and reused by `read` the first time.
      let first = dryRun ? undefined : await postId(nid, ref, `mark-${kind}`);
      const id = first?.id ?? (/^\d+$/.test(ref) ? undefined : ref);
      const cid = id ?? `<id of ${label}, looked up when sent>`;
      return {
        target: `${label} in class ${nid}`,
        effect: `${label} becomes ${kind} for this account`,
        operation,
        input: { body: { cid } },
        sets: { read_state: kind },
        read: async () => {
          if (first) {
            const { mark } = first;
            first = undefined;
            return { read_state: mark ?? "read" };
          }
          const marks = await marksFor(nid, cid);
          if (marks.more && !markOf(marks, cid)) return { read_state: "not known (the site's list of unread posts was cut short)" };
          return { read_state: markOf(marks, cid)?.mark ?? "read" };
        },
        noop: (before) => (before.read_state === kind ? `${label} is already ${kind}` : undefined),
        done: `marked ${label} ${kind}`,
        check: `${BIN} post-read view ${ref} ${classArg(nid)}${kind === "unread" ? "" : " --mark-read"}`,
        help: [`Run \`${BIN} post-read mark-${other} ${id ?? ref} ${classArg(nid)}\` to undo it`],
      };
    },
  });
}

const summarize = defineWrite(api, {
  spec: {
    path: "post-read summarize",
    summary: "Ask for the AI summary of a post's followup discussions (the Summarize / Update Summary button)",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG],
    notes: [
      "The page shows the button only when the class has followup summaries turned on (an instructor setting) and the post has at least 5 followups and replies; `post-read view` prints a summary the post already has",
      "The site makes (or updates) the summary that the post then shows",
    ],
    examples: [`${BIN} post-read summarize 59`, `${BIN} post-read summarize <post id> --class <id>`],
  },
  noDiff: `the answer holds the whole new summary: \`${BIN} post-read view <post>\` shows the one before`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const label = labelOf(ref);
    let id = /^\d+$/.test(ref) ? undefined : ref;
    // The id of a post number, without opening a post that has a mark (see `postId`).
    if (!id && !flagBool(parsed, "dry-run")) id = (await postId(nid, ref, "summarize")).id;
    return {
      target: `the followup discussions of ${label} in class ${nid}`,
      effect: `the site writes an AI summary of the followups of ${label}`,
      operation: "post-read-followup-summary",
      input: { body: { cid: id ?? `<id of ${label}, looked up when sent>` } },
      after: (answer) => {
        const summary = dict(answer);
        return str(summary.summary) ? { followup_summary: richText(summary.summary), updated: when(summary.when) } : undefined;
      },
      done: `summarized the followups of ${label}`,
      check: `${BIN} post-read view ${ref} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-read view ${ref} ${classArg(nid)}\` to see the summary with the followups`],
    };
  },
});

const similar: Command = {
  spec: {
    path: "post-read similar",
    screen: "list",
    summary: "Posts that may be similar to a text, as the New Post form and the editor suggest them while a question is written",
    positionals: [{ name: "text", desc: "The text to compare (a summary, or summary and details)", required: true, variadic: true }],
    flags: [CLASS_FLAG, { name: "post", type: "string", value: "<number>", desc: "The post being edited or answered (the editor sends its number)" }],
    examples: [`${BIN} post-read similar "quiz 1 konusu"`, `${BIN} post-read similar "deneme soru" --post 7 --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const text = parsed.positionals.join(" ").trim();
    if (!text) usage("`post-read similar` needs a text to compare", [`Run \`${BIN} post-read similar --help\``]);
    const postFlag = flagString(parsed, "post");
    const toNr = postFlag === undefined ? undefined : Number(postRef(postFlag));
    if (toNr !== undefined && !Number.isInteger(toNr)) usage(`--post takes a post number (@7, 7), not '${postFlag}'`);
    let answer: Dict;
    try {
      answer = dict(await api.call("post-read-similar", { body: { query: text, old_query: null, nid, ...(toNr !== undefined ? { to_nr: toNr } : {}) } }));
    } catch (error) {
      // An inactive class takes no new posts, and the site does not look for similar ones there either.
      if (!isAxiError(error) || error.code !== site.errorCode || !/inactive|no longer active/i.test(siteMessage(error))) throw error;
      fail(site.errorCode, `the site does not suggest similar posts in class ${nid}: "${siteMessage(error)}" (an inactive class takes no new posts)`, ["Pass --class with an active class: the suggestions come only from the class the post is written in"], { retry: "no: the class is inactive" });
    }
    const rows = dicts(answer.list).map((item) => ({
      id: `@${num(item.nr)}`,
      subject: htmlText(item.subject),
      match: str(item.highlight).replace(/\n/g, " ").replace(/___bold_start___/g, "**").replace(/___bold_end___/g, "**"),
      score: Math.round(num(item.score) * 100) / 100,
    }));
    return listView({
      name: "posts",
      noun: "post",
      view: view(`posts that may be similar to '${text}' in class ${nid}`, "in the order of the site, best first"),
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: `are similar to '${text}' in class ${nid}`,
      extra: { query: `the site compared: '${str(answer.query)}'` },
      page: classUrl(nid),
      open: opensPost(parsed),
    });
  },
};

const group: Group = {
  name: "post-read",
  summary: "Open one post (its unread mark stays), its history, timeline, links and files, or draw it as one HTML file (PDF, PNG); mark posts read or unread; similar posts",
  subcommands: { view: show, history, timeline, draw, link, download: downloadFiles, "mark-unread": markCommand("unread"), "mark-read": markCommand("read"), summarize, similar },
  fallback: "view",
};

export default group;
