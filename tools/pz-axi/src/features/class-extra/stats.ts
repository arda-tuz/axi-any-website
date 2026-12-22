import { count, dict, dicts, fail, flagInt, head, moves, num, plural, str, usage, view, type Command, type Dict, type Output } from "axi-site-kit";
import { classTabs, classUrl } from "../../around.ts";
import { inClass, readClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { api } from "./api.ts";

/**
 * stats-class: the Statistics tab of the top bar. The page shows it only when the class's licence
 * has `allow_stats` (`window.USER.networks[].licensing`); otherwise the tab draws a notice instead
 * (students: "This feature is not currently available in your class."; instructors: the upgrade
 * text) and sends no request for statistics. With the licence it reads `network.get_stats {nid}`
 * and draws, in this order: Usage Trends (unique users and posts per day), Class At A Glance, Top
 * Student Contributors, the top lists (askers, "good question" askers, answerers, "endorsed answer"
 * answerers, listeners), the Instructor Participation Report and, when enough students posted, the
 * Student Participation Report (qa bundle). Students see the same view; instructors also have Export
 * (the instr-stats rows).
 */

const PAID_STUDENT = "This feature is not currently available in your class.";
const PAID_INSTRUCTOR = "You will need to upgrade to our paid version to access premium features, including class statistics. To learn more about upgrading click here (https://support.piazza.com/support/solutions/articles/48001161300-paid-model-for-piazza-q-a)";

/** "avg. response time" as the page writes it. */
function responseTime(secs: unknown): string {
  if (typeof secs !== "number" || !Number.isFinite(secs)) return "N/A";
  if (secs === 0) return "1 sec";
  if (secs < 60) return `${secs} sec`;
  if (secs < 3600) return `${Math.round(secs / 60)} min`;
  if (secs < 432000) return `${Math.round(secs / 3600)} hr`;
  return `${Math.round(secs / 86400)} days`;
}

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
    path: "class-extra stats",
    screen: "item",
    summary: "Class statistics (top bar, Statistics): usage per day, Class At A Glance, top student contributors, askers, answerers and listeners, the participation reports; a class without the paid licence shows only its notice",
    flags: [CLASS_FLAG, { name: "days", type: "int", value: "<n>", desc: `How many of the latest days of Usage Trends to print (default: ${DAYS_DEFAULT}; 0: every day the page charts)` }],
    examples: [`${BIN} class-extra stats`, `${BIN} class-extra stats --class <id> --days 0`],
    notes: [
      "One request when the class has no statistics licence (the class page, kept 10 minutes): the page then shows only a notice, and the command says so (FORBIDDEN)",
      "Two with the licence: the class page (for the licence), then network.get_stats",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const days = flagInt(parsed, "days") ?? DAYS_DEFAULT;
    if (days < 0) usage(`--days takes 0 (every day) or more, not ${days}`);
    // The licence decides whether the page asks for statistics at all, so the class page comes first.
    const info = await readClassPage(nid);
    if (info.licensing.allow_stats !== true) {
      fail("FORBIDDEN", `class ${nid} has no statistics: they are a paid feature, and this class has no licence for them. The page's Statistics tab shows only: "${info.instructor ? PAID_INSTRUCTOR : PAID_STUDENT}"`, [
        `Run \`${BIN} feed glance${inClass(parsed)}\` for the class landing (Class at a Glance), which every class has`,
      ]);
    }
    const s = dict(await api.call("class-extra-stats", { body: { nid } }));
    const total = dict(s.total);
    const daily = dicts(s.daily);
    // The page charts every day but the last (and the one before it too when it has no users yet).
    const charted = daily.slice(0, Math.max(0, daily.length - (daily.length > 1 && !num(daily[daily.length - 2]?.users) ? 2 : 1)));
    const shownDays = days === 0 ? charted : charted.slice(-days);
    const users = dicts(s.users);
    const topUsers = dicts(s.top_users);
    // The page shows the Student Participation Report when 5 students posted, to TAs, or with 5 top contributors.
    const studentReport = users.filter((u) => num(u.posts) > 0).length >= 5 || info.role === 5 || topUsers.length >= 5;

    const out: Output = head(view(`statistics of class ${nid}`, "as the Statistics tab lays them out"), { page: classUrl(nid), tabs: classTabs(parsed, "Statistics", info.instructor) });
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
    return { ...out, ...moves(days !== 0 && charted.length > shownDays.length ? [{ action: `show all ${plural(charted.length, "day")} of Usage Trends`, command: `${BIN} class-extra stats --days 0${inClass(parsed)}` }] : []) };
  },
};
