import { usage } from "axi-site-kit";

const DAY = 86_400_000;
const iso = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const back = (months: number): number => {
  const day = new Date();
  day.setUTCMonth(day.getUTCMonth() - months);
  return day.getTime();
};

/** A day as the site takes it (UTC, the day itself counts): `2026-05-01`, `today`, `yesterday`, or so long ago: `12h`, `7d`, `2w`, `3m`, `1y`. */
export function day(text: string, flag: string): string {
  const said = text.trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(said) && !Number.isNaN(Date.parse(said)) && iso(Date.parse(said)) === said) return said;
  if (said === "today") return iso(Date.now());
  if (said === "yesterday") return iso(Date.now() - DAY);
  const [, count, unit] = /^(\d{1,4})([hdwmy])$/.exec(said) ?? [];
  if (!count) return usage(`--${flag} '${text}' is no day`, ["2026-05-01, today, yesterday, or so long ago: 12h, 7d, 2w, 3m, 1y"]);
  const n = Number(count);
  return iso(unit === "m" ? back(n) : unit === "y" ? back(n * 12) : Date.now() - n * (unit === "h" ? DAY / 24 : unit === "w" ? 7 * DAY : DAY));
}

/** The same as a moment, for a list that is cut by time: `12h` is then exact, and `until` a day is its end. */
export function moment(text: string, flag: string, end = false): number {
  const given = text.trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(given)) {
    const at = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(given) ? given.replace(" ", "T") : `${given.replace(" ", "T")}Z`);
    if (!Number.isNaN(at)) return at;
  }
  const hours = /^(\d{1,4})h$/i.exec(given)?.[1];
  if (hours) return Date.now() - Number(hours) * (DAY / 24);
  return Date.parse(day(given, flag)) + (end ? DAY - 1 : 0);
}
