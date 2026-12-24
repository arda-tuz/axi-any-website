import { dict, dicts, type Dict } from "axi-site-kit";

/**
 * A day in a filter means the day of this computer, as on the page. The official API counts days in UTC, `today` too: at one in the
 * morning in Istanbul its `today` is yesterday, and what is due at half past midnight belongs to the day before. So the rows are asked for
 * by the moments a day begins and ends. The totals of the page take the same filter with its days: the page counts them right by itself.
 */

const DATE = /^(date|created_time|last_edited_time)$/;
const WORDS: Record<string, [number, "day" | "month"]> = { today: [0, "day"], tomorrow: [1, "day"], yesterday: [-1, "day"], one_week_ago: [-7, "day"], one_week_from_now: [7, "day"], one_month_ago: [-1, "month"], one_month_from_now: [1, "month"] };
const RANGES: Record<string, [[number, "day" | "month" | "year"], [number, "day" | "month" | "year"]]> = {
  past_week: [[-7, "day"], [0, "day"]],
  past_month: [[-1, "month"], [0, "day"]],
  past_year: [[-1, "year"], [0, "day"]],
  next_week: [[0, "day"], [7, "day"]],
  next_month: [[0, "day"], [1, "month"]],
  next_year: [[0, "day"], [1, "year"]],
};

const text = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const from = (count: number, unit: "day" | "month" | "year"): string => {
  const now = new Date();
  return text(new Date(now.getFullYear() + (unit === "year" ? count : 0), now.getMonth() + (unit === "month" ? count : 0), now.getDate() + (unit === "day" ? count : 0)));
};
/** The day a value names, or undefined for a moment. */
const dayOf = (value: unknown): string | undefined => (typeof value !== "string" ? undefined : WORDS[value] ? from(...WORDS[value]) : /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);
/** The moment a day begins here; `next` is its end. */
const start = (day: string, next = 0): Date => {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, date + next);
};
const week = (): [string, string] => {
  const now = new Date();
  const monday = now.getDate() - ((now.getDay() + 6) % 7);
  return [text(new Date(now.getFullYear(), now.getMonth(), monday)), text(new Date(now.getFullYear(), now.getMonth(), monday + 6))];
};

/** One date condition as the official API has to be asked, or undefined when it holds no day. */
function asked(operator: string, value: unknown, moment: boolean): Dict[] | undefined {
  const range = operator === "this_week" ? week() : RANGES[operator] ? [from(...RANGES[operator][0]), from(...RANGES[operator][1])] : undefined;
  const day = range ? undefined : dayOf(value);
  if (!range && !day) return undefined;
  const [first, last] = (range ?? [day, day]) as [string, string];
  // West of Greenwich a day without a time, midnight UTC to the site, lies before the day begins here: there only the word is made a day.
  if (!moment && start(first).getTimezoneOffset() > 0) return range ? [{ on_or_after: first }, { on_or_before: last }] : [{ [operator]: day }];
  const [begins, ends] = [start(first).toISOString(), start(last, 1).toISOString()];
  if (range || operator === "equals") return [{ on_or_after: begins }, { before: ends }];
  const one = { before: { before: begins }, on_or_after: { on_or_after: begins }, after: { on_or_after: ends }, on_or_before: { before: ends } }[operator];
  return one ? [one] : undefined;
}

/** A condition with its day replaced: one condition, or two that must both hold. */
function leaf(one: Dict): Dict[] {
  // `{property, date: {...}}`, `{property, formula: {date: {...}}}`, `{property, rollup: {any: {date: {...}}}}`
  const inside = (held: Dict, path: string[]): Dict[] | undefined => {
    for (const [name, value] of Object.entries(held)) {
      if (["property", "type", "timestamp"].includes(name) || !value || typeof value !== "object") continue;
      const inner = dict(value);
      if (DATE.test(name)) {
        const [operator, wanted] = Object.entries(inner)[0] ?? [];
        // When it was made or edited is a moment, never a bare day: moments are right for it everywhere.
        const made = operator ? asked(operator, wanted, name !== "date") : undefined;
        // `any` of several related days: two conditions could be met by two different ones.
        if (!made || (made.length > 1 && path.some((step) => step === "any" || step === "none"))) return undefined;
        return made.map((condition) => ({ ...held, [name]: condition }));
      }
      const deeper = inside(inner, [...path, name]);
      if (deeper) return deeper.map((condition) => ({ ...held, [name]: condition }));
    }
    return undefined;
  };
  return inside(one, []) ?? [one];
}

/** The site takes groups two levels deep, and an `or` inside an `and` is the second: `(a and b) or x` becomes `(a or x) and (b or x)`. */
const MOST = 64;

export function byMoments(filter: Dict | undefined): Dict | undefined {
  if (!filter) return undefined;
  const and = (parts: Dict[]): Dict => (parts.length === 1 ? (parts[0] as Dict) : { and: parts });
  if (Array.isArray(filter.or)) return { or: dicts(filter.or).map((part) => (Array.isArray(part.and) ? { and: dicts(part.and).flatMap((one) => (one.or || one.and ? [one] : leaf(one))) } : part.or ? part : and(leaf(part)))) };
  if (!Array.isArray(filter.and)) return and(leaf(filter));
  return {
    and: dicts(filter.and).flatMap((part) => {
      if (!Array.isArray(part.or)) return part.and ? [part] : leaf(part);
      const sides = dicts(part.or).map((one) => (one.and || one.or ? [one] : leaf(one)));
      if (sides.reduce((product, side) => product * side.length, 1) > MOST) return [part];
      return sides.reduce<Dict[][]>((rows, side) => rows.flatMap((row) => side.map((one) => [...row, one])), [[]]).map((or) => ({ or }));
    }),
  };
}
