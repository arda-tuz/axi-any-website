import { cachedReadAt, keptParts } from "./invocation.ts";
import type { Output } from "./command.ts";
import { ImpossibleOutput } from "./errors.ts";
import { noteRows } from "./trail.ts";

/** A count or a position is a whole number that is not negative; anything else did not come from a working answer. */
function whole(value: number, what: string): void {
  if (!Number.isInteger(value) || value < 0) throw new ImpossibleOutput(`${what} is ${String(value)}, which is not a count`);
}

/**
 * The snapshot vocabulary. Nothing stays open between two commands, so every output has to carry
 * what a browser shows around the content: which list this is, how much of it is on screen, what
 * is above and below, how fresh it is, what can be done here and what cannot, and what an action
 * changed. Every site CLI uses these helpers, so an agent that has learned one of them reads all
 * of them. docs/output-vocabulary.md shows each element with an example.
 */

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export { plural };

/** `view`: what this list is and in which order, in the page's own words. */
export function view(what: string, order?: string): string {
  return order ? `${what}, ${order}` : what;
}

/** `count`: how many are shown out of how many there are. With no total from the site, it says so. */
export function count(shown: number, total: number | undefined, noun: string, many = `${noun}s`): string {
  whole(shown, "the number of rows shown");
  if (total === undefined) return `${plural(shown, noun, many)} shown (the site gives no total)`;
  whole(total, "the total the site gave");
  if (shown > total) throw new ImpossibleOutput(`${plural(shown, noun, many)} to show, but the site says there are ${total} in all`);
  return `${shown} of ${plural(total, noun, many)}`;
}

/** `showing`: the position of the rows in the whole list and what lies above and below them. */
export function showing(offset: number, shown: number, total: number | undefined): string {
  whole(offset, "the position in the list");
  whole(shown, "the number of rows shown");
  if (total !== undefined) {
    whole(total, "the total the site gave");
    if (offset + shown > total && shown > 0) throw new ImpossibleOutput(`rows ${offset + 1} to ${offset + shown} to show, but the site says there are ${total} in all`);
  }
  if (shown === 0) return total === undefined || total === 0 ? "nothing: the list is empty" : `nothing: row ${offset + 1} is past the end of the ${total} rows`;
  const first = offset + 1;
  const last = offset + shown;
  if (total === undefined) return `rows ${first} to ${last}; ${offset === 0 ? "this is the top" : `${offset} above`}; the site gives no total, so there may be more below`;
  if (offset === 0 && last >= total) return `all ${plural(total, "row")}: this is the whole list`;
  const above = offset === 0 ? "this is the top" : `${offset} above`;
  const below = last >= total ? "this is the end" : `${total - last} below`;
  return `rows ${first} to ${last} of ${total}; ${above}, ${below}`;
}

/** A definitive empty state: the command worked and the answer is "none", with the scope it looked in. */
export function empty(noun: string, scope?: string, many = `${noun}s`): string {
  return scope ? `0 ${many} ${scope}` : `0 ${many}`;
}

const secondsAgo = (at: Date): number => Math.max(0, Math.round((Date.now() - at.getTime()) / 1000));
/** The stamps this run printed for "what was read", with their notes: a view stamped before the last answer came is stamped again (see `restamp`). */
const stamps = new Map<string, string | undefined>();

/**
 * `as_of`: when the site was read. A snapshot ages; this is how the reader sees how much. With no
 * argument it is now, unless an answer of this run came from the tool's own cache. When all of
 * them did, it is when the site sent the oldest, and it says so. When the site answered the rest
 * just now, the time is now and the kept part is named with its age: the view is as fresh as what
 * was read for it, not as old as a side answer.
 */
export function asOf(when?: Date, note?: string): string {
  const cached = when === undefined ? cachedReadAt() : undefined;
  const parts = cached ? keptParts() : [];
  const whole = parts.length ? undefined : cached;
  const iso = (whole ?? when ?? new Date()).toISOString();
  const stamp = `${iso.slice(0, 10)} ${iso.slice(11, whole ? 19 : 16)} UTC`;
  const age = whole
    ? `kept by this tool for ${secondsAgo(whole)} s (add --fresh to ask the site again)`
    : parts.length
      ? `except ${parts.map(({ operation, at }) => `${operation || "one answer"}, kept by this tool for ${secondsAgo(at)} s`).join("; ")} (--fresh asks for it again)`
      : undefined;
  const notes = [age, note].filter(Boolean);
  const out = notes.length ? `${stamp}, ${notes.join(", ")}` : stamp;
  if (when === undefined) stamps.set(out, note);
  return out;
}

/** The `as_of` of a finished output: stamped now that every answer is in; a time the command chose itself stays. */
export function restamp(given: unknown): unknown {
  if (!cachedReadAt()) return given;
  if (given === undefined) return asOf();
  return typeof given === "string" && stamps.has(given) ? asOf(undefined, stamps.get(given)) : given;
}

export interface Truncated {
  text: string;
  truncated: boolean;
  total: number;
}

/** Cut long text, say how long it really is, and leave the hint for the escape hatch to the caller's `help`. */
export function truncate(text: string, max: number): Truncated {
  if (text.length <= max) return { text, truncated: false, total: text.length };
  return { text: `${text.slice(0, max).trimEnd()}\n... (truncated, ${text.length} chars total)`, truncated: true, total: text.length };
}

/** The help line that goes with a truncated field: the exact command that shows all of it. */
export function fullHint(command: string, field: string, total: number): string {
  return `Run \`${command}\` for the complete ${field} (${total} chars)`;
}

export interface Action {
  /** What it does, in the page's words. */
  action: string;
  /** The exact command; values the agent must supply are written as `<placeholders>`. */
  command: string;
}

/**
 * `actions` and `unavailable`: what can be done on this item in its present state, each with the
 * command that does it, and what the page would not offer this account here, with the reason.
 * Offer only what makes sense now: a followed item offers "unfollow", not "follow".
 */
export function moves(actions: Action[], unavailable: string[] = []): Output {
  const out: Output = { actions: actions.length ? actions : "none: nothing can be done on this item" };
  if (unavailable.length) out.unavailable = unavailable;
  return out;
}

/** One line, bounded, for a state value or a table cell. */
export function preview(text: string, max = 70): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat || "(empty)";
  return `${flat.slice(0, max).trimEnd()}... (${flat.length} chars)`;
}

/** Everything about an item that a command can change, flat and in the words its view prints. */
export type State = Record<string, string>;

export interface Change {
  what: string;
  before: string;
  after: string;
}

/** What differs between two states, in the order of the later one. "-" stands for "was not there" or "is gone". */
export function diffState(before: State, after: State): Change[] {
  const changes: Change[] = [];
  for (const [what, value] of Object.entries(after)) {
    const was = before[what];
    if (was !== value) changes.push({ what, before: was ?? "-", after: value });
  }
  for (const [what, value] of Object.entries(before)) if (!(what in after)) changes.push({ what, before: value, after: "-" });
  return changes;
}

/** `changed`: the difference the site itself reports after a write, or a plain statement that there is none. */
export function changed(changes: Change[], nothing: string): Output {
  return { changed: changes.length ? changes : nothing };
}

/** What a browser shows around a list: its address, the tabs beside it, and what a click on a row does. */
export interface Surroundings {
  /** The address of the page that shows the same, for the user and for a browser that has to go on from here. */
  page?: string;
  /** The views beside this one, this one marked, with the command that opens them: "For you (this one), Following, AI: `x feed --tab <name>`". */
  tabs?: string;
  /** What opens a row: a ready command with a `<placeholder>` for the row's column, or "nothing: <why>". */
  open?: string;
}
const around = ({ page, tabs }: Surroundings): Output => ({ ...(page ? { page } : {}), ...(tabs ? { tabs } : {}) });
/** `open` as it is printed: a command stands in backticks, a "nothing: ..." as it is. */
export const opens = (open: string | undefined): Output => (open ? { open: open.startsWith("nothing") || open.includes("`") ? open : `\`${open}\`` } : {});

/** The head of a view that is no plain list (an item, a group of lists): `view`, `page`, `tabs`, `as_of`. */
export const head = (what: string, surroundings: Surroundings = {}): Output => ({ view: what, ...around(surroundings), as_of: asOf() });

export interface ListView<Row> extends Surroundings {
  /** Key of the rows in the output and the noun for counts: "books". */
  name: string;
  noun: string;
  /** Its plural, where it is not the noun with an s: "classes". */
  nouns?: string;
  /** What this list is and its order: `view("books in the catalogue", "newest first")`. */
  view: string;
  rows: Row[];
  /** How many the site has in all, when it says so. */
  total: number | undefined;
  offset: number;
  /** How many rows were asked for: how far up the rows above begin. Default: as many as are shown. */
  limit?: number;
  /** For the empty state: the scope that was looked in, e.g. `match "dune"`. */
  emptyScope?: string;
  /** The command that shows the next rows, without `--offset`; the helper appends it. */
  moreCommand?: string;
  /** Next steps that follow from this list. */
  help?: string[];
  /** Members that go between `showing` and the rows (totals, filters in effect). */
  extra?: Output;
}

/**
 * A list as every site CLI prints it: `view`, `as_of`, `count`, `showing`, the rows (or a
 * definitive empty state), and `help` with the exact command for the rows below when there are any.
 */
export function listView<Row>(list: ListView<Row>): Output {
  const out: Output = head(list.view, list);
  const shown = list.rows.length;
  if (list.total !== undefined) whole(list.total, "the total the site gave");
  if (list.total !== undefined && shown > 0 && list.offset + shown > list.total) {
    throw new ImpossibleOutput(`${plural(shown, list.noun, list.nouns)} at position ${list.offset + 1}, but the site says there are ${list.total} in all`);
  }
  if (shown === 0 && list.offset === 0) {
    out[list.name] = empty(list.noun, list.emptyScope, list.nouns);
    if (list.extra) Object.assign(out, list.extra);
    if (list.help?.length) out.help = list.help;
    return out;
  }
  out.count = count(shown, list.total, list.noun, list.nouns);
  out.showing = showing(list.offset, shown, list.total);
  if (list.extra) Object.assign(out, list.extra);
  if (shown) Object.assign(out, opens(list.open));
  out[list.name] = shown === 0 ? empty(list.noun, "at this position", list.nouns) : list.rows;
  const help = [...(list.help ?? [])];
  const end = list.offset + shown;
  const goesOn = Boolean(list.moreCommand) && shown > 0 && (list.total === undefined || end < list.total);
  const up = Math.max(0, list.offset - (list.limit ?? shown));
  const above = list.moreCommand && list.offset > 0 ? `${list.moreCommand}${up ? ` --offset ${up}` : ""}` : undefined;
  noteRows(list.view, list.rows, goesOn ? `${list.moreCommand} --offset ${end}` : undefined, { above });
  if (above) help.unshift(`Run \`${above}\` for the rows above`);
  if (goesOn) {
    const rest = list.total === undefined ? "the rows below" : `the ${list.total - end} below`;
    help.unshift(`Run \`${list.moreCommand} --offset ${end}\` for ${rest}`);
  }
  if (help.length) out.help = help;
  return out;
}

/**
 * `showing` for a list the site pages by a cursor: no row number is known, only whether these
 * rows start at the top and whether there are more below.
 */
export function showingFrom(shown: number, fromTop: boolean, more: boolean): string {
  whole(shown, "the number of rows shown");
  if (shown === 0) return fromTop ? "nothing: the list is empty" : "nothing: there are no rows below the cursor";
  if (fromTop) return more ? `the first ${plural(shown, "row")}; this is the top, more below` : `all ${plural(shown, "row")}: this is the whole list`;
  return more ? `${plural(shown, "row")} below the cursor; more above and below` : `${plural(shown, "row")} below the cursor; more above, this is the end`;
}

export interface CursorView<Row> extends Surroundings {
  /** Key of the rows in the output and the noun for counts: "posts". */
  name: string;
  noun: string;
  /** Its plural, where it is not the noun with an s: "classes". */
  nouns?: string;
  view: string;
  rows: Row[];
  /** How many the site has in all, when it says so. */
  total?: number | undefined;
  /** The cursor this run started below (`--after`); absent: from the top. */
  after?: string | undefined;
  /** The cursor of the rows below these, as the site gave it; absent or empty: this is the end. */
  next?: string | undefined;
  emptyScope?: string;
  /** The command that shows the next rows, without `--after`; the helper appends it with the cursor. */
  moreCommand?: string;
  help?: string[];
  extra?: Output;
}

/** A cursor as a shell word: as it is when it is plain, else quoted. */
const shellWord = (text: string): string => (/^[\w.:=+/@%-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`);

/**
 * `listView()` for a list the site pages by a cursor: `view`, `as_of`, `count`, `showing`, the
 * rows (or a definitive empty state) and, when the site gave a cursor for more, the exact command
 * for the rows below.
 */
export function cursorView<Row>(list: CursorView<Row>): Output {
  const out: Output = head(list.view, list);
  const shown = list.rows.length;
  const fromTop = list.after === undefined || list.after === "";
  const more = list.next !== undefined && list.next !== "";
  if (list.total !== undefined) {
    whole(list.total, "the total the site gave");
    if (shown > list.total) throw new ImpossibleOutput(`${plural(shown, list.noun, list.nouns)} to show, but the site says there are ${list.total} in all`);
  }
  if (shown === 0 && fromTop) {
    out[list.name] = empty(list.noun, list.emptyScope, list.nouns);
    if (list.extra) Object.assign(out, list.extra);
    if (list.help?.length) out.help = list.help;
    return out;
  }
  out.count = count(shown, list.total, list.noun, list.nouns);
  out.showing = showingFrom(shown, fromTop, more);
  if (list.extra) Object.assign(out, list.extra);
  if (shown) Object.assign(out, opens(list.open));
  out[list.name] = shown === 0 ? empty(list.noun, "below the cursor", list.nouns) : list.rows;
  const help = [...(list.help ?? [])];
  const below = list.moreCommand && more ? `${list.moreCommand} --after ${shellWord(list.next as string)}` : undefined;
  noteRows(list.view, list.rows, below, { above: fromTop ? undefined : list.moreCommand, after: list.after, next: list.next });
  if (!fromTop && list.moreCommand) help.unshift(`Run \`${list.moreCommand}\` to read again from the top`);
  if (below) help.unshift(`Run \`${below}\` for the rows below`);
  if (help.length) out.help = help;
  return out;
}

/** Keep the columns a caller asked for with `--fields`, always keeping the ones a row is useless without. */
export function pickFields<Row extends Record<string, unknown>>(rows: Row[], fields: string[], always: readonly string[]): Array<Record<string, unknown>> {
  const keep = [...new Set([...always, ...fields])];
  return rows.map((row) => Object.fromEntries(keep.filter((key) => key in row).map((key) => [key, row[key]])));
}
