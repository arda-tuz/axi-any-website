import { dict, dicts, head, moves, num, plural, str, view, type Action, type Command, type Dict, type Output } from "axi-site-kit";
import { classTabs, classUrl } from "../../around.ts";
import { inClass } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, when } from "../../piazza.ts";
import { api } from "./api.ts";
import { classPage } from "./classes.ts";

/**
 * instr-glance: Class at a Glance on the class page, as the class's instructors see it (qa bundle; the
 * spec is in docs/api-notes.md). The panel's own request is `network.get_instructor_stats`; its unread count is
 * the page's count over the feed it loaded (the class page's prefetched first page, and up to 170 posts
 * when that page says there are more), and the LIVE Q&A pulse is the page's `live.current`.
 */

/** The page loads the feed up to this many posts after its first page (`AUTO_LOAD_LENGTH`). */
const AUTO_LOAD_LENGTH = 170;

/** "Avg. Response" as the page writes it. */
export function responseTime(secs: unknown): string {
  if (typeof secs !== "number" || !Number.isFinite(secs)) return "N/A";
  if (secs === 0) return "1 sec";
  if (secs < 60) return `${secs} sec`;
  if (secs < 3600) return `${Math.round(secs / 60)} min`;
  if (secs < 432e3) return `${Math.round(secs / 3600)} hr`;
  return `${Math.round(secs / 86400)} days`;
}

/** "License Status" as the page words it, from the class's `licensing` (the page's function, as the feed group copied it). */
function licence(network: Dict): string {
  const l = dict(network.licensing);
  const how = dict(l.how);
  if (how.old_class || l.hide_contribution) return "license not needed";
  if (l.type === "k12" || how.is_k12) return "K-12/Waived";
  if (l.type === "non_class" || how.invalid_term) return "non-class";
  if (l.licensed_by_instructor) return how.school_license && how.school_license_last ? `active instructor license until the end of ${str(how.school_license_last)}` : "active instructor license";
  if (l.type === "donation") return "contribution-supported";
  if (how.small_class) return "not needed (25 students or less)";
  if (l.license_expired) return "contribution-supported";
  if (l.license_required) return `pending instructor license (${num(l.days_to_expire)} day${num(l.days_to_expire) > 1 ? "s" : ""} left)`;
  return "license not required";
}

export const glance: Command = {
  spec: {
    path: "instr-stats glance",
    screen: "item",
    summary:
      "Class at a Glance as the class's instructors see it: what needs attention (unread posts, unanswered questions and followups), total posts and contributions, the average response time, students enrolled, license status, instructor and student responses, whether a Live Q&A session runs, and the class lock options",
    flags: [CLASS_FLAG],
    examples: [`${BIN} instr-stats`, `${BIN} instr-stats glance --class <id>`],
    notes: [
      "Two requests at the same time: the class page (read fresh: the unread count and the Live Q&A state come from the feed it opens with) and network.get_instructor_stats; a third (network.get_my_feed) only when the class has more posts than the page's first part, as the page loads them",
      "It marks nothing read. Like opening the class in a browser, it makes this class the account's last one",
      `For a student, \`${BIN} feed glance\` is the same panel without the instructors' parts`,
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const [page, stats] = await Promise.all([
      classPage(parsed, true, "feed glance"),
      api.call("instr-stats-glance", { body: { nid } }).then(dict),
    ]);
    const { network, config, prefetch } = page;

    // The unread count: the posts the page has loaded, the first part and (when it says more) the rest up to 170.
    const posts = new Map(dicts(prefetch.feed).map((item) => [str(item.id), item]));
    if (prefetch.more === true && posts.size < AUTO_LOAD_LENGTH) {
      const rest = dict(await api.call("instr-stats-feed-more", { body: { nid, sort: page.sort, offset: posts.size, limit: AUTO_LOAD_LENGTH - posts.size } }));
      for (const item of dicts(rest.feed)) posts.set(str(item.id), item);
    }
    const unread = [...posts.values()].filter((item) => item.is_new === true).length;

    // The page's cards: the count and a fixed text ("1 unanswered followups" too), "No <text>" when there is none.
    const card = (n: number, text: string): Output => (n === 0 ? { state: "All caught up", what: `No ${text}` } : { state: "Needs Attention", what: `${n} ${text}` });
    const attention = [card(unread, "unread posts"), card(num(stats.unanswered_questions), "unanswered questions")];
    if (!config.disable_followup_resolve) attention.push(card(num(stats.unanswered_followups), "unanswered followups"));

    const inactive = str(network.status) === "inactive";
    const live = dict(prefetch.live);
    const current = str(live.current);
    const session = current ? dict(dict(live.sessions)[current]) : undefined;

    const out: Output = {
      ...head(view(`Class at a Glance of class ${nid}`, "as its instructors see it"), { page: classUrl(nid), tabs: classTabs(parsed, "Class at a Glance", true) }),
      class: `${str(network.course_number)}: ${str(network.name)}, ${str(network.term)}`.replace(/\s+/g, " "),
      role: page.roleWord,
    };
    if (inactive) out.notice = config.inactive_private ? "This class has been made inactive. Only private posts to instructors will be allowed until an instructor reactivates the class." : "This class has been made inactive. No posts will be allowed until an instructor reactivates the class.";
    out.attention = attention;
    out.total_posts = num(stats.total_posts);
    out.total_contributions = num(stats.total_contributions);
    out.avg_response = responseTime(stats.response_time);
    out.students_enrolled = Math.max(0, num(network.user_count) - Object.keys(dict(network.prof_hash)).length);
    out.license_status = licence(network);
    out.instructor_engagement = plural(num(stats.instructors_response), "instructor response");
    out.student_participation = plural(num(stats.students_response), "student response");
    out.live_qa = session ? `a session is running: started ${when(session.start)}, ends ${when(session.end)}` : "no session running";
    const does = (action: string, command: string): Action => ({ action, command: `${BIN} ${command}${here}` });
    return {
      ...out,
      ...moves([
        ...(unread ? [does("open the unread posts", "feed --filter unread")] : []),
        // The card opens the feed's Unanswered Questions filter (network.filter_feed {unanswered: 1, hidden: "both"}), which `feed` does not offer; its list marks them.
        ...(num(stats.unanswered_questions) ? [does('open the posts: each unanswered question is marked "unanswered"', "feed")] : []),
        ...(num(stats.unanswered_followups) && !config.disable_followup_resolve ? [does("open the unresolved followups", "feed --filter unresolved")] : []),
        does(session ? "LIVE Q&A: open the running session" : "LIVE Q&A: host a session", "instr-live session"),
        // "Class lock options": the menu's items for the class's status.
        ...(inactive
          ? [does("Unlock this class now", "instr-class lock unlock")]
          : [
              does("Lock this class immediately: no posts allowed", "instr-class lock posts"),
              does("Lock this class immediately: block access to all posts", "instr-class lock block-access"),
              does("Lock this class immediately: private posts to instructors allowed", "instr-class lock allow-private"),
            ]),
        does("Schedule future lock dates/times", 'instr-class lock-schedule add --from "<YYYY-MM-DD HH:MM>" --to "<YYYY-MM-DD HH:MM>"'),
      ]),
    };
  },
};
