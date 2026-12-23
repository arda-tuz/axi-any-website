import {
  defineWrite,
  dict,
  dicts,
  fail,
  flagBool,
  flagList,
  flagString,
  isAxiError,
  num,
  readSession,
  str,
  strings,
  usage,
  type Command,
  type Dict,
  type FlagSpec,
  type Group,
  type Parsed,
  type State,
} from "axi-site-kit";
import { needInstructor, readClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, postRef, when, htmlText } from "../../piazza.ts";
import { answerOf, classArg, current, firstThen, idWhenSent, isDryRun, labelOf, MARK_READ_FLAG, numberedFollowups, openPost, readByWrite, repliesOf, siteMessage, versions, WHEN_SENT } from "../../post.ts";
import { site } from "../../site.ts";
import { bodyText, detailsOf, editorFlag, editorOf, preview, readBack, stored, TEXT_FLAG, type Upload, uploads } from "../../text.ts";
import { api } from "./api.ts";

/**
 * The discussion under a post, as the open post offers it: the students' answer of a question (one
 * answer the students write together, wiki-style) and its editor, the followup discussions under a
 * post, the replies to a followup, editing them, the Resolved switch, deleting them (a menu item the
 * page offers to instructors), and the drafts the followup and reply editors keep on the site.
 *
 * What the site was seen doing (write class, a test question of our own, 2026-12-21; docs/api-notes.md):
 * - Every write takes the item's id; a post number is "The post you are looking for cannot be found".
 *   So each command reads the post first: that gives the ids of its parts, the answer's number of
 *   versions (the `revision` the answer is saved on), the text before, and the editors' drafts.
 * - `content.answer` answers the answer, or `{bad: <the answer as it is>}` when the revision sent is
 *   not the answer's number of versions (someone saved first): then nothing is saved. The students'
 *   answer is refused to the professor account ("No permission").
 * - `content.create` answers the new followup or reply, `content.update` the edited followup (with its
 *   replies) or reply, `content.mark_resolved` the followup (`no_answer` 1: Unresolved, 0: Resolved; the
 *   state it already has is answered the same way). `content.delete` and `content.auto_save` answer
 *   "OK", a delete also for what is already gone, so `delete` finds the item first.
 * - `content.edit {cid, type}` (an answer editor opens) answers a new id each time; the account's own
 *   edit is not listed in the `s_edits` / `i_edits` it reads back (the page counts other users only);
 *   `content.cancel_edit {nid}` (the editor's Cancel) takes the class only.
 * - Writing an answer, a followup or a reply marks the post read; editing, resolving, deleting, the
 *   drafts and the answer editor do not. Creating a followup discards the post's followup draft.
 *
 * The post is read through `openPost` of src/post.ts, so its unread and updated marks stay.
 */

// ---------------------------------------------------------------------------------------------
// Arguments

const POST_ARG = { name: "post", desc: "The post: its number (@31, 31), its id, or its address", required: true };
const FOLLOWUP_ARG = { name: "followup", desc: "The followup as the page numbers it: @31_f1 (@31_if1 for one only instructors see), or its address", required: true };
const DRAFT_ARG = { name: "target", desc: "A post (@31, 31, its id) for the draft of a new followup under it; a followup (@31_f1) for the draft of a new reply to it", required: true };
const BODY_FLAG: FlagSpec = { name: "body", type: "string", value: "<text>", desc: "The text: Markdown with --editor md (the default of a new item), HTML with --editor rte" };
const BODY_FILE_FLAG: FlagSpec = { name: "body-file", type: "string", value: "<path>", desc: "Read the text from this file instead of --body" };
const EDITOR_FLAG: FlagSpec = editorFlag("Default: md for a new item, the item's own editor when it is edited");
const ANON_FLAG: FlagSpec = { name: "anonymous", type: "string", value: "<no|stud|full>", choices: ["no", "stud", "full"], desc: "Show my name as: no (own name, the default), stud (anonymous to classmates), full (anonymous to everyone), as far as the class allows it" };
const ATTACH_FLAG: FlagSpec = { name: "attach", type: "repeat", value: "<path>", desc: "Upload this file and link it at the end of the text (an image is shown inline), as the editor's Insert file does; repeat for more" };
const REPLY_FLAG: FlagSpec = { name: "reply", type: "string", value: "<n>", desc: "The n-th reply of the followup instead of the followup (1 is the first, as the page lists them)" };
const INSTRUCTORS_FLAG: FlagSpec = { name: "instructors", type: "boolean", desc: "The instructors' answer instead of the students' answer (the page offers it to instructors)" };
const ONLY_FLAG: FlagSpec = { name: "instructors-only", type: "boolean", desc: "Only instructors see the followup (the page offers this to instructors; the page numbers it @<post>_if<n>)" };

const myId = (): string => str(readSession(site)?.user?.id);
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------------------------
// The followup or reply a command is about

interface Wanted {
  /** The post as the caller wrote it (`31`, an id). */
  post: string;
  /** `f1` or `if1` of `@31_f1` / `@31_if1`. */
  followup?: string;
  reply?: number;
}

const FOLLOWUP_REF = /^(?:https?:\/\/piazza\.com\/class\/[a-z0-9]+\/post\/)?[@#]?(\d+)_(i?f\d+)$/i;

/** What the target argument names. `followup`: whether it may or must be a followup (`@31_f1`). */
function targetOf(parsed: Parsed, followup: "never" | "maybe" | "always"): Wanted {
  const text = String(parsed.positionals[0] ?? "").trim();
  const hit = FOLLOWUP_REF.exec(text);
  if (hit) {
    if (followup === "never") usage(`${text} is a followup; this command takes a post (@${hit[1]})`, [`Run the command with @${hit[1]}`]);
    return { post: hit[1] as string, followup: (hit[2] as string).toLowerCase() };
  }
  if (followup === "always") usage(`'${text}' is not a followup: give it as the page numbers it, @31_f1 (@31_if1 for one only instructors see)`, [`Run \`${BIN} post-read view <post>\` to see the followups of a post with their numbers`]);
  return { post: postRef(text) };
}

function replyOf(parsed: Parsed): number | undefined {
  const reply = flagString(parsed, "reply");
  if (reply === undefined) return undefined;
  const n = Number(reply);
  if (!Number.isInteger(n) || n < 1) usage(`--reply takes the number of the reply (1, 2, ...), not '${reply}'`);
  return n;
}

/** `@31_f1` or `reply 2 of @31_f1`, before anything is read. */
const describe = (wanted: Wanted): string => {
  const at = labelOf(wanted.post);
  if (!wanted.followup) return at;
  return wanted.reply === undefined ? `${at}_${wanted.followup}` : `reply ${wanted.reply} of ${at}_${wanted.followup}`;
};

/** What a dry run leaves open: it does not read the post (reading one touches its unread mark), so a followup that is not there looks like one that is. */
const unread = (wanted: Wanted): string | undefined => (wanted.followup ? `whether ${describe(wanted)} exists: a dry run does not open the post; the real run does, and sends nothing when it is not there` : undefined);

interface Part {
  kind: "followup" | "reply";
  /** `@31_f1` or `reply 2 of @31_f1`. */
  label: string;
  /** `@31_f1`: the followup's own ref, also for a reply. */
  ref: string;
  item: Dict;
  followup: Dict;
}

function partOf(post: Dict, wanted: Wanted, nid: string): Part {
  const nr = num(post.nr);
  const at = `@${nr}`;
  const look = [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see its followups and replies`];
  const numbered = numberedFollowups(post);
  const ref = `${at}_${wanted.followup}`;
  const hit = numbered.find((one) => one.ref === wanted.followup);
  if (!hit) fail("NOT_FOUND", `${at} has no followup ${ref}; it has ${numbered.length ? numbered.map((one) => `${at}_${one.ref}`).join(", ") : "no followups"}`, look);
  if (wanted.reply === undefined) return { kind: "followup", label: ref, ref, item: hit.item, followup: hit.item };
  const replies = repliesOf(hit.item);
  const reply = replies[wanted.reply - 1];
  if (!reply) fail("NOT_FOUND", `${ref} has ${count(replies.length, "reply", "replies")}, so there is no reply ${wanted.reply}`, look);
  return { kind: "reply", label: `reply ${wanted.reply} of ${ref}`, ref, item: reply, followup: hit.item };
}

/** The item with this id anywhere in the post (a followup, a reply), or undefined. */
function findItem(post: Dict, id: string): Dict | undefined {
  for (const child of dicts(post.children)) {
    if (str(child.id) === id) return child;
    for (const sub of dicts(child.children)) if (str(sub.id) === id) return sub;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Text

/** The page's alert for an empty editor ("Followup cannot be empty!"): nothing is sent. */
function needsText(parsed: Parsed, alert: string, command: string): string {
  const text = bodyText(parsed, "text") ?? "";
  if (!text.trim() && !flagList(parsed, "attach").length) usage(`${alert} (the page's alert): give the text with --body, --body-file or --text`, [`Run \`${BIN} discussion ${command} --help\``]);
  return text;
}

/** The text a dry run shows for what the user gave, when the editor comes from the item read later. */
const textWhenSent = (text: string, editor: string | undefined, files: Upload[], how: string): string =>
  editor ? stored(text, editor, files, true) : `<${JSON.stringify(text)} in ${how}${files.length ? `, then links to ${files.map((file) => file.name).join(", ")}` : ""}>`;

const youAs = (anon: string): string => (anon === "stud" ? "you, anonymous to classmates" : anon === "full" ? "you, anonymous to everyone" : "you");

// ---------------------------------------------------------------------------------------------
// The answers of a question

type Slot = "s_answer" | "i_answer";
const SLOT_WORDS: Record<Slot, string> = { s_answer: "students' answer", i_answer: "instructors' answer" };
const slotOf = (parsed: Parsed): Slot => (flagBool(parsed, "instructors") ? "i_answer" : "s_answer");


function answerState(answer: Dict | undefined): State {
  if (!answer) return { text: "(none: nobody has written it yet)", version: "0" };
  return { text: detailsOf(current(answer).content), version: String(versions(answer)) };
}

/** An answer write's answer: the answer, or the site's refusal of a stale revision (`{bad: <the answer as it is>}`). */
function answered(answer: unknown, name: string, nid: string, nr: number): Dict {
  const out = dict(answer);
  if (out.bad !== undefined) {
    const now = dict(out.bad);
    fail(site.errorCode, `${name} was saved by someone else while this edit was being written (it has ${count(versions(now), "version", "versions")} now): the site kept it as it is and saved nothing`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to read it as it is now, then the same command again`], { retry: "yes: run the command again, it reads the answer anew" });
  }
  if (!str(out.id)) fail(site.changedCode, `Piazza answered the save of ${name} without the answer`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\``]);
  return out;
}

function questionOf(post: Dict, nid: string): void {
  if (post.type !== "question") fail("NOT_FOUND", `@${num(post.nr)} is a ${str(post.type, "post")}: only a question has answers`, [`Run \`${BIN} post-read view ${num(post.nr)} ${classArg(nid)}\``]);
}

/**
 * An instructor's own slot or followup is refused in a class the account does not teach, from the class
 * page and before the post is read: the page does not offer it to students, and a followup meant for
 * instructors must never depend on what the site makes of the flag.
 */
const needTeacher = async (nid: string, what: string, help: string): Promise<void> => needInstructor(await readClassPage(nid), what, help);

/** "No permission" for an answer slot: the page offers the students' answer to students and the instructors' answer to instructors. */
function withSlotHelp(command: Command): Command {
  return {
    spec: command.spec,
    run: async (parsed) => {
      try {
        return await command.run(parsed);
      } catch (error) {
        // Only the save's own refusal: a refusal of the read before it keeps its own words.
        if (!isAxiError(error) || error.code !== site.errorCode || !/^Piazza refused discussion-answer: No permission/i.test(error.message)) throw error;
        const slot = slotOf(parsed);
        const help = slot === "s_answer"
          ? ["The page offers the students' answer to students; an instructor writes the instructors' answer: the same command with --instructors"]
          : ["The page offers the instructors' answer to instructors; a student writes the students' answer: the same command without --instructors"];
        fail(site.errorCode, `Piazza refused the ${SLOT_WORDS[slot]}: ${siteMessage(error)}`, help, { retry: "no: this account may not write this answer" });
      }
    },
  };
}

const answer = withSlotHelp(
  defineWrite(api, {
    spec: {
      path: "discussion answer",
      summary: "Write or edit the students' answer of a question (one answer the class writes together, wiki-style: the answer box's Submit); --instructors for the instructors' answer",
      positionals: [POST_ARG],
      flags: [CLASS_FLAG, { ...BODY_FLAG, desc: "The whole answer as it should read: it replaces the current text (Markdown with --editor md, HTML with --editor rte)" }, BODY_FILE_FLAG, TEXT_FLAG, EDITOR_FLAG, ANON_FLAG, ATTACH_FLAG, INSTRUCTORS_FLAG, MARK_READ_FLAG],
      notes: [
        "3 requests for a read post: the feed (for the read state), the post (its id and the answer's number of versions, which the save carries), the save; 2 more for an unread post (its mark is kept while reading it), 1 more per --attach file; --instructors reads the class page too (kept 10 minutes), to refuse a class this account does not teach",
        "The site keeps every earlier text as a version of the answer. If someone saves the answer between the read and the save, the site saves nothing and the command says so (run it again)",
        "Writing the answer marks the post read on the site, as on the page. The same text again: nothing is sent (no-op)",
      ],
      examples: [`${BIN} discussion answer 31 --body "deneme cevap" --class <id>`, `${BIN} discussion answer @31 --body-file ./cevap.md --dry-run`, `${BIN} discussion answer 22 --instructors --body "deneme" --class <id>`],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const wanted = targetOf(parsed, "never");
      const slot = slotOf(parsed);
      const text = needsText(parsed, "Answer cannot be empty!", "answer");
      const anonymous = flagString(parsed, "anonymous") ?? "no";
      const name = `the ${SLOT_WORDS[slot]} of ${labelOf(wanted.post)}`;
      const target = `${name} in class ${nid}`;
      const effect = `save "${preview(text, 80)}" as ${name}`;
      if (isDryRun(parsed)) {
        const editor = editorOf(parsed);
        const files = await uploads(parsed, nid);
        return {
          target,
          effect,
          operation: "discussion-answer",
          input: { body: { anonymous, cid: idWhenSent(wanted.post), content: textWhenSent(text, editor, files, "the answer's own editor: Markdown (inside <md>) for a new answer"), revision: "<the answer's number of versions, read when sent (0 for a new answer)>", type: slot, editor: editor ?? WHEN_SENT } },
          done: "", unchecked: unread(wanted),
        };
      }
      if (slot === "i_answer") await needTeacher(nid, "the instructors' answer", `Run \`${BIN} discussion answer ${wanted.post} --body <text> ${classArg(nid)}\` to write the students' answer`);
      const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
      const post = opened.post;
      questionOf(post, nid);
      const nr = num(post.nr);
      const at = `@${nr}`;
      const label = `the ${SLOT_WORDS[slot]} of ${at}`;
      const existing = answerOf(post, slot);
      const timer = dict(dict(post.config).timer);
      const editor = editorOf(parsed) ?? (existing ? str(dict(existing.config).editor) || "rte" : "md");
      const files = await uploads(parsed, nid);
      const content = stored(text, editor, files, true);
      const again = async (): Promise<State> => answerState(dicts((await opened.again()).children).find((child) => child.type === slot));
      return {
        target,
        effect,
        operation: "discussion-answer",
        input: { body: { anonymous, cid: str(post.id), content, revision: existing ? versions(existing) : 0, type: slot, editor } },
        read: firstThen(answerState(existing), again),
        noop: () => (existing && str(current(existing).content) === content ? `${label} already reads so` : undefined),
        sets: { text: detailsOf(content) },
        after: (reply) => {
          const now = answered(reply, label, nid, nr);
          return { ...answerState(now), text: readBack(current(now).content, content) };
        },
        done: existing ? `saved a new version of ${label}` : `wrote ${label}`,
        check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
        help: [
          `Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the post with its answers`,
          ...(slot === "i_answer" && !existing && num(timer.delay) > 0 ? [`${at} had an answer timer${num(timer.expire) > 0 ? ` (${num(timer.expire) * 1000 > Date.now() ? "it expires" : "it expired"} ${when(num(timer.expire) * 1000)})` : ""}: the page shows the timer only while the instructors' answer box is empty`] : []),
          readByWrite(opened, at, "an answer"),
        ],
      };
    },
  }),
);

/** The answer editor as the page opens it: the text and version it starts from, a draft the site keeps for it, and the other users editing it now. */
let editorView: Dict | undefined;

function withEditorView(command: Command): Command {
  return {
    spec: command.spec,
    run: async (parsed) => {
      editorView = undefined;
      const out = await command.run(parsed);
      if (editorView && out.dry_run === undefined) out.editor_opens_with = editorView;
      return out;
    },
  };
}

function othersEditing(post: Dict, slot: Slot): string {
  const me = myId();
  const others = strings(post[slot === "s_answer" ? "s_edits" : "i_edits"]).filter((id) => id !== me).length;
  // The page's words above the answer (none when no one else edits it).
  return others === 0 ? "no other user" : others === 1 ? "∼ 1 other user is editing this right now. ∼" : `∼ ${others} other users are editing this right now. ∼`;
}

/** A draft the site keeps (`drafts[key]`): "none", or its text; with the time it was saved where the page's editor would show it. */
function draftWords(draft: Dict, withTime = true): string {
  if (draft.body === undefined || draft.body === null) return "none";
  const saved = withTime ? when(draft.created_at) : "";
  return `saved${saved ? ` ${saved}` : ""}: ${preview(htmlText(draft.body), 120) || "(empty)"}`;
}

const answerEdit = withEditorView(
  defineWrite(api, {
    spec: {
      path: "discussion answer-edit",
      summary: "Open the editor of the students' answer (its Edit, or the empty answer box): the site notes that this account is editing it, so other users see \"1 other user is editing this right now\"; --cancel closes it",
      positionals: [POST_ARG],
      flags: [CLASS_FLAG, INSTRUCTORS_FLAG, { name: "cancel", type: "boolean", desc: "Close the editor instead (the editor's Cancel): the site stops listing this account as editing in the class" }, MARK_READ_FLAG],
      notes: [
        "Opening: 3 requests for a read post (the feed for its read state and place, the post, the editor), 2 more for an unread one (its mark is kept). The output shows what the editor opens with: the answer's text and version, a draft the site keeps for it, and how many other users edit it now",
        "--cancel: 1 request (the site takes the class only, not the post)",
        "Saving the answer is `discussion answer`, which needs no open editor",
      ],
      examples: [`${BIN} discussion answer-edit 31 --class <id>`, `${BIN} discussion answer-edit 31 --cancel --class <id>`, `${BIN} discussion answer-edit @31 --instructors --dry-run`],
    },
    noDiff: "it opens or closes an editor and leaves the text as it is; Piazza's answer says which",
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const wanted = targetOf(parsed, "never");
      const slot = slotOf(parsed);
      const name = `the ${SLOT_WORDS[slot]} of ${labelOf(wanted.post)}`;
      const target = `the editor of ${name} in class ${nid}`;
      if (flagBool(parsed, "cancel")) {
        return {
          target,
          effect: `close the editor of ${name} (the site stops listing this account as editing in class ${nid})`,
          operation: "discussion-cancel-edit",
          input: { body: { nid } },
          after: (reply) => (reply === "OK" ? { editor: "closed" } : undefined),
          done: `closed the editor of ${name}`,
          help: [`Run \`${BIN} discussion answer-edit ${wanted.post}${slot === "i_answer" ? " --instructors" : ""} ${classArg(nid)}\` to open it again`],
        };
      }
      if (isDryRun(parsed)) return { target, effect: `open the editor of ${name}`, operation: "discussion-answer-edit", input: { body: { cid: idWhenSent(wanted.post), type: slot } }, done: "", unchecked: unread(wanted) };
      const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
      const post = opened.post;
      questionOf(post, nid);
      const nr = num(post.nr);
      const existing = answerOf(post, slot);
      const state = answerState(existing);
      const answerEditor = str(dict(existing?.config).editor);
      editorView = {
        text: existing ? state.text : slot === "s_answer" ? "(empty: \"Where students collectively construct a single answer\")" : "(empty: \"Where instructors collectively construct a single answer\")",
        version: state.version,
        ...(existing ? { updated: when(current(existing).created) } : {}),
        // The page opens the editor the answer was last edited with ("This post was last edited with rich text formatting...").
        editor: !existing ? "the account's default editor (a new answer)" : answerEditor === "md" ? "Markdown editor (md)" : "rich text editor (rte)",
        // The answer editor keeps its draft under the slot's name (the page's autosave), the editors of a followup or reply under theirs.
        saved_draft: draftWords(dict(dict(post.drafts)[slot])),
        others_editing: othersEditing(post, slot),
        read_state: `@${nr} is ${opened.readState}`,
      };
      const label = `the ${SLOT_WORDS[slot]} of @${nr}`;
      const flag = slot === "i_answer" ? " --instructors" : "";
      return {
        target,
        effect: `open the editor of ${label}`,
        operation: "discussion-answer-edit",
        input: { body: { cid: str(post.id), type: slot } },
        after: (reply) => (typeof reply === "string" && reply ? { editor: "open: other users see that this account is editing it", edit: reply } : undefined),
        done: `opened the editor of ${label}`,
        check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
        help: [`Run \`${BIN} discussion answer ${nr}${flag} --body <text> ${classArg(nid)}\` to save the answer`, `Run \`${BIN} discussion answer-edit ${nr}${flag} --cancel ${classArg(nid)}\` to close the editor without saving`],
      };
    },
  }),
);

// ---------------------------------------------------------------------------------------------
// Followups and replies

const resolveWords = (item: Dict): string => (dict(item.config).ionly ? "This followup discussion is only visible to Instructors" : num(item.no_answer) ? "Unresolved" : "Resolved");

const followup = defineWrite(api, {
  spec: {
    path: "discussion followup",
    summary: "Start a followup discussion under a post (the box under the post: Submit)",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, BODY_FLAG, BODY_FILE_FLAG, TEXT_FLAG, EDITOR_FLAG, ANON_FLAG, ATTACH_FLAG, ONLY_FLAG, MARK_READ_FLAG],
    notes: [
      "3 requests for a read post: the feed (for the read state), the post (its id, and the followups it has, for the new one's number), the followup; 2 more for an unread post (its mark is kept while reading it), 1 more per --attach file; --instructors-only reads the class page too (kept 10 minutes), to refuse a class this account does not teach",
      "A new followup is Unresolved. Writing it marks the post read on the site, as on the page; the site also discards the draft it kept for the post's followup box",
    ],
    examples: [`${BIN} discussion followup 31 --body "deneme takip" --class <id>`, `${BIN} discussion followup @31 --body "deneme" --attach ./deneme.txt --dry-run`, `${BIN} discussion followup 22 --instructors-only --body "deneme" --class <id>`],
  },
  noDiff: `a new followup has no state before it: \`${BIN} post-read view <post>\` shows it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = targetOf(parsed, "never");
    const text = needsText(parsed, "Followup cannot be empty!", "followup");
    const anonymous = flagString(parsed, "anonymous") ?? "no";
    const only = flagBool(parsed, "instructors-only");
    const editor = editorOf(parsed) ?? "md";
    const target = `${labelOf(wanted.post)} in class ${nid}`;
    const effect = `start a followup${only ? " only instructors see" : ""} on ${labelOf(wanted.post)}: "${preview(text, 80)}"`;
    const body = (cid: string, files: Upload[]) => ({ nid, cid, type: "followup", subject: stored(text, editor, files, true), content: "", anonymous, editor, config: only ? { ionly: true } : {} });
    if (isDryRun(parsed)) return { target, effect, operation: "discussion-create", input: { body: body(idWhenSent(wanted.post), await uploads(parsed, nid)) }, done: "", unchecked: unread(wanted) };
    if (only) await needTeacher(nid, "a followup only instructors see", `Run \`${BIN} discussion followup ${wanted.post} --body <text> ${classArg(nid)}\` to start one everyone who sees the post sees`);
    const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
    const post = opened.post;
    const nr = num(post.nr);
    const files = await uploads(parsed, nid);
    const numbered = numberedFollowups(post);
    const ref = `@${nr}_${only ? `if${numbered.filter((one) => one.ref.startsWith("if")).length + 1}` : `f${numbered.filter((one) => one.ref.startsWith("f")).length + 1}`}`;
    const hadDraft = dict(dict(post.drafts).followup).body !== undefined;
    const sent = body(str(post.id), files);
    return {
      target,
      effect,
      operation: "discussion-create",
      input: { body: sent },
      sets: { text: detailsOf(sent.subject) },
      whole: true,
      after: (reply) => {
        const item = dict(reply);
        if (!str(item.id) || item.type !== "followup") return undefined;
        return {
          followup: ref,
          text: readBack(item.subject, sent.subject),
          state: resolveWords(item),
          by: youAs(str(item.anon, anonymous)),
          ...(hadDraft ? { followup_draft: "discarded by the site (the draft of this box)" } : {}),
        };
      },
      done: `started followup ${ref} on @${nr}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [`Run \`${BIN} discussion reply ${ref} --body <text> ${classArg(nid)}\` to reply to it`, `Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the discussion`, readByWrite(opened, `@${nr}`, "a followup")],
    };
  },
});

const reply = defineWrite(api, {
  spec: {
    path: "discussion reply",
    summary: "Reply to a followup discussion (Reply under the followup: Submit)",
    positionals: [FOLLOWUP_ARG],
    flags: [CLASS_FLAG, BODY_FLAG, BODY_FILE_FLAG, TEXT_FLAG, EDITOR_FLAG, ANON_FLAG, ATTACH_FLAG, MARK_READ_FLAG],
    notes: [
      "3 requests for a read post: the feed (for the read state), the post (the followup's id), the reply; 2 more for an unread post (its mark is kept while reading it), 1 more per --attach file",
      "Writing a reply marks the post read on the site, as on the page",
    ],
    examples: [`${BIN} discussion reply @31_f1 --body "deneme yanıt" --class <id>`, `${BIN} discussion reply 31_f2 --body "deneme" --dry-run`],
  },
  noDiff: `a new reply has no state before it: \`${BIN} post-read view <post>\` shows it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = targetOf(parsed, "always");
    const text = needsText(parsed, "Reply cannot be empty!", "reply");
    const anonymous = flagString(parsed, "anonymous") ?? "no";
    const editor = editorOf(parsed) ?? "md";
    const target = `${describe(wanted)} in class ${nid}`;
    const effect = `reply to ${describe(wanted)}: "${preview(text, 80)}"`;
    const body = (cid: string, files: Upload[]) => ({ nid, cid, type: "feedback", subject: stored(text, editor, files, true), anonymous, editor });
    if (isDryRun(parsed)) return { target, effect, operation: "discussion-create", input: { body: body(`<id of ${describe(wanted)}, read when sent>`, await uploads(parsed, nid)) }, done: "", unchecked: unread(wanted) };
    const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
    const post = opened.post;
    const nr = num(post.nr);
    const part = partOf(post, wanted, nid);
    const files = await uploads(parsed, nid);
    const n = repliesOf(part.followup).length + 1;
    const fid = str(part.followup.id);
    const hadDraft = dict(dict(post.drafts)[`${fid}_feedback`]).body !== undefined;
    const sent = body(fid, files);
    return {
      target,
      effect,
      operation: "discussion-create",
      input: { body: sent },
      sets: { text: detailsOf(sent.subject) },
      whole: true,
      after: (answer) => {
        const item = dict(answer);
        if (!str(item.id) || item.type !== "feedback") return undefined;
        return { reply: `reply ${n} of ${part.ref}`, text: readBack(item.subject, sent.subject), by: youAs(str(item.anon, anonymous)), ...(hadDraft ? { reply_draft: "discarded by the site (the draft of this reply box)" } : {}) };
      },
      done: `replied to ${part.ref} (reply ${n})`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [`Run \`${BIN} discussion edit ${part.ref} --reply ${n} --body <text> ${classArg(nid)}\` to edit it`, `Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the discussion`, readByWrite(opened, `@${nr}`, "a reply")],
    };
  },
});

const edit = defineWrite(api, {
  spec: {
    path: "discussion edit",
    summary: "Edit a followup or a reply (its Edit menu item: Submit): the new text replaces the old",
    positionals: [FOLLOWUP_ARG],
    flags: [CLASS_FLAG, REPLY_FLAG, { ...BODY_FLAG, desc: "The new text, in the item's own editor (Markdown for a Markdown one, HTML for a rich text one) unless --editor" }, BODY_FILE_FLAG, TEXT_FLAG, EDITOR_FLAG, ATTACH_FLAG, MARK_READ_FLAG],
    notes: [
      "3 requests for a read post: the feed (for the read state), the post (the item's id and its text), the edit; 2 more for an unread post (its mark is kept: an edit does not mark the post read), 1 more per --attach file",
      "The page offers Edit on the account's own followups and replies (an instructor's menu has it on all). The same text again: nothing is sent (no-op)",
    ],
    examples: [`${BIN} discussion edit @31_f2 --body "deneme (düzenlendi)" --class <id>`, `${BIN} discussion edit @31_f1 --reply 2 --body "deneme" --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = { ...targetOf(parsed, "always"), reply: replyOf(parsed) };
    const text = needsText(parsed, wanted.reply === undefined ? "Followup cannot be empty!" : "Reply cannot be empty!", "edit");
    const target = `${describe(wanted)} in class ${nid}`;
    const effect = `replace the text of ${describe(wanted)} with "${preview(text, 80)}"`;
    if (isDryRun(parsed)) {
      const editor = editorOf(parsed);
      const files = await uploads(parsed, nid);
      return { target, effect, operation: "discussion-update", input: { body: { cid: `<id of ${describe(wanted)}, read when sent>`, subject: textWhenSent(text, editor, files, "the item's own editor: inside <md> for a Markdown one"), editor: editor ?? WHEN_SENT } }, done: "", unchecked: unread(wanted) };
    }
    const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
    const post = opened.post;
    const nr = num(post.nr);
    const part = partOf(post, wanted, nid);
    const editor = editorOf(parsed) ?? (str(dict(part.item.config).editor) || "rte");
    const files = await uploads(parsed, nid);
    const subject = stored(text, editor, files, true);
    const id = str(part.item.id);
    const textOf = (item: Dict | undefined): State => ({ text: item ? readBack(item.subject, subject) : "(deleted)" });
    return {
      target,
      effect,
      operation: "discussion-update",
      input: { body: { cid: id, subject, editor } },
      read: firstThen({ text: detailsOf(part.item.subject) }, async () => textOf(findItem(await opened.again(), id))),
      sets: { text: detailsOf(subject) },
      noop: () => (str(part.item.subject) === subject ? `${part.label} already reads so` : undefined),
      after: (answer) => (str(dict(answer).id) === id ? textOf(dict(answer)) : undefined),
      done: `edited ${part.label}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the discussion (@${nr} is ${opened.readState})`],
    };
  },
});

function resolveCommand(resolved: boolean): Command {
  const word = resolved ? "Resolved" : "Unresolved";
  return defineWrite(api, {
    spec: {
      path: `discussion ${resolved ? "resolve" : "unresolve"}`,
      summary: resolved ? "Mark a followup discussion resolved (its Unresolved / Resolved switch)" : "Mark a followup discussion unresolved again (its Resolved / Unresolved switch)",
      positionals: [FOLLOWUP_ARG],
      flags: [CLASS_FLAG, MARK_READ_FLAG],
      notes: [
        "3 requests for a read post: the feed (for the read state), the post (the followup's id and state), the switch; 2 more for an unread post (its mark is kept). Already so: nothing is sent (no-op)",
        "A followup only instructors see has no switch on the page; a reply has none either",
      ],
      examples: [`${BIN} discussion ${resolved ? "resolve" : "unresolve"} @31_f1 --class <id>`, `${BIN} discussion ${resolved ? "resolve" : "unresolve"} 31_f1 --dry-run`],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const wanted = targetOf(parsed, "always");
      const target = `${describe(wanted)} in class ${nid}`;
      const effect = `mark ${describe(wanted)} ${word.toLowerCase()}`;
      if (isDryRun(parsed)) return { target, effect, operation: "discussion-resolve", input: { body: { cid: `<id of ${describe(wanted)}, read when sent>`, resolved } }, done: "", unchecked: unread(wanted) };
      const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
      const post = opened.post;
      const nr = num(post.nr);
      const part = partOf(post, wanted, nid);
      if (dict(part.item.config).ionly) fail("VALIDATION_ERROR", `${part.ref} is a followup only instructors see: the page shows "This followup discussion is only visible to Instructors" there, and no Resolved switch`, [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\``]);
      const id = str(part.item.id);
      const stateOf = (item: Dict | undefined): State => ({ state: item ? resolveWords(item) : "(deleted)" });
      return {
        target,
        effect,
        operation: "discussion-resolve",
        input: { body: { cid: id, resolved } },
        read: firstThen(stateOf(part.item), async () => stateOf(findItem(await opened.again(), id))),
        sets: { state: word },
        noop: (before) => (before.state === word ? `${part.ref} is already ${word.toLowerCase()}` : undefined),
        after: (answer) => (str(dict(answer).id) === id ? stateOf(dict(answer)) : undefined),
        done: `marked ${part.ref} ${word.toLowerCase()}`,
        check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
        help: [`Run \`${BIN} discussion ${resolved ? "unresolve" : "resolve"} ${part.ref} ${classArg(nid)}\` to undo it`, `Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the discussion (@${nr} is ${opened.readState})`],
      };
    },
  });
}

const resolveFollowup = resolveCommand(true);
const unresolveFollowup = resolveCommand(false);

const remove = defineWrite(api, {
  spec: {
    path: "discussion delete",
    summary: "Delete a followup (with its replies) or a reply (Post Actions, Delete, \"Delete this content?\"; the page offers it to instructors)",
    positionals: [FOLLOWUP_ARG],
    flags: [CLASS_FLAG, REPLY_FLAG, MARK_READ_FLAG],
    notes: [
      "3 requests for a read post: the feed (for the read state), the post (the item's id: the site answers a delete of what is already gone like a success, so the command finds it first), the delete; 2 more for an unread post (its mark is kept)",
      "The site keeps no way to bring it back. The followups after a deleted one move down one number (@31_f3 becomes @31_f2), as do the replies after a deleted reply",
    ],
    examples: [`${BIN} discussion delete @31_f1 --reply 2 --class <id>`, `${BIN} discussion delete @31_f3 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = { ...targetOf(parsed, "always"), reply: replyOf(parsed) };
    const target = `${describe(wanted)} in class ${nid}`;
    if (isDryRun(parsed)) return { target, effect: `delete ${describe(wanted)}`, operation: "discussion-delete", input: { body: { cid: `<id of ${describe(wanted)}, read when sent>` } }, done: "", unchecked: unread(wanted) };
    const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
    const post = opened.post;
    const nr = num(post.nr);
    const part = partOf(post, wanted, nid);
    const id = str(part.item.id);
    const replies = part.kind === "followup" ? repliesOf(part.item).length : 0;
    const what = `${part.label} ("${preview(htmlText(part.item.subject), 80)}"${replies ? `, with its ${count(replies, "reply", "replies")}` : ""})`;
    return {
      target,
      effect: `delete ${what}`,
      operation: "discussion-delete",
      input: { body: { cid: id } },
      read: firstThen({ status: "there" }, async () => ({ status: findItem(await opened.again(), id) ? "there" : "deleted" })),
      // Never a no-op (the item was found): this makes the kit print the state before from the read above.
      noop: () => undefined,
      after: (answer) => (answer === "OK" ? { status: "deleted" } : undefined),
      done: `deleted ${what}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [`Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see the discussion without it (@${nr} is ${opened.readState})`],
    };
  },
});

const draft = defineWrite(api, {
  spec: {
    path: "discussion draft",
    summary: "Save or discard the draft the site keeps for an editor of a post: a new followup, a new reply to a followup, an answer (--answer), an edit of the post, a followup or a reply (--edit) (the editor's Save Draft and its autosave every 30 s; Cancel, \"Delete your edit?\" discards it)",
    positionals: [DRAFT_ARG],
    flags: [CLASS_FLAG, { ...BODY_FLAG, desc: "The text the editor holds (Markdown with --editor md, the default)" }, BODY_FILE_FLAG, TEXT_FLAG, { name: "discard", type: "boolean", desc: "Discard the draft instead" }, { name: "answer", type: "string", value: "<students|instructors>", choices: ["students", "instructors"], desc: "The draft of the students' answer or the instructors' answer of a question" }, { name: "edit", type: "boolean", desc: "The draft of an edit of the item itself (the post, the followup, or its reply with --reply)" }, { ...REPLY_FLAG, desc: "With --edit: the n-th reply of the followup" }, EDITOR_FLAG, MARK_READ_FLAG],
    notes: [
      "3 requests for a read post: the feed (for the read state), the post (the drafts it holds, the followup's id), the draft; 2 more for an unread post (its mark is kept: a draft does not mark the post read)",
      "Only this account sees its drafts; the page's editor opens with the draft. Posting the followup discards its draft",
    ],
    examples: [`${BIN} discussion draft 31 --body "deneme taslak" --class <id>`, `${BIN} discussion draft @31_f1 --body "deneme yanıt taslağı"`, `${BIN} discussion draft 31 --answer students --body "deneme cevap taslağı"`, `${BIN} discussion draft 31 --discard`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = targetOf(parsed, "maybe");
    const discard = flagBool(parsed, "discard");
    const text = bodyText(parsed, "text");
    if (discard === (text !== undefined)) usage(discard ? "give --discard or --body, not both" : "give the draft's text with --body (or --body-file), or --discard", [`Run \`${BIN} discussion draft --help\``]);
    if (!discard && !text?.trim()) usage("the draft's text is empty: give it with --body, or discard the draft with --discard");
    const slot: Slot | undefined = flagString(parsed, "answer") === undefined ? undefined : flagString(parsed, "answer") === "instructors" ? "i_answer" : "s_answer";
    const edits = flagBool(parsed, "edit");
    const n = replyOf(parsed);
    if (slot && (edits || wanted.followup)) usage("--answer takes a question alone: no --edit and no followup");
    if (n !== undefined && (!edits || !wanted.followup)) usage("--reply goes with --edit and a followup (@31_f1)");
    if (n !== undefined) wanted.reply = n;
    const type = slot ?? (edits ? "self" : wanted.followup ? "feedback" : "followup");
    const draftOf = (item: string): string => (slot ? `the ${SLOT_WORDS[slot]} of ${item}` : edits ? `an edit of ${item}` : wanted.followup ? `a new reply to ${item}` : `a new followup on ${item}`);
    const what = draftOf(describe(wanted));
    const target = `the draft of ${what} in class ${nid}`;
    const effect = discard ? `discard the draft of ${what}` : `keep "${preview(text ?? "", 80)}" as the draft of ${what}`;
    if (isDryRun(parsed)) {
      const editor = editorOf(parsed) ?? "md";
      const cid = wanted.followup ? `<id of ${describe(wanted)}, read when sent>` : idWhenSent(wanted.post);
      const revision = slot || edits ? "<the item's number of versions, read when sent>" : 0;
      return { target, effect, operation: "discussion-draft", input: { body: { network_id: nid, cid, type, revision, editor, body: discard ? null : stored(text ?? "", editor, []) } }, done: "", unchecked: unread(wanted) };
    }
    if (slot === "i_answer") await needTeacher(nid, "the instructors' answer", `Run \`${BIN} discussion draft ${wanted.post} --answer students --body <text> ${classArg(nid)}\` for the students' answer`);
    const opened = await openPost(nid, wanted.post, { markRead: flagBool(parsed, "mark-read"), otherwise: "nothing was sent" });
    const post = opened.post;
    const nr = num(post.nr);
    if (slot) questionOf(post, nid);
    const part = wanted.followup ? partOf(post, wanted, nid) : undefined;
    const cid = part ? str(part.item.id) : str(post.id);
    // The page's names of the drafts of a post: `no(cid, autoSaveType)`.
    const key = slot ?? (edits ? (part ? cid : "self") : part ? `${cid}_feedback` : "followup");
    const written = slot ? dicts(post.children).find((child) => child.type === slot) : edits ? (part?.item ?? post) : undefined;
    const saved = dict(dict(post.drafts)[key]);
    const editor = editorOf(parsed) ?? (str(saved.editor) || "md");
    const body = discard ? null : stored(text ?? "", editor, []);
    const label = draftOf(part ? part.label : `@${nr}`);
    const command = slot ? `discussion answer ${nr}${slot === "i_answer" ? " --instructors" : ""}` : edits ? (part ? `discussion edit ${part.ref}${n === undefined ? "" : ` --reply ${n}`}` : `post-write edit ${nr}`) : `discussion ${part ? "reply" : "followup"} ${part ? part.ref : nr}`;
    const which = `${slot ? ` --answer ${slot === "i_answer" ? "instructors" : "students"}` : ""}${edits ? " --edit" : ""}${n === undefined ? "" : ` --reply ${n}`}`;
    const arg = part ? part.ref : String(nr);
    return {
      target,
      effect,
      operation: "discussion-draft",
      input: { body: { network_id: nid, cid, type, revision: written ? versions(written) : 0, editor, body } },
      // The text only: the site's answer to a save has no time, so before and after compare alike.
      read: firstThen({ draft: draftWords(saved, false) }, async () => ({ draft: draftWords(dict(dict((await opened.again()).drafts)[key]), false) })),
      noop: (before) => (discard ? (before.draft === "none" ? `there is no draft of ${label}` : undefined) : str(saved.body) === body ? `the draft of ${label} already reads so` : undefined),
      after: (answer) => (answer === "OK" ? { draft: body === null ? "none" : `saved: ${preview(htmlText(body), 120) || "(empty)"}` } : undefined),
      done: discard ? `discarded the draft of ${label}` : `saved the draft of ${label}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: discard
        ? [`@${nr} is ${opened.readState}`]
        : [`Run \`${BIN} ${command} --body <text> ${classArg(nid)}\` to post it`, `Run \`${BIN} discussion draft ${arg}${which} --discard ${classArg(nid)}\` to discard it (@${nr} is ${opened.readState})`],
    };
  },
});

const group: Group = {
  name: "discussion",
  kind: "write",
  summary: "The discussion under a post: the students' answer and its editor, followup discussions, replies, editing, resolving and deleting them, and the drafts of a new followup or reply",
  subcommands: { answer, "answer-edit": answerEdit, followup, reply, edit, resolve: resolveFollowup, unresolve: unresolveFollowup, delete: remove, draft },
};

export default group;
