import { count, dict, dicts, flagInt, head, moves, num, plural, str, usage, view, type Command, type Dict, type Output } from "axi-site-kit";
import { WHATS } from "./export.ts";
import { classTabs, classUrl } from "../../around.ts";
import { inClass } from "../../class-page.ts";
import { BIN, CLASS_FLAG } from "../../piazza.ts";
import { api } from "./api.ts";
import { classPage, needStats } from "./classes.ts";
import { responseTime } from "./glance.ts";

/**
 * instr-stats: the Statistics tab of the top bar as an instructor has it: two tabs, View and Export. View is
 * what students see too (drawn here as the class-extra group draws it, copied): Usage Trends, Class At A
 * Glance with "View Class Report", Top Student Contributors, the top lists, the Instructor Participation
 * Report and, when enough students posted, the Student Participation Report. The page asks
 * `network.get_stats {nid}` only when the class's licence has `allow_stats`; else it draws the upgrade notice.
 */

/** "20261214" as "2026-12-14". */
const day = (raw: unknown): string => {
  const text = str(raw);
  return /^\d{8}$/.test(text) ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}` : text;
};

/** A table of the page (name and email, then its number columns), sorted by its first number column, highest first. */
function table(rows: Dict[], columns: Array<[string, string]>): Output[] {
  const first = columns[0]?.[0] ?? "";
  return [...rows]
    .sort((a, b) => num(b[first]) - num(a[first]))
    .map((row) => ({ name: str(row.name), email: str(row.email), ...Object.fromEntries(columns.map(([key, label]) => [label, num(row[key])])) }));
}

const DAYS_DEFAULT = 14;

export const stats: Command = {
  spec: {
    path: "instr-stats stats",
    screen: "item",
    summary:
      "The Statistics tab as an instructor has it (View): usage per day, Class At A Glance, top student contributors, askers, answerers and listeners, the participation reports; the tab's Export is `instr-stats export`. A class without the paid licence shows only its notice",
    flags: [CLASS_FLAG, { name: "days", type: "int", value: "<n>", desc: `How many of the latest days of Usage Trends to print (default: ${DAYS_DEFAULT}; 0: every day the page charts)` }],
    examples: [`${BIN} instr-stats stats`, `${BIN} instr-stats stats --class <id> --days 0`],
    notes: [
      "One request when the class has no statistics licence (the class page, kept 10 minutes): the page then shows only a notice, and the command says so (FORBIDDEN)",
      "Two with the licence: the class page (for the licence and the role), then network.get_stats",
    ],
  },
  run: async (parsed) => {
    const days = flagInt(parsed, "days") ?? DAYS_DEFAULT;
    if (days < 0) usage(`--days takes 0 (every day) or more, not ${days}`);
    // The licence decides whether the page asks for statistics at all, so the class page comes first.
    const page = await classPage(parsed, false, "class-extra stats");
    needStats(page, parsed);
    const nid = page.nid;
    const here = inClass(parsed);
    const s = dict(await api.call("instr-stats-stats", { body: { nid } }));
    const total = dict(s.total);
    const daily = dicts(s.daily);
    // The page charts every day but the last (and the one before it too when it has no users yet).
    const charted = daily.slice(0, Math.max(0, daily.length - (daily.length > 1 && !num(daily[daily.length - 2]?.users) ? 2 : 1)));
    const shownDays = days === 0 ? charted : charted.slice(-days);
    const users = dicts(s.users);
    const topUsers = dicts(s.top_users);
    // The page shows the Student Participation Report when 5 students posted, to TAs, or with 5 top contributors.
    const studentReport = users.filter((u) => num(u.posts) > 0).length >= 5 || page.role === 5 || topUsers.length >= 5;

    const out: Output = head(view(`statistics of class ${nid}`, "the Statistics tab's View, as its instructors have it"), { page: classUrl(nid), tabs: classTabs(parsed, "Statistics", true) });
    out.usage_trends = shownDays.length
      ? { count: count(shownDays.length, charted.length, "day"), days: shownDays.map((d) => ({ day: day(d.raw_day), unique_users: num(d.users), posts: num(d.posts) })) }
      : "No data to show";
    out.class_at_a_glance = {
      total_posts: num(total.questions),
      total_contributions: num(total.posts),
      uncredited_contributions: num(total.anon_pool),
      instructors_responses: num(total.i_answers),
      avg_response_time: responseTime(total.response_time),
    };
    out.top_student_contributors = topUsers.length
      ? topUsers.map((u, i) => ({ rank: i + 1, name: str(u.name), contributions: num(u.posts), days_online: num(u.days) }))
      : "No contributors found";
    const lists: Array<[string, string, Array<[string, string]>]> = [
      ["top_askers", "top_student_askers", [["asks", "questions_asked"]]],
      ["top_good_q", "top_good_question_askers", [["good_q", "good_questions"]]],
      ["top_answerers", "top_student_answerers", [["answers", "answers"]]],
      ["top_good_a", "top_endorsed_answer_answerers", [["good_a", "endorsed_answers"]]],
      ["top_listeners", "top_student_listeners", [["views", "posts_viewed"]]],
      ["profs", "instructor_participation", [["days", "days_online"], ["views", "posts_viewed"], ["posts", "contributions"]]],
    ];
    for (const [key, name, columns] of lists) {
      const rows = dicts(s[key]);
      if (rows.length) out[name] = table(rows, columns);
    }
    if (studentReport) out.student_participation = table(users, [["days", "days_online"], ["views", "posts_viewed"], ["posts", "contributions"]]);
    if (!users.length || !studentReport) out.note = "More stats will be displayed here as class activity increases.";
    out.footnotes = [
      "posts are questions and notes",
      "contributions are posts, responses, edits, followups, and comments to followups (i.e., everything)",
      "un-credited contributions are un-credited fully anonymous contributions to preserve anonymity; they are randomly distributed as more anonymous contributions are submitted",
    ];
    return {
      ...out,
      ...moves([
        { action: "View Class Report", command: `${BIN} instr-stats report${here}` },
        ...(days !== 0 && charted.length > shownDays.length ? [{ action: `show all ${plural(charted.length, "day")} of Usage Trends`, command: `${BIN} instr-stats stats --days 0${here}` }] : []),
        { action: `Export (${WHATS.join(", ")}; \`--help\` shows the date range and the other choices)`, command: `${BIN} instr-stats export <what> --out <folder>${here}` },
        { action: "Export Class Content", command: `${BIN} instr-stats export-class${here}` },
      ]),
    };
  },
};
