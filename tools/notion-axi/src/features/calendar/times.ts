import { usage } from "axi-site-kit";

/** Days and times as a person says them, in a time zone. A local time is a text such as `2026-12-28T14:00`, which sorts and compares as it is. */

export const machineZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function zoneOf(text: string | undefined): string {
  if (!text) return machineZone();
  try {
    return new Intl.DateTimeFormat("en", { timeZone: text }).resolvedOptions().timeZone;
  } catch {
    return usage(`'${text}' is no time zone`, ["It is a name such as Europe/Istanbul"]);
  }
}

/** The local time of a moment. */
export const localOf = (moment: Date, zone: string): string => new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "short" }).format(moment).replace(" ", "T");

/** The moment of a local time. Twice, because the first guess can lie on the other side of a change of the clocks. */
export function momentOf(local: string, zone: string): Date {
  const wanted = Date.parse(`${local}Z`);
  let guess = wanted;
  for (let turn = 0; turn < 2; turn++) guess += wanted - Date.parse(`${localOf(new Date(guess), zone)}Z`);
  return new Date(guess);
}

/** So many minutes later, on the clock on the wall. */
export const later = (local: string, minutes: number): string => new Date(Date.parse(`${local}Z`) + minutes * 60_000).toISOString().slice(0, 16);
export const dayAfter = (day: string, days: number): string => later(`${day}T00:00`, days * 1440).slice(0, 10);
export const minutesBetween = (from: string, to: string): number => (Date.parse(`${to}Z`) - Date.parse(`${from}Z`)) / 60_000;

const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export const weekday = (day: string): string => (WEEK[new Date(`${day}T00:00Z`).getUTCDay()] as string).replace(/^./, (letter) => letter.toUpperCase()).slice(0, 3);

const real = (day: string): boolean => !Number.isNaN(Date.parse(day)) && new Date(Date.parse(day)).toISOString().slice(0, 10) === day;

/** `2026-12-28`, `today`, `tomorrow`, `friday` (the next one, today counts), or nothing of these. */
function dayIn(text: string, today: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return real(text) ? text : undefined;
  if (text === "today") return today;
  if (text === "tomorrow") return dayAfter(today, 1);
  if (text === "yesterday") return dayAfter(today, -1);
  const named = text.length >= 3 ? WEEK.findIndex((name) => name.startsWith(text)) : -1;
  return named < 0 ? undefined : dayAfter(today, (named - new Date(`${today}T00:00Z`).getUTCDay() + 7) % 7);
}

const WAYS = "2026-12-28 14:00, today 14:00, tomorrow 9:30, friday 14:00, or 14:00 for today; a day alone means all day";

/** A day, or a day with a time: `2026-12-28T14:00`. */
export function whenOf(text: string, zone: string, flag = "--at"): string {
  const today = localOf(new Date(), zone).slice(0, 10);
  const said = text.trim().toLowerCase().replace(/(\d)t(\d)/, "$1 $2");
  const [, day = "today", hour, minute] = /^(?:(\S*[^\d\s:]\S*)(?:\s+|$))?(?:(\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(said) ?? [];
  const date = said ? dayIn(day, today) : undefined;
  if (!date || (hour && (Number(hour) > 23 || Number(minute) > 59))) return usage(`${flag} '${text}' is no day or time`, [`Say ${WAYS}`]);
  return hour ? `${date}T${hour.padStart(2, "0")}:${minute}` : date;
}

export const dayOf = (text: string, zone: string, flag: string): string => whenOf(text, zone, flag).slice(0, 10);

/** `45m`, `1h30m`, `2h`, `1d`, in minutes. */
export function lengthOf(text: string, flag = "--for"): number {
  const [, days, hours, minutes] = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m?)?$/.exec(text.replace(/\s/g, "").toLowerCase()) ?? [];
  const sum = Number(days ?? 0) * 1440 + Number(hours ?? 0) * 60 + Number(minutes ?? 0);
  return sum || usage(`${flag} '${text}' is no length of time`, ["45m, 1h30m, 2h, 2d"]);
}

const DAYS: Record<string, string> = { mo: "MO", tu: "TU", we: "WE", th: "TH", fr: "FR", sa: "SA", su: "SU" };
const EVERY: Record<string, string> = { daily: "DAILY", day: "DAILY", days: "DAILY", weekly: "WEEKLY", week: "WEEKLY", weeks: "WEEKLY", monthly: "MONTHLY", month: "MONTHLY", months: "MONTHLY", yearly: "YEARLY", year: "YEARLY", years: "YEARLY" };

/** `weekly`, `weekdays`, `every 2 weeks on mo,we`, `daily x10`, `monthly until 2027-03-01`, or a rule of the calendar format as it is. */
export function repeatRule(text: string): string {
  if (/^(RRULE|EXDATE|RDATE)[:;]/i.test(text)) return text;
  const [, count, word = "", on, times, until] = /^(?:every\s+)?(?:(\d+)\s+)?([a-z]+)(?:\s+on\s+([a-z, ]+?))?(?:\s+x\s*(\d+)|\s+until\s+(\d{4}-\d{2}-\d{2}))?$/.exec(text.trim().toLowerCase()) ?? [];
  const weekdays = /^weekdays?$/.test(word);
  const every = weekdays ? "WEEKLY" : EVERY[word];
  const days = weekdays ? "MO,TU,WE,TH,FR" : on?.split(/[, ]+/).filter(Boolean).map((day) => DAYS[day.slice(0, 2)] ?? usage(`'${day}' is no day of the week`)).join(",");
  if (!every) return usage(`--repeat '${text}' is not understood`, ["daily, weekdays, weekly, monthly, yearly, `every 2 weeks on mo,we`, each with ` x10` or ` until 2027-03-01` behind it, or a rule such as RRULE:FREQ=WEEKLY;COUNT=10"]);
  return `RRULE:FREQ=${every}${count ? `;INTERVAL=${count}` : ""}${days ? `;BYDAY=${days}` : ""}${times ? `;COUNT=${times}` : ""}${until ? `;UNTIL=${until.replace(/-/g, "")}T235959Z` : ""}`;
}
