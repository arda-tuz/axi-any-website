import {
  defineWrite,
  dict,
  dicts,
  fail,
  flagBool,
  flagList,
  flagString,
  head,
  isAxiError,
  KitError,
  listView,
  moves,
  num,
  plural,
  str,
  strings,
  usage,
  view,
  type Command,
  type Dict,
  type FlagSpec,
  type Group,
  type Output,
  type Parsed,
  type State,
} from "axi-site-kit";
import { classUrl, tabLine } from "../../around.ts";
import { storedSummary } from "../../compose.ts";
import { classFolders, foldersAsked, folderWords } from "../../folders.ts";
import { api as siteApi } from "../../api.ts";
import { audienceOf, isAllGroups, ownGroup, recipients, TO_FLAG, toPhrase, toWords, type Audience, audienceAsked, recipientIds } from "../../audience.ts";
import { needInstructor, readClassPage, type ClassPage } from "../../class-page.ts";
import { draftAudience, draftForm, draftSummary, draftType, isScheduled, savedDrafts, toGroup, type PostingOptions } from "../../drafts.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, postRef, postUrl, when } from "../../piazza.ts";
import { audienceWords, classArg, current, firstThen, getPost, idWhenSent, isDryRun, keptReadingList, labelOf, versions, WHEN_SENT } from "../../post.ts";
import { site } from "../../site.ts";
import { bodyText, clientTime, detailsOf, editorFlag, editorOf, preview, readBack, stored, TEXT_FLAG, timeOf } from "../../text.ts";
import { api } from "./api.ts";

/**
 * The instructor's New Post: its form (`form`), a post with the instructor's Posting Options, Post
 * To a group or chosen people, or a poll (`create`), the Scheduled bin (`scheduled`, `unschedule`),
 * and who sees a post, changed on edit (`audience`).
 *
 * The rules are the page's own (the qa bundle's `submitPost`, read 2026-12-21; docs/api-notes.md):
 * - `config.is_announcement: 1` only on a note; `config.bypass_email: 1` (email now) comes with the
 *   top-level `prof_override: true`; `config.must_read: true` may carry `must_read_to_post: true` and,
 *   for a scheduled removal, `must_read_expire: <ms>`; the reading-list options exist only when the
 *   class's `config.must_read` is not false, and never for a poll.
 * - "Schedule My Post" saves the form as a draft first (`network.save_draft`), then sends
 *   `content.create` with that `draftId` and `config.schedule_later: true, schedule_later_time: <ms>`;
 *   the site answers `{scheduled: true}` and keeps the draft, with `scheduled`, in the Scheduled bin.
 * - Post To: Class Group offers only the poster's own groups (a professor's too); a private post's
 *   recipients always include the author.
 * - Polls are a paid feature (`licensing.allow_new_polls`): without it the page shows its notice and
 *   offers no poll.
 */

const SUMMARY_MAX = 100;
const POLL_NOTICE =
  "You will need to upgrade to our paid version to access premium features, including polls. To learn more about upgrading click here (https://support.piazza.com/support/solutions/articles/48001161300-paid-model-for-piazza-q-a).";

/** The page's words for the three post types. */
const TYPES: Record<string, { label: string; info: string }> = {
  question: { label: "Question", info: "if you need an answer" },
  note: { label: "Note", info: "if you don't need an answer" },
  poll: { label: "Poll/In-Class Response", info: "if you need a vote" },
};

/** The Posting Options as the instructor's form words them. */
const OPTION = {
  announcement: "Make this an announcement (note appears on the course page)",
  emailNow: "Send email notifications immediately (bypassing students' email preferences, if necessary)",
  readingList: "Add this post to students’ reading lists (appears in student’s “my reading list” bin until they’ve read it; see details in Manage Class)",
  removal: "Remove from reading list: Manually or Schedule (a date and time)",
  readToPost: "Require students to have read this post before they can create a new post (If selected, students are blocked from creating a new post until they’ve read this)",
  schedule: "Schedule this post for later (appears in your “Scheduled” bin until the scheduled send date and time)",
};

const EDITORS: Array<{ editor: string; label: string }> = [
  { editor: "rte", label: "Rich text editor" },
  { editor: "plain", label: "Plain text editor" },
  { editor: "md", label: "Markdown editor" },
];

// Poll options: the page's choices and the values it sends (`dp` of the qa bundle).
const CLOSE_AFTER: Record<string, { hours: number; label: string }> = {
  "2h": { hours: 2, label: "2 hours" },
  "6h": { hours: 6, label: "6 hours" },
  "1d": { hours: 24, label: "1 day" },
  "2d": { hours: 48, label: "2 days" },
  "7d": { hours: 168, label: "7 days" },
};
const RESULTS: Record<string, { value: string; label: string }> = {
  "before-vote": { value: "", label: "Before a student votes" },
  "after-vote": { value: "av", label: "After a student votes" },
  "after-close": { value: "ac", label: "After poll closes" },
  never: { value: "nn", label: "Never show results to students" },
};
const POLL_NAMES: Record<string, { value: string; label: string }> = {
  hidden: { value: "yes", label: "Don't show names to anyone" },
  shown: { value: "no", label: "Show names to everyone" },
  instructors: { value: "stud", label: "Show names to instructors but not students" },
};

const TYPE_FLAG: FlagSpec = { name: "type", type: "string", value: "<note|question|poll>", choices: ["note", "question", "poll"], desc: "Post Type (default: note, as the instructor's form opens)" };
const SUMMARY_FLAG: FlagSpec = { name: "summary", type: "string", value: "<text>", desc: "The summary (required, at most 100 characters)" };
const BODY_FLAG: FlagSpec = { name: "body", type: "string", value: "<text>", desc: "The details: Markdown with --editor md (the default), HTML with --editor rte, the text as it is with --editor plain" };
const BODY_FILE_FLAG: FlagSpec = { name: "body-file", type: "string", value: "<path>", desc: "Read the details from this file instead of --body" };
const FOLDERS_FLAG: FlagSpec = { name: "folders", type: "list", value: "<a,b>", desc: "The folders to file it under (at least one, as the page requires), comma-separated, as `feed folders` lists them" };
const EDITOR_FLAG: FlagSpec = editorFlag("Default: md");
const OPTION_FLAGS: FlagSpec[] = [
  { name: "announcement", type: "boolean", desc: "Make this an announcement: the note also appears on the course page (a note only). It reaches every member" },
  { name: "email-now", type: "boolean", desc: "Send email notifications immediately, bypassing students' email preferences. It reaches every member at once" },
  { name: "reading-list", type: "boolean", desc: "Add this post to students' reading lists (not for a poll; when the class has the reading list on)" },
  { name: "reading-list-until", type: "string", value: "<time>", desc: "Remove from reading list: Schedule, at this time (YYYY-MM-DD HH:MM in UTC, or with an offset); without it: Manually. Needs --reading-list" },
  { name: "read-to-post", type: "boolean", desc: "Require students to have read this post before they can create a new post. Needs --reading-list" },
  { name: "schedule", type: "string", value: "<time>", desc: "Schedule this post for later: it is sent at this time (YYYY-MM-DD HH:MM in UTC, or with an offset; a whole or half hour) and waits in the Scheduled bin until then" },
];

const POLL_FLAGS: FlagSpec[] = [
  { name: "choice", type: "repeat", value: "<text>", desc: "Poll Choices: one choice; repeat for each (a poll needs at least one)" },
  { name: "explanation", type: "string", value: "<text>", desc: "Poll Explanation (shown when the poll closes)" },
  { name: "multiple", type: "boolean", desc: "Poll Selection Type: Multiple choices allowed (default: One choice allowed)" },
  { name: "close-after", type: "string", value: "<2h|6h|1d|2d|7d|never>", choices: ["2h", "6h", "1d", "2d", "7d", "never"], desc: "Poll Close Date: after 2 hours, 6 hours, 1 day, 2 days (the default) or 7 days; never: Always open" },
  { name: "results", type: "string", value: "<before-vote|after-vote|after-close|never>", choices: ["before-vote", "after-vote", "after-close", "never"], desc: "Show Results to Students: before a student votes (the default), after a student votes, after the poll closes, never" },
  { name: "revotes", type: "boolean", desc: "Revotes allowed? Yes (default: no)" },
  { name: "poll-names", type: "string", value: "<hidden|shown|instructors>", choices: ["hidden", "shown", "instructors"], desc: "Poll Anonymity: hidden (Don't show names to anyone, the default), shown (to everyone), instructors (to instructors but not students)" },
  { name: "visible-later", type: "boolean", desc: "Visible to class: Make visible later (only the instructors see the poll until it is published)" },
];

const STUDENTS_FORM = `Run \`${BIN} post-write create --help\` for a student's New Post`;

/** What the form of this class offers. */
const offers = (page: ClassPage) => ({
  /** The class's "reading list" setting: the reading-list options exist unless it is false. */
  readingList: page.config.must_read !== false,
  /** Polls are a paid feature. */
  polls: Boolean(page.licensing.allow_new_polls),
  /** The account's editor of choice: rte unless it chose another. */
  defaultEditor: str(dict(page.user.config).default_editor) || "rte",
  /** The running Live Q&A session, if one runs (the form then offers "Live Q&A session"). */
  liveSession: str(dict(page.prefetch.live).current),
});

// ---------------------------------------------------------------------------------------------
// form: the instructor's New Post form

const form: Command = {
  spec: {
    path: "instr-posting form",
    screen: "item",
    kind: "read",
    summary: "The instructor's New Post form of a class: Post Type, Post To (the account's groups, the members to choose), folders, editors, the Posting Options and poll options, each with the `instr-posting create` flag that sets it",
    flags: [CLASS_FLAG, { name: "type", type: "string", value: "<note|question|poll>", choices: ["note", "question", "poll"], desc: "The Post Type the form is shown for (default: note, as the instructor's form opens): the options differ" }],
    notes: [
      "Two requests at the same time: the class page (kept 10 minutes) and the class's members; nothing changes. The page itself also saves the editor choice and looks for similar posts while one types; the tool does neither",
    ],
    examples: [`${BIN} instr-posting form --class <id>`, `${BIN} instr-posting form --type question --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const asked = flagString(parsed, "type") ?? "note";
    const [page, users] = await Promise.all([readClassPage(nid), siteApi.call("class-members", { body: { nid } })]);
    needInstructor(page, "The instructor's New Post form", STUDENTS_FORM);
    const has = offers(page);
    // Without the paid feature the page keeps Note chosen and shows its notice.
    const type = asked === "poll" && !has.polls ? "note" : asked;
    const members = dicts(users).filter((one) => str(one.name));
    const inClass = classArg(nid);
    const reading = type !== "poll" && has.readingList;
    const out: Output = {
      ...head(`New Post of class ${page.courseNumber || nid} (${nid}), as its ${page.roleWord}, for a ${type}`, { page: classUrl(nid) }),
      ...(asked !== type ? { notice: POLL_NOTICE } : {}),
      post_type: Object.entries(TYPES).map(([key, t]) => ({
        type: `${t.label} ${t.info}`,
        flag: `--type ${key}`,
        offered: key === "poll" && !has.polls ? "no: a paid feature in this class (the notice above the form when it is chosen)" : key === type ? "yes (chosen)" : "yes",
      })),
      post_to: [
        { choice: "Entire Class", flag: "--to class (the default)", offered: "yes" },
        { choice: "Class Group", flag: "--to group:<name>", offered: page.mine.length ? `yes: ${page.mine.map((one) => one.name).join(", ")}${page.mine.length > 1 ? ` (and "All my groups": post-write create --to group:all)` : ""}` : "no: the account is in no group of this class" },
        { choice: "Individual Student(s) / Instructor(s)", flag: "--to instructors, me or member ids", offered: `yes: "All Instructors" and ${plural(members.length, "member")}` },
        { choice: "Live Q&A session", flag: "-", offered: has.liveSession ? `yes, pre-selected: session ${has.liveSession} runs (\`${BIN} instr-live --help\`)` : "no: offered only while a Live Q&A session runs" },
      ],
      members: [{ id: "instructors", name: "All Instructors", role: "-" }, ...members.slice(0, 100).map((one) => ({ id: str(one.id), name: str(one.name), role: str(one.role) }))],
      ...(members.length > 100 ? { members_shown: `the first 100 of ${members.length}: run \`${BIN} instr-roster --help\` for the whole roster` } : {}),
      folders: page.folders.length ? `${folderWords(page.folders)} (--folders, at least one; "Manage and reorder folders": \`${BIN} instr-folders --help\`)` : "(none: the class has no folders)",
      summary: `required, at most ${SUMMARY_MAX} characters (--summary)`,
      details: "--body or --body-file. Use <md>markdown block</md> for markdown. Use $$latex formula$$ for LaTeX. (--editor md, the tool's default, puts the whole text in one <md> block)",
      editor: EDITORS.map((one) => ({ editor: one.label, flag: `--editor ${one.editor}`, ...(one.editor === has.defaultEditor ? { note: "the page opens with it" } : {}) })),
      posting_options: [
        ...(type === "note" ? [{ option: OPTION.announcement, flag: "--announcement" }] : []),
        { option: OPTION.emailNow, flag: "--email-now" },
        ...(reading
          ? [
              { option: OPTION.readingList, flag: "--reading-list" },
              { option: `${OPTION.removal}, shown once the reading list is ticked`, flag: "--reading-list-until <time> (Schedule); without it: Manually" },
              { option: `${OPTION.readToPost}, shown once the reading list is ticked`, flag: "--read-to-post" },
            ]
          : []),
        { option: OPTION.schedule, flag: "--schedule <time>" },
      ],
      ...(type !== "poll" && !has.readingList ? { reading_list: "not offered: the class has the reading list turned off (Manage Class)" } : {}),
      ...(type === "poll"
        ? {
            poll_options: [
              { option: "Poll Choices", flag: "--choice <text>, repeated" },
              { option: "Poll Explanation (Elaborate on what the correct answer is, or share other details)", flag: "--explanation <text>" },
              { option: "Poll Selection Type: One choice allowed / Multiple choices allowed", flag: "--multiple" },
              { option: "Poll Close Date: After 2 hours, 6 hours, 1 day, 2 days, 7 days / Always open", flag: "--close-after 2h|6h|1d|2d|7d|never (default 2d)" },
              { option: "Show Results to Students: Before a student votes / After a student votes / After poll closes / Never show results to students", flag: "--results before-vote|after-vote|after-close|never" },
              { option: "Revotes allowed? No / Yes", flag: "--revotes" },
              { option: "Poll Anonymity: Don't show names to anyone / Show names to everyone / Show names to instructors but not students", flag: "--poll-names hidden|shown|instructors" },
              { option: "Visible to class: Visible now / Make visible later", flag: "--visible-later" },
            ],
          }
        : {}),
      ...moves([
        { action: `Post My ${TYPES[type]?.label.split("/")[0]} to ${page.courseNumber}!`, command: `${BIN} instr-posting create --type ${type} --summary <text> --body <text> --folders <a,b> ${inClass}` },
        { action: "Schedule My Post (it replaces the first button once the schedule option is ticked)", command: `${BIN} instr-posting create --type ${type} --schedule "<YYYY-MM-DD HH:MM>" --summary <text> --body <text> --folders <a,b> ${inClass}` },
        { action: "Save Draft", command: `${BIN} post-write draft-save --summary <text> --body <text> ${inClass}` },
        { action: "see the posts waiting in the Scheduled bin", command: `${BIN} instr-posting scheduled ${inClass}` },
      ]),
      help: [`Run \`${BIN} instr-posting create --help\` for every flag; add --dry-run to see the exact request`],
    };
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// create: New Post with the instructor's options

function optionsOf(parsed: Parsed, type: string): PostingOptions {
  const until = flagString(parsed, "reading-list-until");
  const schedule = flagString(parsed, "schedule");
  const options: PostingOptions = {
    announcement: flagBool(parsed, "announcement"),
    emailNow: flagBool(parsed, "email-now"),
    readingList: flagBool(parsed, "reading-list"),
    readToPost: flagBool(parsed, "read-to-post"),
    ...(until !== undefined ? { until: timeOf(until, "reading-list-until") } : {}),
    ...(schedule !== undefined ? { schedule: timeOf(schedule, "schedule") } : {}),
  };
  if (options.announcement && type !== "note") usage("--announcement is for a note: the page offers \"Make this an announcement\" only when the Post Type is Note", ["Add --type note"]);
  if ((options.until !== undefined || options.readToPost) && !options.readingList) usage(`--${options.readToPost ? "read-to-post" : "reading-list-until"} is an option of the reading list: add --reading-list`);
  if (options.readingList && type === "poll") usage("a poll cannot be added to the reading list: the page offers the reading list for questions and notes only");
  return options;
}

/** The Posting Options in the page's words, for output. */
function optionWords(options: PostingOptions): State {
  return {
    ...(options.announcement ? { announcement: "yes (the note appears on the course page)" } : {}),
    ...(options.emailNow ? { email_now: "yes (notifications sent immediately)" } : {}),
    ...(options.readingList ? { reading_list: `yes, removed ${options.until !== undefined ? `at ${when(options.until)}` : "manually"}${options.readToPost ? "; students must read it before they post" : ""}` } : {}),
  };
}

/** A poll's part of the request (`dp` of the qa bundle): its settings in `config`, its choices in `questions`. */
function pollPart(parsed: Parsed): { config: Dict; questions: Dict[]; later: boolean } {
  const choices = flagList(parsed, "choice").map((text) => text.trim());
  if (!choices.length || choices.some((text) => !text)) usage("Please enter poll choices before submitting... (a poll needs --choice <text>, once for each choice)");
  const close = flagString(parsed, "close-after") ?? "2d";
  const closing = close === "never" ? undefined : CLOSE_AFTER[close];
  const results = RESULTS[flagString(parsed, "results") ?? "before-vote"] as { value: string };
  const names = POLL_NAMES[flagString(parsed, "poll-names") ?? "hidden"] as { value: string };
  const later = flagBool(parsed, "visible-later");
  return {
    config: {
      always_open: close === "never" ? 1 : 0,
      anonymous: names.value,
      close_after: closing?.hours ?? 48,
      publish_later: later ? 1 : 0,
      revote: flagBool(parsed, "revotes") ? 1 : 0,
      show_results: results.value,
      multiple_selections: flagBool(parsed, "multiple") ? 1 : 0,
    },
    // The page gives each choice an 11-character random id.
    questions: [{ answers: choices.map((text) => ({ id: (Math.random().toString(36) + Date.now().toString(36)).substring(2, 13), text, deleted: false })), explanation: (flagString(parsed, "explanation") ?? "").trim() }],
    later,
  };
}

/** The draft a scheduled post saved first, for the error of a post the site then refused. */
let savedDraft: { nid: string; id: string } | undefined;

const createWrite = defineWrite(api, {
  spec: {
    path: "instr-posting create",
    summary: "Post a new note, question or poll as an instructor (New Post): to the entire class, one of the account's groups or chosen people, with the Posting Options (announcement, email now, reading list, required reading, schedule for later)",
    flags: [CLASS_FLAG, TYPE_FLAG, SUMMARY_FLAG, BODY_FLAG, BODY_FILE_FLAG, TEXT_FLAG, FOLDERS_FLAG, EDITOR_FLAG, { ...TO_FLAG, desc: `${TO_FLAG.desc}; \`instr-posting form\` lists the members and groups` }, ...OPTION_FLAGS, ...POLL_FLAGS],
    notes: [
      "Two requests: the class page (its folders, the account's groups and id, whether the class has the reading list and polls), the post; --schedule saves the form as a draft first, one request more. --dry-run reads the class page too",
      "The post reaches the class at once, as the page's New Post does; --announcement and --email-now notify every member, --schedule sends it at its time (`instr-posting scheduled` lists it, `instr-posting unschedule` stops it)",
      "Polls are a paid feature: in a class without it the command refuses, as the page offers no poll. A student's New Post is `post-write create`; uploads are `post-write upload`",
    ],
    examples: [
      `${BIN} instr-posting create --class <id> --summary "deneme hoca not" --body "deneme" --folders other`,
      `${BIN} instr-posting create --type question --reading-list --read-to-post --summary "deneme hoca okuma" --body "deneme" --folders other`,
      `${BIN} instr-posting create --schedule "2026-12-24 09:30" --to group:deneme-grup-2 --summary "deneme hoca zamanli" --body "deneme" --folders other`,
      `${BIN} instr-posting create --announcement --email-now --summary "deneme duyuru" --body "deneme" --folders other --dry-run`,
    ],
  },
  noDiff: `a new post has no state before it: \`${BIN} post-read view <number>\` shows it, \`${BIN} instr-posting scheduled\` one for later`,
  plan: async (parsed) => {
    savedDraft = undefined;
    const nid = classOf(parsed).value;
    const type = flagString(parsed, "type") ?? "note";
    const summary = flagString(parsed, "summary")?.trim();
    if (!summary) usage("Please enter a brief summary of your post. (--summary)", [`Run \`${BIN} instr-posting create --help\``]);
    const subject = storedSummary(summary);
    const named = flagList(parsed, "folders");
    if (!named.length) usage("Please select at least one folder for your post. (--folders)", [`Run \`${BIN} feed folders ${classArg(nid)}\` for the folders of the class`]);
    const editor = editorOf(parsed) ?? "md";
    const options = optionsOf(parsed, type);
    const poll = type === "poll" ? pollPart(parsed) : undefined;
    if (!poll && flagList(parsed, "choice").length) usage("--choice is for a poll: add --type poll");
    let who = audienceOf(parsed);
    const dryRun = isDryRun(parsed);
    if (isAllGroups(who)) usage("--to group:all (\"All my groups\") posts once per group: `post-write create --to group:all` does it", [`Run \`${BIN} post-write create --help\``]);
    // The class page tells what the form offers here: the folders, the account's groups and its id, the reading list, polls.
    const page = await readClassPage(nid, true);
    needInstructor(page, "`instr-posting create`", STUDENTS_FORM);
    if (poll && !offers(page).polls) fail("FORBIDDEN", `class ${nid} has no polls: ${POLL_NOTICE}`, [`Run \`${BIN} instr-posting form --type poll ${classArg(nid)}\``]);
    if (options.readingList && !offers(page).readingList) fail("FORBIDDEN", `class ${nid} has the reading list turned off, so the form offers no "Add this post to students’ reading lists"`, [`Run \`${BIN} instr-qa-settings --help\` for the class's reading-list setting`]);
    if (who.kind === "group") who = { ...who, group: ownGroup(page, who.groupRef ?? "") };
    const me = page.me.id;
    const folders = await classFolders(nid, named, page);
    const content = stored(bodyText(parsed) ?? "", editor);

    const config: Dict = {};
    if (type === "note" && options.announcement) config.is_announcement = 1;
    if (who.kind === "group") config.feed_groups = str(who.group?.id);
    if (who.kind === "private") config.feed_groups = recipients(who, nid, me);
    if (options.readingList) {
      config.must_read = true;
      if (options.readToPost) config.must_read_to_post = true;
      if (options.until !== undefined) config.must_read_expire = options.until;
    }
    if (options.schedule !== undefined) {
      config.schedule_later = true;
      config.schedule_later_time = options.schedule;
    }
    if (options.emailNow) config.bypass_email = 1;

    const body: Dict = { nid, type, subject, content, editor, anonymous: "no", client_time: clientTime(), status: "active", config, folders };
    if (options.emailNow) body.prof_override = true;
    if (poll) {
      const audience = str(config.feed_groups);
      // The page's poll: its settings first, the options above after them, then the visibility switch.
      body.config = { ...poll.config, ...config, toggle_visibility_on: 1, unpublished: 0 };
      body.questions = poll.questions;
      if (poll.later) {
        const own = body.config as Dict;
        own.publish_later_to = audience;
        own.feed_groups = `instr_${nid},${me}`;
        own.publish_later = 1;
        own.unpublished = 1;
        body.visibility = own.feed_groups;
        body.publish_later_to = audience;
      }
    }

    // "Schedule My Post": the form is saved as a draft first; the post names it.
    if (options.schedule !== undefined) {
      if (dryRun) body.draftId = "<id of the draft saved first (network.save_draft), when sent>";
      else {
        const draft = draftForm({ nid, type, summary, content, editor, folders, who, me, options });
        const id = str(await siteApi.call("draft-save", { body: { nid, draft } }));
        if (!id) fail(site.changedCode, "Piazza saved the form for the scheduled post without answering its draft id", [`Run \`${BIN} feed drafts ${classArg(nid)}\``]);
        savedDraft = { nid, id };
        body.draftId = id;
      }
    }

    const to = toWords(who);
    const sets: State = {
      summary: htmlText(subject),
      folders: folderWords(folders),
      ...(options.announcement && type === "note" ? { announcement: "yes (the note appears on the course page)" } : {}),
      ...(options.emailNow ? { email_now: "yes (notifications sent immediately)" } : {}),
    };
    const kind = type === "poll" ? "poll" : type;
    const sentence = options.schedule !== undefined ? `schedule a new ${kind} "${summary}" for ${when(options.schedule)}` : `post a new ${kind} "${summary}"`;
    const optionList = [options.announcement ? "as an announcement" : "", options.emailNow ? "emailing the class now" : "", options.readingList ? "on the reading list" : ""].filter(Boolean);
    return {
      target: `class ${nid}`,
      effect: `${sentence} ${toPhrase(who)}${optionList.length ? `, ${optionList.join(", ")}` : ""}${options.schedule !== undefined && dryRun ? " (the form is saved as a draft first, then this request schedules it)" : ""}`,
      operation: "instr-posting-create",
      input: { body: { ...body } },
      sets,
      whole: true,
      after: (answer) => {
        const out = dict(answer);
        if (out.scheduled === true) {
          return { scheduled: when(options.schedule), draft: str(body.draftId), type: kind, summary, post_to: to, folders: folderWords(folders), ...optionWords(options) };
        }
        if (!str(out.id)) return undefined;
        const top = dict(dicts(out.history)[0]);
        const cfg = dict(out.config);
        // The site files a group's post under the group's own folder as well.
        sets.folders = foldersAsked(folders, out.folders, who.group?.name);
        sets.details = detailsOf(content);
        sets.post_to = audienceAsked(who, config.feed_groups, out, nid, page.groups);
        if (options.readingList && !cfg.must_read) sets.reading_list = "yes";
        return {
          post: `@${num(out.nr)}`,
          type: str(out.type),
          post_to: audienceWords(out, nid, page.groups),
          summary: htmlText(top.subject),
          details: readBack(top.content, content),
          folders: folderWords(out.folders) || "(none)",
          ...(cfg.is_announcement ? { announcement: "yes (the note appears on the course page)" } : sets.announcement ? { announcement: "no" } : {}),
          ...(cfg.bypass_email ? { email_now: "yes (notifications sent immediately)" } : sets.email_now ? { email_now: "no" } : {}),
          ...(cfg.must_read ? { reading_list: `yes, removed ${num(cfg.must_read_expire) > 0 ? `at ${when(num(cfg.must_read_expire))}` : "manually"}${cfg.must_read_to_post ? "; students must read it before they post" : ""}` } : options.readingList ? { reading_list: "no" } : {}),
          ...(poll ? { choices: plural(dicts(dict(dicts(out.questions)[0] ?? poll.questions[0]).answers).length, "choice") } : {}),
          id: str(out.id),
          url: postUrl(nid, out.nr),
        };
      },
      done: options.schedule !== undefined ? `scheduled a new ${kind} in class ${nid} for ${when(options.schedule)}` : `posted a new ${kind} in class ${nid}`,
      check: options.schedule !== undefined ? `${BIN} instr-posting scheduled ${classArg(nid)}` : `${BIN} post-read view <number> ${classArg(nid)}`,
      help:
        options.schedule !== undefined
          ? [`Run \`${BIN} instr-posting scheduled ${classArg(nid)}\` to see it in the Scheduled bin`, `Run \`${BIN} instr-posting unschedule <draft> ${classArg(nid)}\` to stop it before its time (it stays a draft), \`${BIN} post-write draft-delete <draft> ${classArg(nid)}\` to delete it`]
          : [`Run \`${BIN} post-read view <number> ${classArg(nid)}\` to see it`, `Run \`${BIN} instr-posting audience <number> --to <who> ${classArg(nid)}\` to change who sees it, \`${BIN} post-write delete <number> ${classArg(nid)}\` to delete it`],
    };
  },
});

/** The written help names the new post or draft (`<number>`, `<draft>`); a refused scheduled post names the draft it left. */
const create: Command = {
  spec: createWrite.spec,
  run: async (parsed) => {
    try {
      const out = await createWrite.run(parsed);
      const rows = Array.isArray(out.changed) ? (out.changed as Dict[]) : [];
      const after = (what: string) => str(rows.find((row) => row.what === what)?.after);
      const nr = after("post").replace(/^@/, "");
      const draft = after("draft");
      if (Array.isArray(out.help)) out.help = (out.help as string[]).map((line) => line.replace(/<number>/g, nr || "<number>").replace(/<draft>/g, draft || "<draft>"));
      return out;
    } catch (error) {
      const left = savedDraft;
      savedDraft = undefined;
      if (!left || !isAxiError(error)) throw error;
      const kit = error instanceof KitError ? error : undefined;
      const help = [
        `The form was saved as draft ${left.id} before the post was sent: run \`${BIN} instr-posting scheduled --class ${left.nid}\` to see whether it is scheduled, \`${BIN} post-write draft-delete ${left.id} --class ${left.nid}\` to delete it`,
        ...error.suggestions,
      ];
      throw new KitError(error.message, error.code, help, { ...(kit?.retry ? { retry: kit.retry } : {}), ...(kit?.fields ? { fields: kit.fields } : {}), ...(kit?.meta ? { meta: kit.meta } : {}) });
    }
  },
};

// ---------------------------------------------------------------------------------------------
// The Scheduled bin: scheduled posts are drafts with `scheduled` (their send time, ms)

const scheduled: Command = {
  spec: {
    path: "instr-posting scheduled",
    screen: "list",
    kind: "read",
    summary: "The Scheduled bin at the top of the feed: the account's posts waiting for their send time in this class, with when each is sent",
    flags: [CLASS_FLAG],
    notes: ["One request (the first page of the feed carries the drafts); the class page too (kept 10 minutes) when a scheduled post goes to a group, for its name. Nothing changes. Other saved drafts are `feed drafts`"],
    examples: [`${BIN} instr-posting scheduled --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const all = await savedDrafts(nid);
    const waiting = all.filter((one) => isScheduled(one.draft));
    // A group is named on the class page; without it the group's id stands.
    const page = waiting.some(({ draft }) => toGroup(draft)) ? await readClassPage(nid).catch((error: unknown) => (isAxiError(error) ? undefined : Promise.reject(error))) : undefined;
    const rows = waiting.map(({ id, draft }) => {
      return {
        id,
        type: draftType(draft),
        summary: preview(draftSummary(draft), 120),
        sends: when(num(draft.scheduled)),
        to: toWords(draftAudience(draft, nid, page?.groups)),
        folders: folderWords(draft.folders) || "-",
        details: preview(htmlText(draft.content), 120) || "(empty)",
        saved: when(draft.created_at),
      };
    });
    const others = all.length - waiting.length;
    return listView({
      name: "scheduled",
      noun: "scheduled post",
      view: view(`scheduled posts in class ${nid}`, "newest saved first"),
      page: classUrl(nid),
      tabs: tabLine([{ name: "Scheduled", command: "" }, { name: `Drafts${others ? ` (${others})` : ""}`, command: `${BIN} feed drafts ${classArg(nid)}` }, { name: "Q&A", command: `${BIN} feed ${classArg(nid)}` }], "Scheduled"),
      open: `nothing: the row is the post as it waits; \`${BIN} instr-posting unschedule <id> ${classArg(nid)}\` stops it before its time (it stays a draft), \`${BIN} post-write draft-delete <id> ${classArg(nid)}\` deletes it`,
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: `in class ${nid} (the page shows no Scheduled bin)`,
      help: rows.length
        ? []
        : [`Run \`${BIN} instr-posting create --schedule "<YYYY-MM-DD HH:MM>" --summary <text> --folders <a,b> ${classArg(nid)}\` to schedule a post`],
    });
  },
};

const unschedule = defineWrite(api, {
  spec: {
    path: "instr-posting unschedule",
    summary: "Unschedule a scheduled post (Scheduled bin, the post's Unschedule): it is not sent and stays a saved draft",
    positionals: [{ name: "draft", desc: "The scheduled post's id, as `instr-posting scheduled` lists it", required: true }],
    flags: [CLASS_FLAG],
    notes: [
      "Three requests: the drafts are read (the site answers an unschedule of an unknown id like a success), the post is unscheduled, the drafts are read again",
      "It stays in the Drafts bucket (`feed drafts`); `post-write draft-delete <id>` deletes it, as the bin's \"Delete this scheduled post?\" does",
    ],
    examples: [`${BIN} instr-posting unschedule <draft id> --class <id>`, `${BIN} instr-posting unschedule <draft id> --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const id = String(parsed.positionals[0]).trim();
    if (!/^[a-z0-9]{6,30}$/.test(id)) usage(`'${id}' is not a draft id`, [`Run \`${BIN} instr-posting scheduled ${classArg(nid)}\` for the ids`]);
    const input = { body: { nid, id } };
    if (isDryRun(parsed)) return { target: `scheduled post ${id} in class ${nid}`, effect: `unschedule ${id}`, operation: "instr-posting-unschedule", input, done: "" };
    const drafts = await savedDrafts(nid);
    const hit = drafts.find((one) => one.id === id);
    const waiting = drafts.filter((one) => isScheduled(one.draft));
    if (!hit) fail("NOT_FOUND", `class ${nid} has no scheduled post or draft ${id}${waiting.length ? `; scheduled: ${waiting.map((one) => `${one.id} (${draftSummary(one.draft)})`).join(", ")}` : ": nothing is scheduled"}`, [`Run \`${BIN} instr-posting scheduled ${classArg(nid)}\``]);
    const stateOf = (draft: Dict | undefined): State => ({ scheduled: !draft ? "gone (deleted)" : isScheduled(draft) ? `yes, sent ${when(num(draft.scheduled))}` : "no (a saved draft)" });
    return {
      target: `scheduled post ${id} "${draftSummary(hit.draft)}" in class ${nid}`,
      effect: `unschedule ${id}: it is not sent and stays a draft`,
      operation: "instr-posting-unschedule",
      input,
      read: firstThen(stateOf(hit.draft), async () => stateOf((await savedDrafts(nid)).find((one) => one.id === id)?.draft)),
      noop: (now) => (str(now.scheduled).startsWith("yes") ? undefined : `${id} is not scheduled: it is a saved draft`),
      done: `unscheduled ${id} in class ${nid}`,
      check: `${BIN} instr-posting scheduled ${classArg(nid)}`,
      help: [`Run \`${BIN} feed drafts ${classArg(nid)}\` to see it among the drafts`, `Run \`${BIN} post-write draft-delete ${id} ${classArg(nid)}\` to delete it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// audience: Edit, Post To, Submit

/** The audience after "visible to". */
const wordsFor = (who: Audience): string => (who.kind === "class" ? "the entire class" : toWords(who));

/** The ids who see a post, sorted, for comparing an audience with another: "" for the entire class. */


const audienceWrite = defineWrite(api, {
  spec: {
    path: "instr-posting audience",
    needs: ["to"],
    summary: "Change who sees a post (Edit, Post To, Submit): the entire class, one of the account's groups, or chosen people (instructors, members); the text stays as it is",
    positionals: [{ name: "post", desc: "The post: its number (@59, 59), its id, or its address", required: true }],
    flags: [CLASS_FLAG, { ...TO_FLAG, desc: TO_FLAG.desc.replace("Entire Class, the default", "Entire Class") }],
    notes: [
      "Three requests: the post and the class page (kept 10 minutes; read anew for a group) at the same time, then the edit. Saving an edit marks the post read and adds a version to its history, as on the page",
      "A post on the reading list stays on it with the same removal (the page sends the reading-list state with every instructor's edit). A poll's audience is not changed here",
    ],
    examples: [`${BIN} instr-posting audience 29 --to instructors --class <id>`, `${BIN} instr-posting audience 29 --to class`, `${BIN} instr-posting audience 29 --to group:deneme-grup-2 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = postRef(String(parsed.positionals[0]));
    if (!flagList(parsed, "to").length) usage("say who sees the post: --to class|group:<name>|instructors|me|<user ids>", [`Run \`${BIN} instr-posting audience --help\``]);
    let who = audienceOf(parsed);
    if (isAllGroups(who)) usage("a post goes to one group: --to group:<name>");
    const label = labelOf(ref);
    if (isDryRun(parsed)) {
      const wanted = who.kind === "class" ? "all" : who.kind === "group" ? "<id of the group, read when sent>" : recipients(who, nid, "<id of the signed-in account, read when sent>");
      return {
        target: `${label} in class ${nid}`,
        effect: `make ${label} visible to ${wordsFor(who)}`,
        operation: "instr-posting-update",
        input: { body: { cid: idWhenSent(ref), type: WHEN_SENT, subject: WHEN_SENT, content: WHEN_SENT, anonymous: "no", editor: WHEN_SENT, revision: "<the post's number of versions, read when sent>", must_read: "<true when the post is on the reading list (with must_read_reset or must_read_expire), else false>", config: {}, folders: WHEN_SENT, visibility: wanted } },
        done: "",
      };
    }
    const [post, page] = await Promise.all([getPost(nid, ref), readClassPage(nid, who.kind === "group")]);
    needInstructor(page, "Changing who sees a post (Post To on edit)", STUDENTS_FORM);
    if (str(post.type) === "poll") usage("changing a poll's audience is not done here: the page's edit of a poll also sends its choices and settings again", [`Open ${postUrl(nid, post.nr)} and change it on the page`]);
    if (who.kind === "group") who = { ...who, group: ownGroup(page, who.groupRef ?? "") };
    const visibility = who.kind === "class" ? "all" : who.kind === "group" ? str(who.group?.id) : recipients(who, nid, page.me.id);
    const top = current(post);
    const cfg = dict(post.config);
    const body: Dict = {
      cid: str(post.id),
      type: str(post.type),
      subject: str(top.subject),
      content: str(top.content),
      // An instructor's edit is never anonymous (the page sends "no").
      anonymous: "no",
      editor: str(cfg.editor) || "rte",
      revision: versions(post),
      // A post on the reading list stays on it: the page sends its state with the edit.
      ...keptReadingList(post),
      config: {},
      folders: strings(post.folders),
      visibility,
    };
    const nr = num(post.nr);
    const name = `@${nr} "${htmlText(top.subject)}" in class ${nid}`;
    const stateOf = (item: Dict): State => ({ post_to: audienceWords(item, nid, page.groups), ...(dict(item.config).must_read === true ? { reading_list: "yes" } : {}) });
    const sets: State = {};
    const wantedIds = visibility === "all" ? "" : recipientIds(visibility);
    return {
      target: name,
      effect: `make @${nr} visible to ${wordsFor(who)}`,
      operation: "instr-posting-update",
      input: { body },
      read: firstThen(stateOf(post), async () => stateOf(await getPost(nid, str(post.id)))),
      noop: () => (recipientIds(cfg.feed_groups) === wantedIds ? `@${nr} is already visible to ${wordsFor(who)}` : undefined),
      after: (answer) => {
        const out = dict(answer);
        if (out.bad !== undefined) fail(site.errorCode, `@${nr} changed while it was being edited: the site kept it as it is`, [`Run the same command again: it reads the post anew`], { retry: "yes: run the command again, it reads the post anew" });
        if (!str(out.id)) return undefined;
        sets.post_to = audienceAsked(who, wantedIds, out, nid, page.groups);
        return stateOf(out);
      },
      sets,
      done: `changed who sees @${nr} in class ${nid}`,
      check: `${BIN} post-read view ${nr} ${classArg(nid)}`,
      help: [
        `Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to see it`,
        who.kind === "class" ? `Run \`${BIN} instr-posting audience ${nr} --to instructors ${classArg(nid)}\` to make it private to the instructors` : `Run \`${BIN} instr-posting audience ${nr} --to class ${classArg(nid)}\` to show it to the entire class again`,
      ],
    };
  },
});

const group: Group = {
  name: "instr-posting",
  summary: "The instructor's New Post: the form, Posting Options (announcement, email now, reading list, required reading, schedule), Post To a group or chosen people, polls, the Scheduled bin and unscheduling, and who sees a post",
  kind: "write",
  subcommands: { form, create, scheduled, unschedule, audience: audienceWrite },
};

export default group;
