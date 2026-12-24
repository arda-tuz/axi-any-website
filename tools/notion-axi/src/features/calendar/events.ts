import { at, cachePath, dict, dicts, fail, readJson, str, usage, writeJsonAtomic, type Dict } from "axi-site-kit";
import { site } from "../../site.ts";
import { toolAnswer } from "../../tools.ts";
import { api } from "./api.ts";
import { dayAfter, localOf, momentOf } from "./times.ts";
import { plain, same } from "../../names.ts";

const BIN = "notion-axi";

export interface CalendarRef {
  accountId: string;
  calendarId: string;
}

export interface Event {
  id: string;
  title: string;
  calendar: CalendarRef;
  calendarName: string;
  /** Local times (`2026-12-28T14:00`), or days for an event that lasts all day; `end` is then the day after its last one. */
  start: string;
  end: string;
  allDay: boolean;
  /** Everything the site says of it. */
  raw: Dict;
}

type Tool = Parameters<typeof api.call>[0];
export const ask = async (tool: Tool, body: Dict): Promise<Dict> => toolAnswer(await api.call(tool, { body }));

/** What to say when nothing is connected. The connection is a sign-in with Google or Microsoft, so a person makes it. */
export const CONNECT = [`Connect one: \`${BIN} ui connect calendar\` gives the steps (Notion Calendar, Settings, Add calendar account)`, "A Google or Outlook account is connected by signing in to it, so the user does that themselves"];

export function eventOf(raw: Dict, calendarName = ""): Event {
  const period = dict(raw.period);
  const allDay = period.type === "DATE";
  const side = (name: "start" | "end"): string => (allDay ? str(at(period, `${name}.date`)) : str(at(period, `${name}.dateTime`)).slice(0, 16));
  return { id: str(raw.eventId), title: str(raw.summary, "(no title)"), calendar: { accountId: str(at(raw, "calendar.accountId")), calendarId: str(at(raw, "calendar.calendarId")) }, calendarName, start: side("start"), end: side("end"), allDay, raw };
}

const order = (events: Event[]): Event[] => events.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));

/** The site takes a month in one request, so a longer range goes in several at once. */
async function inMonths<T>(from: string, to: string, zone: string, read: (range: Dict) => Promise<T>): Promise<T[]> {
  const parts: Array<[string, string]> = [];
  for (let day = from; day < to; day = dayAfter(day, 28)) parts.push([day, dayAfter(day, 28) < to ? dayAfter(day, 28) : to]);
  const moment = (day: string): string => momentOf(`${day}T00:00`, zone).toISOString();
  return Promise.all(parts.map(([start, end]) => read({ timeMin: moment(start), timeMax: moment(end), timeZone: zone })));
}

/** An event that reaches over the edge of two requests comes in both. */
const once = (events: Event[]): Event[] => [...new Map(events.map((event) => [`${event.id} ${event.start}`, event])).values()];

/** The own events from one day up to another, that one not included. */
export async function ownEvents(from: string, to: string, zone: string, declined = false): Promise<{ events: Event[]; accounts: Dict[]; errors: string[] }> {
  const answers = await inMonths(from, to, zone, (range) => ask("mcp-calendar-list-events", { ...range, ...(declined ? { includeDeclinedInvites: true } : {}) }));
  const events = once(answers.flatMap((answer) => dicts(answer.accounts).flatMap((account) => dicts(account.calendars).flatMap((calendar) => dicts(calendar.events).map((raw) => eventOf(raw, str(calendar.name)))))));
  remember(events);
  // The site gives events from hours before the range as well.
  const inside = events.filter((event) => event.start < `${to}T00:00` && (event.start >= from || event.end > (event.allDay ? from : `${from}T00:00`)));
  return { events: order(inside), accounts: dicts(answers[0]?.accounts), errors: [...new Set(answers.flatMap((answer) => dicts(answer.errors).map((error) => str(error.message, JSON.stringify(error)))))] };
}

/** Events of coworkers: their list stands below the person it belongs to. */
export async function coworkersEvents(emails: string[], from: string, to: string, zone: string): Promise<Event[]> {
  const answers = await inMonths(from, to, zone, (range) => ask("mcp-calendar-list-coworkers-events", { coworkerEmails: emails, ...range }));
  const found: Event[] = [];
  const walk = (value: unknown, whose: string): void => {
    if (Array.isArray(value)) for (const one of value) walk(one, whose);
    else if (value && typeof value === "object") {
      const one = value as Dict;
      const name = str(at(one, "profile.displayName")) || str(one.coworkerEmail) || str(one.email) || whose;
      if (one.period && one.eventId !== undefined) found.push(eventOf(one, whose));
      else for (const inner of Object.values(one)) walk(inner, name);
    }
  };
  walk(answers, "");
  return order(once(found));
}

/** The events that were printed last: a change needs the calendar of an event beside its id, and this saves reading it again. */
type Known = Record<string, { calendar: CalendarRef; title: string; start: string; end: string; allDay: boolean; raw: Dict }>;
const KNOWN = "calendar-events.json";
function remember(events: Event[]): void {
  if (events.length) writeJsonAtomic(cachePath(site, KNOWN), Object.fromEntries(events.slice(0, 1000).map(({ id, calendarName: _, ...rest }) => [id, rest])));
}

export type EventRef = Pick<Event, "id" | "title" | "calendar"> & Partial<Event>;

/** An event named by its id, its link in Notion Calendar, or its exact title among those from a week ago to two months ahead. */
export async function findEvent(text: string, zone: string): Promise<EventRef> {
  const code = /calendar\.notion\.so\/event\/([\w=+-]+)/.exec(text)?.[1];
  if (code) {
    const [id, calendarId, accountId] = Buffer.from(code, "base64url").toString("utf8").split("/");
    if (id && calendarId && accountId) return { id, title: "", calendar: { accountId, calendarId } };
  }
  const known = readJson<Known>(cachePath(site, KNOWN))?.[text];
  if (known) return { id: text, ...known };
  const today = localOf(new Date(), zone).slice(0, 10);
  const { events } = await ownEvents(dayAfter(today, -7), dayAfter(today, 60), zone, true);
  const hits = events.filter((event) => event.id === text || same(event.title, text));
  if (hits.length === 1) return hits[0] as Event;
  const rows = hits.slice(0, 10).map((event) => `${event.id}  ${event.start.replace("T", " ")} ${event.title}`);
  if (hits.length) return usage(`${hits.length} events are called '${text}': name one by its id`, rows);
  return fail("NOT_FOUND", `no event '${text}' from ${dayAfter(today, -7)} to ${dayAfter(today, 60)}`, [`Run \`${BIN} calendar list --from <day> --days <n>\` for the ids of other days`]);
}

/** The accounts with their calendars. */
export const calendars = async (emails: string[] = []): Promise<Dict[]> => dicts((await ask("mcp-calendar-list-calendars", emails.length ? { onlyAccountEmails: emails } : {})).accounts);

/** A calendar by its name, its id, or the address of its account (its main calendar then). */
export async function calendarOf(text: string): Promise<CalendarRef & { name: string }> {
  const all = (await calendars()).flatMap((account) => dicts(account.calendars).map((calendar) => ({ accountId: str(account.accountId), calendarId: str(calendar.calendarId), name: str(calendar.name), email: str(account.email), main: calendar.isPrimary === true, readOnly: calendar.isReadOnly === true })));
  if (!all.length) fail("NOT_FOUND", "no calendar is connected to this Notion account", CONNECT);
  const low = plain(text);
  const hits = all.filter((one) => plain(one.calendarId) === low || plain(one.name) === low);
  const hit = hits.length === 1 ? hits[0] : hits.length ? undefined : all.find((one) => plain(one.email) === low && one.main);
  return hit ?? usage(hits.length ? `${hits.length} calendars are called '${text}': name one by its id` : `no calendar is called '${text}'`, (hits.length ? hits : all).map((one) => `${one.calendarId}  ${one.name} (${one.email}${one.readOnly ? ", read only" : ""})`));
}
