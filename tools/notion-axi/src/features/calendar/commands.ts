import { count, defineWrite, dict, dicts, flagBool, flagInt, flagList, flagString, head, listView, moves, oneLine, plural, str, truncate, usage, view, type Command, type Dict, type FlagSpec, type Group, type Output, type Parsed, type State, type WritePlan } from "axi-site-kit";
import { toolAnswer } from "../../tools.ts";
import { api } from "./api.ts";
import { ask, calendarOf, calendars, CONNECT, coworkersEvents, eventOf, findEvent, ownEvents, type Event, type EventRef } from "./events.ts";
import { contactsOf, emailOf } from "./people.ts";
import { dayAfter, dayOf, later, lengthOf, localOf, minutesBetween, repeatRule, weekday, whenOf, zoneOf } from "./times.ts";
import { plain, same } from "../../names.ts";

const BIN = "notion-axi";
const HOME = "https://calendar.notion.so";

const ZONE: FlagSpec = { name: "zone", type: "string", value: "<zone>", desc: "Time zone of all times, given and printed; default: this computer's" };
const RANGE: FlagSpec[] = [
  { name: "from", type: "string", value: "<day>", desc: "First day: 2026-12-28, today, tomorrow, friday; default: today" },
  { name: "to", type: "string", value: "<day>", desc: "Last day, that one included" },
  { name: "days", type: "int", value: "<n>", desc: "So many days instead of --to; default 7" },
];
const DAY_ARGUMENT = { name: "day", desc: "One day (today, tomorrow, friday, 2026-12-28), or `week` or `month` from today on" };

interface Range {
  zone: string;
  from: string;
  /** The day after the last one. */
  to: string;
}

function rangeOf(parsed: Parsed): Range {
  const zone = zoneOf(flagString(parsed, "zone"));
  const word = parsed.positionals[0]?.toLowerCase();
  const days = flagInt(parsed, "days");
  const last = flagString(parsed, "to");
  if (days !== undefined && last) usage("--days and --to say the same thing twice");
  if (days !== undefined && days < 1) usage("--days is at least 1");
  const today = localOf(new Date(), zone).slice(0, 10);
  if (word && word !== "week" && word !== "month") {
    const day = dayOf(word, zone, "the day");
    return { zone, from: day, to: last ? dayAfter(dayOf(last, zone, "--to"), 1) : dayAfter(day, days ?? 1) };
  }
  const from = flagString(parsed, "from") ? dayOf(flagString(parsed, "from") as string, zone, "--from") : today;
  const to = last ? dayAfter(dayOf(last, zone, "--to"), 1) : dayAfter(from, days ?? (word === "month" ? 30 : 7));
  if (to <= from) usage("--to lies before the first day");
  return { zone, from, to };
}

const span = ({ from, to }: Range): string => (dayAfter(from, 1) === to ? `${weekday(from)} ${from}` : `${from} to ${dayAfter(to, -1)}`);

/** `Mon 2026-12-28 14:00-14:45`: what a person reads off a calendar. */
function whenText(event: Pick<Event, "start" | "end" | "allDay">): string {
  const [day = "", time] = event.start.split("T");
  const [endDay = "", endTime] = event.end.split("T");
  const first = `${weekday(day)} ${day}`;
  if (event.allDay) return dayAfter(day, 1) >= endDay ? `${first} all day` : `${first} to ${dayAfter(endDay, -1)}`;
  return `${first} ${time}${event.end === event.start ? "" : `-${endDay === day ? "" : `${endDay} `}${endTime}`}`;
}

const STATUS: Record<string, string> = { accepted: "yes", declined: "no", tentative: "maybe", needsAction: "not answered" };
const guests = (raw: Dict): Dict[] => dicts(raw.attendees);

function row(event: Event, whose: boolean): Record<string, unknown> {
  const answer = str(event.raw.responseStatus);
  const place = str(event.raw.location);
  return {
    when: whenText(event),
    title: oneLine(event.title),
    [whose ? "person" : "calendar"]: event.calendarName,
    ...(guests(event.raw).length ? { with: guests(event.raw).length } : {}),
    ...(answer ? { answer: STATUS[answer] ?? answer } : {}),
    ...(place ? { place: truncate(oneLine(place), 60).text } : {}),
    id: event.id,
  };
}

/** Rows of a table have the same columns. */
function table(events: Event[], whose = false): Array<Record<string, unknown>> {
  const rows = events.map((event) => row(event, whose));
  const names = ["when", "title", whose ? "person" : "calendar", "with", "answer", "place", "id"].filter((name) => rows.some((one) => one[name] !== undefined && one[name] !== ""));
  return rows.map((one) => Object.fromEntries(names.map((name) => [name, one[name] ?? ""])));
}

const emails = async (parsed: Parsed, flag = "with"): Promise<string[]> => Promise.all(flagList(parsed, flag).map(emailOf));

const events: Command = {
  spec: {
    path: "calendar list",
    summary: "Show the events of the next days from every connected calendar, or those of coworkers",
    positionals: [DAY_ARGUMENT],
    flags: [
      ...RANGE,
      { name: "with", type: "list", value: "<people>", desc: "Events of these coworkers instead (names or addresses of the same organization)" },
      { name: "calendar", type: "string", value: "<name>", desc: "Only this calendar" },
      { name: "find", type: "string", value: "<words>", desc: "Only events with these words in the title, description or place" },
      { name: "declined", type: "boolean", desc: "Invitations that were declined too" },
      ZONE,
    ],
    examples: [`${BIN} calendar`, `${BIN} calendar tomorrow`, `${BIN} calendar list --from 2026-12-28 --days 14 --with ada@example.com`],
    screen: "list",
  },
  run: async (parsed) => {
    const range = rangeOf(parsed);
    const people = await emails(parsed);
    const own = people.length ? undefined : await ownEvents(range.from, range.to, range.zone, flagBool(parsed, "declined"));
    const words = plain(flagString(parsed, "find") ?? "");
    const calendar = flagString(parsed, "calendar");
    const all = own?.events ?? (await coworkersEvents(people, range.from, range.to, range.zone));
    const rows = all.filter((event) => (!words || [event.title, str(event.raw.description), str(event.raw.location)].map(plain).join("\n").includes(words)) && (!calendar || same(event.calendarName, calendar) || event.calendar.calendarId === calendar));
    const none = own && !own.accounts.length;
    return listView({
      name: "events",
      noun: "event",
      view: view(`${people.length ? `events of ${people.join(", ")}` : "events"}, ${span(range)}`, "earliest first"),
      page: HOME,
      open: `${BIN} calendar show <id>`,
      rows: table(rows, people.length > 0),
      total: rows.length,
      offset: 0,
      ...(none ? { emptyScope: "no calendar is connected to this Notion account" } : words ? { emptyScope: `with '${flagString(parsed, "find")}'` } : {}),
      extra: { time_zone: range.zone, ...(own?.errors.length ? { not_read: own.errors.join("; ") } : {}) },
      help: none ? CONNECT : [`\`${BIN} calendar add "<title>" --at "<day> <time>"\` makes an event, \`${BIN} calendar free\` shows the gaps`],
    });
  },
};

const show: Command = {
  spec: {
    path: "calendar show",
    summary: "Show one event with all the calendar says of it: people and their answers, place, call, description",
    positionals: [{ name: "event", desc: "Its id, its Notion Calendar link, or its exact title", required: true }],
    flags: [{ name: "full", type: "boolean", desc: "The whole description" }, ZONE],
    examples: [`${BIN} calendar show <id>`, `${BIN} calendar show "Weekly sync"`],
    screen: "item",
  },
  run: async (parsed) => {
    const zone = zoneOf(flagString(parsed, "zone"));
    let event = await findEvent(parsed.positionals[0] as string, zone);
    // Kept from a list that may be a while old, or known by its link alone: read its day again.
    if (event.start) event = (await ownEvents(event.start.slice(0, 10), dayAfter(event.start.slice(0, 10), 1), zone, true)).events.find((one) => one.id === event.id) ?? event;
    const whole = event as Event;
    const raw = whole.raw ?? {};
    const about = str(raw.description);
    const text = flagBool(parsed, "full") ? about : truncate(about, 1500).text;
    const known = new Set(["calendar", "eventId", "summary", "period", "description", "attendees", "resources", "webUrl", "provider", "location", "responseStatus", "recurrenceRules"]);
    const people = (list: Dict[]): string[] => list.map((one) => [str(one.displayName), str(one.email), STATUS[str(one.responseStatus)] ?? str(one.responseStatus), one.isOptional ? "optional" : ""].filter(Boolean).join(", "));
    return {
      ...head(view(`event '${event.title}'`), { page: str(raw.webUrl, HOME) }),
      id: event.id,
      ...(whole.start ? { when: whenText(whole), time_zone: zone } : { note: `known by its link only: \`${BIN} calendar list --from <day>\` shows the rest` }),
      ...(whole.calendarName ? { calendar: whole.calendarName } : {}),
      ...(raw.location ? { place: str(raw.location) } : {}),
      ...(raw.responseStatus ? { answer: STATUS[str(raw.responseStatus)] ?? str(raw.responseStatus) } : {}),
      ...(Array.isArray(raw.recurrenceRules) ? { repeats: raw.recurrenceRules.map(String).join(" ") } : {}),
      ...(guests(raw).length ? { people: people(guests(raw)) } : {}),
      ...(dicts(raw.resources).length ? { rooms: people(dicts(raw.resources)) } : {}),
      ...(text ? { description: text, ...(text.length < about.length ? { cut: `--full shows all ${about.length} characters` } : {}) } : {}),
      ...Object.fromEntries(Object.entries(raw).filter(([name, value]) => !known.has(name) && value !== false && value !== null && value !== "").map(([name, value]) => [name, typeof value === "object" ? JSON.stringify(value) : value])),
      ...moves([
        { action: "change", command: `${BIN} calendar set ${event.id} --at "<day> <time>"` },
        { action: "answer the invitation", command: `${BIN} calendar answer <yes|no|maybe> ${event.id}` },
        { action: "cancel", command: `${BIN} calendar cancel ${event.id}` },
        { action: "make its meeting note", command: `${BIN} meeting create --event ${event.id}` },
      ]),
    } as Output;
  },
};

const sources: Command = {
  spec: {
    path: "calendar calendars",
    summary: "List the connected calendar accounts and their calendars",
    flags: [{ name: "account", type: "list", value: "<emails>", desc: "Only these accounts" }],
    examples: [`${BIN} calendar calendars`],
    screen: "list",
  },
  run: async (parsed) => {
    const accounts = await calendars(flagList(parsed, "account"));
    const rows = accounts.flatMap((account) => dicts(account.calendars).map((one) => ({ name: str(one.name), account: str(account.email), from: str(account.providerName), is: [one.isPrimary ? "main" : "", one.isReadOnly ? "read only" : "", one.isHidden ? "hidden" : ""].filter(Boolean).join(", "), id: str(one.calendarId) })));
    return listView({ name: "calendars", noun: "calendar", view: view("calendars connected to this Notion account"), page: HOME, open: `${BIN} calendar list --calendar <name>`, rows, total: rows.length, offset: 0, ...(rows.length ? {} : { help: CONNECT }) });
  },
};

const contacts: Command = {
  spec: {
    path: "calendar contacts",
    summary: "Find people of the connected calendar accounts by name, for their addresses",
    positionals: [{ name: "words", desc: "One or more names or parts of addresses", required: true, variadic: true }],
    examples: [`${BIN} calendar contacts ada`],
    screen: "list",
  },
  run: async (parsed) => {
    const rows = await contactsOf(parsed.positionals);
    return listView({ name: "contacts", noun: "contact", view: view(`contacts for ${parsed.positionals.map((word) => `'${word}'`).join(", ")}`), page: HOME, open: `${BIN} calendar list --with <email>`, rows, total: rows.length, offset: 0 });
  },
};

const rooms: Command = {
  spec: {
    path: "calendar rooms",
    summary: "Find rooms that are free at one or more times (Google Workspace)",
    flags: [
      { name: "at", type: "repeat", value: "<day time>", required: true, desc: "When: 2026-12-28 14:00, tomorrow 9:30; repeat to compare times" },
      { name: "for", type: "string", value: "<length>", default: "1h", desc: "How long: 45m, 1h30m" },
      { name: "people", type: "int", value: "<n>", default: 2, desc: "How many people it has to hold, you included" },
      { name: "limit", type: "int", value: "<n>", desc: "Rooms for each time, 40 at most; the site gives 20" },
      { name: "anywhere", type: "boolean", desc: "Rooms of other offices too, not only where you work that day" },
      { name: "calendar", type: "string", value: "<name>", desc: "The calendar the event will be in: only rooms of its account" },
      ZONE,
    ],
    examples: [`${BIN} calendar rooms --at "tomorrow 14:00" --for 45m --people 6`],
    screen: "list",
  },
  run: async (parsed) => {
    const zone = zoneOf(flagString(parsed, "zone"));
    const long = lengthOf(flagString(parsed, "for") ?? "1h");
    const starts = flagList(parsed, "at").map((text) => timed(whenOf(text, zone)));
    const calendar = flagString(parsed, "calendar");
    const slot = (start: string): Dict => ({ startAt: offset(start, zone), endAt: offset(later(start, long), zone) });
    const answer = await ask("mcp-calendar-list-calendar-resources", {
      timeSlots: starts.map(slot),
      minCapacity: flagInt(parsed, "people") ?? 2,
      timeZone: zone,
      ...(flagInt(parsed, "limit") ? { maxCount: flagInt(parsed, "limit") } : {}),
      ...(flagBool(parsed, "anywhere") ? { ignoreWorkingLocation: true } : {}),
      ...(calendar ? { calendar: calendarBody(await calendarOf(calendar)) } : {}),
    });
    // One entry for each time, with its rooms in the first list of it.
    const slots = Object.values(answer).map(dicts).find((list) => list.some((one) => Object.values(one).some(Array.isArray))) ?? [];
    const rows = slots.flatMap((one, i) => dicts(Object.values(one).find(Array.isArray)).map((room) => ({ at: (starts[i] ?? "").replace("T", " "), room: str(room.displayName, str(room.name)), holds: str(room.capacity), where: [str(room.buildingName, str(room.building)), str(room.floorName, str(room.floor))].filter(Boolean).join(", "), email: str(room.email) })));
    const why = str(answer.message, str(answer.text)) || dicts(answer.errors).map((error) => str(error.message)).join("; ");
    return listView({ name: "rooms", noun: "room", view: view(`rooms free for ${flagString(parsed, "for") ?? "1h"}`), page: HOME, open: `${BIN} calendar add "<title>" --at "<at>" --room <email>`, rows, total: rows.length, offset: 0, extra: { time_zone: zone, ...(why ? { said: why } : {}) } });
  },
};

const timed = (when: string): string => (when.includes("T") ? when : usage(`'${when}' needs a time`, ['Say --at "2026-12-28 14:00"']));

/** A local time as the site writes it back: with the distance to UTC. */
function offset(local: string, zone: string): string {
  const wall = Date.parse(`${local}Z`);
  let ahead = 0;
  for (let turn = 0; turn < 2; turn++) ahead = minutesBetween(new Date(wall - ahead * 60_000).toISOString().slice(0, 16), localOf(new Date(wall - ahead * 60_000), zone));
  const size = Math.abs(ahead);
  return `${local}:00${ahead < 0 ? "-" : "+"}${String(Math.floor(size / 60)).padStart(2, "0")}:${String(size % 60).padStart(2, "0")}`;
}

const calendarBody = ({ accountId, calendarId }: { accountId: string; calendarId: string }): Dict => ({ accountId, calendarId });

/** From when to when, out of --at, --for, --until and --all-day; `before` is the event as it stands. */
function periodOf(parsed: Parsed, zone: string, before?: Partial<Event>): { period: Dict; text: string } | undefined {
  const [at, long, until, all] = [flagString(parsed, "at"), flagString(parsed, "for"), flagString(parsed, "until"), flagBool(parsed, "all-day")];
  if (!at && !long && !until && !all) return undefined;
  if (long && until) usage("--for and --until say the same thing twice");
  const first = at ? whenOf(at, zone) : before?.start;
  if (!first) return usage("when is it?", ['--at "2026-12-28 14:00", --at "tomorrow 9:30", or a day alone for all day']);
  // An event that only moves keeps its length; one that gets a time for the first time lasts an hour, as in the calendar.
  const kept = before?.start && before.end ? minutesBetween(wide(before.start), wide(before.end)) : undefined;
  const allDay = all || !first.includes("T");
  const last = until ? whenOf(until.includes(":") && !/\s|\d{4}-/.test(until) ? `${first.slice(0, 10)} ${until}` : until, zone, "--until") : undefined;
  if (allDay) {
    const start = first.slice(0, 10);
    const days = long ? Math.max(1, Math.ceil(lengthOf(long) / 1440)) : before?.allDay && kept ? Math.max(1, kept / 1440) : 1;
    const end = last ? dayAfter(last.slice(0, 10), 1) : dayAfter(start, days);
    if (end <= start) usage("the event would end before it starts");
    return { period: { type: "DATE", start: { date: start }, end: { date: end } }, text: whenText({ start, end, allDay: true }) };
  }
  const end = last ? timed(last) : later(first, long ? lengthOf(long) : before && !before.allDay && kept ? kept : 60);
  if (end <= first) usage("the event would end before it starts");
  const side = (local: string): Dict => ({ dateTime: `${local}:00`, timeZone: zone });
  return { period: { type: "DATE_TIME", start: side(first), end: side(end) }, text: whenText({ start: first, end, allDay: false }) };
}

const wide = (when: string): string => (when.includes("T") ? when : `${when}T00:00`);

const TIME_FLAGS: FlagSpec[] = [
  { name: "at", type: "string", value: "<day time>", desc: "Start: 2026-12-28 14:00, tomorrow 9:30, friday 14:00; a day alone lasts all day" },
  { name: "for", type: "string", value: "<length>", desc: "How long: 45m, 1h30m, 2d; default 1h" },
  { name: "until", type: "string", value: "<time>", desc: "End instead of --for: 15:30, or a day and time; for all-day events the last day" },
  { name: "all-day", type: "boolean", desc: "The whole day" },
];
const ABOUT_FLAGS: FlagSpec[] = [
  { name: "with", type: "list", value: "<people>", desc: "People to invite, by address or name; they get an invitation" },
  { name: "optional", type: "list", value: "<people>", desc: "People who need not come" },
  { name: "room", type: "list", value: "<emails>", desc: "Rooms, as `calendar rooms` prints them" },
  { name: "place", type: "string", value: "<text>", desc: "Where, or the link of a call" },
  { name: "text", type: "string", value: "<text>", desc: "The description" },
  { name: "repeat", type: "repeat", value: "<rule>", desc: "daily, weekdays, weekly, `every 2 weeks on mo,we x10`, `monthly until 2027-03-01`, or RRULE:... and EXDATE:..." },
];

async function people(parsed: Parsed): Promise<Dict[]> {
  const [must, may] = await Promise.all([emails(parsed), emails(parsed, "optional")]);
  return [...must.map((email) => ({ email })), ...may.map((email) => ({ email, isOptional: true }))];
}
const roomsOf = (parsed: Parsed): Dict[] => flagList(parsed, "room").map((email) => ({ email, isOptional: false }));
const names = (list: Dict[]): string => list.map((one) => str(one.email)).join(", ");

/** The events in an answer, wherever it has them, and what it says went wrong. */
function told(answer: unknown): { events: Event[]; errors: string[] } {
  const said = toolAnswer(answer);
  const found: Event[] = [];
  const errors: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      const one = value as Dict;
      if (one.eventId !== undefined && one.period) found.push(eventOf(one));
      else
        for (const [name, inner] of Object.entries(one)) {
          if (/^errors?$/.test(name) && inner && (!Array.isArray(inner) || inner.length)) errors.push(...(Array.isArray(inner) ? inner : [inner]).map((error) => str(dict(error).message, typeof error === "string" ? error : JSON.stringify(error))));
          else walk(inner);
        }
    }
  };
  walk(said);
  return { events: found, errors };
}

/** What an answer shows of the change; one that names an error is held against what was asked for. */
function shown(plan: WritePlan, answer: unknown, wanted: State): State | undefined {
  const { events: made, errors } = told(answer);
  const first = made[0];
  if (errors.length) {
    plan.sets = { ...wanted, error: "none" };
    return { error: errors.join("; ") };
  }
  if (!first) return undefined;
  return { title: first.title, when: whenText(first), id: made.map((one) => one.id).join(" "), page: str(first.raw.webUrl) };
}

const add: Command = defineWrite(api, {
  spec: {
    path: "calendar add",
    summary: "Make an event: time, length, people, room, place, repetition, call",
    positionals: [{ name: "title", desc: "Its title", required: true }],
    flags: [...TIME_FLAGS, ...ABOUT_FLAGS, { name: "calendar", type: "string", value: "<name>", desc: "The calendar it goes into; default: the main one" }, { name: "no-call", type: "boolean", desc: "Without a video call" }, ZONE],
    needs: ["at"],
    examples: [`${BIN} calendar add "Review" --at "2026-12-28 14:00" --for 45m --with ada@example.com`, `${BIN} calendar add "Standup" --at "tomorrow 9:30" --for 15m --repeat weekdays --no-call`, `${BIN} calendar add "Off" --at 2026-12-31 --for 2d`],
    notes: ["People in --with and --optional get an invitation from their calendar"],
  },
  noDiff: "a new event has no state before",
  plan: async (parsed) => {
    const zone = zoneOf(flagString(parsed, "zone"));
    const title = parsed.positionals[0] as string;
    const time = periodOf(parsed, zone) ?? usage("when is it?", ['--at "2026-12-28 14:00", --at "tomorrow 9:30", or a day alone for all day']);
    const [invited, calendar] = await Promise.all([people(parsed), flagString(parsed, "calendar") ? calendarOf(flagString(parsed, "calendar") as string) : undefined]);
    const rules = flagList(parsed, "repeat").map(repeatRule);
    const [place, text] = [flagString(parsed, "place"), flagString(parsed, "text")];
    const wanted: State = { title, when: time.text, ...(invited.length ? { invited: names(invited) } : {}), ...(rules.length ? { repeats: rules.join(" ") } : {}) };
    const plan: WritePlan = {
      target: calendar ? `calendar '${calendar.name}'` : "the main calendar",
      effect: `make the event '${title}', ${time.text} (${zone})${invited.length ? `, and invite ${names(invited)}` : ""}`,
      done: `made the event '${title}'`,
      operation: "mcp-calendar-create-events",
      input: { body: { timeZone: zone, events: [{ summary: title, period: time.period, ...(text ? { description: text } : {}), ...(place ? { location: place } : {}), ...(rules.length ? { recurrenceRules: rules } : {}), ...(invited.length ? { attendees: invited } : {}), ...(flagList(parsed, "room").length ? { resources: roomsOf(parsed) } : {}), ...(calendar ? { calendar: calendarBody(calendar) } : {}), ...(flagBool(parsed, "no-call") ? { disableConferencing: true } : {}) }] } },
      sets: wanted,
      whole: true,
      after: (answer) => shown(plan, answer, wanted),
      check: `${BIN} calendar list ${time.text.split(" ")[1]}`,
    };
    return plan;
  },
});

const EVENTS = { name: "event", desc: "One or more events: id, Notion Calendar link, or exact title", required: true, variadic: true };
const reference = (event: EventRef): Dict => ({ calendar: calendarBody(event.calendar), eventId: event.id, ...(event.title ? { eventSummary: event.title } : {}) });
const called = (list: EventRef[]): string => list.map((event) => (event.title ? `'${event.title}'` : event.id)).join(", ");
const found = (parsed: Parsed, zone: string, from = 0): Promise<EventRef[]> => Promise.all(parsed.positionals.slice(from).map((text) => findEvent(text, zone)));

const set: Command = defineWrite(api, {
  spec: {
    path: "calendar set",
    summary: "Change events: title, time, length, people, room, place, description, repetition, call",
    positionals: [EVENTS],
    flags: [{ name: "title", type: "string", value: "<title>", desc: "A new title" }, ...TIME_FLAGS, ...ABOUT_FLAGS.map((flag) => (flag.name === "with" ? { ...flag, desc: "The people of the event from now on, instead of those before" } : flag)), { name: "invite", type: "list", value: "<people>", desc: "Invite these people beside those who are in it" }, { name: "drop", type: "list", value: "<people>", desc: "Take these people out" }, { name: "call", type: "boolean", desc: "Add a video call, when the event has people and none yet" }, ZONE],
    examples: [`${BIN} calendar set <event> --at "friday 15:00"`, `${BIN} calendar set <event> --invite ada@example.com --call`, `${BIN} calendar set <event> <event> --place "Room 2"`],
    notes: ["--at alone moves the event and keeps its length", "People of an event may get a mail about the change"],
  },
  noDiff: "`calendar show <event>` prints the event before the change",
  plan: async (parsed) => {
    const zone = zoneOf(flagString(parsed, "zone"));
    const list = await found(parsed, zone);
    const [invited, more, drop] = await Promise.all([people(parsed), emails(parsed, "invite"), emails(parsed, "drop")]);
    const rules = flagList(parsed, "repeat").map(repeatRule);
    const texts: Array<[string, string]> = [["title", "summary"], ["place", "location"], ["text", "description"]];
    const wanted: State = {};
    const updates = list.map((event) => {
      const time = periodOf(parsed, zone, event);
      const before = guests(event.raw ?? {}).map((one) => ({ email: str(one.email), ...(one.displayName ? { displayName: str(one.displayName) } : {}), ...(one.isOptional ? { isOptional: true } : {}) }));
      if ((more.length || drop.length) && !event.raw) usage(`who is in ${called([event])} is not known from its link`, [`Run \`${BIN} calendar list\` for that day and name the event by its id`]);
      const attendees = more.length || drop.length ? [...(invited.length ? invited : before).filter((one) => !drop.includes(str(one.email)) && !more.includes(str(one.email))), ...more.map((email) => ({ email }))] : invited.length ? invited : undefined;
      const update: Dict = {
        ...Object.fromEntries(texts.filter(([flag]) => flagString(parsed, flag) !== undefined).map(([flag, name]) => [name, flagString(parsed, flag)])),
        ...(time ? { period: time.period } : {}),
        ...(rules.length ? { recurrenceRules: rules } : {}),
        ...(attendees ? { attendees } : {}),
        ...(flagList(parsed, "room").length ? { resources: roomsOf(parsed) } : {}),
        ...(flagBool(parsed, "call") ? { addConferencing: true } : {}),
      };
      if (!Object.keys(update).length) usage("nothing to change", ["--title, --at, --for, --until, --with, --invite, --drop, --room, --place, --text, --repeat or --call"]);
      if (time) wanted.when = time.text;
      if (attendees) wanted.people = names(attendees);
      return { updateType: "UPDATE", event: reference(event), update };
    });
    for (const [flag] of texts) if (flagString(parsed, flag) !== undefined) wanted[flag] = flagString(parsed, flag) as string;
    if (rules.length) wanted.repeats = rules.join(" ");
    if (flagBool(parsed, "call")) wanted.call = "added";
    const plan: WritePlan = {
      target: `event ${called(list)}`,
      effect: `change ${Object.entries(wanted).map(([name, value]) => `${name} to ${value}`).join(", ")}`,
      done: `changed ${plural(list.length, "event")}`,
      operation: "mcp-calendar-update-events",
      input: { body: { timeZone: zone, updates } },
      sets: wanted,
      whole: true,
      after: (answer) => shown(plan, answer, wanted),
      check: `${BIN} calendar show ${list[0]?.id}`,
    };
    return plan;
  },
});

const ANSWERS: Record<string, string> = { yes: "accepted", no: "declined", maybe: "tentative", unset: "needsAction" };

const answer: Command = defineWrite(api, {
  spec: {
    path: "calendar answer",
    summary: "Answer invitations: yes, no or maybe, with a comment if you like",
    positionals: [{ name: "answer", desc: "yes, no, maybe, or unset to take the answer back", required: true }, EVENTS],
    flags: [{ name: "comment", type: "string", value: "<text>", desc: "A word to the organizer" }, ZONE],
    examples: [`${BIN} calendar answer yes <event>`, `${BIN} calendar answer no <event> <event> --comment "On holiday"`],
    notes: ["The organizer sees the answer"],
  },
  noDiff: "`calendar show <event>` prints the answer given before",
  plan: async (parsed) => {
    const zone = zoneOf(flagString(parsed, "zone"));
    const word = (parsed.positionals[0] as string).toLowerCase();
    const status = ANSWERS[word] ?? usage(`'${parsed.positionals[0]}' is no answer`, [`${BIN} calendar answer yes|no|maybe <event>`]);
    const list = await found(parsed, zone, 1);
    const comment = flagString(parsed, "comment");
    const plan: WritePlan = {
      target: `event ${called(list)}`,
      effect: `answer ${word}${comment ? ` with '${comment}'` : ""}`,
      done: `answered ${word} to ${plural(list.length, "event")}`,
      operation: "mcp-calendar-update-events",
      input: { body: { timeZone: zone, updates: list.map((event) => ({ updateType: "RSVP", event: reference(event), rsvp: { responseStatus: status, ...(comment ? { comment } : {}) } })) } },
      sets: { answer: word },
      after: (said) => {
        const { errors } = told(said);
        if (!errors.length) return undefined;
        plan.sets = { error: "none" };
        return { error: errors.join("; ") };
      },
      check: `${BIN} calendar show ${list[0]?.id}`,
    };
    return plan;
  },
});

const cancel: Command = defineWrite(api, {
  spec: {
    path: "calendar cancel",
    summary: "Cancel events you organize",
    positionals: [EVENTS],
    flags: [ZONE],
    examples: [`${BIN} calendar cancel <event>`, `${BIN} calendar cancel <event> <event>`],
    notes: ["People of the event may get a mail; to stay away from somebody else's event, `calendar answer no <event>`"],
  },
  noDiff: "`calendar show <event>` prints the event before it is cancelled",
  plan: async (parsed) => {
    const list = await found(parsed, zoneOf(flagString(parsed, "zone")));
    const plan: WritePlan = {
      target: `event ${called(list)}`,
      effect: "cancel it",
      done: `cancelled ${plural(list.length, "event")}`,
      operation: "mcp-calendar-cancel-events",
      input: { body: { events: list.map(reference) } },
      sets: { cancelled: called(list) },
      after: (said) => {
        const { errors } = told(said);
        if (!errors.length) return undefined;
        plan.sets = { error: "none" };
        return { error: errors.join("; ") };
      },
      check: `${BIN} calendar list`,
    };
    return plan;
  },
});

const free: Command = {
  spec: {
    path: "calendar free",
    summary: "Show when there is time: the gaps between the events, for you alone or together with coworkers",
    positionals: [DAY_ARGUMENT],
    flags: [
      ...RANGE,
      { name: "for", type: "string", value: "<length>", default: "30m", desc: "Only gaps at least this long" },
      { name: "hours", type: "string", value: "<from-to>", default: "09:00-18:00", desc: "The hours of a day that count" },
      { name: "weekends", type: "boolean", desc: "Saturday and Sunday too" },
      { name: "with", type: "list", value: "<people>", desc: "Coworkers who have to be free as well" },
      { name: "calendar", type: "string", value: "<name>", desc: "Look at this calendar only" },
      ZONE,
    ],
    examples: [`${BIN} calendar free`, `${BIN} calendar free tomorrow --for 1h`, `${BIN} calendar free week --with ada@example.com --hours 10:00-17:00`],
    screen: { none: "it works the gaps out from the events, no page shows them" },
  },
  run: async (parsed) => {
    const range = rangeOf(parsed);
    const long = lengthOf(flagString(parsed, "for") ?? "30m");
    const hours = /^(\d{1,2})(?::(\d{2}))?-(\d{1,2})(?::(\d{2}))?$/.exec((flagString(parsed, "hours") ?? "09:00-18:00").replace(/\s/g, ""));
    const clock = (hour = "", minute = "00"): string => `${hour.padStart(2, "0")}:${minute}`;
    const [opens, closes] = [clock(hours?.[1], hours?.[2]), clock(hours?.[3], hours?.[4])];
    if (!hours || opens >= closes || closes > "24:00") usage(`--hours '${flagString(parsed, "hours")}' is not understood`, ["09:00-18:00"]);
    const people = await emails(parsed);
    const calendar = flagString(parsed, "calendar");
    const [own, others] = await Promise.all([ownEvents(range.from, range.to, range.zone), people.length ? coworkersEvents(people, range.from, range.to, range.zone) : []]);
    // An event that lasts all day is a note about the day more often than work: it is named, and does not take the day.
    const busy = [...own.events.filter((event) => !calendar || same(event.calendarName, calendar)), ...others].filter((event) => !event.raw.isTransparent && event.raw.responseStatus !== "declined").sort((a, b) => a.start.localeCompare(b.start));
    const now = localOf(new Date(), range.zone);
    const gaps: Array<{ day: string; free: string; long: string }> = [];
    for (let day = range.from; day < range.to; day = dayAfter(day, 1)) {
      if (!flagBool(parsed, "weekends") && /^S/.test(weekday(day))) continue;
      const end = closes === "24:00" ? `${dayAfter(day, 1)}T00:00` : `${day}T${closes}`;
      let from = `${day}T${opens}`;
      if (now > from) from = now;
      const gap = (to: string): void => {
        const size = minutesBetween(from, to);
        if (size >= long) gaps.push({ day: `${weekday(day)} ${day}`, free: `${from.slice(11)}-${to.slice(11)}`, long: `${Math.floor(size / 60) ? `${Math.floor(size / 60)}h` : ""}${size % 60 ? `${size % 60}m` : ""}` });
      };
      for (const event of busy.filter((one) => !one.allDay && one.start < end && one.end > from)) {
        if (event.start > from) gap(event.start);
        if (event.end > from) from = event.end;
      }
      if (from < end) gap(end);
    }
    const whole = busy.filter((event) => event.allDay);
    return {
      ...head(view(`time free for ${flagString(parsed, "for") ?? "30m"} or more, ${span(range)}, ${opens} to ${closes}`, "earliest first")),
      time_zone: range.zone,
      ...(own.accounts.length ? {} : { note: "no calendar is connected to this Notion account, so nothing counts as taken" }),
      ...(people.length ? { with: people.join(", ") } : {}),
      ...(whole.length ? { all_day: whole.map((event) => `${whenText(event)}: ${event.title}`) } : {}),
      count: count(gaps.length, gaps.length, "gap"),
      gaps: gaps.length ? gaps : `no gap of ${flagString(parsed, "for") ?? "30m"} in these days`,
      help: own.accounts.length ? [`\`${BIN} calendar add "<title>" --at "<day> <time>" --for <length>\` takes one`] : CONNECT,
    } as Output;
  },
};

const group: Group = {
  name: "calendar",
  summary: "Notion Calendar: the next days, new events, changes, invitations, free time, rooms, contacts",
  subcommands: { list: events, show, add, set, answer, cancel, free, calendars: sources, rooms, contacts },
  fallback: "list",
};

export default group;
