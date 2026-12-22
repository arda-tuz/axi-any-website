import { defineWrite, dict, dicts, fail, flagBool, head, moves, num, str, strings, usage, view, type Command, type Dict, type Output, type State } from "axi-site-kit";
import { placeIn } from "../../around.ts";
import { inClass, readClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, people, postRef, postUrl } from "../../piazza.ts";
import { labelOf, MARK_READ_FLAG, openPost } from "../../post.ts";
import { api } from "./api.ts";

/**
 * polls-vote: a poll as the open post shows it (its choices, whether the account voted, the results
 * as far as the page shows them to this account) and voting in it (Submit). From the qa bundle (no
 * poll exists in the test classes: polls are a paid feature there):
 *
 * - The choices are `questions[0].answers` ({id, text, deleted}); the account's vote is
 *   `data.has_voted` (choice ids); the results are `data.result` ({choice id: count or voter ids})
 *   and `data.total_votes`.
 * - The poll is closed when `config.poll_is_closed`, or when `close_after` hours (at least 2, as the
 *   page makes it) have passed since it was posted, unless `always_open`; voting is closed for an
 *   account that voted when `config.revote` is 0. `multiple_selections` allows several choices, else
 *   exactly one.
 * - Students see the results by `config.show_results`: "bv" before voting, "av" after their vote,
 *   "ac" after the poll closes, "nn" never; an instructor can hide them (`toggle_visibility_on` 0).
 *   Instructors always see them, with "A total of N voter(s) in H hours".
 * - Submit sends `content.vote {cid, votes: [choice ids]}` and the page takes the answer as the
 *   poll's new `data`.
 *
 * Opening a post marks it read: both commands keep its read state (`openPost` in src/post.ts).
 */

const POLL_ARG = { name: "poll", desc: "The poll post: its number (@12, 12), its id, or its address", required: true };

interface Choice {
  id: string;
  text: string;
}

const choicesOf = (post: Dict): Choice[] =>
  dicts(dict(dicts(post.questions)[0]).answers)
    .filter((answer) => !answer.deleted)
    .map((answer) => ({ id: str(answer.id), text: htmlText(answer.text) }));

const myVotes = (post: Dict): string[] => {
  const ids = new Set(choicesOf(post).map((choice) => choice.id));
  return strings(dict(post.data).has_voted).filter((id) => ids.has(id));
};

/** Whole hours since the poll was posted, as the page counts them. */
const hoursSince = (post: Dict, now: number): number => Math.floor((now - new Date(str(post.created)).getTime()) / 3_600_000 || 0);

/** `close_after` as the page uses it: the post's preparation makes it at least 2 hours (none when the poll has none). */
function closeAfter(c: Dict): number {
  const hours = Number.parseInt(String(c.close_after), 10);
  return Number.isNaN(hours) ? Number.NaN : Math.max(2, hours);
}

/** The poll closed by the page's rules: closed by an instructor, or `close_after` hours old unless it is always open. */
function pollClosed(post: Dict, now: number): boolean {
  const c = dict(post.config);
  return Boolean(c.poll_is_closed) || (!num(c.always_open) && hoursSince(post, now) >= closeAfter(c));
}

/** Voting is closed for this account (the page disables the choices and Submit): the poll is closed, or the account voted and may not vote again. */
function votingClosed(post: Dict, now: number): boolean {
  const c = dict(post.config);
  return pollClosed(post, now) || (myVotes(post).length > 0 && !num(c.revote));
}

/**
 * "Closes in 3 hours" as the page counts it, or undefined when it never closes or is closed: the
 * hours left are `close_after` minus the whole hours since the poll was posted, written in days
 * ("2 day(s)", rounded down) above 24. The page also has a "N minutes" branch for the last hour,
 * but it subtracts the post's date string from a date, which gives no number, so it never shows:
 * the last hour reads "1 hours", and so does this.
 */
function closesIn(post: Dict, now: number): string | undefined {
  const c = dict(post.config);
  if (pollClosed(post, now) || num(c.always_open)) return undefined;
  const hoursLeft = closeAfter(c) - hoursSince(post, now);
  if (Number.isNaN(hoursLeft)) return undefined;
  return hoursLeft > 24 ? `${Math.floor(hoursLeft / 24)} day(s)` : `${hoursLeft} hours`;
}

const NAMES: Record<string, string> = {
  yes: "Your name will not be visible to anyone.",
  stud: "Your name will be visible to instructors but not students.",
  no: "Your name will be visible to everyone.",
};

interface Results {
  /** What the page writes instead of the results, or above them. */
  note?: string;
  rows?: Array<{ choice: number; text: string; votes: number; percent: number; voters?: string[] }>;
  total?: string;
}

/** The results part of the page, for this account (qa bundle, the poll results block). */
async function results(nid: string, post: Dict, instructor: boolean, now: number): Promise<Results> {
  const c = dict(post.config);
  const data = dict(post.data);
  const hours = hoursSince(post, now);
  const closed = pollClosed(post, now);
  const voted = myVotes(post).length > 0;
  const visible = c.toggle_visibility_on === undefined || num(c.toggle_visibility_on) === 1;
  const total = num(data.total_votes);
  const result = dict(data.result);
  const counted = choicesOf(post).map((choice, i) => {
    const value = result[choice.id];
    const voters = Array.isArray(value) ? strings(value) : [];
    const votes = typeof value === "number" ? value : voters.length;
    return { choice: i + 1, text: choice.text, votes, percent: total ? Math.round((100 * votes) / total) : 0, voterIds: voters };
  });
  const ids = counted.flatMap((row) => row.voterIds);
  const names = ids.length ? await people(nid, ids) : new Map();
  const rows = counted.map(({ voterIds, ...row }) => (voterIds.length ? { ...row, voters: voterIds.map((id) => names.get(id)?.name ?? `user ${id}`) } : row));
  if (instructor) {
    return visible
      ? { rows, total: `A total of ${total} voter(s) in ${hours} hours` }
      : { note: "Poll results are hidden. To view, click Show Poll Results in the admin panel.", total: `A total of ${total} voter(s) in ${hours} hours` };
  }
  let submitFirst = false;
  let hide = false;
  let afterClose = false;
  if (!voted && c.show_results === "av" && !closed) {
    submitFirst = true;
    hide = true;
  }
  if (c.show_results === "ac" && !closed && !num(c.always_open)) {
    afterClose = true;
    hide = true;
  }
  let show = true;
  let onlyInstructors = false;
  let noData = false;
  if (total === 0) {
    show = false;
    if (c.show_results === "nn") onlyInstructors = true;
    else if (!hide) noData = true;
  } else if (hide) show = false;
  else submitFirst = false;
  const left = closesIn(post, now);
  const note = submitFirst
    ? "Submit your vote to see results"
    : afterClose
      ? `Results are visible after the poll closes in ${left ?? "-"}`
      : onlyInstructors
        ? "Result is only visible to instructors"
        : noData
          ? "There are no results yet"
          : undefined;
  if (!show) return note ? { note } : {};
  return visible ? { ...(note ? { note } : {}), rows } : { note: "Poll results are hidden by your instructor." };
}

/** The poll's state in the words its view prints: what the vote commands change. */
function voteState(post: Dict): State {
  const choices = choicesOf(post);
  const mine = myVotes(post);
  return {
    my_vote: mine.length ? mine.map((id) => choices.find((choice) => choice.id === id)?.text ?? id).join("; ") : "not voted yet",
    total_votes: String(num(dict(post.data).total_votes)),
  };
}

function requirePoll(post: Dict, label: string): void {
  if (str(post.type) !== "poll") fail("NOT_FOUND", `${label} is a ${str(post.type, "post")}, not a poll`, [`Run \`${BIN} post-read view ${num(post.nr) || label}\` to read it`]);
}

const subjectOf = (post: Dict): string => htmlText(str(dict(dicts(post.history)[0]).subject));

// ---------------------------------------------------------------------------------------------

export const poll: Command = {
  spec: {
    path: "class-extra poll",
    screen: "item",
    summary: "A poll as the open post shows it: its choices, whether the account voted, when it closes, and the results as far as the page shows them to this account",
    positionals: [POLL_ARG],
    flags: [CLASS_FLAG, MARK_READ_FLAG],
    examples: [`${BIN} class-extra poll 12`, `${BIN} class-extra poll @12 --class <id>`],
    notes: [
      "The poll's read state stays as it was: an unread poll is marked unread again after it is read, an updated one is not opened (--mark-read opens it as the page does)",
      "Requests: the class page (kept 10 minutes) and the feed (for the read state) at the same time, then the poll (and 2 marks for an unread one); the voters' names are one more when the results list them",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const ref = postRef(String(parsed.positionals[0]));
    const [info, opened] = await Promise.all([readClassPage(nid), openPost(nid, ref, { markRead: flagBool(parsed, "mark-read") })]);
    const post = opened.post;
    requirePoll(post, labelOf(ref));
    const now = Date.now();
    const c = dict(post.config);
    const nr = num(post.nr);
    const out: Output = head(view(`poll @${nr} "${subjectOf(post)}" in class ${nid}`, "as the open post shows it"), { page: postUrl(nid, nr) });
    out.post = `@${nr}`;
    out.question = htmlText(str(dict(dicts(post.history)[0]).content)) || "(no details)";
    if (num(c.unpublished) === 1) out.published = "not yet: only instructors see it until it is published";
    out.selection = num(c.multiple_selections) ? "several choices allowed (Please select at least one option)" : "one choice (Please select one option)";
    const mine = myVotes(post);
    out.my_vote = mine.length ? "You have voted." : "You have not yet voted.";
    const closed = votingClosed(post, now);
    const left = closesIn(post, now);
    out.voting = closed ? (pollClosed(post, now) ? "Poll is now closed" : "closed for this account: it voted and revoting is not allowed") : left ? `open: closes in ${left}` : "open: it never closes";
    if (!closed) out.revoting = num(c.revote) ? "Revoting is allowed." : "Revoting is not allowed.";
    const names = NAMES[str(c.anonymous)];
    if (names) out.names = names;
    const shown = await results(nid, post, info.instructor, now);
    const resultRows = new Map((shown.rows ?? []).map((row) => [row.choice, row]));
    out.choices = choicesOf(post).map((choice, i) => {
      const row = resultRows.get(i + 1);
      return { choice: i + 1, text: choice.text, mine: mine.includes(choice.id) ? "yes" : "no", ...(row ? { votes: row.votes, percent: `${row.percent}%`, ...(row.voters ? { voters: row.voters.join(", ") } : {}) } : {}) };
    });
    if (shown.note) out.results = shown.note;
    if (shown.total) out.total = shown.total;
    const explanation = str(dict(dicts(post.questions)[0]).explanation);
    if (pollClosed(post, now) && explanation) out.explanation = htmlText(explanation);
    out.read_state = opened.readState;
    return {
      ...out,
      ...placeIn(nid, `@${nr}`),
      ...moves(
        [
          ...(closed ? [] : [{ action: `Submit a vote (a choice is its number above, or its text${num(c.multiple_selections) ? "; several may be given" : ""})`, command: `${BIN} class-extra poll-vote ${nr} <choice>${inClass(parsed)}` }]),
          { action: "read the poll's post with its followups", command: `${BIN} post-read view ${nr}${inClass(parsed)}` },
        ],
        closed ? ["vote: voting is closed, the page offers no Submit"] : [],
      ),
    };
  },
};

export const pollVote = defineWrite(
  api,
  {
    spec: {
      path: "class-extra poll-vote",
      summary: "Vote in a poll (its choices, Submit): one choice, or several when the poll allows them; with revoting allowed, a new vote replaces the old one",
      positionals: [POLL_ARG, { name: "choice", desc: "A choice: its number as `class-extra poll` lists it (1 is the first), or its text; repeat for a poll that allows several", required: true, variadic: true }],
      flags: [CLASS_FLAG, MARK_READ_FLAG],
      examples: [`${BIN} class-extra poll-vote 12 2`, `${BIN} class-extra poll-vote 12 "Monday" "Tuesday" --class <id>`, `${BIN} class-extra poll-vote 12 1 --dry-run`],
      notes: [
        "Requests: the feed (for the read state), the poll (2 marks more for an unread one), then the vote; the vote's answer is the poll's new results, so nothing is read after it",
        "The poll's read state stays as it was (--mark-read opens it as the page does)",
        "Votes are counted by the site at once; with revoting not allowed, the vote cannot be changed afterwards",
      ],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const ref = postRef(String(parsed.positionals[0]));
      const wanted = parsed.positionals.slice(1).map(String).map((one) => one.trim()).filter(Boolean);
      if (!wanted.length) usage("`class-extra poll-vote` needs at least one choice", [`Run \`${BIN} class-extra poll ${ref}${inClass(parsed)}\` to see the choices`]);
      if (flagBool(parsed, "dry-run")) {
        return {
          target: `${labelOf(ref)} in class ${nid}`,
          effect: `vote for ${wanted.map((one) => `choice ${JSON.stringify(one)}`).join(" and ")} in the poll ${labelOf(ref)}`,
          operation: "class-extra-vote",
          input: { body: { cid: /^\d+$/.test(ref) ? `<id of @${ref}, read when sent>` : ref, votes: wanted.map((one) => `<id of choice ${JSON.stringify(one)}, read when sent>`) } },
          done: "",
        };
      }
      const opened = await openPost(nid, ref, { markRead: flagBool(parsed, "mark-read") });
      const post = opened.post;
      requirePoll(post, labelOf(ref));
      const nr = num(post.nr);
      const c = dict(post.config);
      const choices = choicesOf(post);
      if (num(c.unpublished) === 1) fail("FORBIDDEN", `poll @${nr} is not published yet: the page offers no Submit until an instructor publishes it`, [`Run \`${BIN} class-extra poll ${nr}${inClass(parsed)}\``]);
      const now = Date.now();
      if (votingClosed(post, now)) {
        const reason = pollClosed(post, now) ? "the poll is closed" : "the account voted already and revoting is not allowed";
        fail("FORBIDDEN", `voting in poll @${nr} is closed: ${reason} (the page disables Submit)`, [`Run \`${BIN} class-extra poll ${nr}${inClass(parsed)}\` for its results`]);
      }
      const picked = wanted.map((one) => {
        const byNumber = /^\d+$/.test(one) ? choices[Number(one) - 1] : undefined;
        const byText = choices.find((choice) => choice.text === one) ?? choices.find((choice) => choice.text.toLowerCase() === one.toLowerCase());
        const choice = byNumber ?? byText;
        if (!choice) fail("NOT_FOUND", `poll @${nr} has no choice ${JSON.stringify(one)}; its choices: ${choices.map((ch, i) => `${i + 1}. ${ch.text}`).join("; ")}`, [`Run \`${BIN} class-extra poll ${nr}${inClass(parsed)}\``]);
        return choice;
      });
      const ids = [...new Set(picked.map((choice) => choice.id))];
      if (!num(c.multiple_selections) && ids.length !== 1) usage(`poll @${nr} allows one choice (Please select one option), not ${ids.length}`);
      const before = voteState(post);
      let first = true;
      return {
        target: `poll @${nr} "${subjectOf(post)}" in class ${nid}`,
        effect: `vote for ${picked.map((choice) => JSON.stringify(choice.text)).join(" and ")}`,
        operation: "class-extra-vote",
        input: { body: { cid: str(post.id), votes: ids } },
        read: async () => {
          if (first) {
            first = false;
            return before;
          }
          return voteState(await opened.again());
        },
        sets: { my_vote: voteState({ ...post, data: { ...dict(post.data), has_voted: ids } }).my_vote as string },
        noop: (state) => {
          const same = myVotes(post).length === ids.length && ids.every((id) => myVotes(post).includes(id));
          return same ? `the account already voted for ${state.my_vote} in poll @${nr}` : undefined;
        },
        // The page takes the answer as the poll's new data (has_voted, result, total_votes).
        after: (answer) => {
          const data = dict(answer);
          return Array.isArray(data.has_voted) ? voteState({ ...post, data: { ...dict(post.data), ...data } }) : undefined;
        },
        done: `voted in poll @${nr} of class ${nid}`,
        check: `${BIN} class-extra poll ${nr} --class ${nid}`,
        help: [`Run \`${BIN} class-extra poll ${nr} --class ${nid}\` for the results as the page shows them to this account`],
      };
    },
  },
);
