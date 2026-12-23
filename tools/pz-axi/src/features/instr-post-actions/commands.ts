import {
  asOf,
  defineWrite,
  dict,
  dicts,
  expectRequires,
  fail,
  flagBool,
  flagString,
  head,
  listView,
  moves,
  num,
  paging,
  pagingFlags,
  str,
  strings,
  usage,
  view,
  type Command,
  type Dict,
  type Group,
  type Output,
  type Parsed,
  type State,
} from "axi-site-kit";
import { classUrl, opensPost, placeIn, tabLine } from "../../around.ts";
import { api as siteApi } from "../../api.ts";
import { author, BIN, CLASS_FLAG, classId, classOf, htmlText, people, postRef, postUrl, when } from "../../piazza.ts";
import { ACTIVITY, activitySorted, dates, headingOf, liveOf, marks, pageOrder, startOf } from "../../feed-item.ts";
import { answerOf, audienceIds, classArg, current, firstThen, idWhenSent, isDryRun, labelOf, MARK_READ_FLAG, named, postName, readByWrite, tagsOf, versions, WHEN_SENT, type Opened } from "../../post.ts";
import { myId } from "../../post-view.ts";
import { site } from "../../site.ts";
import { preview, timeOf } from "../../text.ts";
import { api } from "./api.ts";
import { classPage, needTeacher, openWithPage, POST_ARG, QUESTION_ARG, type OtherClass, type TaughtPage } from "./shared.ts";

/**
 * What an instructor does to a post that a student cannot, or does differently: the post's and the
 * feed item's menus (`menu`), pin, the reading list, the answer timer, the post lock, delete, the
 * User Ban Console, Copy to Another Class, Reset Students' Answer, the instructors' answer,
 * endorsements, followups (also one only instructors see) and the feed as a student sees it.
 *
 * The rules are the page's own (the qa bundle, read 2026-12-21; docs/api-notes.md): the Post Actions menu
 * is component Jo, the feed item's menu y, an answer's menu Zo, the answer timer ci (shown in the
 * empty instructors' answer box while the class has Timer Delays on), the lock pa, the ban console
 * _i. Every command reads the class page (kept 10 minutes) for the account's role and the class's
 * settings, and reads the post so that its unread mark stays (src/post.ts) unless `--mark-read`.
 */

const refOf = (parsed: Parsed): string => postRef(String(parsed.positionals[0]));

/**
 * The post the command is about, for an instructor only: the class page and the read lists at the
 * same time, then the post. `needs` refuses a class whose settings leave the page without the item,
 * before the post is read.
 */
async function instructorPost(parsed: Parsed, nid: string, ref: string, what: string, student?: string, needs?: (page: TaughtPage) => void): Promise<{ page: TaughtPage; opened: Opened; post: Dict; nr: number }> {
  const { page, opened } = await openWithPage(nid, ref, parsed, (one) => {
    needTeacher(one, what, student);
    needs?.(one);
  });
  return { page, opened, post: opened.post, nr: num(opened.post.nr) };
}

function questionOf(post: Dict, nid: string, what: string): void {
  if (post.type !== "question") fail("NOT_FOUND", `@${num(post.nr)} is a ${str(post.type, "post")}: ${what} is a question's`, [`Run \`${BIN} post-read view ${num(post.nr)} ${classArg(nid)}\``]);
}

/** A write's answer that should be the post (or one of its parts), or the site's refusal of a stale revision (`{bad: ...}`). */
function savedItem(answer: unknown, name: string, nid: string, nr: number): Dict {
  const out = dict(answer);
  if (out.bad !== undefined) fail(site.errorCode, `${name} was saved by someone else while this edit was being written: the site kept it as it is and saved nothing`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to read it as it is now, then the same command again`], { retry: "yes: run the command again, it reads the post anew" });
  if (!str(out.id)) fail(site.changedCode, `Piazza answered the save of ${name} without it`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\``]);
  return out;
}

// ---------------------------------------------------------------------------------------------
// menu: the Post Actions menu, the feed item's menu, the answers' menus, the ban console's entries

/** The ban console's words for one change-log entry (the qa bundle's `v`): `create`/`update` take the post's type. */
const ACTIONS: Record<string, string> = {
  question_create: "asked a question",
  note_create: "posted a note",
  poll_create: "posted a poll",
  s_answer: "started off the students' response",
  i_answer: "started off the instructors' response",
  followup: "asked a follow-up question",
  feedback: "added a comment to the followup discussion",
  dupe: "marked duplicate to this {type}",
  question_update: "edited the question",
  note_update: "edited the note",
  poll_update: "edited the poll",
  s_answer_update: "enhanced the students' response",
  i_answer_update: "enhanced the instructors' response",
};

function actionWords(entry: Dict, postType: string): string {
  const type = str(entry.type);
  const key = type === "create" || type === "update" ? `${postType}_${type}` : type;
  const words = (ACTIONS[key] ?? ACTIONS[`${postType}_update`] ?? type).replace("{type}", postType);
  const v = str(entry.v);
  return v === "all" || v === "private" ? `${words} (visibility: ${v})` : words;
}

/** A contributor the console refuses to ban: an instructor of the class, not anonymous (the qa bundle: `q(null, uid) && !uid_a`). */
const cannotBan = (entry: Dict, page: TaughtPage): boolean => page.instructors.has(str(entry.uid)) && !str(entry.uid_a);

/** The last change-log entry of an answer: the ban console opens on it from the answer's menu. */
const entryOfSlot = (post: Dict, slot: string): number => dicts(post.change_log).reduce((last, entry, index) => (str(entry.type).startsWith(slot) ? index : last), -1);

const DAYS: Record<string, { days: number; label: string }> = {
  "1": { days: 1, label: "1 day" },
  "7": { days: 7, label: "1 week" },
  "14": { days: 14, label: "2 weeks" },
  indefinitely: { days: 36525, label: "indefinitely" },
};

const menu: Command = {
  spec: {
    path: "instr-post-actions menu",
    screen: "item",
    kind: "read",
    summary: "An instructor's menus of one post, as the page draws them: the post's Post Actions menu (the \"...\"), its feed item's menu, its answers' menus, each item with the command that does it, and the contributions the User Ban Console offers",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, MARK_READ_FLAG],
    notes: [
      "Opening a menu sends nothing on the page. Here the post is read so that its unread mark stays: 4 requests for a read post (the class page, kept 10 minutes until a write, and the feed (for the read state) at the same time, the post, the names of its contributors; no names when the history is hidden), 2 more for an unread one; a post marked updated is not read without --mark-read",
      "Only the items the page draws for this post are listed (Convert, Mark as Duplicate and the reading list depend on its type; Pin or Unpin, Archive or Unarchive, Follow or Stop Following, Mark as Read or Unread on its state; Copy to Another Class... on the other classes the account teaches)",
    ],
    examples: [`${BIN} instr-post-actions menu 23 --class <id>`, `${BIN} instr-post-actions menu @30 --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const { page, opened, post, nr } = await instructorPost(parsed, nid, ref, "The instructor's post menus", `Run \`${BIN} post-read view ${ref} ${classArg(nid)}\`: a student's post menu is the post-read, post-write and post-marks groups'`);
    const n = String(nr);
    const cmd = (text: string): string => `${BIN} ${text} ${classArg(nid)}`;
    const type = str(post.type);
    const tags = tagsOf(post);
    const pinned = post.is_pinned === true || tags.includes("pin");
    const archived = post.archived === true;
    const history = !tags.includes("no_history");
    const unread = opened.wasUnread;
    const banItem = (entry: number | string) => cmd(`instr-post-actions ban ${n} --entry ${entry} --days <1|7|14|indefinitely>`);
    const copyItems = page.others.map((other) => ({ item: `Copy to Another Class… > ${other.courseNumber} [${other.term}]`, command: cmd(`instr-post-actions copy ${n} --to ${other.id}`) }));
    const archiveItem = archived ? { item: "Unarchive (Show in your feed)", command: cmd(`post-marks unarchive ${n}`) } : { item: "Archive (hide from your feed)", command: cmd(`post-marks archive ${n}`) };
    const deleteItem = { item: "Delete (from everyone's feed)", command: cmd(`instr-post-actions delete ${n}`) };
    const pinItem = pinned ? { item: "Unpin (from top of everyone's feed)", command: cmd(`instr-post-actions unpin ${n}`) } : { item: "Pin (to top of everyone's feed)", command: cmd(`instr-post-actions pin ${n}`) };
    const readItem = unread ? { item: "Mark as Read", command: cmd(`post-read mark-read ${n}`) } : { item: "Mark as Unread", command: cmd(`post-read mark-unread ${n}`) };

    // Post Actions (component Jo), in the page's order.
    const postActions: Array<{ item: string; command: string }> = [
      ...(type === "question" ? [{ item: "Convert Question to Note", command: cmd(`post-write convert ${n} --to note`) }] : []),
      ...(type === "note" ? [{ item: "Convert Note to Question", command: cmd(`post-write convert ${n} --to question`) }] : []),
      ...(type === "question" ? [{ item: "Mark as Duplicate", command: cmd(`post-write duplicate ${n} --of <post>`) }] : []),
      ...(type !== "poll" && page.readingList ? [{ item: "Add to Reading List", command: cmd(`instr-post-actions reading-list ${n}`) }] : []),
      ...(history ? [{ item: "Open User Ban Console (the entries: ban_console)", command: banItem("<entry>") }] : []),
      archiveItem,
      deleteItem,
      pinItem,
      ...copyItems,
      readItem,
    ];
    // The feed item's menu (component y), in the page's order.
    const live = str(dict(post.config).live);
    const feedMenu: Output[] = [
      { item: `Copy "@${nr}"`, command: `- (the page copies "@${nr}" to the clipboard; nothing is sent)` },
      ...(live ? [{ item: "Move to class feed", command: cmd(`instr-live to-feed ${n}`) }] : []),
      archiveItem,
      deleteItem,
      pinItem,
      post.is_bookmarked === true ? { item: "Stop Following", command: cmd(`post-marks unfollow ${n}`) } : { item: "Follow", command: cmd(`post-marks follow ${n}`) },
      ...copyItems,
      readItem,
    ];
    // An answer's menu (component Zo).
    const answerMenus: Output[] = [];
    for (const slot of ["i_answer", "s_answer"] as const) {
      if (!answerOf(post, slot)) continue;
      const name = slot === "i_answer" ? "Instructors' Answer" : "Students' Answer";
      answerMenus.push({ answer: name, item: "Flag as Inappropriate", command: cmd(`post-marks flag ${n} --answer ${slot === "i_answer" ? "instructors" : "students"}`) });
      if (slot === "i_answer") answerMenus.push({ answer: name, item: "Edit", command: cmd(`discussion answer ${n} --instructors --body <text>`) });
      if (slot === "s_answer") answerMenus.push({ answer: name, item: "Reset Students' Answer", command: cmd(`instr-post-actions reset-answer ${n}`) });
      if (history) answerMenus.push({ answer: name, item: "Open User Ban Console", command: banItem(entryOfSlot(post, slot)) });
    }
    // The ban console: one entry of the post's change log per position of the history slider.
    const log = dicts(post.change_log);
    const names = history && log.length ? await people(nid, log.map((entry) => entry.uid)) : new Map();
    const banConsole = log.map((entry, index) => ({
      entry: index,
      contributor: author(entry, names),
      action: actionWords(entry, type),
      when: when(entry.when),
      ban: cannotBan(entry, page) ? "Cannot ban instructor" : banItem(index),
    }));
    const timerOffered = type === "question" && page.timer.enabled && !answerOf(post, "i_answer");
    return {
      ...head(`the instructor's menus of ${postName(post, nid)}, as its ${page.roleWord}`, { page: postUrl(nid, nr) }),
      read_state: opened.readState,
      ...(dict(post.config).must_read === true ? { reading_list: "it is on the reading list now; the page's menu offers the item all the same" } : {}),
      ...placeIn(nid, `@${nr}`),
      ...moves([...postActions.map(({ item, command }) => ({ action: item, command })), { action: "read the post", command: `${BIN} post-read view ${n} ${classArg(nid)}` }]),
      feed_item_menu: feedMenu,
      answer_menus: answerMenus.length ? answerMenus : "none: the post has no answer",
      ban_console: history ? banConsole : "not offered: the post's history is hidden, so the page draws no User Ban Console",
      help: [
        "Use the history slider to ban a particular contributor from posting in this class (the console's words): the entry number is the slider's position",
        ...(timerOffered ? [`The empty instructors' answer box also offers "Set timer": \`${cmd(`instr-post-actions timer ${n}`)}\``] : []),
      ],
    };
  },
};

// ---------------------------------------------------------------------------------------------
// pin, unpin

const PINNED = "yes: at the top of everyone's feed";

function pinCommand(on: boolean): Command {
  const word = on ? "pin" : "unpin";
  return defineWrite(api, {
    spec: {
      path: `instr-post-actions ${word}`,
      summary: on ? "Pin a post to the top of everyone's feed (Post Actions or the feed item's menu: Pin)" : "Unpin a post from the top of everyone's feed (Unpin)",
      positionals: [POST_ARG],
      flags: [CLASS_FLAG, MARK_READ_FLAG],
      notes: [
        "4 requests for a read post: the class page (kept 10 minutes, until a write: then 3) and the feed (for the read state) at the same time, the post (its id, whether it is pinned), the pin; 2 more for an unread post (its mark is kept). The site answers with the feed item, which shows the new state",
        "The page offers it to instructors. A student's own post is sent to the site all the same, and what the site answers is the result; somebody else's post is refused before anything is sent",
        on ? "Everyone's feed lists a pinned post under Pinned, above the others" : "A post that is not pinned is left alone (no-op)",
      ],
      examples: [`${BIN} instr-post-actions ${word} 31 --class <id>`, `${BIN} instr-post-actions ${word} 31 --dry-run`],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const ref = refOf(parsed);
      const label = labelOf(ref);
      const operation = on ? "instr-post-actions-pin" : "instr-post-actions-unpin";
      const effect = on ? `pin ${label} to the top of everyone's feed` : `unpin ${label} from the top of everyone's feed`;
      if (isDryRun(parsed)) return { target: `${label} in class ${nid}`, effect, operation, input: { body: { cid: idWhenSent(ref) } }, done: "" };
      const { page, opened } = await openWithPage(nid, ref, parsed);
      const { post } = opened;
      const nr = num(post.nr);
      // The page draws Pin for instructors; about a student's own post the site itself is asked, and its answer decides.
      if (post.my_post !== true && str(dicts(post.history).at(-1)?.uid) !== myId()) needTeacher(page, `${on ? "Pinning" : "Unpinning"} somebody else's post`);
      const stateOf = (pinned: boolean): State => ({ pinned: pinned ? PINNED : "no" });
      const before = stateOf(post.is_pinned === true || tagsOf(post).includes("pin"));
      return {
        target: postName(post, nid),
        effect: on ? `pin @${nr} to the top of everyone's feed` : `unpin @${nr} from the top of everyone's feed`,
        operation,
        input: { body: { cid: str(post.id) } },
        read: firstThen(before, async () => {
          const again = await opened.again();
          return stateOf(again.is_pinned === true || strings(again.tags).includes("pin"));
        }),
        sets: { pinned: on ? PINNED : "no" },
        noop: (now) => (now.pinned === (on ? PINNED : "no") ? (on ? `@${nr} is already pinned` : `@${nr} is not pinned`) : undefined),
        // The answer is the post's feed item: its tags hold "pin" while it is pinned.
        after: (answer) => {
          const item = dict(dict(answer).item);
          return str(item.id) ? stateOf(strings(item.tags).includes("pin")) : undefined;
        },
        done: on ? `pinned @${nr} to the top of everyone's feed` : `unpinned @${nr}`,
        check: `${BIN} feed list ${classArg(nid)}`,
        help: [`Run \`${BIN} instr-post-actions ${on ? "unpin" : "pin"} ${nr} ${classArg(nid)}\` to undo it`, `Run \`${BIN} feed list ${classArg(nid)}\`: a pinned post is under the Pinned heading`],
      };
    },
  });
}

// ---------------------------------------------------------------------------------------------
// reading-list: Add to Reading List opens the post's editor with the reading-list options; Save

/** Who sees the post, as the instructor's edit sends it back (`visibility`): "all", a group's id, or the ids with the account. */
function visibilityOf(post: Dict, me: string): string {
  const ids = audienceIds(post);
  if (!ids.length) return "all";
  const only = ids[0] as string;
  if (ids.length === 1 && only.includes("_") && !only.startsWith("instr_")) return only;
  return (ids.includes(me) ? ids : [...ids, me]).join(",");
}

function readingState(item: Dict): State {
  const config = dict(item.config);
  if (config.must_read !== true) return { reading_list: "no", required_to_post: "no" };
  const expire = num(config.must_read_expire);
  return {
    reading_list: `yes ("Added to reading list${config.must_read_to_post === true ? " (required)" : ""}"), removed ${expire > 0 ? `at ${when(expire)}` : "manually"}`,
    required_to_post: config.must_read_to_post === true ? "yes: students must read it before they can post" : "no",
  };
}

const readingList = defineWrite(api, {
  spec: {
    path: "instr-post-actions reading-list",
    summary: "Add a post to the students' reading lists, change its reading-list options, or take it off (Post Actions, Add to Reading List: the post's editor with the reading-list options, then Save)",
    positionals: [POST_ARG],
    flags: [
      CLASS_FLAG,
      { name: "until", type: "string", value: "<YYYY-MM-DD HH:MM>", desc: "Remove from reading list: Schedule, at this time (UTC unless an offset such as +03:00 is given; whole and half hours, in the future); without it: Manually" },
      { name: "read-to-post", type: "boolean", desc: "Require students to read this post before they can post" },
      { name: "remove", type: "boolean", desc: "Take the post off the reading list (the editor without the reading list ticked, then Save)" },
      MARK_READ_FLAG,
    ],
    notes: [
      "4 requests for a read post: the class page (kept 10 minutes, until a write: then 3) and the feed (for the read state) at the same time, the post, the edit; 2 more for an unread post. The edit sends the post's text, folders and audience as they are, adds a version to the post's history and marks it read, as the page's Save does (the page also tells the site that an edit started, `content.edit`; the tool does not)",
      "Only in a class with the reading list on (Manage Class; `instr-qa-settings reading-list`), and not for a poll. The options given replace the post's: without --read-to-post the post is no longer required reading",
    ],
    examples: [
      `${BIN} instr-post-actions reading-list 31 --class <id>`,
      `${BIN} instr-post-actions reading-list 31 --until "2027-01-15 09:30" --read-to-post`,
      `${BIN} instr-post-actions reading-list 31 --remove`,
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const remove = flagBool(parsed, "remove");
    const untilText = flagString(parsed, "until");
    const readToPost = flagBool(parsed, "read-to-post");
    if (remove && (untilText !== undefined || readToPost)) usage("--until and --read-to-post are options of the reading list: they do not go with --remove");
    const until = untilText === undefined ? undefined : timeOf(untilText, "until");
    const label = labelOf(ref);
    const options: Dict = remove ? {} : { ...(readToPost ? { must_read_to_post: true } : {}), ...(until === undefined ? { must_read_reset: true } : { must_read_expire: until }) };
    const wanted: State = remove
      ? { reading_list: "no", required_to_post: "no" }
      : { reading_list: `yes ("Added to reading list${readToPost ? " (required)" : ""}"), removed ${until === undefined ? "manually" : `at ${when(until)}`}`, required_to_post: readToPost ? "yes: students must read it before they can post" : "no" };
    const effect = remove ? `take ${label} off the students' reading lists` : `add ${label} to the students' reading lists, removed ${until === undefined ? "manually" : `at ${when(until)}`}${readToPost ? ", required before they can post" : ""}`;
    if (isDryRun(parsed)) {
      return {
        target: `${label} in class ${nid}`,
        effect,
        operation: "instr-post-actions-update",
        input: { body: { cid: idWhenSent(ref), type: WHEN_SENT, subject: WHEN_SENT, content: WHEN_SENT, anonymous: "no", editor: WHEN_SENT, revision: "<the post's number of versions, read when sent>", must_read: !remove, config: {}, folders: WHEN_SENT, visibility: "<who sees the post now: all, its group's id, or its recipients with the account; read when sent>", ...options } },
        done: "",
      };
    }
    const { page, opened, post, nr } = await instructorPost(parsed, nid, ref, "The reading list", undefined, (one) => {
      if (!one.readingList) fail("FORBIDDEN", `class ${nid} has the reading list turned off, so the post menu offers no "Add to Reading List"`, [`Run \`${BIN} instr-qa-settings --help\` for the class's reading-list setting`]);
    });
    if (str(post.type) === "poll") fail("FORBIDDEN", `@${nr} is a poll: the page offers the reading list for questions and notes only`, [`Run \`${BIN} instr-post-actions menu ${nr} ${classArg(nid)}\``]);
    const top = current(post);
    const config = dict(post.config);
    const body: Dict = {
      cid: str(post.id),
      type: str(post.type),
      subject: str(top.subject),
      content: str(top.content),
      // An instructor's edit is never anonymous (the page sends "no").
      anonymous: "no",
      editor: str(config.editor) || "rte",
      revision: versions(post),
      must_read: !remove,
      config: {},
      ...(page.disableFolders ? {} : { folders: strings(post.folders) }),
      visibility: visibilityOf(post, page.me.id),
      ...options,
    };
    const before = readingState(post);
    return {
      target: postName(post, nid),
      effect: effect.replace(label, `@${nr}`),
      operation: "instr-post-actions-update",
      input: { body },
      read: firstThen(before, async () => readingState(await opened.again())),
      sets: wanted,
      noop: (now) => (Object.keys(wanted).length === Object.keys(now).length && Object.entries(wanted).every(([key, value]) => now[key] === value) ? (remove ? `@${nr} is not on the reading list` : `@${nr} is already on the reading list with these options`) : undefined),
      after: (answer) => readingState(savedItem(answer, `@${nr}`, nid, nr)),
      done: remove ? `took @${nr} off the reading list` : before.reading_list === "no" ? `added @${nr} to the reading list` : `changed the reading-list options of @${nr}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [
        remove ? `Run \`${BIN} instr-post-actions reading-list ${nr} ${classArg(nid)}\` to add it again` : `Run \`${BIN} instr-post-actions reading-list ${nr} --remove ${classArg(nid)}\` to take it off`,
        readByWrite(opened, `@${nr}`, "an edit"),
      ],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// timer: the empty instructors' answer box, "Set timer" and "Timer length:"

/** The page's timer lengths (component ci): `delay` counts half hours; `false` is off. */
const LENGTHS = [
  { word: "30m", delay: 1, label: "30 minutes" },
  { word: "2h", delay: 4, label: "2 hours" },
  { word: "4h", delay: 8, label: "4 hours" },
  { word: "8h", delay: 16, label: "8 hours" },
  { word: "24h", delay: 48, label: "24 hours" },
];
/** The radio the page ticks for a delay: the first length at least as long. */
const lengthLabel = (delay: number): string => LENGTHS.find((one) => delay <= one.delay)?.label ?? `${delay * 30} minutes`;

function timerState(post: Dict, page: TaughtPage): State {
  const timer = dict(dict(post.config).timer);
  const delay = typeof timer.delay === "number" ? timer.delay : 0;
  if (!delay) return { timer: "none (the instructors' answer box shows \"Set timer\")" };
  const expire = num(timer.expire) * 1000;
  const by = !str(timer.user_id) ? "Default timer" : str(timer.user_id) === page.me.id ? `Timer set by ${page.me.name || "this account"}` : "Timer set by another instructor";
  return {
    timer: expire > 0 ? `${by} ${expire > Date.now() ? "will expire" : "expired"} ${when(expire)}` : by,
    timer_length: lengthLabel(delay),
  };
}

const timer = defineWrite(api, {
  spec: {
    path: "instr-post-actions timer",
    summary: "Set, change or clear the timer of a question's instructors' answer (the empty answer box: \"Set timer\", then \"Timer length:\"); while it runs, students read \"Instructors are encouraging students to attempt to answer this question.\"",
    positionals: [QUESTION_ARG],
    flags: [
      CLASS_FLAG,
      { name: "length", type: "string", value: "<30m|2h|4h|8h|24h|off>", choices: [...LENGTHS.map((one) => one.word), "off"], desc: "Timer length: 30 minutes, 2, 4, 8 or 24 hours, or off; default: the class's default timer length, as \"Set timer\" sends" },
      MARK_READ_FLAG,
    ],
    notes: [
      "5 requests for a read question: the class page (kept 10 minutes, until a write: then 4) and the feed (for the read state) at the same time, the question, the timer, the question again (the site answers \"OK\"); 3 more for an unread question (its mark is kept)",
      "The page draws the timer only in a class with Timer Delays on (Customize Q&A: `instr-qa-settings timer`) and only while the question has no instructors' answer. The site counts the length in half hours (1, 4, 8, 16, 48); off sends false",
    ],
    examples: [`${BIN} instr-post-actions timer 31 --class <id>`, `${BIN} instr-post-actions timer 31 --length 2h`, `${BIN} instr-post-actions timer 31 --length off`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const word = flagString(parsed, "length");
    const label = labelOf(ref);
    const chosen = word === undefined || word === "off" ? undefined : LENGTHS.find((one) => one.word === word);
    if (isDryRun(parsed)) {
      const delay = word === "off" ? false : chosen ? chosen.delay : "<the class's default timer length in half hours, read when sent>";
      return { target: `${label} in class ${nid}`, effect: word === "off" ? `turn the timer of ${label} off` : `set the timer of ${label} to ${chosen ? chosen.label : "the class's default length"}`, operation: "instr-post-actions-timer", input: { body: { cid: idWhenSent(ref), delay } }, done: "" };
    }
    const { page, opened, post, nr } = await instructorPost(parsed, nid, ref, "The answer timer", undefined, (one) => {
      if (!one.timer.enabled) fail("FORBIDDEN", `class ${nid} has Timer Delays off (Customize Q&A), so the instructors' answer box shows no timer`, [`Run \`${BIN} instr-qa-settings timer on ${classArg(nid)}\` to turn Timer Delays on`]);
    });
    questionOf(post, nid, "the answer timer");
    if (answerOf(post, "i_answer")) fail("FORBIDDEN", `@${nr} has an instructors' answer: the page offers the timer only in the empty instructors' answer box`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\``]);
    const delay: number | false = word === "off" ? false : chosen ? chosen.delay : page.timer.delay || 1;
    const before = timerState(post, page);
    return {
      target: postName(post, nid),
      effect: delay === false ? `turn the timer of @${nr} off` : `set the timer of @${nr} to ${lengthLabel(delay)}`,
      operation: "instr-post-actions-timer",
      input: { body: { cid: str(post.id), delay } },
      read: firstThen(before, async () => timerState(await opened.again(), page)),
      sets: (delay === false ? {} : { timer_length: lengthLabel(delay) }) as State,
      // The page's radios send a length only when it changes; "Set timer" only when there is none.
      noop: (now) => (delay === false ? (now.timer_length === undefined ? `@${nr} has no timer` : undefined) : now.timer_length === lengthLabel(delay) ? `the timer of @${nr} is already ${lengthLabel(delay)}` : undefined),
      done: delay === false ? `turned the timer of @${nr} off` : `set the timer of @${nr} to ${lengthLabel(delay)}`,
      check: `${BIN} instr-post-actions menu ${nr} ${classArg(nid)}`,
      help: [
        delay === false ? `Run \`${BIN} instr-post-actions timer ${nr} ${classArg(nid)}\` to set it again` : `Run \`${BIN} instr-post-actions timer ${nr} --length off ${classArg(nid)}\` to turn it off`,
        `Run \`${BIN} discussion answer ${nr} --instructors --body <text> ${classArg(nid)}\` to write the instructors' answer`,
      ],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// lock: the post header's lock (a paid feature)

const LOCK_NOTICE = "You will need to upgrade to our paid version to access premium features, including post locking capabilities.";

/** The slot label the page's time menu shows (`hh:mm am`), here in UTC. */
function slotLabel(ms: number): string {
  const date = new Date(ms);
  const h = date.getUTCHours();
  return `${String(h % 12 || 12).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
const dayLabel = (ms: number): string => {
  const date = new Date(ms);
  return `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${String(date.getUTCDate()).padStart(2, "0")}/${date.getUTCFullYear()}`;
};

function lockState(post: Dict): State {
  const locked = dict(post.config).locked;
  if (locked === true) return { locked: "yes (\"Unlock this post now\")" };
  const at = dict(locked);
  if (num(at.i) > 0) return { locked: `from ${when(num(at.i))} (scheduled)` };
  return { locked: "no" };
}

const lock = defineWrite(api, {
  spec: {
    path: "instr-post-actions lock",
    summary: "Lock a post now or at a date and time, or unlock it (the post header's lock: \"Lock this post immediately\", \"Schedule future lock date/time\", \"Unlock this post now\"); a paid feature",
    positionals: [POST_ARG],
    flags: [
      CLASS_FLAG,
      { name: "at", type: "string", value: "<YYYY-MM-DD HH:MM>", desc: "Schedule future lock date/time (UTC unless an offset such as +03:00 is given; whole and half hours, in the future); without it the post is locked now" },
      { name: "off", type: "boolean", desc: "Unlock the post" },
      MARK_READ_FLAG,
    ],
    notes: [
      "5 requests for a read post: the class page (kept 10 minutes, until a write: then 4) and the feed (for the read state) at the same time, the post, the lock, the post again; 3 more for an unread post (its mark is kept)",
      `Only in a class whose licence has post locks; elsewhere the page draws no lock and its tooltip says "${LOCK_NOTICE}"`,
    ],
    examples: [`${BIN} instr-post-actions lock 31 --dry-run`, `${BIN} instr-post-actions lock 31 --at "2027-01-15 09:30" --dry-run`, `${BIN} instr-post-actions lock 31 --off --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const off = flagBool(parsed, "off");
    const atText = flagString(parsed, "at");
    if (off && atText !== undefined) usage("--at schedules a lock: it does not go with --off");
    const at = atText === undefined ? undefined : timeOf(atText, "at");
    const val: boolean | Dict = off ? false : at === undefined ? true : { date: dayLabel(at), time: slotLabel(at), i: at };
    const label = labelOf(ref);
    const effect = (name: string) => (off ? `unlock ${name}` : at === undefined ? `lock ${name} now` : `lock ${name} from ${when(at)}`);
    if (isDryRun(parsed)) return { target: `${label} in class ${nid}`, effect: effect(label), operation: "instr-post-actions-lock", input: { body: { cid: idWhenSent(ref), key: "locked", val } }, done: "" };
    const { opened, post, nr } = await instructorPost(parsed, nid, ref, "Locking a post", undefined, (one) => {
      if (!one.locking) fail("FORBIDDEN", `class ${nid} has no post locks: ${LOCK_NOTICE}`, [`Run \`${BIN} instr-post-actions lock ${ref} --dry-run ${classArg(nid)}\` to see the request`]);
    });
    const wanted = lockState({ config: { locked: val } });
    return {
      target: postName(post, nid),
      effect: effect(`@${nr}`),
      operation: "instr-post-actions-lock",
      input: { body: { cid: str(post.id), key: "locked", val } },
      read: firstThen(lockState(post), async () => lockState(await opened.again())),
      sets: wanted,
      noop: (now) => (now.locked === wanted.locked ? (off ? `@${nr} is already unlocked` : `@${nr} is already locked as asked: ${String(wanted.locked)}`) : undefined),
      done: off ? `unlocked @${nr}` : at === undefined ? `locked @${nr}` : `scheduled the lock of @${nr}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [off ? `Run \`${BIN} instr-post-actions lock ${nr} ${classArg(nid)}\` to lock it again` : `Run \`${BIN} instr-post-actions lock ${nr} --off ${classArg(nid)}\` to unlock it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// delete: "Delete (from everyone's feed)", modal Delete

const deletePost = defineWrite(api, {
  spec: {
    path: "instr-post-actions delete",
    summary: "Delete any post from everyone's feed, as an instructor (Post Actions or the feed item's menu: Delete (from everyone's feed), then the modal's Delete)",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG],
    notes: [
      "3 requests: the class page (kept 10 minutes, until a write: then 2), the post (its id), the delete. The page asks \"Delete this content?\" first; this command is that Delete. The post cannot be brought back",
      "The same request as `post-write delete`; the page offers Delete to instructors only, who may delete anyone's post",
    ],
    examples: [`${BIN} instr-post-actions delete 31 --class <id>`, `${BIN} instr-post-actions delete 31 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const label = labelOf(ref);
    if (isDryRun(parsed)) return { target: `${label} in class ${nid}`, effect: `delete ${label} from everyone's feed`, operation: "instr-post-actions-delete", input: { body: { cid: idWhenSent(ref) } }, done: "" };
    const page = await classPage(nid);
    needTeacher(page, "Deleting anyone's post", `Run \`${BIN} post-write delete ${ref} ${classArg(nid)}\` to delete a post of your own`);
    // The post is going away: reading it (which marks it read) does not matter. A deleted post answers {nr, status}.
    const read = async (cid: string): Promise<Dict> => dict(await siteApi.call("post-get", { body: { cid, nid, student_view: null } }));
    const raw = await named(nid, ref, read(ref));
    const deleted = raw.status === "deleted";
    if (!deleted) expectRequires(site, "post-get: a post that is there", raw, ["id:string", "nr:number", "history[].subject:string"]);
    const post = raw;
    const nr = num(post.nr);
    return {
      target: deleted ? `@${nr} in class ${nid}` : postName(post, nid),
      effect: `delete @${nr} from everyone's feed`,
      operation: "instr-post-actions-delete",
      input: { body: { cid: str(post.id) } },
      // The site answers "OK"; the post then reads {status: "deleted"}.
      after: (answer) => (answer === "OK" ? { post: "deleted" } : undefined),
      read: firstThen({ post: str(post.status, "active") }, async () => ({ post: str((await read(str(post.id) || ref)).status, "active") })),
      noop: (now) => (now.post === "deleted" ? `@${nr} is already deleted` : undefined),
      done: `deleted @${nr} from everyone's feed`,
      check: `${BIN} feed list ${classArg(nid)}`,
      help: [`Run \`${BIN} feed list ${classArg(nid)}\` to see the feed without it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// ban: the User Ban Console, "Ban <name> from posting in this class for <duration>", Ban user / undo

const ban = defineWrite(api, {
  spec: {
    path: "instr-post-actions ban",
    summary: "Ban the author of one contribution to a post from posting in the class for 1 day, 1 week, 2 weeks or indefinitely, or lift the ban (Post Actions, Open User Ban Console: \"Ban user\", \"undo\")",
    positionals: [POST_ARG],
    flags: [
      CLASS_FLAG,
      { name: "entry", type: "string", value: "<n>", desc: "The contribution: its entry in the post's history, as `menu` lists them under ban_console (0 is the post itself; required)" },
      { name: "days", type: "string", value: "<1|7|14|indefinitely>", choices: Object.keys(DAYS), desc: "Ban for 1 day, 7 (1 week), 14 (2 weeks) or indefinitely" },
      { name: "lift", type: "boolean", desc: "Lift the ban (the console's \"User banned undo\")" },
      MARK_READ_FLAG,
    ],
    notes: [
      "5 requests for a read post: the class page (kept 10 minutes, until a write: then 4) and the feed (for the read state) at the same time, the post (its history), the contributor's name, the ban; 2 more for an unread post. The site answers when the ban expires",
      "The console cannot ban an instructor (\"Cannot ban instructor\"), unless the contribution was anonymous; a banned user cannot post in the class until the ban expires",
    ],
    examples: [`${BIN} instr-post-actions ban 31 --entry 0 --days 7 --dry-run`, `${BIN} instr-post-actions ban 31 --entry 2 --lift --dry-run`],
  },
  noDiff: "Piazza's answer says until when a ban holds, and nothing this tool reads shows one",
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const entryText = flagString(parsed, "entry");
    const daysWord = flagString(parsed, "days");
    const lift = flagBool(parsed, "lift");
    if (entryText === undefined || !/^\d+$/.test(entryText.trim())) usage("say which contribution: --entry <n>, as `menu <post>` lists them under ban_console", [`Run \`${BIN} instr-post-actions menu ${ref} ${classArg(nid)}\``]);
    if ((daysWord === undefined) === !lift) usage("give --days <1|7|14|indefinitely> to ban, or --lift to lift a ban (one of them)");
    const idx = Number(entryText.trim());
    const days = lift ? 0 : (DAYS[String(daysWord)] as { days: number }).days;
    const duration = lift ? "" : (DAYS[String(daysWord)] as { label: string }).label;
    const label = labelOf(ref);
    if (isDryRun(parsed)) return { target: `entry ${idx} of ${label} in class ${nid}`, effect: lift ? `lift the ban of the author of entry ${idx} of ${label}` : `ban the author of entry ${idx} of ${label} from posting in this class for ${duration}`, operation: "instr-post-actions-ban", input: { body: { cid: idWhenSent(ref), idx, days } }, done: "" };
    const { page, post, nr } = await instructorPost(parsed, nid, ref, "The User Ban Console");
    if (tagsOf(post).includes("no_history")) fail("FORBIDDEN", `@${nr} has its history hidden, so the page draws no User Ban Console`, [`Run \`${BIN} post-write history ${nr} --show ${classArg(nid)}\` to show its history`]);
    const log = dicts(post.change_log);
    const entry = log[idx];
    if (!entry) fail("NOT_FOUND", `@${nr} has ${log.length} entries in its history (0 to ${log.length - 1}), not ${idx}`, [`Run \`${BIN} instr-post-actions menu ${nr} ${classArg(nid)}\` for the entries`]);
    const names = await people(nid, [entry.uid]);
    const who = author(entry, names);
    if (cannotBan(entry, page)) fail("FORBIDDEN", `entry ${idx} of @${nr} is by ${who}, an instructor of the class: "Cannot ban instructor"`, [`Run \`${BIN} instr-post-actions menu ${nr} ${classArg(nid)}\` for the other entries`]);
    return {
      target: `entry ${idx} of ${postName(post, nid)}: ${who} ${actionWords(entry, str(post.type))}`,
      effect: lift ? `lift the ban of ${who}` : `Ban ${who} from posting in this class for ${duration}`,
      operation: "instr-post-actions-ban",
      input: { body: { cid: str(post.id), idx, days } },
      after: (answer) => {
        const expires = dict(answer).expires;
        if (lift) return { banned: "no (lifted)" };
        return { banned: typeof expires === "number" && expires > 0 ? `yes, until ${when(expires < 1e12 ? expires * 1000 : expires)}` : "yes" };
      },
      done: lift ? `lifted the ban of ${who} in class ${nid}` : `banned ${who} from posting in class ${nid} for ${duration}`,
      check: `${BIN} instr-post-actions menu ${nr} ${classArg(nid)}`,
      help: [lift ? `Run \`${BIN} instr-post-actions ban ${nr} --entry ${idx} --days 1 ${classArg(nid)}\` to ban again` : `Run \`${BIN} instr-post-actions ban ${nr} --entry ${idx} --lift ${classArg(nid)}\` to lift it (the console's undo)`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// copy: the feed item's (and the post's) "Copy to Another Class...", a class the account teaches

const copy = defineWrite(api, {
  spec: {
    path: "instr-post-actions copy",
    needs: ["to"],
    summary: "Copy a post to another class the account teaches, as a private post (the feed item's menu: Copy to Another Class..., then the class)",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, { name: "to", type: "string", value: "<class>", desc: "The class to copy it to (required): one the account teaches, as `menu` lists them, by its id, course number or name" }, MARK_READ_FLAG],
    notes: [
      "4 requests for a read post: the class page (kept 10 minutes, until a write: then 3) and the feed (for the read state) at the same time, the post (its id), the copy; 2 more for an unread post. The page then says \"Copied to <course> as a private post.\"",
      "The menu lists only the active classes of the same kind the account teaches (instructor or TA) other than this one; the copy is a new private post there",
    ],
    examples: [`${BIN} instr-post-actions copy 31 --to kpaclass00004 --dry-run`],
  },
  noDiff: `a new copy has no state before it: \`${BIN} feed list --class <the other class>\` shows it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const given = flagString(parsed, "to")?.trim();
    if (!given) usage("say where to copy it: --to <class> (`menu <post>` lists the classes)", [`Run \`${BIN} instr-post-actions menu ${ref} ${classArg(nid)}\``]);
    const to = classId(given);
    const label = labelOf(ref);
    if (isDryRun(parsed)) return { target: `${label} in class ${nid}`, effect: `copy ${label} to class ${to} as a private post`, operation: "instr-post-actions-clone", input: { body: { content_id: idWhenSent(ref), new_course_id: to } }, done: "" };
    const offered = (one: TaughtPage): OtherClass | undefined => one.others.find((each) => each.id === to);
    const { page, post, nr } = await instructorPost(parsed, nid, ref, "Copy to Another Class", undefined, (one) => {
      if (!offered(one)) {
        fail(
          "NOT_FOUND",
          one.others.length
            ? `class ${to} is not one of the classes the menu offers: ${one.others.map((each) => `${each.courseNumber} [${each.term}] (${each.id})`).join(", ")}`
            : `the account teaches no other active class of this kind, so the page draws no "Copy to Another Class…"`,
          [`Run \`${BIN} instr-post-actions menu ${ref} ${classArg(nid)}\``],
        );
      }
    });
    const other = offered(page) as OtherClass;
    return {
      target: postName(post, nid),
      effect: `copy @${nr} to ${other.courseNumber} [${other.term}] (${other.id}) as a private post`,
      operation: "instr-post-actions-clone",
      input: { body: { content_id: str(post.id), new_course_id: other.id } },
      sets: { copied_to: `${other.courseNumber} [${other.term}] (class ${other.id}), as a private post` },
      done: `copied @${nr} to ${other.courseNumber} [${other.term}] as a private post`,
      check: `${BIN} feed list --class ${other.id}`,
      help: [`The page says "Copied to ${other.courseNumber} as a private post."`, `Run \`${BIN} feed list --class ${other.id}\` to see the copy there`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// reset-answer: the students' answer's menu, "Reset Students' Answer", modal Reset

const studentAnswerState = (post: Dict): State => {
  const answer = answerOf(post, "s_answer");
  return answer ? { students_answer: `${versions(answer)} version(s): ${preview(htmlText(current(answer).content), 120) || "(empty)"}` } : { students_answer: "none" };
};

const resetAnswer = defineWrite(api, {
  spec: {
    path: "instr-post-actions reset-answer",
    summary: "Reset the students' answer of a question: it is removed with all its versions (the students' answer's menu: Reset Students' Answer, then the modal's Reset)",
    positionals: [QUESTION_ARG],
    flags: [CLASS_FLAG, MARK_READ_FLAG],
    notes: [
      "5 requests for a read question: the class page (kept 10 minutes, until a write: then 4) and the feed (for the read state) at the same time, the question, the reset, the question again; 3 more for an unread question (its mark is kept)",
      "The modal says: \"Resetting the students' answer box will permanently remove the existing answer and its previous edits in the history slider bar. This action cannot be undone.\"",
    ],
    examples: [`${BIN} instr-post-actions reset-answer 31 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = refOf(parsed);
    const label = labelOf(ref);
    if (isDryRun(parsed)) return { target: `the students' answer of ${label} in class ${nid}`, effect: `reset the students' answer of ${label} (cannot be undone)`, operation: "instr-post-actions-reset-answer", input: { body: { cid: idWhenSent(ref) } }, done: "" };
    const { opened, post, nr } = await instructorPost(parsed, nid, ref, "Reset Students' Answer");
    questionOf(post, nid, "the students' answer");
    return {
      target: `the students' answer of ${postName(post, nid)}`,
      effect: `reset the students' answer of @${nr}: it and its versions are removed (cannot be undone)`,
      operation: "instr-post-actions-reset-answer",
      // The page sends the question's id (resetAnswerId is the root post's), then reads the question again.
      input: { body: { cid: str(post.id) } },
      read: firstThen(studentAnswerState(post), async () => studentAnswerState(await opened.again())),
      noop: (now) => (now.students_answer === "none" ? `@${nr} has no students' answer` : undefined),
      done: `reset the students' answer of @${nr}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\`: the students' answer box is empty again`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// answer: the instructors' answer box ("Where instructors collectively construct a single answer"), Submit

// ---------------------------------------------------------------------------------------------
// endorse, unendorse: the "good question" / "good answer" button, as an instructor

type Part = { kind: "post" | "answer"; item: Dict; name: string; button: string; undo: string };

function partOf(post: Dict, which: string | undefined, nid: string): Part {
  const nr = num(post.nr);
  const type = str(post.type);
  if (which === undefined) return { kind: "post", item: post, name: `@${nr}`, button: `good ${type}`, undo: `undo good ${type}` };
  if (type !== "question") fail("NOT_FOUND", `@${nr} is a ${type || "post"}: only a question has answers`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\``]);
  const slot = which === "instructors" ? "i_answer" : "s_answer";
  const item = answerOf(post, slot);
  const name = `the ${which === "instructors" ? "instructors'" : "students'"} answer of @${nr}`;
  if (!item) fail("NOT_FOUND", `@${nr} has no ${which === "instructors" ? "instructors'" : "students'"} answer`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\``]);
  return { kind: "answer", item, name, button: "good answer", undo: "undo good answer" };
}

/** The endorsement state of a part, in the page's words: its badge and its count. */
function endorseState(part: Part, page: TaughtPage): State {
  const ids = strings(part.kind === "answer" ? part.item.tag_endorse_arr : part.item.tag_good_arr);
  const mine = ids.includes(page.me.id);
  const instructor = mine ? page.me.id : ids.find((id) => page.instructors.has(id));
  const badge = instructor === undefined ? "none" : `${part.kind === "answer" ? "~ " : ""}Endorsed by Instructor (${instructor === page.me.id ? page.me.name || "this account" : "another instructor"})`;
  return { endorsed_by_you: mine ? "yes" : "no", badge, endorsements: String(ids.length) };
}

function endorseCommand(on: boolean): Command {
  const word = on ? "endorse" : "unendorse";
  return defineWrite(api, {
    spec: {
      path: `instr-post-actions ${word}`,
      summary: on
        ? "Endorse a question, note or answer as an instructor (the \"good question\" / \"good note\" / \"good answer\" button): the page then shows \"Endorsed by Instructor (<name>)\", and the feed \"An instructor thinks this is a good question\""
        : "Take back an instructor's endorsement (the \"undo good question\" / \"undo good answer\" button)",
      positionals: [POST_ARG],
      flags: [CLASS_FLAG, { name: "answer", type: "string", value: "<instructors|students>", choices: ["instructors", "students"], desc: "The question's instructors' or students' answer instead of the post" }, MARK_READ_FLAG],
      notes: [
        "5 requests for a read post: the class page (kept 10 minutes, until a write: then 4) and the feed (for the read state) at the same time, the post, the endorsement, the post again (the site answers no state); 3 more for an unread post (its mark is kept)",
        "The same request as a student's `post-marks good` (tag_good for a post, tag_endorse for an answer); only the label shows that an instructor gave it. A followup's \"good comment\" is `post-marks good @<n>_f<k>`",
      ],
      examples: [`${BIN} instr-post-actions ${word} 31 --class <id>`, `${BIN} instr-post-actions ${word} 31 --answer students`],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const ref = refOf(parsed);
      const which = flagString(parsed, "answer");
      const label = which ? `the ${which === "instructors" ? "instructors'" : "students'"} answer of ${labelOf(ref)}` : labelOf(ref);
      const operation = on ? "instr-post-actions-endorse" : "instr-post-actions-unendorse";
      const type = which ? "tag_endorse" : "tag_good";
      if (isDryRun(parsed)) return { target: `${label} in class ${nid}`, effect: on ? `endorse ${label} as an instructor` : `take back the endorsement of ${label}`, operation, input: { body: { cid: which ? "<id of the answer, read when sent>" : idWhenSent(ref), type } }, done: "" };
      const { page, opened, post } = await instructorPost(parsed, nid, ref, "An instructor's endorsement", `Run \`${BIN} post-marks good --help\` for a student's`);
      const part = partOf(post, which, nid);
      return {
        target: `${part.name} in class ${nid}`,
        effect: on ? `endorse ${part.name} as an instructor (the "${part.button}" button)` : `take back the endorsement of ${part.name} (the "${part.undo}" button)`,
        operation,
        input: { body: { cid: str(part.item.id), type } },
        read: firstThen(endorseState(part, page), async () => endorseState(partOf(await opened.again(), which, nid), page)),
        sets: { endorsed_by_you: on ? "yes" : "no" },
        noop: (now) => (now.endorsed_by_you === (on ? "yes" : "no") ? (on ? `${part.name} is already endorsed by this account` : `${part.name} is not endorsed by this account`) : undefined),
        done: on ? `endorsed ${part.name} as an instructor (the "${part.button}" button; it now reads "${part.undo}")` : `took back the endorsement of ${part.name} (the "${part.undo}" button)`,
        check: `${BIN} post-read view ${num(post.nr)} ${classArg(nid)}`,
        help: [`Run \`${BIN} instr-post-actions ${on ? "unendorse" : "endorse"} ${num(post.nr)}${which ? ` --answer ${which}` : ""} ${classArg(nid)}\` to undo it`],
      };
    },
  });
}

// ---------------------------------------------------------------------------------------------
// followup: the followup box under the post, "Visible to everyone who sees this post / Instructors only", Submit

// ---------------------------------------------------------------------------------------------
// student-feed: the feed's options, "Display student feed"

const SORT_LABELS: Record<string, string> = { date_desc: "Date - Newest", date_asc: "Date - Oldest", updated_desc: "Last Updated", activity_desc: "Most Activity", activity_asc: "Least Activity" };
const FEED_PAGE = 170;
const studentFeed: Command = {
  spec: {
    path: "instr-post-actions student-feed",
    screen: "list",
    kind: "read",
    summary: "The class feed as a student sees it (the feed's options: Display student feed): private and group posts are left out, in the account's saved order",
    flags: [CLASS_FLAG, ...pagingFlags(30)],
    notes: [
      "2 requests at the same time: the class page (kept 10 minutes until a write; the account's saved order) and the feed with `student_view: true`; once more when the saved order is not Date - Newest. Nothing changes and nothing is marked read. Turning the view off is the ordinary feed: `feed list`",
    ],
    examples: [`${BIN} instr-post-actions student-feed --class <id>`, `${BIN} instr-post-actions student-feed --limit 10 --offset 10`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const { limit, offset } = paging(parsed, 500);
    const ask = (sort: string, at: number, size: number) => api.call("instr-post-actions-student-feed", { body: { nid, student_view: true, sort, offset: at, limit: size } }).then(dict);
    const first = ask("date_desc", offset, limit);
    first.catch(() => undefined);
    const page = await classPage(nid);
    needTeacher(page, "Display student feed (a feed option for instructors)", `Run \`${BIN} feed list ${classArg(nid)}\` for the feed`);
    const sort = page.sort;
    let rows: Dict[];
    let live: Dict = {};
    let total: number | undefined;
    if (ACTIVITY[sort]) {
      // The page sorts the activity orders itself, over the whole feed.
      await first.catch(() => undefined);
      const feed: Dict[] = [];
      for (let at = 0; at < 50 * FEED_PAGE; at += FEED_PAGE) {
        const answer = await ask(sort, at, FEED_PAGE);
        feed.push(...dicts(answer.feed));
        if (answer.more !== true || dicts(answer.feed).length === 0) break;
      }
      rows = activitySorted(feed, sort).slice(offset, offset + limit);
      total = feed.length;
    } else {
      const answer = sort === "date_desc" ? await first : (await first.catch(() => undefined), await ask(sort, offset, limit));
      rows = dicts(answer.feed);
      live = liveOf(answer);
      total = answer.more === true || (rows.length === 0 && offset > 0) ? undefined : offset + rows.length;
    }
    const label = SORT_LABELS[sort] ?? sort;
    const base = `${BIN} instr-post-actions student-feed${limit === 30 ? "" : ` --limit ${limit}`} ${classArg(nid)}`;
    if (!rows.length && offset > 0 && total === undefined) {
      return { view: view(`the student feed of class ${nid}`, label), as_of: asOf(), posts: `none at this position: the feed ends before row ${offset + 1} (the site gives no total)`, help: [`Run \`${base}\` for the top of the feed`] };
    }
    return listView({
      name: "posts",
      noun: "post",
      view: view(`the student feed of class ${nid} (Display student feed: on)`, label),
      page: classUrl(nid),
      tabs: tabLine([{ name: "Display student feed: on", command: base }, { name: "off, the instructor's own feed with the private and group posts", command: `${BIN} feed list ${classArg(nid)}` }], "Display student feed: on"),
      open: opensPost(parsed),
      rows: pageOrder(rows, sort, page, live).map((item) => ({
        id: `@${num(item.nr)}`,
        heading: headingOf(item, sort, page, live),
        type: str(item.type),
        subject: preview(htmlText(str(item.subject)), 120),
        marks: marks(item, page),
        ...dates(item),
        snippet: startOf(item),
      })),
      total,
      offset,
      emptyScope: `in the student feed of class ${nid}`,
      moreCommand: base,
    });
  },
};

const group: Group = {
  name: "instr-post-actions",
  summary: "What an instructor does to a post: the post's and the feed item's menus, pin, the reading list, the answer timer, the post lock, delete, the User Ban Console, Copy to Another Class, Reset Students' Answer, endorsements and the student feed (the instructors' answer is `discussion answer --instructors`, a followup only instructors see `discussion followup --instructors-only`)",
  kind: "write",
  subcommands: {
    menu,
    pin: pinCommand(true),
    unpin: pinCommand(false),
    "reading-list": readingList,
    timer,
    lock,
    delete: deletePost,
    ban,
    copy,
    "reset-answer": resetAnswer,
    endorse: endorseCommand(true),
    unendorse: endorseCommand(false),
    "student-feed": studentFeed,
  },
};

export default group;
