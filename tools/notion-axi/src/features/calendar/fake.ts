import type { Fake } from "axi-site-kit/testing";

type Json = any;

export interface Desk {
  /** Events of the own calendar, by id, as the site gives them. */
  events: Record<string, Json>;
  accounts: Json[];
  sent: Json[];
}

export const CALENDAR = { accountId: "acc-1", calendarId: "cal-1" };
const answer = (said: Json): Json => ({ body: { result: { content: [{ type: "text", text: JSON.stringify(said) }], structuredContent: said }, jsonrpc: "2.0", id: 1 }, unchecked: true });

export const event = (id: string, summary: string, start: string, end: string, more: Json = {}): Json => ({
  calendar: CALENDAR,
  eventId: id,
  summary,
  provider: "google",
  webUrl: `https://calendar.notion.so/event/${Buffer.from(`${id}/cal-1/acc-1`).toString("base64url")}`,
  period: start.length === 10 ? { type: "DATE", start: { date: start }, end: { date: end } } : { type: "DATE_TIME", start: { dateTime: `${start}:00.000+03:00`, timeZone: "Europe/Istanbul" }, end: { dateTime: `${end}:00.000+03:00`, timeZone: "Europe/Istanbul" } },
  isRecurring: false,
  isTransparent: false,
  isAutoBlock: false,
  isMeeting: true,
  ...more,
});

/** One connected account whose events change as the tools say. */
export default function install(fake: Fake): Desk {
  const account = { accountId: "acc-1", providerName: "google", email: "reader@example.com", capabilities: {} };
  const desk: Desk = {
    sent: [],
    accounts: [{ ...account, calendars: [{ ...CALENDAR, name: "İş & <Ev>", description: "", isPrimary: true, isReadOnly: false, isSelected: true, isHidden: false }] }],
    events: Object.fromEntries(
      [
        event("ev1", "Haftalık | sync", "2027-03-01T10:00", "2027-03-01T10:45", { attendees: [{ email: "ada@example.com", displayName: "Ada", responseStatus: "accepted" }, { email: "reader@example.com", responseStatus: "needsAction" }], responseStatus: "needsAction", location: "Oda 2", description: "Gündem\n- bir" }),
        event("ev2", "Öğle", "2027-03-01T12:00", "2027-03-01T13:00"),
        event("ev3", "Yol", "2027-03-01", "2027-03-02"),
        event("ev4", "Belki", "2027-03-01T15:00", "2027-03-01T16:00", { isTransparent: true }),
      ].map((one) => [one.eventId, one]),
    ),
  };
  const args = (body: unknown): Json => (body as Json).params.arguments;
  fake.handle("mcp-calendar-list-calendars", () => answer({ accounts: desk.accounts }));
  fake.handle("mcp-calendar-list-events", ({ body }) => {
    const { timeMin, timeMax } = args(body);
    if (Date.parse(timeMax) - Date.parse(timeMin) > 31 * 86_400_000) return { status: 200, body: { result: { isError: true, content: [{ type: "text", text: JSON.stringify({ code: "validation_error", message: "Request a date range of one month or less between timeMin and timeMax." }) }] }, jsonrpc: "2.0", id: 1 }, unchecked: true };
    const side = (one: Json): number => Date.parse(one.dateTime ?? `${one.date}T00:00+03:00`);
    const events = Object.values(desk.events).filter((one) => side(one.period.start) < Date.parse(timeMax) && side(one.period.end) > Date.parse(timeMin));
    return answer({ accounts: desk.accounts.map((one) => ({ ...one, calendars: one.calendars.map((calendar: Json) => ({ ...calendar, events })) })), userPreferences: {}, errors: [] });
  });
  fake.handle("mcp-calendar-list-coworkers-events", ({ body }) => answer({ coworkers: args(body).coworkerEmails.map((email: string) => ({ accountId: "acc-2", coworkerEmail: email, profile: { displayName: "Ada", email }, events: [event("co1", "Ders", "2027-03-01T10:30", "2027-03-01T11:30")] })), errors: [] }));
  fake.handle("mcp-calendar-list-contacts", ({ body }) => answer({ accounts: [{ ...account, category: "personal", contacts: args(body).queries.includes("ada") ? [{ displayName: "Ada", email: "ada@example.com" }] : [] }] }));
  fake.handle("mcp-calendar-create-events", ({ body }) => {
    desk.sent.push(args(body));
    const made = args(body).events.map((one: Json, i: number) => ({ ...event(`new${desk.sent.length}${i}`, one.summary, "2027-01-01", "2027-01-02"), ...one, period: one.period.type === "DATE" ? one.period : { type: "DATE_TIME", start: { dateTime: `${one.period.start.dateTime}.000+03:00` }, end: { dateTime: `${one.period.end.dateTime}.000+03:00` } } }));
    for (const one of made) desk.events[one.eventId] = one;
    return answer({ events: made, errors: [] });
  });
  fake.handle("mcp-calendar-update-events", ({ body }) => {
    desk.sent.push(args(body));
    const broken = args(body).updates.some((one: Json) => !desk.events[one.event.eventId]);
    return answer({ events: [], errors: broken ? [{ message: "Event not found in this calendar." }] : [] });
  });
  fake.handle("mcp-calendar-cancel-events", ({ body }) => {
    desk.sent.push(args(body));
    for (const one of args(body).events) delete desk.events[one.eventId];
    return answer({ errors: [] });
  });
  return desk;
}
