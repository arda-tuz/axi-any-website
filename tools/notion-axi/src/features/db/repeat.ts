import { dict, list, plural, str, usage, type Dict } from "axi-site-kit";

/** `weekly on Mon, Thu at 09:00`: when something repeats, in words and as the page's records hold it. */
export const REPEAT_HELP = "When: daily, weekdays, weekly on Mon, Thu, every 2 weeks on Mon, monthly on 15, monthly on last Fri, every 3 months, yearly; then `at 09:00`, `from 2026-05-01`";

const DAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const UNITS: Record<string, string> = { daily: "day", weekly: "week", monthly: "month", yearly: "year", annually: "year", hourly: "hour" };
const dayOf = (text: string): string | undefined => DAYS.find((day) => text.trim().toUpperCase().startsWith(day));

export function recurrenceOf(text: string): Dict {
  const said = text.trim().toLowerCase();
  const bad = (): never => usage(`'${text}' does not say when it repeats`, [REPEAT_HELP]);
  const at = /\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/.exec(said);
  const from = /\bfrom\s+(\d{4}-\d{2}-\d{2})/.exec(said);
  const on = /\bon\s+(.+?)(?=\s+at\s|\s+from\s|$)/.exec(said)?.[1];
  const every = /^every\s+(?:(\d+)\s+)?(hour|day|week|month|year)s?\b/.exec(said);
  const word = /^[a-z]+/.exec(said)?.[0] ?? "";
  const weekdays = /^(every\s+)?weekdays?\b/.test(said);
  const frequency = weekdays ? "week" : (every?.[2] ?? UNITS[word] ?? bad());
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hour = at ? (Number(at[1]) % (at[3] ? 12 : 24)) + (at[3] === "pm" ? 12 : 0) : 9;
  const start = from ? new Date(`${from[1]}T00:00:00`) : new Date();
  if (!from) start.setHours(0, 0, 0, 0);
  const days = weekdays ? DAYS.slice(0, 5) : frequency === "week" ? (on ? on.split(/[\s,]+|\band\b/).filter(Boolean).map((day) => dayOf(day) ?? bad()) : [DAYS[(start.getDay() + 6) % 7] as string]) : undefined;
  let restriction: Dict | undefined;
  if (frequency === "month" && on) {
    const nth = /^(?:the\s+)?(first|second|third|fourth|last|\d)(?:st|nd|rd|th)?\s+([a-z]+)/.exec(on);
    const days_ = on.split(/[\s,]+/).map((day) => Number.parseInt(day, 10));
    if (nth && dayOf(nth[2] as string)) restriction = { type: "weekdays_in_month", weekdays: [dayOf(nth[2] as string)], week_numbers: [{ first: 1, second: 2, third: 3, fourth: 4, last: -1 }[nth[1] as string] ?? Number(nth[1])] };
    else if (days_.every((day) => day >= 1 && day <= 31)) restriction = { type: "monthdays", monthdays: days_ };
    else bad();
  }
  return { start_date: start.getTime(), timezone, hour, minute: Number(at?.[2] ?? 0), frequency, interval: Number(every?.[1] ?? 1), ...(days ? { weekdays: days } : {}), ...(restriction ? { monthly_restriction: restriction } : {}) };
}

export function repeatText(one: Dict): string {
  const every = Number(one.interval ?? 1);
  const unit = str(one.frequency);
  const month = dict(one.monthly_restriction);
  const name = (day: unknown): string => ({ MO: "Mon", TU: "Tue", WE: "Wed", TH: "Thu", FR: "Fri", SA: "Sat", SU: "Sun" })[str(day)] ?? str(day);
  const on = unit === "week" ? list(one.weekdays).map(name).join(", ") : month.type === "monthdays" ? list(month.monthdays).join(", ") : month.type === "weekdays_in_month" ? `${list(month.week_numbers).map((week) => (week === -1 ? "last" : str(week))).join(", ")} ${list(month.weekdays).map(name).join(", ")}` : "";
  const clock = `${String(one.hour ?? 0).padStart(2, "0")}:${String(one.minute ?? 0).padStart(2, "0")}`;
  return `every ${every === 1 ? unit : plural(every, unit)}${on ? ` on ${on}` : ""} at ${clock}${one.timezone ? ` ${str(one.timezone)}` : ""}`;
}
