import { defineWrite, dict, dicts, fail, flagBool, listView, num, plural, preview, str, view, type Command, type Dict, type Output, type State } from "axi-site-kit";
import { dates, startOf } from "../../feed-item.ts";
import { classTabs, classUrl, opensPost } from "../../around.ts";
import { api as siteApi } from "../../api.ts";
import { inClass, readClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, postRef, postUrl, when } from "../../piazza.ts";
import { firstThen, labelOf, MARK_READ_FLAG, marksFor, openPost } from "../../post.ts";
import { api } from "./api.ts";
import { byInstructor, findItem } from "./shared.ts";

/**
 * live-qa and live-qa-upvote: the feed's Live Q&A filter and upvoting a question of the running
 * session. From the qa bundle, checked against the live feed of the test class:
 *
 * - The filter sends `network.filter_feed {nid, sort, live: 1}`; the answer's `live` holds the
 *   class's sessions ({l0: {id, uid, start, end}, ...}; `end` is when it is set to stop, epoch ms)
 *   and `current`, the running one. Each post of a session carries `live` (its session id),
 *   `upvotes` and `live_closed`.
 * - The page puts the running session's questions under "live q&a" (all of them when the class has
 *   no sessions), and each ended session's under "live q&a: <its start, UTC>", the newest first. In
 *   a session, open questions come before closed ones (`live_closed`), then by upvotes, then newest.
 * - The open post shows Upvote while its session runs and upvotes are open ("Upvoted!" once the
 *   account upvoted: `my_upvote` on the post); `content.upvote {cid}` answers "OK". There is no undo.
 * - The class feed leaves out the questions of ended sessions: this filter is the only place they show.
 * - Instructors start and stop sessions ("Host Live Q&A", "Live Q&A in progress" with Stop) and may
 *   close upvotes or move a question to the class feed: the instr-live rows. Students see the
 *   page "Piazza 'Live Q&A' Feature" there.
 */

const POST_ARG = { name: "post", desc: "The live question: its number (@28, 28), its id, or its address", required: true };

interface Session {
  id: string;
  start: string;
  end: number;
}

interface LiveFeed {
  items: Dict[];
  sessions: Session[];
  current?: string;
  more: boolean;
}

async function liveFeed(nid: string, sort = "date_desc"): Promise<LiveFeed> {
  const answer = dict(await siteApi.call("posts-filter", { body: { nid, sort, live: 1 } }));
  const live = dict(answer.live);
  const sessions = Object.values(dict(live.sessions))
    .map((one) => dict(one))
    .map((one) => ({ id: str(one.id), start: str(one.start), end: num(one.end) }))
    .filter((one) => one.id);
  const current = str(live.current) || undefined;
  return { items: dicts(answer.feed), sessions, current, more: answer.more === true };
}

/** "l3" -> 3, the order of the sessions. */
const sessionNumber = (id: string): number => Number.parseInt(id.slice(1), 10) || 0;

/** "2026-12-21 15:52:33", the page's heading time for an ended session (UTC). */
const headingTime = (start: string): string => {
  const date = new Date(start);
  return Number.isNaN(date.getTime()) ? start : (date.toISOString().replace("T", " ").split(".")[0] ?? start);
};

/** The order of the page in one session: open upvotes first, then by upvotes, then the newest. */
const sessionOrder = (a: Dict, b: Dict): number =>
  Number(Boolean(a.live_closed)) - Number(Boolean(b.live_closed)) || num(b.upvotes) - num(a.upvotes) || new Date(str(b.updated)).getTime() - new Date(str(a.updated)).getTime();

const upvotesText = (n: number): string => (n === 1 ? "1 upvote" : `${n} upvotes`);

function questionRow(item: Dict): Output {
  const marks: string[] = [];
  if (item.is_new === true) marks.push("unread");
  else if (num(item.main_version) > num(item.version)) marks.push("updated");
  if (str(item.status) === "private") marks.push("private");
  return {
    id: `@${num(item.nr)}`,
    type: str(item.type),
    subject: preview(htmlText(str(item.subject)), 120),
    upvotes: upvotesText(num(item.upvotes)),
    upvoting: item.live_closed ? "Upvotes closed" : "open",
    marks: marks.join(", ") || "-",
    by: byInstructor(item) ? "Instr" : "-",
    ...dates(item),
    snippet: startOf(item),
  };
}

/** The landing heading of the Live Q&A filter, by role (qa bundle). */
const landing = (instructor: boolean, running: boolean): string =>
  instructor ? (running ? "Live Q&A in progress (Stop ends it)" : "Host Live Q&A") : "Piazza \u2018Live Q&A\u2019 Feature";

export const live: Command = {
  spec: {
    path: "class-extra live",
    screen: "list",
    summary: "The feed's Live Q&A filter: whether a session is running, and the questions of every session under the page's headings (\"live q&a\" for the running one, \"live q&a: <start>\" for an ended one) with their upvotes",
    flags: [CLASS_FLAG],
    examples: [`${BIN} class-extra live`, `${BIN} class-extra live --class <id>`],
    notes: [
      "Two requests: the class page (kept 10 minutes: the role and the saved sort, which the filter sends), then the Live Q&A filter. It marks nothing read",
      "The class feed leaves out the questions of ended sessions: this is the only list that shows them",
      "Starting and stopping a session, closing upvotes and moving a question to the class feed are the instructors' (instr-live rows)",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const info = await readClassPage(nid);
    const feed = await liveFeed(nid, info.sort);
    const running = feed.current ? feed.sessions.find((one) => one.id === feed.current) : undefined;
    // Buckets as the page builds them: a post of the running session (or of a class without sessions) goes to "live q&a".
    const buckets = new Map<string, { heading: string; order: number; started?: string; items: Dict[] }>();
    for (const item of feed.items) {
      const id = str(item.live) || str(item.l);
      const active = !feed.sessions.length || !id || id === feed.current;
      const key = active ? "active" : id;
      if (!buckets.has(key)) {
        const session = feed.sessions.find((one) => one.id === id);
        buckets.set(key, active
          ? { heading: "live q&a", order: -1, items: [] }
          : { heading: `live q&a: ${session ? headingTime(session.start) : id}`, order: 1000 - sessionNumber(id), started: session?.start, items: [] });
      }
      buckets.get(key)?.items.push(item);
    }
    const shown = [...buckets.values()].sort((a, b) => a.order - b.order);
    const total = feed.items.length;
    const withQuestions = new Set(feed.items.map((item) => str(item.live) || str(item.l)));
    const quiet = feed.sessions.filter((one) => !withQuestions.has(one.id)).sort((a, b) => sessionNumber(b.id) - sessionNumber(a.id));
    const c = inClass(parsed);
    return listView({
      name: "questions",
      noun: "question",
      view: view(`Live Q&A of class ${nid}`, "the running session first, then the ended ones from the newest; in a session, open questions by upvotes"),
      page: classUrl(nid),
      tabs: classTabs(parsed, "", info.instructor),
      open: opensPost(parsed),
      rows: shown.flatMap((bucket) => [...bucket.items].sort(sessionOrder).map((item) => ({ ...questionRow(item), session: bucket.heading }))),
      total: feed.more ? undefined : total,
      offset: 0,
      emptyScope: `in the Live Q&A sessions of class ${nid}`,
      extra: {
        landing: landing(info.instructor, Boolean(feed.current)),
        session: running ? `running: ${running.id}, started ${when(running.start)}, set to stop ${when(running.end)}` : feed.current ? `running: ${feed.current}` : "none running",
        ...(quiet.length ? { sessions_without_questions: quiet.map((one) => `${one.id}: started ${when(one.start)}${one.id === feed.current ? " (running)" : ""}`) } : {}),
        ...(feed.sessions.length ? { session_count: plural(feed.sessions.length, "session") } : {}),
      },
      help: [
        ...(feed.current && total ? [`Run \`${BIN} class-extra live-upvote <id>${c}\` to upvote a question of the running session (there is no undo)`] : []),
        ...(feed.current ? [`Run \`${BIN} instr-live ask --summary <text> --folders <a,b>${c}\` to ask in the running session, as a student or an instructor (\`post-write create\` posts to the entire class instead)`] : []),
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------

function upvoteState(post: Dict): State {
  return { upvoted: post.my_upvote ? "yes: Upvoted!" : "no", upvotes: upvotesText(num(post.upvotes)) };
}

export const liveUpvote = defineWrite(api, {
  spec: {
    path: "class-extra live-upvote",
    summary: "Upvote a question of the running Live Q&A session (the open post's Upvote); an upvote cannot be taken back",
    positionals: [POST_ARG],
    flags: [CLASS_FLAG, MARK_READ_FLAG],
    examples: [`${BIN} class-extra live-upvote 28`, `${BIN} class-extra live-upvote @28 --class <id> --dry-run`],
    notes: [
      "Requests: the Live Q&A filter with the feed (for the read state) (at the same time), the post, the upvote, then the post again (5); an unread question is marked unread before and after each read (3 marks more)",
      "The page offers Upvote only while the question's session runs and its upvotes are open; there is no way to take an upvote back",
      "The post's read state stays as it was (--mark-read opens it as the page does)",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = postRef(String(parsed.positionals[0]));
    if (flagBool(parsed, "dry-run")) {
      return {
        target: `${labelOf(ref)} in class ${nid}`,
        effect: `upvote ${labelOf(ref)} in the running Live Q&A session`,
        operation: "class-extra-upvote",
        input: { body: { cid: /^\d+$/.test(ref) ? `<id of @${ref}, read when sent>` : ref } },
        done: "",
      };
    }
    const markRead = flagBool(parsed, "mark-read");
    const [feed, marks] = await Promise.all([liveFeed(nid), markRead ? Promise.resolve(undefined) : marksFor(nid, ref)]);
    const item = findItem(feed.items, ref);
    if (!item) fail("NOT_FOUND", `${labelOf(ref)} is not a question of the Live Q&A sessions of class ${nid}`, [`Run \`${BIN} class-extra live --class ${nid}\` for the live questions`]);
    const nr = num(item.nr);
    const session = str(item.live) || str(item.l);
    if (!feed.current || (feed.sessions.length && session !== feed.current)) {
      fail("FORBIDDEN", `@${nr} belongs to the Live Q&A session ${session || "-"}, which ended${feed.current ? ` (${feed.current} is running)` : " (no session is running)"}: the page offers Upvote only during the question's own session`, [`Run \`${BIN} class-extra live --class ${nid}\``]);
    }
    if (item.live_closed) fail("FORBIDDEN", `upvotes on @${nr} are closed (Upvotes closed): the page offers no Upvote`, [`Run \`${BIN} class-extra live --class ${nid}\``]);
    const opened = await openPost(nid, str(item.id), { markRead, otherwise: "nothing was sent", ...(marks ? { marks } : {}) });
    const before = upvoteState(opened.post);
    return {
      target: `@${nr} "${htmlText(str(item.subject))}" in the running Live Q&A session ${feed.current} of class ${nid}`,
      effect: `upvote @${nr} (it has ${before.upvotes}; an upvote cannot be taken back)`,
      operation: "class-extra-upvote",
      input: { body: { cid: str(item.id) } },
      read: firstThen(before, async () => upvoteState(await opened.again())),
      noop: (state) => (state.upvoted?.startsWith("yes") ? `the account already upvoted @${nr} (Upvoted!)` : undefined),
      done: `upvoted @${nr} in Live Q&A session ${feed.current}`,
      check: `${BIN} class-extra live --class ${nid}`,
      help: [`Run \`${BIN} class-extra live --class ${nid}\` for the session's questions by upvotes`, `The post: ${postUrl(nid, nr)}`],
    };
  },
});
