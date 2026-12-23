import {
  defineWrite,
  dict,
  dicts,
  empty,
  fail,
  flagList,
  flagString,
  listView,
  num,
  str,
  strings,
  usage,
  view,
  type Command,
  type Dict,
  type FlagSpec,
  type Group,
  type Output,
  type State,
} from "axi-site-kit";
import { dates, startOf } from "../../feed-item.ts";
import { classTabs, classUrl, opensPost } from "../../around.ts";
import { storedSummary } from "../../compose.ts";
import { classFolders, foldersAsked, folderWords } from "../../folders.ts";
import { readClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, postRef, postUrl, when } from "../../piazza.ts";
import { classArg, firstThen, idWhenSent, isDryRun, labelOf } from "../../post.ts";
import { bodyText, clientTime, detailsOf, editorFlag, editorOf, preview, readBack, stored, TEXT_FLAG } from "../../text.ts";
import { api } from "./api.ts";
import { findQuestion, liveFeed, sessionNumber, sessionOf, sessionsOf, sessionWords, subjectOf, upvotesText, type LiveFeed, type Session, type Sessions, needHost } from "./shared.ts";

/**
 * A Live Q&A session as its instructor runs it: the LIVE Q&A page (`session`), start and stop, a
 * question posted into the running session (`ask`), and the two buttons of a live question, "Close
 * upvotes" and "Move to class feed".
 *
 * The rules are the page's own (the qa bundle, read 2026-12-22; docs/api-notes.md):
 * - An instructor's page reads "Host Live Q&A" with five durations (1 hour chosen) and Start while no
 *   session runs, "Live Q&A in progress" and Stop while one does: one session at a time.
 * - New Post offers Post To "Live Q&A session" only while a session runs, to students too, for every
 *   post type; the post then carries `config.live`, the running session's id. An edit cannot move a post
 *   into a session.
 * - "Close upvotes" shows on a question of the running session whose upvotes are open; "Move to class
 *   feed" on every live question, also of an ended session (there on the feed item's menu too). The page
 *   has no way back from either.
 *
 * Nothing here opens a post: the live feed holds all the commands need, so no unread mark is touched.
 */

const POST_ARG = { name: "post", desc: "The live question: its number (@28, 28), its id, or its address", required: true };

/** The page's durations (`live_duration_<hours>`). */
const HOURS: Record<string, string> = { "1": "1 hour", "2": "2 hours", "3": "3 hours", "24": "1 day", "168": "7 days" };
const HOURS_FLAG: FlagSpec = { name: "hours", type: "string", value: "<1|2|3|24|168>", choices: Object.keys(HOURS), desc: "Select duration: 1 hour (the default, as on the page), 2 hours, 3 hours, 24 (1 day) or 168 (7 days); the session stops by itself then" };

const TYPE_FLAG: FlagSpec = { name: "type", type: "string", value: "<question|note>", choices: ["question", "note"], desc: "Post Type (default: question)" };
const SUMMARY_FLAG: FlagSpec = { name: "summary", type: "string", value: "<text>", desc: "The summary (required, at most 100 characters)" };
const BODY_FLAG: FlagSpec = { name: "body", type: "string", value: "<text>", desc: "The details: Markdown with --editor md (the default), HTML with --editor rte, the text as it is with --editor plain" };
const BODY_FILE_FLAG: FlagSpec = { name: "body-file", type: "string", value: "<path>", desc: "Read the details from this file instead of --body" };
const FOLDERS_FLAG: FlagSpec = { name: "folders", type: "list", value: "<a,b>", desc: "The folders to file it under (at least one, as the page requires), comma-separated, as `feed folders` lists them" };
const EDITOR_FLAG: FlagSpec = editorFlag("Default: md");
const ANON_FLAG: FlagSpec = { name: "anonymous", type: "string", value: "<no|stud|full>", choices: ["no", "stud", "full"], desc: "Show my name as: no (own name, the default), stud (anonymous to classmates), full (anonymous to everyone); the page offers it to students only" };

// ---------------------------------------------------------------------------------------------
// session: the LIVE Q&A page

/** What the page offers on this question: the buttons above it. */
const buttonsOf = (item: Dict, running?: Session): string[] => [...(running && sessionOf(item) === running.id && !item.live_closed ? ["Close upvotes"] : []), "Move to class feed"];

function questionRow(item: Dict, sessions: Sessions): Output {
  const marks: string[] = [];
  if (item.is_new === true) marks.push("unread");
  else if (num(item.main_version) > num(item.version)) marks.push("updated");
  if (str(item.status) === "private") marks.push("private");
  const id = sessionOf(item);
  return {
    id: `@${num(item.nr)}`,
    type: str(item.type),
    subject: preview(htmlText(str(item.subject)), 120),
    session: id === sessions.running?.id ? `${id} (running)` : `${id} (ended)`,
    upvotes: upvotesText(num(item.upvotes)),
    upvoting: item.live_closed ? "Upvotes closed" : "open",
    marks: marks.join(", ") || "-",
    by: strings(item.tags).some((tag) => tag.startsWith("instructor-")) ? "Instr" : "-",
    ...dates(item),
    snippet: startOf(item),
    buttons: buttonsOf(item, sessions.running).join(", "),
  };
}

const session: Command = {
  spec: {
    path: "instr-live session",
    screen: "list",
    kind: "read",
    summary: "The LIVE Q&A page of a class the account teaches: whether a session runs and until when, the durations it can be started for, the questions of every session with their upvotes and the instructor's buttons, and the earlier sessions",
    flags: [CLASS_FLAG],
    notes: [
      "Two requests at the same time: the class page (kept 10 minutes: the role) and the Live Q&A feed; one while the page is kept. It opens no post, so nothing is marked read",
      "The questions are in the page's order: the running session's first, then the ended sessions' from the newest; in a session open upvotes first, then by upvotes. The class feed leaves out the questions of ended sessions",
    ],
    examples: [`${BIN} instr-live session`, `${BIN} instr-live session --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const reading = liveFeed(nid);
    // A refusal of the feed is reported where it is awaited, after the page's own.
    reading.catch(() => undefined);
    const page = await readClassPage(nid);
    needHost(page, "The page that hosts Live Q&A sessions");
    const feed = await reading;
    const { all, running } = feed.sessions;
    const inClass = classArg(nid);
    const total = feed.items.length;
    const ended = all.filter((one) => one.id !== running?.id).sort((a, b) => sessionNumber(b.id) - sessionNumber(a.id));
    const canClose = feed.items.some((item) => buttonsOf(item, running).includes("Close upvotes"));
    return listView({
      name: "questions",
      noun: "question",
      view: view(`LIVE Q&A of class ${nid}, as its ${page.roleWord}`, "the running session's questions first, then the ended sessions' from the newest; in a session open upvotes first, then by upvotes"),
      page: `${classUrl(nid)}/live`,
      tabs: classTabs(parsed, "", true),
      open: opensPost(parsed),
      rows: feed.items.map((item) => questionRow(item, feed.sessions)),
      total: feed.more ? undefined : total,
      offset: 0,
      emptyScope: `in the Live Q&A sessions of class ${nid}`,
      extra: {
        heading: running ? "Live Q&A in progress" : "Host Live Q&A",
        session: running ? `running: ${sessionWords(running)}` : "none running",
        buttons: running
          ? [{ button: "Stop Live Q&A", command: `${BIN} instr-live stop ${inClass}` }]
          : Object.entries(HOURS).map(([hours, label]) => ({ button: `Start Live Q&A, ${label}`, command: `${BIN} instr-live start --hours ${hours} ${inClass}` })),
        ended_sessions: ended.length
          ? ended.map((one) => ({ session: one.id, started: when(one.start), was_set_to_stop: when(one.end), questions: feed.items.filter((item) => sessionOf(item) === one.id).length }))
          : empty("session", "ended in this class"),
      },
      help: [
        ...(running ? [`Run \`${BIN} instr-live ask --summary <text> --body <text> --folders <a,b> ${inClass}\` to post into the running session`] : []),
        ...(canClose ? [`Run \`${BIN} instr-live close-upvotes <id> ${inClass}\` for Close upvotes`] : []),
        ...(total ? [`Run \`${BIN} instr-live to-feed <id> ${inClass}\` for Move to class feed`] : []),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------
// start, stop

const stateWords = ({ running }: Sessions): State => ({
  live_qa: running ? "in progress" : "not running",
  session: running?.id ?? "-",
  started: when(running?.start) || "-",
  set_to_stop: running?.end ? when(running.end) : "-",
});

const start = defineWrite(api, {
  spec: {
    path: "instr-live start",
    summary: "Start a Live Q&A session in a class the account teaches (LIVE Q&A, Start Live Q&A): students can ask into it and upvote until it is stopped or its duration ends",
    flags: [CLASS_FLAG, HOURS_FLAG],
    notes: [
      "Two requests: the class page (the role, and whether a session runs), then the start; the site answers with the class's sessions",
      "It is class-wide: while a session runs, everyone's New Post is preset to \"Live Q&A session\". A class runs one session at a time: with one running this is a no-op, as the page then offers only Stop. A session cannot be deleted: it stays in the class's list",
    ],
    examples: [`${BIN} instr-live start --class <id>`, `${BIN} instr-live start --hours 3 --class <id>`, `${BIN} instr-live start --hours 24 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const hours = flagString(parsed, "hours") ?? "1";
    const plan = {
      target: `Live Q&A of class ${nid}`,
      effect: `start a Live Q&A session of ${HOURS[hours]} in class ${nid}`,
      operation: "instr-live-state",
      input: { body: { nid, new_state: true, hours: Number(hours) } },
      done: `started a Live Q&A session of ${HOURS[hours]} in class ${nid}`,
    };
    if (isDryRun(parsed)) return plan;
    const page = await readClassPage(nid);
    needHost(page, "Starting a Live Q&A session");
    const { running } = sessionsOf(page.prefetch.live);
    return {
      ...plan,
      read: firstThen(stateWords(sessionsOf(page.prefetch.live)), async () => stateWords((await liveFeed(nid)).sessions)),
      noop: () => (running ? `a Live Q&A session already runs in class ${nid} (${sessionWords(running)}), and the page offers only Stop` : undefined),
      after: (answer) => stateWords(sessionsOf(answer)),
      check: `${BIN} instr-live session ${classArg(nid)}`,
      help: [
        `Run \`${BIN} instr-live ask --summary <text> --body <text> --folders <a,b> ${classArg(nid)}\` to post into the session`,
        `Run \`${BIN} instr-live session ${classArg(nid)}\` for its questions by upvotes`,
        `Run \`${BIN} instr-live stop ${classArg(nid)}\` to stop it before its time`,
      ],
    };
  },
});

const stop = defineWrite(api, {
  spec: {
    path: "instr-live stop",
    summary: "Stop the running Live Q&A session of a class the account teaches (LIVE Q&A, Stop Live Q&A)",
    flags: [CLASS_FLAG],
    notes: [
      "Two requests: the class page (the role, and whether a session runs), then the stop; the site answers with the class's sessions. A no-op when none runs",
      "The session's questions leave the class feed and stay in the Live Q&A feed (`instr-live session`); `instr-live to-feed` moves one to the class feed. A stopped session cannot be started again: a start makes a new one",
    ],
    examples: [`${BIN} instr-live stop --class <id>`, `${BIN} instr-live stop --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const plan = { target: `Live Q&A of class ${nid}`, effect: `stop the running Live Q&A session of class ${nid}`, operation: "instr-live-state", input: { body: { nid, new_state: false } }, done: `stopped the Live Q&A session of class ${nid}` };
    if (isDryRun(parsed)) return plan;
    const page = await readClassPage(nid);
    needHost(page, "Stopping a Live Q&A session");
    return {
      ...plan,
      done: `stopped the Live Q&A session ${sessionsOf(page.prefetch.live).running?.id ?? ""} of class ${nid}`,
      read: firstThen(stateWords(sessionsOf(page.prefetch.live)), async () => stateWords((await liveFeed(nid)).sessions)),
      noop: () => (sessionsOf(page.prefetch.live).running ? undefined : `no Live Q&A session runs in class ${nid}`),
      after: (answer) => stateWords(sessionsOf(answer)),
      check: `${BIN} instr-live session ${classArg(nid)}`,
      help: [`Run \`${BIN} instr-live session ${classArg(nid)}\` for the questions of the session, \`${BIN} instr-live to-feed <number> ${classArg(nid)}\` to move one to the class feed`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// ask: New Post, Post To "Live Q&A session"

const askWrite = defineWrite(api, {
  spec: {
    path: "instr-live ask",
    summary: "Post a question (or note) into the running Live Q&A session: New Post with Post To \"Live Q&A session\"; a student of the class can use it too",
    flags: [CLASS_FLAG, SUMMARY_FLAG, BODY_FLAG, BODY_FILE_FLAG, TEXT_FLAG, FOLDERS_FLAG, TYPE_FLAG, EDITOR_FLAG, ANON_FLAG],
    notes: [
      "Two requests: the class page (the running session and the class's folders), then the post; the site answers with it",
      "Refused while no session runs: the page then offers Entire Class, a group or chosen people only (`instr-posting create`). A post cannot be moved into a session later",
      "While its session runs the question is also in the class feed, under \"live q&a\"; when the session ends it stays in the Live Q&A feed only, until `instr-live to-feed`",
    ],
    examples: [`${BIN} instr-live ask --summary "deneme hoca canli soru" --body "deneme" --folders other --class <id>`, `${BIN} instr-live ask --summary "deneme hoca canli soru" --body-file question.md --folders other --dry-run`],
  },
  noDiff: `a new post has no state before it: \`${BIN} instr-live session\` shows it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const type = flagString(parsed, "type") ?? "question";
    const summary = flagString(parsed, "summary")?.trim();
    if (!summary) usage("Please enter a brief summary of your post. (--summary)", [`Run \`${BIN} instr-live ask --help\``]);
    const subject = storedSummary(summary);
    let folders = flagList(parsed, "folders");
    const noFolder = (): never => usage("Please select at least one folder for your post. (--folders)", [`Run \`${BIN} feed folders ${classArg(nid)}\` for the folders of the class`]);
    const editor = editorOf(parsed) ?? "md";
    const anonymous = flagString(parsed, "anonymous") ?? "no";
    const content = stored(bodyText(parsed) ?? "", editor);
    let live = "<id of the running session, read when sent>";
    let withFolders = true;
    if (isDryRun(parsed)) {
      if (!folders.length) noFolder();
      folders = await classFolders(nid, folders);
    } else {
      const page = await readClassPage(nid);
      const running = sessionsOf(page.prefetch.live).running;
      if (!running) {
        fail("FORBIDDEN", `no Live Q&A session runs in class ${nid}: New Post offers "Live Q&A session" only while one does`, [
          page.instructor ? `Run \`${BIN} instr-live start --hours <1|2|3|24|168> ${classArg(nid)}\` to start one` : "An instructor of the class starts a session",
          `Run \`${BIN} ${page.instructor ? "instr-posting" : "post-write"} create --type ${type} ... ${classArg(nid)}\` to post to the entire class`,
        ], { retry: "yes: once a session runs" });
      }
      if (page.instructor && anonymous !== "no") usage("--anonymous is a student's: the instructor's New Post has no \"Show my name as\"");
      withFolders = !page.disableFolders;
      if (withFolders) {
        if (!folders.length) noFolder();
        folders = await classFolders(nid, folders, page);
      }
      live = running.id;
    }
    const body: Dict = { nid, type, subject, content, editor, anonymous, client_time: clientTime(), status: "active", config: { live }, ...(withFolders ? { folders } : {}) };
    const sets: State = { type, summary: htmlText(subject), details: detailsOf(content), ...(withFolders ? { folders: folderWords(folders) } : {}) };
    return {
      target: `the running Live Q&A session${isDryRun(parsed) ? "" : ` ${live}`} of class ${nid}`,
      effect: `post a new ${type} "${summary}" to the running Live Q&A session`,
      operation: "instr-live-create",
      input: { body },
      sets,
      whole: true,
      after: (answer): State => {
        const out = dict(answer);
        const top = dict(dicts(out.history)[0]);
        const into = str(dict(out.config).live);
        if (withFolders) sets.folders = foldersAsked(folders, out.folders);
        return {
          post: `@${num(out.nr)}`,
          type: str(out.type),
          post_to: into ? `Live Q&A session ${into}` : "not in a Live Q&A session (the site's answer names none)",
          summary: htmlText(str(top.subject)),
          details: readBack(top.content, content),
          folders: folderWords(out.folders) || "(none)",
          upvotes: upvotesText(num(out.upvotes)),
          id: str(out.id),
          url: postUrl(nid, out.nr),
        };
      },
      done: `posted a new ${type} into the Live Q&A session ${live} of class ${nid}`,
      check: `${BIN} instr-live session ${classArg(nid)}`,
      help: [
        `Run \`${BIN} instr-live session ${classArg(nid)}\` for the session's questions by upvotes`,
        `Run \`${BIN} instr-live close-upvotes <number> ${classArg(nid)}\` to close its upvotes, \`${BIN} instr-live to-feed <number> ${classArg(nid)}\` to move it to the class feed (an instructor's)`,
      ],
    };
  },
});

/** The written help names the new post instead of `<number>`. */
const ask: Command = {
  spec: askWrite.spec,
  run: async (parsed) => {
    const out = await askWrite.run(parsed);
    const rows = Array.isArray(out.changed) ? (out.changed as Dict[]) : [];
    const nr = str(rows.find((row) => row.what === "post")?.after).replace(/^@/, "");
    if (nr && Array.isArray(out.help)) out.help = (out.help as string[]).map((line) => line.replace(/<number>/g, nr));
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// close-upvotes, to-feed: the buttons of a live question

/** Where a live question is listed, in words; undefined: it left the Live Q&A feed. */
function questionState(item: Dict | undefined, feed: LiveFeed): State {
  if (!item) return { listed_in: "the class feed" };
  const id = sessionOf(item);
  const running = id === feed.sessions.running?.id;
  return {
    listed_in: running ? `the Live Q&A session ${id} (running)` : `the Live Q&A feed, session ${id} (ended)`,
    upvotes: upvotesText(num(item.upvotes)),
    upvoting: item.live_closed ? "closed: Upvotes closed" : "open",
  };
}

/** The live question the command is about, for an instructor only: the class page and the live feed at the same time. */
async function liveQuestion(nid: string, ref: string, what: string): Promise<{ feed: LiveFeed; item: Dict }> {
  const reading = liveFeed(nid);
  // A refusal of the feed is reported where it is awaited, after the page's own.
  reading.catch(() => undefined);
  needHost(await readClassPage(nid), what);
  const feed = await reading;
  const item = findQuestion(feed, ref);
  if (!item) {
    fail("NOT_FOUND", `${labelOf(ref)} is not in the Live Q&A feed of class ${nid}: it was never a live question, or it is in the class feed already`, [
      `Run \`${BIN} instr-live session ${classArg(nid)}\` for the live questions`,
      `Run \`${BIN} feed list ${classArg(nid)}\` for the class feed`,
    ]);
  }
  return { feed, item };
}

const closeUpvotes = defineWrite(api, {
  spec: {
    path: "instr-live close-upvotes",
    summary: "Close the upvotes of a question of the running Live Q&A session (the open question's Close upvotes); they cannot be opened again",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG],
    notes: [
      "Four requests: the class page (the role) and the Live Q&A feed at the same time, the change, the feed again. The post is not opened, so its unread mark stays",
      "The page offers it only while the question's own session runs; afterwards the question reads \"Upvotes closed\" and comes after the open ones. Closed already: a no-op",
    ],
    examples: [`${BIN} instr-live close-upvotes 28 --class <id>`, `${BIN} instr-live close-upvotes @28 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = postRef(String(parsed.positionals[0]));
    if (isDryRun(parsed)) return { target: `${labelOf(ref)} in class ${nid}`, effect: `close the upvotes of ${labelOf(ref)} (they cannot be opened again)`, operation: "instr-live-upvote-close", input: { body: { cid: idWhenSent(ref) } }, done: "" };
    const { feed, item } = await liveQuestion(nid, ref, "Closing upvotes");
    const nr = num(item.nr);
    const { running } = feed.sessions;
    if (!item.live_closed && sessionOf(item) !== running?.id) {
      fail("FORBIDDEN", `@${nr} belongs to the Live Q&A session ${sessionOf(item)}, which ended (${running ? `${running.id} is running` : "no session is running"}): the page offers Close upvotes only during the question's own session, and nobody can upvote it now`, [`Run \`${BIN} instr-live to-feed ${nr} ${classArg(nid)}\` to move it to the class feed`], { retry: "no: its session is over" });
    }
    return {
      target: `@${nr} "${subjectOf(item)}" in class ${nid}`,
      effect: `close the upvotes of @${nr} (they cannot be opened again)`,
      operation: "instr-live-upvote-close",
      input: { body: { cid: str(item.id) } },
      read: firstThen(questionState(item, feed), async () => {
        const now = await liveFeed(nid);
        return questionState(findQuestion(now, str(item.id)), now);
      }),
      noop: () => (item.live_closed ? `the upvotes of @${nr} are closed already (Upvotes closed)` : undefined),
      done: `closed the upvotes of @${nr}`,
      check: `${BIN} instr-live session ${classArg(nid)}`,
      help: [`Run \`${BIN} instr-live to-feed ${nr} ${classArg(nid)}\` to move it to the class feed`, `The question: ${postUrl(nid, nr)}`],
    };
  },
});

const toFeed = defineWrite(api, {
  spec: {
    path: "instr-live to-feed",
    summary: "Move a live question to the class feed (the open question's or its feed item's Move to class feed), from the running session or an ended one; it cannot be moved back",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG],
    notes: [
      "Four requests: the class page (the role) and the Live Q&A feed at the same time, the move, the feed again. The post is not opened, so its unread mark stays",
      "The question keeps its number, text, answers and folders, and an \"Upvotes closed\" badge if it had one; it can no longer be upvoted",
    ],
    examples: [`${BIN} instr-live to-feed 28 --class <id>`, `${BIN} instr-live to-feed @28 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = postRef(String(parsed.positionals[0]));
    if (isDryRun(parsed)) return { target: `${labelOf(ref)} in class ${nid}`, effect: `move ${labelOf(ref)} from the Live Q&A feed to the class feed (it cannot be moved back)`, operation: "instr-live-convert", input: { body: { cid: idWhenSent(ref) } }, done: "" };
    const { feed, item } = await liveQuestion(nid, ref, "Moving a live question to the class feed");
    const nr = num(item.nr);
    return {
      target: `@${nr} "${subjectOf(item)}" in class ${nid}`,
      effect: `move @${nr} from the Live Q&A feed to the class feed (it cannot be moved back)`,
      operation: "instr-live-convert",
      input: { body: { cid: str(item.id) } },
      // Only where it is listed: outside the Live Q&A feed the page shows no upvotes.
      read: firstThen({ listed_in: str(questionState(item, feed).listed_in) }, async () => {
        const now = await liveFeed(nid);
        return { listed_in: str(questionState(findQuestion(now, str(item.id)), now).listed_in) };
      }),
      noop: () => undefined,
      done: `moved @${nr} to the class feed`,
      check: `${BIN} feed list ${classArg(nid)}`,
      help: [`Run \`${BIN} feed list ${classArg(nid)}\` for the class feed`, `Run \`${BIN} post-read view ${nr} ${classArg(nid)}\` to read it`, `The question: ${postUrl(nid, nr)}`],
    };
  },
});

const group: Group = {
  name: "instr-live",
  summary: "Live Q&A as its instructor runs it: the LIVE Q&A page, starting and stopping a session, posting into the running one, closing a question's upvotes and moving it to the class feed",
  kind: "write",
  subcommands: { session, start, stop, ask, "close-upvotes": closeUpvotes, "to-feed": toFeed },
};

export default group;
