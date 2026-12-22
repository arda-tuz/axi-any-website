import { dict, dicts, flagBool, num, str, type Parsed } from "axi-site-kit";
import { needInstructor, readClassPage, type ClassPage } from "../../class-page.ts";
import { BIN } from "../../piazza.ts";
import { marksFor, openPost, type Opened } from "../../post.ts";

/**
 * What the commands of the instr-post-actions group share: what the class page says about an
 * instructor's actions on a post, and the page and the post read together with the post's marks kept.
 */

export const POST_ARG = { name: "post", desc: "The post: its number (@23, 23), its id, or its address", required: true };
export const QUESTION_ARG = { name: "question", desc: "The question: its number (@23, 23), its id, or its address", required: true };

export interface OtherClass {
  id: string;
  courseNumber: string;
  term: string;
}

export interface TaughtPage extends ClassPage {
  /** The class's reading-list setting (`config.must_read`): Post Actions offers "Add to Reading List" only when it is on. */
  readingList: boolean;
  /** Timer Delays of Customize Q&A (`config.timer`): the answer box offers "Set timer" only when they are on; `delay` in half hours. */
  timer: { enabled: boolean; delay: number };
  /** Post locks are a paid feature (`licensing.allow_locking`). */
  locking: boolean;
  /** The class's instructors (`prof_hash`): the ban console cannot ban them. */
  instructors: Set<string>;
  /** The other active classes of the same kind that the account teaches: "Copy to Another Class..." lists them. */
  others: OtherClass[];
}

export async function classPage(nid: string): Promise<TaughtPage> {
  const page = await readClassPage(nid);
  const timer = dict(page.config.timer);
  const admin = dict(page.user.can_admin);
  return {
    ...page,
    readingList: Boolean(page.config.must_read),
    timer: { enabled: Boolean(timer.enabled), delay: typeof timer.delay === "number" ? timer.delay : 0 },
    locking: Boolean(page.licensing.allow_locking),
    instructors: new Set(Object.keys(dict(page.network.prof_hash))),
    others: dicts(page.user.networks)
      .filter((one) => str(one.id) !== nid && str(one.type) === str(page.network.type) && str(one.status) === "active" && num(admin[str(one.id)]) > 0)
      .map((one) => ({ id: str(one.id), courseNumber: str(one.course_number), term: str(one.term) })),
  };
}

/** These are the instructor's own menus and actions; `student`: what a student runs instead. */
export const needTeacher = (page: ClassPage, what: string, student?: string): void =>
  needInstructor(page, what, student ?? `Run \`${BIN} post-read --help\` for what a student does with a post`);

/**
 * The class page and the post (its read state kept), the page and the feed at the same time.
 * `check` sees the page before the post is read: a refusal that depends only on the class (the
 * account's role, a setting that is off) then neither reads the post nor touches its marks.
 */
export async function openWithPage(nid: string, ref: string, parsed: Parsed, check?: (page: TaughtPage) => void): Promise<{ page: TaughtPage; opened: Opened }> {
  const markRead = flagBool(parsed, "mark-read");
  const marks = markRead ? undefined : marksFor(nid, ref);
  // A refusal of the feed is reported where it is awaited, not while the page is read.
  marks?.catch(() => undefined);
  const page = await classPage(nid);
  check?.(page);
  return { page, opened: await openPost(nid, ref, { markRead, otherwise: "nothing was sent", ...(marks ? { marks } : {}) }) };
}
