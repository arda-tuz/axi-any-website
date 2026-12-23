import { defineWrite, dict, dicts, fail, flagBool, flagString, num, readSession, str, strings, usage, type Command, type Dict, type FlagSpec, type Group, type Parsed, type State } from "axi-site-kit";
import { api as siteApi } from "../../api.ts";
import { BIN, CLASS_FLAG, classOf, people, postRef } from "../../piazza.ts";
import { isPost, lookAtFeed } from "../../feed.ts";
import { rememberPost } from "../../names.ts";
import { answerOf, classArg, MARK_READ_FLAG, numberedFollowups, openPost, repliesOf } from "../../post.ts";
import { site } from "../../site.ts";
import { api, type operations } from "./api.ts";

/**
 * The one-click marks of a post and its parts, as the open post offers them: the thumbs button of the
 * post (good question / good note), of an answer (thanks! or good answer), of a followup and of a reply
 * (helpful! or good comment); Follow, Add to Favorites, Archive; Flag as Inappropriate.
 *
 * Every mark takes the item's id (a post number is "cannot be found", seen live) and answers "OK"
 * whether or not anything changed (marking twice keeps one mark, seen live). So a command reads the
 * post first: that gives the id of the post or of its part, and the state before, so that a repeat is a
 * no-op; after the write it reads the post again, so `changed` shows the site's own data.
 *
 * The post is read through `openPost` of src/post.ts, so its unread and updated marks stay.
 */

type OperationId = keyof typeof operations;

const POST_TARGET = { name: "post", desc: "The post: its number (@7, 7), its id, or its address", required: true };
const PART_TARGET = { name: "target", desc: "The post (@7, 7, its id or address), or a followup as the page numbers it (@7_f1, @7_if1 for an instructors-only one)", required: true };
const ANSWER_FLAG: FlagSpec = { name: "answer", type: "string", value: "<instructors|students>", desc: "The answer of the question instead of the post: the instructors' answer or the students' answer" };
const REPLY_FLAG: FlagSpec = { name: "reply", type: "string", value: "<n>", desc: "With a followup: its n-th reply (1 is the first, as the page lists them)" };

// ---------------------------------------------------------------------------------------------
// The part of the post a mark is about

type Kind = "post" | "answer" | "followup" | "reply";

interface Part {
  kind: Kind;
  /** How output names it: `@7`, `the instructors' answer of @7`, `@7_f1`, `reply 1 of @7_f1`. */
  label: string;
  item: Dict;
}

interface Wanted {
  /** The post as the caller wrote it (`7`, an id). */
  post: string;
  /** `f1` or `if1` of `@7_f1` / `@7_if1`. */
  followup?: string;
  answer?: "i_answer" | "s_answer";
  reply?: number;
}

const ANSWER_SLOT: Record<string, "i_answer" | "s_answer"> = { instructors: "i_answer", i: "i_answer", instructor: "i_answer", students: "s_answer", s: "s_answer", student: "s_answer" };
const SLOT_WORDS: Record<string, string> = { i_answer: "instructors' answer", s_answer: "students' answer" };

/** What the target argument names. `followups`: a followup ref is allowed; `parts`: --answer and --reply are declared. */
function wantedOf(parsed: Parsed, followups: boolean, parts: boolean | "answer"): Wanted {
  const text = String(parsed.positionals[0] ?? "").trim();
  const followupRef = /^(?:https?:\/\/piazza\.com\/class\/[a-z0-9]+\/post\/)?[@#]?(\d+)_(i?f\d+)$/i.exec(text);
  const wanted: Wanted = followupRef ? { post: followupRef[1] as string, followup: (followupRef[2] as string).toLowerCase() } : { post: postRef(text) };
  if (!followups && wanted.followup) usage(`this mark is on a whole post, not on followup ${text}`, [`Run the command with the post number (@${wanted.post})`]);
  const answer = parts ? flagString(parsed, "answer") : undefined;
  const reply = parts === true ? flagString(parsed, "reply") : undefined;
  if (answer !== undefined) {
    const slot = ANSWER_SLOT[answer.toLowerCase()];
    if (!slot) usage(`--answer takes instructors or students, not '${answer}'`);
    if (wanted.followup) usage("--answer goes with a post, not with a followup");
    wanted.answer = slot;
  }
  if (reply !== undefined) {
    if (!wanted.followup) usage("--reply goes with a followup (@7_f1 --reply 1): replies belong to a followup");
    const n = Number(reply);
    if (!Number.isInteger(n) || n < 1) usage(`--reply takes the number of the reply (1, 2, ...), not '${reply}'`);
    wanted.reply = n;
  }
  return wanted;
}

function partOf(post: Dict, wanted: Wanted, nid: string): Part {
  const nr = num(post.nr);
  const at = `@${nr}`;
  const look = (what: string) => [`Run \`${BIN} post-read view ${nr} --class ${nid}\` to see ${what}`];
  if (wanted.answer) {
    const item = answerOf(post, wanted.answer);
    const words = SLOT_WORDS[wanted.answer] as string;
    if (post.type !== "question") fail("NOT_FOUND", `${at} is a ${str(post.type)}: only a question has answers`, look("it"));
    if (!item) fail("NOT_FOUND", `${at} has no ${words} yet`, look("its answers"));
    return { kind: "answer", label: `the ${words} of ${at}`, item };
  }
  if (!wanted.followup) return { kind: "post", label: at, item: post };
  const numbered = numberedFollowups(post);
  const followup = numbered.find((one) => one.ref === wanted.followup);
  const ref = `${at}_${wanted.followup}`;
  if (!followup) fail("NOT_FOUND", `${at} has no followup ${ref}; it has ${numbered.length ? numbered.map((one) => `${at}_${one.ref}`).join(", ") : "no followups"}`, look("its followups"));
  if (wanted.reply === undefined) return { kind: "followup", label: ref, item: followup.item };
  const replies = repliesOf(followup.item);
  const reply = replies[wanted.reply - 1];
  if (!reply) fail("NOT_FOUND", `${ref} has ${replies.length === 1 ? "1 reply" : `${replies.length} replies`}, so there is no reply ${wanted.reply}`, look("its replies"));
  return { kind: "reply", label: `reply ${wanted.reply} of ${ref}`, item: reply };
}

/** The page's words for the thumbs button of what `wanted` names, before anything is read (a dry run). */
const thumbsWords = (wanted: Wanted): string => (wanted.answer ? "thanks! (good answer for an instructor)" : wanted.followup ? "helpful! (good comment when its author is an instructor)" : "good question / good note");

const describe = (wanted: Wanted): string => {
  const at = /^\d+$/.test(wanted.post) ? `@${wanted.post}` : `post ${wanted.post}`;
  if (wanted.answer) return `the ${SLOT_WORDS[wanted.answer]} of ${at}`;
  if (!wanted.followup) return at;
  return wanted.reply === undefined ? `${at}_${wanted.followup}` : `reply ${wanted.reply} of ${at}_${wanted.followup}`;
};

/** The words of a command line for this part: `7`, `@7_f1 --reply 1`, `7 --answer instructors`. */
const argsOf = (wanted: Wanted, nr: number | string): string => {
  if (wanted.answer) return `${nr} --answer ${wanted.answer === "i_answer" ? "instructors" : "students"}`;
  if (!wanted.followup) return String(nr);
  return `@${nr}_${wanted.followup}${wanted.reply === undefined ? "" : ` --reply ${wanted.reply}`}`;
};

// ---------------------------------------------------------------------------------------------
// The thumbs button: good question / good note, thanks! / good answer, helpful! / good comment

const isInstructor = (role: string | undefined): boolean => role !== undefined && /instructor|professor|^ta$/i.test(role);

const myId = (): string => str(readSession(site)?.user?.id);

/**
 * The page's word for the thumbs button of a part (the qa bundle's endorse footer): "good <post type>"
 * on the post; on an answer "good answer" for an instructor and "thanks!" for a student; on a followup
 * or reply "good comment" when its author is an instructor and "helpful!" otherwise.
 */
async function thumbsWord(nid: string, post: Dict, part: Part): Promise<string> {
  if (part.kind === "post") return `good ${str(post.type, "post")}`;
  const author = part.kind === "answer" ? "" : str(part.item.uid) || str(dict(dicts(part.item.history)[0]).uid);
  const me = myId();
  const names = await people(nid, part.kind === "answer" ? [me] : [author]);
  if (part.kind === "answer") return isInstructor(names.get(me)?.role) ? "good answer" : "thanks!";
  return isInstructor(names.get(author)?.role) ? "good comment" : "helpful!";
}

/** The marks of the thumbs button: the user ids that pressed it. */
const thumbsOf = (part: Part): string[] => strings(part.kind === "answer" ? part.item.tag_endorse_arr : part.item.tag_good_arr);

function thumbsState(part: Part, word: string): State {
  const ids = thumbsOf(part);
  // A followup or reply says who pressed its button only by user id: without the account's own id the state cannot be told.
  if ((part.kind === "followup" || part.kind === "reply") && !myId()) fail("AUTH_REQUIRED", "the stored session does not name this account's user id, which tells whether a followup or reply is marked by it", [`Run \`${BIN} auth status\` to see the session, then \`${BIN} auth import --browser <browser>\` to store it again`]);
  const mine = part.kind === "post" ? part.item.is_tag_good === true || ids.includes(myId()) : part.kind === "answer" ? part.item.is_tag_endorse === true || ids.includes(myId()) : ids.includes(myId());
  return { [word]: mine ? "marked by you" : "not marked by you", endorsements: String(ids.length) };
}

// ---------------------------------------------------------------------------------------------
// The writes

interface MarkSpec {
  path: string;
  summary: string;
  /** The command that undoes this one. */
  undo: string;
  operation: OperationId;
  /** Marks on parts (answer, followup, reply) as well as on the post. */
  parts: boolean;
  /** Extra values of the request besides `cid` (the thumbs type). */
  type?: boolean;
  notes: string[];
  examples: string[];
  /** The state of the part this command is about, and the value of `key` it wants. */
  state: (nid: string, post: Dict, part: Part) => Promise<{ state: (post: Dict, part: Part) => State; key: string; wanted: string; word: string }>;
  /** `mark ...`, `stop following ...`: the effect, in the page's word (unknown in a dry run, which reads nothing). */
  effect: (label: string, word?: string) => string;
  done: (label: string, word?: string) => string;
  /** The no-op sentence: `@7 is already followed by this account`. */
  already: (label: string, word: string) => string;
}

function markCommand(spec: MarkSpec): Command {
  const flags: FlagSpec[] = [CLASS_FLAG, ...(spec.parts ? [ANSWER_FLAG, REPLY_FLAG] : []), MARK_READ_FLAG];
  return defineWrite(api, {
    spec: {
      path: `post-marks ${spec.path}`,
      summary: spec.summary,
      positionals: [spec.parts ? PART_TARGET : POST_TARGET],
      flags,
      notes: spec.notes,
      examples: spec.examples,
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const wanted = wantedOf(parsed, spec.parts, spec.parts);
      const target = `${describe(wanted)} in class ${nid}`;
      if (flagBool(parsed, "dry-run")) {
        // Nothing is read: the id of a post given by its id is known, any other id is looked up when sent.
        const known = !wanted.followup && !wanted.answer && !/^\d+$/.test(wanted.post) ? wanted.post : undefined;
        return {
          target,
          effect: spec.effect(describe(wanted), spec.type ? thumbsWords(wanted) : undefined),
          operation: spec.operation,
          input: { body: { cid: known ?? `<id of ${describe(wanted)}, looked up when sent>`, ...(spec.type ? { type: wanted.answer ? "tag_endorse" : "tag_good" } : {}) } },
          done: spec.done(describe(wanted), spec.type ? thumbsWords(wanted) : undefined),
        };
      }
      const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
      const part = partOf(opened.post, wanted, nid);
      const nr = num(opened.post.nr);
      const how = await spec.state(nid, opened.post, part);
      let first: State | undefined = how.state(opened.post, part);
      return {
        target,
        effect: spec.effect(part.label, how.word),
        operation: spec.operation,
        input: { body: { cid: str(part.item.id), ...(spec.type ? { type: part.kind === "answer" ? "tag_endorse" : "tag_good" } : {}) } },
        read: async () => {
          if (first) {
            const state = first;
            first = undefined;
            return state;
          }
          const post = await opened.again();
          return how.state(post, partOf(post, wanted, nid));
        },
        sets: { [how.key]: how.wanted },
        noop: (before) => (before[how.key] === how.wanted ? spec.already(part.label, how.word) : undefined),
        done: spec.done(part.label, how.word),
        check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
        help: [`Run \`${BIN} post-marks ${spec.undo} ${argsOf(wanted, nr)} ${classArg(nid)}\` to undo it`, `Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the post (read state: ${opened.readState.split(" (")[0]})`],
      };
    },
  });
}

const thumbs = (on: boolean): MarkSpec["state"] => async (nid, post, part) => {
  const word = await thumbsWord(nid, post, part);
  return { state: (_post, now) => thumbsState(now, word), key: word, wanted: on ? "marked by you" : "not marked by you", word };
};

const flagOn = (key: string, read: (post: Dict) => boolean, on: boolean): MarkSpec["state"] => async () => ({
  state: (post) => ({ [key]: read(post) ? "yes" : "no" }),
  key,
  wanted: on ? "yes" : "no",
  word: key,
});

const PART_EXAMPLES = (verb: string): string[] => [`${BIN} post-marks ${verb} 7 --class <id>`, `${BIN} post-marks ${verb} 7 --answer instructors`, `${BIN} post-marks ${verb} @7_f1 --reply 1 --dry-run`];
const READ_NOTE = "Reads the post first (its parts' ids and marks; its unread mark stays as it was, like `post-read view`) and again after the change: 4 requests for a read post (the feed (for the read state), the post, the mark, the post), 3 more for an unread one (it is marked unread again after each read), one more for the role that decides the button's word on an answer, followup or reply";

const good = markCommand({
  path: "good",
  summary: "Press the thumbs button of a post (good question / good note), an answer (thanks! / good answer), a followup or a reply (helpful! / good comment)",
  undo: "undo-good",
  operation: "post-marks-add-feedback",
  parts: true,
  type: true,
  notes: [READ_NOTE, "The page's word depends on the part: good question / good note on the post; on an answer thanks! (a student) or good answer (an instructor); on a followup or reply helpful!, or good comment when its author is an instructor. `endorsements` is the count the page shows next to the button", "Already marked by this account: nothing is sent (no-op)"],
  examples: PART_EXAMPLES("good"),
  state: thumbs(true),
  effect: (label, word) => `mark ${label} as ${word ?? "good"}`,
  done: (label, word) => `marked ${label} as ${word ?? "good"}`,
  already: (label, word) => `${label} is already marked as ${word} by this account`,
});

const undoGood = markCommand({
  path: "undo-good",
  summary: "Take back the thumbs mark of a post, an answer, a followup or a reply (undo good question, undo thanks, undo helpful)",
  undo: "good",
  operation: "post-marks-remove-feedback",
  parts: true,
  type: true,
  notes: [READ_NOTE, "Not marked by this account: nothing is sent (no-op)"],
  examples: PART_EXAMPLES("undo-good"),
  state: thumbs(false),
  effect: (label, word) => `take back the ${word ?? "thumbs"} mark of ${label}`,
  done: (label, word) => `took back the ${word ?? "thumbs"} mark of ${label}`,
  already: (label, word) => `${label} is not marked as ${word} by this account`,
});

const POST_READ_NOTE = "Reads the post first (its id and this mark; its unread mark stays as it was, like `post-read view`) and again after the change: 4 requests for a read post (the feed (for the read state), the post, the mark, the post), 3 more for an unread one (it is marked unread again after each read)";

function postMark(path: string, undo: string, operation: OperationId, key: string, read: (post: Dict) => boolean, on: boolean, summary: string, effect: (label: string) => string, done: (label: string) => string, already: (label: string) => string, more: string[]): Command {
  return markCommand({
    path,
    summary,
    undo,
    operation,
    parts: false,
    notes: [POST_READ_NOTE, `Already so: nothing is sent (no-op)`, ...more],
    examples: [`${BIN} post-marks ${path} 7 --class <id>`, `${BIN} post-marks ${path} @7 --dry-run`],
    state: flagOn(key, read, on),
    effect,
    done,
    already,
  });
}

const follow = postMark("follow", "unfollow", "post-marks-follow", "following", (post) => post.is_bookmarked === true, true, "Follow a post (the post's Follow button): its updates reach this account", (l) => `follow ${l}`, (l) => `now following ${l}`, (l) => `${l} is already followed by this account`, ["The feed's \"Posts I Follow\" filter lists the followed posts: `pz-axi feed list --filter following`"]);
const unfollow = postMark("unfollow", "follow", "post-marks-unfollow", "following", (post) => post.is_bookmarked === true, false, "Stop following a post (the post's Stop Following button)", (l) => `stop following ${l}`, (l) => `stopped following ${l}`, (l) => `${l} is not followed by this account`, []);
const favorite = postMark("favorite", "unfavorite", "post-marks-favorite", "favorite", (post) => post.my_favorite === true, true, "Add a post to the account's favorites (the star: Add to Favorites)", (l) => `add ${l} to your favorites`, (l) => `added ${l} to your favorites`, (l) => `${l} is already one of your favorites`, []);
const unfavorite = postMark("unfavorite", "favorite", "post-marks-unfavorite", "favorite", (post) => post.my_favorite === true, false, "Remove a post from the account's favorites (the star: Remove from Favorites)", (l) => `remove ${l} from your favorites`, (l) => `removed ${l} from your favorites`, (l) => `${l} is not one of your favorites`, []);
// Archive: the feed item menu archives a post without opening it, and "Posts I Archived" (`filter_feed {hidden: 1}`)
// lists the archived ones. So the state comes from that list, and the id from it or
// from the feed: no post is opened.

async function archivedList(nid: string): Promise<{ posts: Array<{ id: string; nr: number }>; more: boolean }> {
  const answer = dict(await siteApi.call("posts-filter", { body: { nid, sort: "date_desc", hidden: 1 } }));
  for (const item of dicts(answer.feed)) rememberPost(nid, item);
  return { posts: dicts(answer.feed).map((item) => ({ id: str(item.id), nr: num(item.nr) })), more: answer.more === true };
}

function archiveCommand(on: boolean): Command {
  const path = on ? "archive" : "unarchive";
  return defineWrite(api, {
    spec: {
      path: `post-marks ${path}`,
      summary: on ? "Archive a post: hide it from this account's own feed (Archive, hide from your feed)" : "Unarchive a post: show it in this account's feed again",
      positionals: [POST_TARGET],
      flags: [CLASS_FLAG, MARK_READ_FLAG],
      notes: [
        "The state comes from the feed's \"Posts I Archived\" list, as the page's feed menu archives without opening the post: for a post id 3 requests (the list, the change, the list); for a number 4, as the id comes from the feed",
        "Already so: nothing is sent (no-op)",
        ...(on ? ["Only this account's feed changes. The post then lists under the feed's \"Posts I Archived\" filter: `pz-axi feed list --filter archived`"] : []),
      ],
      examples: [`${BIN} post-marks ${path} 7 --class <id>`, `${BIN} post-marks ${path} @7 --dry-run`],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const wanted = wantedOf(parsed, false, false);
      const label = describe(wanted);
      const byNumber = /^\d+$/.test(wanted.post);
      const operation: OperationId = on ? "post-marks-archive" : "post-marks-unarchive";
      const base = { target: `${label} in class ${nid}`, effect: on ? `archive ${label} (hide it from your feed)` : `unarchive ${label} (show it in your feed again)`, operation, done: on ? `archived ${label}` : `unarchived ${label}` };
      if (flagBool(parsed, "dry-run")) return { ...base, input: { body: { cid: byNumber ? `<id of ${label}, looked up when sent>` : wanted.post } } };
      const [archived, feed] = await Promise.all([archivedList(nid), byNumber ? lookAtFeed(nid) : undefined]);
      const row = feed?.rows.find((one) => isPost(one, wanted.post));
      let id = byNumber ? (archived.posts.find((one) => String(one.nr) === wanted.post)?.id ?? (row && str(row.id))) : wanted.post;
      id ??= str((await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" })).post.id);
      const stateOf = (list: Awaited<ReturnType<typeof archivedList>>): State => ({ archived: list.posts.some((one) => one.id === id) ? "yes" : list.more ? "not known (the site's list of archived posts was cut short)" : "no" });
      let first: State | undefined = stateOf(archived);
      const nr = byNumber ? wanted.post : id;
      return {
        ...base,
        input: { body: { cid: id } },
        read: async () => {
          if (first) {
            const state = first;
            first = undefined;
            return state;
          }
          return stateOf(await archivedList(nid));
        },
        sets: { archived: on ? "yes" : "no" },
        noop: (before) => (before.archived === (on ? "yes" : "no") ? (on ? `${label} is already archived (hidden from your feed)` : `${label} is not archived`) : undefined),
        check: `${BIN} feed list --filter archived ${classArg(nid)}`,
        help: [`Run \`${BIN} post-marks ${on ? "unarchive" : "archive"} ${nr} ${classArg(nid)}\` to undo it`, `Run \`${BIN} feed list --filter archived ${classArg(nid)}\` for the posts this account archived`],
      };
    },
  });
}

const archive = archiveCommand(true);
const unarchive = archiveCommand(false);

// ---------------------------------------------------------------------------------------------
// Flag as Inappropriate: a report to the Piazza Team, with no state the post shows afterwards.

const flag = defineWrite(api, {
  spec: {
    path: "post-marks flag",
    summary: "Flag a post, an answer or a followup as inappropriate (Post Actions, Flag as Inappropriate): the site notifies the Piazza Team",
    positionals: [PART_TARGET],
    flags: [CLASS_FLAG, ANSWER_FLAG, MARK_READ_FLAG],
    notes: [
      "This reaches people: the Piazza Team is notified. The page offers it in the actions menu of a post, an answer or a followup",
      "Nothing on the post shows the flag afterwards, so the result is what the site accepted. A post given by its id costs 1 request; a number, an answer or a followup reads the post first to find the id (its unread mark stays as it was)",
    ],
    examples: [`${BIN} post-marks flag @7 --dry-run`, `${BIN} post-marks flag @7_f1 --dry-run`, `${BIN} post-marks flag 7 --answer students --dry-run`],
  },
  noDiff: "a flag goes to the Piazza team, and nothing this tool reads shows it on the post",
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    return flagPlan(parsed, nid, wantedOf(parsed, true, "answer"));
  },
});

/** A post, an answer and a followup have the item in their menus; a reply has none. */
async function flagPlan(parsed: Parsed, nid: string, wanted: Wanted) {
  const label = describe(wanted);
  const known = !wanted.followup && !wanted.answer && !/^\d+$/.test(wanted.post) ? wanted.post : undefined;
  let cid = known;
  if (!cid && !flagBool(parsed, "dry-run")) {
    const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
    cid = str(partOf(opened.post, wanted, nid).item.id);
  }
  return {
    target: `${label} in class ${nid}`,
    effect: `flag ${label} as inappropriate: the site notifies the Piazza Team`,
    operation: "post-marks-flag",
    input: { body: { cid: cid ?? `<id of ${label}, looked up when sent>` } },
    sets: { flagged_as_inappropriate: "yes" },
    done: `flagged ${label} as inappropriate`,
    check: `${BIN} post-read view ${wanted.post} ${classArg(nid)}`,
    help: ["The page then says: \"Thanks, we've notified the Piazza Team. Feel free to delete or edit this post in the meanwhile.\""],
  };
}

const group: Group = {
  name: "post-marks",
  summary: "One-click marks on a post and its parts: good question / thanks / helpful (and undo), follow, favorite, archive, flag as inappropriate",
  subcommands: { good, "undo-good": undoGood, follow, unfollow, favorite, unfavorite, archive, unarchive, flag },
};

export default group;
