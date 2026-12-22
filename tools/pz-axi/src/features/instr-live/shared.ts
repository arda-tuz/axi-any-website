import { dict, dicts, num, str, type Dict } from "axi-site-kit";
import { api } from "../../api.ts";
import { needInstructor, type ClassPage } from "../../class-page.ts";
import { BIN, htmlText, when } from "../../piazza.ts";
import { classArg } from "../../post.ts";
import { preview } from "../../text.ts";

/** What the commands of the instr-live group share: the Live Q&A sessions and their questions as the site answers them. */

// ---------------------------------------------------------------------------------------------
// Sessions: `{sessions: {l0: {id, uid, start, end}, ...}, current: "l1"}`, the same object in the class
// page (`feed_prefetch.live`), the live feed (`live`) and the answer of `network.set_live_state`.

export interface Session {
  id: string;
  /** ISO time. */
  start: string;
  /** When it is set to stop by itself, epoch ms (a session stopped by hand keeps it). */
  end: number;
}

export interface Sessions {
  all: Session[];
  /** The running session. */
  running?: Session;
}

export function sessionsOf(value: unknown): Sessions {
  const live = dict(value);
  const all = Object.entries(dict(live.sessions))
    .map(([key, one]) => ({ id: str(dict(one).id, key), start: str(dict(one).start), end: num(dict(one).end) }));
  const current = str(live.current);
  return { all, ...(current ? { running: all.find((one) => one.id === current) ?? { id: current, start: "", end: 0 } } : {}) };
}

/** "l3" -> 3, the order of the sessions. */
export const sessionNumber = (id: string): number => Number.parseInt(id.slice(1), 10) || 0;

export const sessionWords = (one: Session): string => `${one.id}${one.start ? `, started ${when(one.start)}` : ""}${one.end ? `, set to stop ${when(one.end)}` : ""}`;

/** Hosting a session is the instructors'. */
export const needHost = (page: ClassPage, what: string): void => needInstructor(page, what, `Run \`${BIN} class-extra live ${classArg(page.nid)}\` for the Live Q&A feed as a student sees it`);

// ---------------------------------------------------------------------------------------------
// The live feed

export interface LiveFeed {
  /** In the page's order: the running session first, then the ended ones from the newest; in a session by `sessionOrder`. */
  items: Dict[];
  sessions: Sessions;
  more: boolean;
}

/** The session a live question belongs to (its id). */
export const sessionOf = (item: Dict): string => str(item.live) || str(item.l);

/** The order of the page in one session: open upvotes first, then by upvotes, then the newest. */
const sessionOrder = (a: Dict, b: Dict): number =>
  Number(Boolean(a.live_closed)) - Number(Boolean(b.live_closed)) || num(b.upvotes) - num(a.upvotes) || new Date(str(b.updated)).getTime() - new Date(str(a.updated)).getTime();

/** The live feed; the account's saved feed order is not asked for, because the order of the page here is its own. */
export async function liveFeed(nid: string): Promise<LiveFeed> {
  const answer = dict(await api.call("posts-filter", { body: { nid, sort: "date_desc", live: 1 } }));
  const sessions = sessionsOf(answer.live);
  const rank = (item: Dict): number => (sessionOf(item) === sessions.running?.id ? Number.MAX_SAFE_INTEGER : sessionNumber(sessionOf(item)));
  return { items: dicts(answer.feed).sort((a, b) => rank(b) - rank(a) || sessionOrder(a, b)), sessions, more: answer.more === true };
}

/** The live question the caller named, by number or id. */
export const findQuestion = (feed: LiveFeed, ref: string): Dict | undefined => feed.items.find((item) => str(item.id) === ref || String(num(item.nr)) === ref);

export const upvotesText = (n: number): string => (n === 1 ? "1 upvote" : `${n} upvotes`);
export const subjectOf = (item: Dict): string => preview(htmlText(str(item.subject)), 80);
