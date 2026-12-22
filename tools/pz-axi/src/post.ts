import { dict, dicts, expectRequires, fail, flagBool, isAxiError, num, str, strings, type Dict, type FlagSpec, type Parsed, type State } from "axi-site-kit";
import { api } from "./api.ts";
import { isPost, lookAtFeed, type FeedRead } from "./feed.ts";
import { BIN, htmlText } from "./piazza.ts";
import { rememberPost } from "./names.ts";
import { site } from "./site.ts";
import { preview } from "./text.ts";

/**
 * What the groups share about one post: reading it without changing its read state, naming its
 * parts, and sending it back unchanged where a request carries the whole post.
 *
 * Opening a post (`content.get`) marks it read on Piazza: an unread post loses its unread mark, and an
 * updated post (read before, changed since: the feed's Updated filter) loses its updated mark. A
 * command must leave the marks as they were unless the user asked otherwise, so `openPost` first asks
 * for the feed (src/feed.ts: each row carries its marks), and for a post the feed does not hold (an
 * archived one) for the class's Unread and Updated lists. Then:
 *
 * - read (it has no mark): it is read directly;
 * - unread: `content.mark_unread` is sent BEFORE reading (a no-op on an unread post, and the test whether
 *   the site lets the mark be put back: an inactive class refuses it), the post is read, and
 *   `content.mark_unread` is sent again. When the site refuses, the post is not read at all;
 * - updated: the site has no way to put an updated mark back (mark_unread makes it unread instead), so
 *   the post is not read;
 * - a list the site cut short (`more`) that does not hold the post: its state is not known, so it is not read.
 *
 * `--mark-read` skips all of that and opens the post as the page does.
 */

export const MARK_READ_FLAG: FlagSpec = { name: "mark-read", type: "boolean", desc: "Open the post as the page does: an unread or updated post becomes read (the feed is not asked for its marks: 1 request fewer)" };

export const classArg = (nid: string): string => `--class ${nid}`;
export const isDryRun = (parsed: Parsed): boolean => flagBool(parsed, "dry-run");
/** `@59` for a post number, `post <id>` for an id: how output names a post before it is read. */
export const labelOf = (ref: string): string => (/^\d+$/.test(ref) ? `@${ref}` : `post ${ref}`);

/** A dry run sends nothing, not even the read of the post (it would mark the post read): what comes from the post shows as a placeholder. */
export const WHEN_SENT = "<read from the post when sent>";
export const idWhenSent = (ref: string): string => (/^\d+$/.test(ref) ? `<id of @${ref}, read when sent>` : ref);

/** The site's own sentence of an error ("Class is no longer active"), without the kit's "Piazza refused <operation>: ". */
export const siteMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/^Piazza refused [\w-]+: /, "");

// ---------------------------------------------------------------------------------------------
// Read state

export type Mark = "unread" | "updated";

export interface Marks {
  /** The posts with a mark. */
  posts: Array<{ id: string; nr: number; mark: Mark }>;
  /** A list was cut short by the site: a post in neither list may still have a mark. */
  more: boolean;
}

/** The class's unread and updated posts: the feed's Unread filter and its Updated filter (which also lists the unread ones). */
export async function markedPosts(nid: string): Promise<Marks> {
  const [unread, updated] = await Promise.all([
    api.call("posts-filter", { body: { nid, sort: "date_desc", unread: 1, hidden: "both" } }),
    api.call("posts-filter", { body: { nid, sort: "date_desc", updated: 1 } }),
  ]);
  const posts: Marks["posts"] = [];
  for (const item of [...dicts(dict(unread).feed), ...dicts(dict(updated).feed)]) {
    const id = str(item.id);
    if (posts.some((one) => one.id === id)) continue;
    const mark = markIn(item);
    if (mark) posts.push({ id, nr: num(item.nr), mark });
  }
  return { posts, more: dict(unread).more === true || dict(updated).more === true };
}

const markIn = (item: Dict): Mark | undefined => (item.is_new === true ? "unread" : num(item.main_version) > num(item.version) ? "updated" : undefined);

/** The read state of one post: from the feed, which says it of every post it holds; else from the two lists. */
export async function marksFor(nid: string, ref: string): Promise<Marks & { feed: FeedRead }> {
  const feed = await lookAtFeed(nid);
  const item = feed.rows.find((one) => isPost(one, ref));
  if (!item) return { ...(await markedPosts(nid)), feed };
  const mark = markIn(item);
  return { posts: mark ? [{ id: str(item.id), nr: num(item.nr), mark }] : [], more: false, feed };
}

/** The post's entry in the lists, by number or id. */
export const markOf = (marks: Marks, ref: string): Marks["posts"][number] | undefined => marks.posts.find((one) => one.id === ref || String(one.nr) === ref);

/**
 * The site refuses posts opened too quickly ("Sorry, too fast -- please wait a second and try again",
 * HTTP 200, so the kit does not wait by itself) and does nothing then: wait and send it again, for a
 * minute at most. Putting an unread mark back must not fail for this either.
 */
export async function patiently<T>(send: () => Promise<T>): Promise<T> {
  for (let waited = 0, pause = 1000; ; pause = Math.min(pause * 1.5, 6000)) {
    try {
      return await send();
    } catch (error) {
      if (!isAxiError(error) || error.code !== "RATE_LIMITED" || waited > 60_000) throw error;
      // Not all at the same moment again.
      const wait = pause * (0.75 + Math.random() / 2);
      waited += wait;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

/** The site's "The post you are looking for cannot be found" says which post, for a command that names two. */
export async function named<T>(nid: string, ref: string, read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (isAxiError(error) && error.code === "NOT_FOUND") fail("NOT_FOUND", `${labelOf(ref)} of class ${nid} cannot be found`, [`Run \`${BIN} feed ${classArg(nid)}\` to see the posts of the class with their numbers`]);
    throw error;
  }
}

/** `content.get` as it is: MARKS THE POST READ. A deleted post is NOT_FOUND; one without the parts every command reads is a changed site. */
export async function getPost(nid: string, ref: string): Promise<Dict> {
  const post = dict(await named(nid, ref, patiently(() => api.call("post-get", { body: { cid: ref, nid, student_view: null } }))));
  if (post.status === "deleted") fail("NOT_FOUND", `${labelOf(ref)} of class ${nid} was deleted`, [`Run \`${BIN} feed ${classArg(nid)}\` to see the posts of the class`]);
  expectRequires(site, "post-get: a post that is there", post, ["id:string", "type:string", "history[].subject:string", "history[].content:string", "config", "folders:array", "tags:array", "change_log[].type:string", "children:array"]);
  rememberPost(nid, post);
  return post;
}

export interface Opened<T = undefined> {
  post: Dict;
  /** The post had its unread mark when the command started. */
  wasUnread: boolean;
  /** In words: the post's read state after the read ("read", "unread (...)"). */
  readState: string;
  /** Read the post again (after a write, or when its answer was lost), keeping its read state the same way. */
  again: () => Promise<Dict>;
  /** The feed, when the read state came from it. */
  feed?: FeedRead;
  /** What `alongside` returned. */
  extra: T;
}

export interface OpenOptions<T> {
  /** Open it as the page does (`--mark-read`). */
  markRead?: boolean;
  /** The read states, when the command asked for them already. */
  marks?: Marks | Promise<Marks>;
  /** What did not happen when the post cannot be read without changing its mark. Default: "it was not read". */
  otherwise?: string;
  /** Gets the post and runs while the unread mark is put back (the names of its authors, for one). */
  alongside?: (post: Dict) => Promise<T>;
}

/** Open a post keeping its read state (see the comment at the top); a post whose mark would be lost is not opened. */
export async function openPost<T = undefined>(nid: string, ref: string, options: OpenOptions<T> = {}): Promise<Opened<T>> {
  const label = labelOf(ref);
  const extraOf = async (post: Dict): Promise<T> => (options.alongside ? options.alongside(post) : (undefined as T));
  const plain = async (readState: string): Promise<Opened<T>> => {
    const post = await getPost(nid, ref);
    return { post, wasUnread: false, readState, again: () => getPost(nid, str(post.id)), extra: await extraOf(post) };
  };
  if (options.markRead) return plain("read (opened with --mark-read, as the page opens a post)");

  const otherwise = options.otherwise ?? "it was not read";
  const keepsMark = (reason: string): never =>
    fail(site.errorCode, `${reason}: ${otherwise}`, ["Run the same command with --mark-read to read it anyway (it becomes read, as when the page opens it)"], { retry: "no: decide whether the post may become read" });
  const marks: Marks & { feed?: FeedRead } = await (options.marks ?? marksFor(nid, ref));
  const seen = marks.feed ? { feed: marks.feed } : {};
  const hit = markOf(marks, ref);
  if (!hit) {
    if (marks.more) keepsMark(`the site's list of unread posts of this class was cut short and does not hold ${label}, so whether it is unread is not known, and reading it could mark it read`);
    return { ...(await plain("read")), ...seen };
  }
  if (hit.mark === "updated") keepsMark(`${label} is marked updated (it changed since this account read it), and reading it would clear that mark, which the site has no way to put back`);

  const restore = (): Promise<unknown> => patiently(() => api.call("post-mark-unread", { body: { cid: hit.id } }));
  try {
    await restore();
  } catch (error) {
    if (!isAxiError(error) || error.code !== site.errorCode) throw error;
    keepsMark(`${label} is unread, and the site does not let this account mark posts unread in this class ("${siteMessage(error)}"), so reading it would mark it read for good`);
  }
  const readKeeping = async (): Promise<{ post: Dict; lost?: string; extra: T }> => {
    const post = await getPost(nid, hit.id);
    const [lost, extra] = await Promise.all([
      restore().then(
        () => undefined,
        (error: unknown) => {
          if (!isAxiError(error)) throw error;
          return `${error.code}: ${siteMessage(error)}`;
        },
      ),
      extraOf(post),
    ]);
    return { post, extra, ...(lost ? { lost } : {}) };
  };
  const { post, lost, extra } = await readKeeping();
  return {
    post,
    wasUnread: true,
    readState: lost
      ? `READ NOW: it was unread, and putting the unread mark back failed (${lost}); run \`${BIN} post-read mark-unread ${hit.id} ${classArg(nid)}\``
      : "unread (the tool marked it unread again after reading it)",
    again: async () => (await readKeeping()).post,
    extra,
    ...seen,
  };
}

/** The read-state line of a write the site itself marks the post read with (`what`: an edit, an answer, a followup). */
export const readByWrite = (opened: Pick<Opened, "wasUnread">, at: string, what: string): string =>
  opened.wasUnread ? `${at} was unread and is read now: the site marks a post read when ${what} is saved on it, as on the page` : `${at} is read (saving ${what} marks a post read, as on the page)`;

/** `read` of a write plan: the state the plan read already the first time, a fresh read after (when the write's answer was lost). */
export function firstThen(first: State, again: () => Promise<State>): () => Promise<State> {
  let used = false;
  return async () => {
    if (!used) {
      used = true;
      return first;
    }
    return again();
  };
}

// ---------------------------------------------------------------------------------------------
// The parts of a post

/** The text of today of a post or an answer: the newest entry of its history. */
export const current = (item: Dict): Dict => dict(dicts(item.history)[0]);
/** The number of versions: the `revision` an edit is saved on. */
export const versions = (item: Dict): number => num(item.history_size) || dicts(item.history).length;

export const subjectOf = (post: Dict): string => preview(htmlText(str(current(post).subject)), 80);
/** `@59 "Its summary" in class <nid>`: how a write names the post it is about. */
export const postName = (post: Dict, nid: string): string => `@${num(post.nr)} "${subjectOf(post)}" in class ${nid}`;

export const answerOf = (post: Dict, slot: "i_answer" | "s_answer"): Dict | undefined => dicts(post.children).find((child) => child.type === slot);

/** The followups of a post with the page's numbering: `f1`, `f2`, and `if1` for those only instructors see (`@59_f1`, `@59_if1`). */
export function numberedFollowups(post: Dict): Array<{ ref: string; item: Dict }> {
  let plain = 0;
  let only = 0;
  return dicts(post.children)
    .filter((child) => child.type === "followup")
    .map((item) => ({ ref: dict(item.config).ionly ? `if${++only}` : `f${++plain}`, item }));
}

/** The replies of a followup, as the page lists them. */
export const repliesOf = (followup: Dict): Dict[] => dicts(followup.children).filter((child) => child.type === "feedback");

/** Tags of a post (`no_history`: the history is hidden; `pin`: pinned in the feed). */
export const tagsOf = (post: Dict): string[] => strings(post.tags);

// ---------------------------------------------------------------------------------------------
// Who sees a post: `config.feed_groups`, a comma list of ids ("" or absent: the entire class)

export const audienceIds = (post: Dict): string[] => str(dict(post.config).feed_groups).split(",").filter(Boolean);

/** The id of the class group a post was sent to (`<group>_<class>`), when it went to one; a private post lists people and `instr_<class>`. */
export function groupIdOf(post: Dict): string | undefined {
  const ids = audienceIds(post);
  const only = ids[0];
  return ids.length === 1 && only !== undefined && only.includes("_") && !only.startsWith("instr_") ? only : undefined;
}

/** Who sees the post, in the page's words; `groups` and `people` name the ids (one without a name shows its id). */
export function audienceWords(post: Dict, nid: string, groups: Array<{ id: string; name: string }> = [], people: ReadonlyMap<string, { name: string }> = new Map()): string {
  const ids = audienceIds(post);
  if (!ids.length) return post.status === "private" ? "private: only the author" : "Entire Class";
  const group = groupIdOf(post) ?? (ids.length === 1 ? groups.find((one) => one.id === ids[0])?.id : undefined);
  if (group) return `Class Group: ${groups.find((one) => one.id === group)?.name ?? group}`;
  // The page adds the author to the recipients; it shows the others ("Instructors", the chosen people).
  const author = str(dict(dicts(post.history).at(-1)).uid);
  const names = ids.filter((id) => id !== author).map((id) => (id === `instr_${nid}` ? "Instructors" : (people.get(id)?.name ?? groups.find((one) => one.id === id)?.name ?? `user ${id}`)));
  return `private: ${names.join(", ") || "only the author"}`;
}

// ---------------------------------------------------------------------------------------------
// Sending a post back as it is (an edit carries the whole post)

/**
 * The values of an edit (`content.update`) that leave the post's audience as it is (seen live):
 * `visibility: "all"` for the entire class (it would make a private post public), the group's id for a
 * group post (without it the post loses the group's name among its folders), and for a private post its
 * recipients in `config.feed_groups` with no `visibility`.
 */
export function keptAudience(post: Dict): Dict {
  const group = groupIdOf(post);
  if (group) return { config: {}, visibility: group };
  const ids = audienceIds(post);
  return ids.length || post.status === "private" ? { config: { feed_groups: ids.join(",") } } : { config: {}, visibility: "all" };
}

/**
 * The reading-list values of an edit that keep the post's reading list as it is. An edit always says
 * whether the post is on the list: `must_read: false` takes it off, with its end time and its "read
 * before posting" rule (seen live, 2026-12-22), so an edit about something else sends the stored state back.
 */
export function keptReadingList(post: Dict): Dict {
  const config = dict(post.config);
  if (config.must_read !== true) return { must_read: false };
  const until = num(config.must_read_expire);
  return {
    must_read: true,
    ...(config.must_read_to_post === true ? { must_read_to_post: true } : {}),
    ...(until > 0 ? { must_read_expire: until } : { must_read_reset: true }),
  };
}
