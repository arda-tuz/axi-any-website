import { dict, isAxiError, num, sealCursor, unsealCursor, type Dict } from "axi-site-kit";
import { noPost } from "../../one-post.ts";
import { pause, whyStopped } from "../../pace.ts";
import { keepPage, keptPage } from "../../place.ts";
import { site } from "../../site.ts";
import { hiddenComments, talk, type Comment, type Talk } from "../../talk.ts";
import { readHiddenByAuthor, readPage, type Sort } from "./api.ts";

/**
 * Reads the comments of a post page by page. A page holds conversations: a comment and the first of its
 * replies. The rest of a conversation is behind a cursor of its own, or on the page of the comment itself;
 * `--all` gets both. Below the last page X keeps what it calls probable spam behind one more cursor.
 */
export type Section = "" | "probable spam" | "hidden by the author";
export interface Row extends Comment {
  section: Section;
}
export interface Request {
  sort: Sort;
  after?: string | undefined;
  /** Rows to print, nested replies included; undefined: one page of X. */
  limit: number | undefined;
  all: boolean;
}
export interface Read {
  rows: Row[];
  /** The post itself; only the first page holds it. */
  post?: Dict | undefined;
  /** Replies to the post that X counts. */
  counted: number;
  /** Comments on the post itself that were printed so far, those of earlier calls too. */
  seen: number;
  /** The author's next post of a thread is a reply too, and X counts it. */
  own: number;
  next?: string | undefined;
  /** Comments with replies that were not read, because of `stopped`. */
  unread: string[];
  requests: number;
  stopped?: string;
  /** The last page names no place below it and does not say that the list ends. */
  open?: boolean;
  /** When X sent the page on which these rows begin, if an earlier run had kept it. */
  keptFrom?: string;
}

/** X allows 300 of these requests in 15 minutes, for the owner's browser and this tool together: one command takes at most half. */
const REQUESTS_MAX = 150;

/** Where a list goes on: section, rows of that page that were printed, comments printed so far, X's count, own replies, and the page: X's cursor, or the name under which it is kept here. */
interface Mark {
  section: "m" | "s";
  skip: number;
  seen: number;
  counted: number;
  own: number;
  cursor: string;
  kept?: string | undefined;
}
const listOf = (id: string, sort: Sort): string => `comments ${id} ${sort}`;
const write = (list: string, mark: Mark): string => sealCursor(site, list, [mark.section, mark.skip, mark.seen, mark.counted, mark.own, mark.kept ? `k${mark.kept}` : `x${mark.cursor}`].join("."));
function parse(list: string, after: string | undefined): Mark {
  if (after === undefined) return { section: "m", skip: 0, seen: 0, counted: 0, own: 0, cursor: "" };
  const [section, skip, seen, counted, own, ...rest] = unsealCursor(site, list, after).split(".");
  const place = rest.join(".");
  return { section: section as "m" | "s", skip: Number(skip), seen: Number(seen), counted: Number(counted), own: Number(own), ...(place.startsWith("k") ? { cursor: "", kept: place.slice(1) } : { cursor: place.slice(1) }) };
}

export const repliesOf = (row: Row): number => num(dict(row.post?.counts).reply_count);
/** Replies to a comment that X counts and that are not among the rows. */
export function missingReplies(rows: Row[]): Row[] {
  const shown = new Map<string, number>();
  for (const row of rows) shown.set(row.answers, (shown.get(row.answers) ?? 0) + 1);
  return rows.filter((row) => repliesOf(row) > (shown.get(row.id) ?? 0));
}

/** Every reply under the comment it answers, with its level; what answers a post nobody shows stays where X put it. */
function arrange(rows: Row[], root: string): Row[] {
  const known = new Set(rows.map((row) => row.id));
  const under = new Map<string, Row[]>();
  let head = root;
  for (const row of rows) {
    if (row.level === 1) head = row.id;
    const parent = row.answers !== row.id && known.has(row.answers) ? row.answers : row.level === 1 ? root : head;
    under.set(parent, [...(under.get(parent) ?? []), row]);
  }
  const out: Row[] = [];
  const walk = (id: string, level: number): void => {
    for (const row of under.get(id) ?? []) {
      // Below a cut a reply can stand without the comment it answers: that one was printed by the run above.
      const own = level === 1 ? Math.max(1, row.answers === root ? 1 : row.level) : level;
      out.push({ ...row, level: own });
      walk(row.id, own + 1);
    }
  };
  walk(root, 1);
  return out;
}

export async function readComments(id: string, wanted: Request): Promise<Read> {
  const list = listOf(id, wanted.sort);
  const mark = parse(list, wanted.after);
  const kept = mark.kept === undefined ? undefined : keptPage(mark.kept);
  const out: Read = { rows: [], counted: mark.counted, seen: mark.seen, own: mark.own, unread: [], requests: 0 };
  const known = new Set<string>([id]);
  const ask = async (focal: string, cursor: string | null, sort: Sort = "relevant"): Promise<Talk> => {
    if (out.requests) await pause();
    out.requests++;
    return talk(await readPage(focal, cursor, sort), focal);
  };
  /** Runs one step of a long read; false when X's limit, or this tool's own, ended the read. */
  const may = async (step: () => Promise<void>): Promise<boolean> => {
    if (out.stopped) return false;
    if (out.requests >= REQUESTS_MAX) {
      out.stopped = `${REQUESTS_MAX} requests are enough for one command: X allows 300 in 15 minutes, the owner's browser included`;
      return false;
    }
    try {
      await step();
      return true;
    } catch (error) {
      if (!isAxiError(error) || error.code !== "RATE_LIMITED" || !out.rows.length) throw error;
      out.stopped = whyStopped(error);
      return false;
    }
  };
  const fresh = (rows: Comment[], section: Section): Row[] => rows.filter((row) => !known.has(row.id) && known.add(row.id)).map((row) => ({ ...row, section }));

  /** The replies that the page left out, to the last level. */
  const complete = async (begun: Row[], more: Talk["more"], section: Section): Promise<Row[]> => {
    const rows = [...begun];
    /** New replies go below the ones that are there; `arrange` puts each under the comment it answers. */
    const insert = (found: Row[], below: string): void => {
      const under = new Set([below]);
      let at = rows.findIndex((row) => row.id === below);
      for (let i = at + 1; i < rows.length && (rows[i] as Row).level > 1; i++) {
        if (!under.has((rows[i] as Row).answers)) continue;
        under.add((rows[i] as Row).id);
        at = i;
      }
      rows.splice(at + 1, 0, ...found.map((row) => ({ ...row, level: Math.max(2, row.level) })));
    };
    for (const { comment, cursor } of more) {
      let next: string | undefined = cursor;
      let last = comment;
      while (next) {
        const from: string = next;
        next = undefined;
        await may(async () => {
          const page = await ask(id, from);
          const found = fresh([...page.below, ...page.comments], section);
          insert(found, last);
          last = found.at(-1)?.id ?? last;
          next = found.length ? page.more[0]?.cursor : undefined;
        });
      }
    }
    const opened = new Set<string>();
    for (;;) {
      const open = missingReplies(rows).filter((row) => !opened.has(row.id));
      const comment = open[0];
      if (!comment) break;
      if (out.stopped) {
        out.unread.push(...open.map((row) => row.id));
        break;
      }
      let cursor: string | null = null;
      let place = section;
      for (;;) {
        let page: Talk | undefined;
        const from: string | null = cursor;
        if (!(await may(async () => void (page = await ask(comment.id, from)))) || !page) break;
        opened.add(comment.id);
        const found = fresh([...page.below, ...page.comments], place);
        insert(found, comment.id);
        const next: string | undefined = page.page.ended || !found.length ? undefined : page.page.bottom;
        if (!next && page.page.hidden) place = "probable spam";
        cursor = next ?? page.page.hidden ?? null;
        if (!cursor || cursor === from) break;
      }
      if (out.stopped) opened.delete(comment.id);
    }
    return rows;
  };

  let { section, skip } = mark;
  let cursor = kept ? (kept.cursor ?? "") : mark.cursor;
  const limit = wanted.all ? Number.POSITIVE_INFINITY : wanted.limit;
  const goOn = (at: { skip: number; kept?: string }): string => write(list, { section, seen: out.seen, counted: out.counted, own: out.own, cursor, ...at });
  let answer: unknown;
  let old = kept;
  if (kept) out.keptFrom = kept.at;
  for (;;) {
    let page: Talk | undefined;
    if (old) page = talk((answer = old.answer), id);
    else if (!(await may(async () => {
      if (out.requests) await pause();
      out.requests++;
      page = talk((answer = await readPage(id, cursor || null, wanted.sort)), id);
    })) || !page) {
      out.next = goOn({ skip });
      break;
    }
    const at = old?.at;
    old = undefined;
    for (const row of page.below) known.add(row.id);
    if (!cursor && !at) {
      if (!page.focal?.post) return noPost(id, page.focal?.why);
      out.post = page.focal.post;
      out.counted = num(dict(out.post.counts).reply_count);
      out.own = page.below.filter((row) => row.answers === id).length;
    }
    const label: Section = section === "s" ? "probable spam" : "";
    for (const row of page.comments.slice(0, skip)) known.add(row.id);
    const begun: Row[] = [];
    let place = skip;
    for (; place < page.comments.length; place++) {
      const row = page.comments[place] as Comment;
      if (known.has(row.id)) continue;
      if (limit !== undefined && out.rows.length + begun.length >= limit) break;
      begun.push(...fresh([row], label));
    }
    const cut = place < page.comments.length;
    const mine = new Set(begun.map((row) => row.id));
    out.seen += begun.filter((row) => row.level === 1).length;
    // Enter the rows first: at a limit they are the answer.
    const start = out.rows.length;
    out.rows.push(...begun);
    if (wanted.all) out.rows.splice(start, begun.length, ...(await complete(begun, page.more.filter((m) => mine.has(m.comment)), label)));
    if (cut) {
      out.next = goOn({ skip: place, kept: keepPage(cursor || null, answer, at) });
      break;
    }
    const bottom = page.page.ended || !page.comments.length || page.page.bottom === cursor ? undefined : page.page.bottom;
    const next = bottom ?? page.page.hidden;
    if (!next || next === cursor) {
      out.open = page.page.open;
      break;
    }
    if (!bottom) section = "s";
    cursor = next;
    skip = 0;
    if (limit === undefined ? out.rows.length > 0 : out.rows.length >= limit) {
      out.next = goOn({ skip });
      break;
    }
  }
  if (wanted.all && !out.next) {
    await may(async () => {
      const hidden = await hiddenByAuthor(id);
      out.requests += hidden.requests;
      const rows = fresh(hidden.rows, "hidden by the author");
      out.seen += rows.filter((row) => row.answers === id).length;
      out.rows.push(...rows);
    });
  }
  out.rows = arrange(out.rows, id);
  return out;
}

/** The comments the author of the post hid. */
export async function hiddenByAuthor(id: string): Promise<{ rows: Row[]; requests: number }> {
  const { comments, requests } = await hiddenComments((cursor) => readHiddenByAuthor(id, cursor), id);
  return { rows: comments.map((row) => ({ ...row, section: "hidden by the author" })), requests };
}
