import { flagString, usage, type FlagSpec, type Parsed } from "axi-site-kit";
import { when } from "./piazza.ts";

/**
 * A span of time as a user gives it: `--since` and `--until`, each a date (`2026-12-20`), a date and a
 * time (`2026-12-20 14:30`, with an offset such as `+03:00` when it is not UTC) or an age (`2d`, `3h`,
 * `45m`, `1w`: that long ago). Dates are UTC days, like every time this tool prints.
 */

export interface Span {
  since?: number;
  until?: number;
}

const HOW = "a date (2026-12-20), a date and time (\"2026-12-20 14:30\", UTC or with an offset such as +03:00), or an age (45m, 3h, 2d, 1w)";
export const SPAN_FLAGS: FlagSpec[] = [
  { name: "since", type: "string", value: "<date|age>", desc: `Only posts from then on: ${HOW}` },
  { name: "until", type: "string", value: "<date|age>", desc: "Only posts up to then, in the same forms; a date means the end of that day" },
];

const UNIT: Record<string, number> = { m: 6e4, h: 36e5, d: 864e5, w: 7 * 864e5 };

function moment(text: string, flag: string, end: boolean): number {
  const given = text.trim();
  const age = /^(\d{1,6})\s*([mhdw])$/i.exec(given);
  if (age) return Date.now() - Number(age[1]) * (UNIT[(age[2] as string).toLowerCase()] as number);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|UTC|[+-]\d{2}:?\d{2})?)?$/i.exec(given);
  if (!m) return usage(`--${flag} takes ${HOW}, not '${text}'`, [`Example: --${flag} 2d`]);
  const [, y, mo, d, h, mi, s, zone] = m;
  const offset = !zone || /^(z|utc)$/i.test(zone) ? "Z" : zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone;
  const time = Date.parse(`${y}-${mo}-${d}T${h ?? "00"}:${mi ?? "00"}:${s ?? "00"}${offset}`);
  // Date.parse takes 31 February for 3 March: a day that does not come back is no day.
  if (Number.isNaN(time) || new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDate() !== Number(d)) return usage(`--${flag}: '${text}' is not a real date`);
  return end && h === undefined ? time + 864e5 - 1 : time;
}

/** The span the user gave, or undefined for none. */
export function spanOf(parsed: Parsed): Span | undefined {
  const from = flagString(parsed, "since");
  const to = flagString(parsed, "until");
  if (from === undefined && to === undefined) return undefined;
  const span: Span = { ...(from === undefined ? {} : { since: moment(from, "since", false) }), ...(to === undefined ? {} : { until: moment(to, "until", true) }) };
  if (span.since !== undefined && span.until !== undefined && span.since > span.until) usage(`--since ${from} is after --until ${to}: no post can match`);
  return span;
}

export const inSpan = (time: number, span: Span | undefined): boolean => !span || (time >= (span.since ?? Number.NEGATIVE_INFINITY) && time <= (span.until ?? Number.POSITIVE_INFINITY));

/** `since 2026-12-20 00:00 UTC, until ...`: the span as it was read. */
export const spanWords = (span: Span | undefined): string => [span?.since === undefined ? "" : `since ${when(span.since)}`, span?.until === undefined ? "" : `until ${when(span.until)}`].filter(Boolean).join(", ");

/** The flags again, for the command of the next rows. */
export const spanArgs = (parsed: Parsed): string => ["since", "until"].map((name) => (flagString(parsed, name) === undefined ? "" : ` --${name} ${JSON.stringify(flagString(parsed, name))}`)).join("");
