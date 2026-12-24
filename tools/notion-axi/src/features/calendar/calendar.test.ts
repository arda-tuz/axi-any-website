import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { event, type Desk } from "./fake.ts";

let world: TestWorld;
let desk: Desk;

before(async () => {
  world = await openWorld();
  await world.signIn();
  desk = world.stateOf<Desk>("calendar");
});
beforeEach(() => void (desk.sent.length = 0));

after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

const run = async (code: number, ...args: string[]): Promise<any> => {
  const ran = await world.run(["calendar", ...args, "--zone", "Europe/Istanbul", "--json"]);
  assert.equal(ran.code, code, ran.stdout);
  return ran.json();
};
const plain = async (code: number, ...args: string[]): Promise<any> => {
  const ran = await world.run(["calendar", ...args, "--json"]);
  assert.equal(ran.code, code, ran.stdout);
  return ran.json();
};

test("the events of a day in their order, and a long range asked month by month", async () => {
  const day = await run(0, "2027-03-01");
  assert.deepEqual(day.events.map((one: any) => [one.when, one.title]), [["Mon 2027-03-01 all day", "Yol"], ["Mon 2027-03-01 10:00-10:45", "Haftalık | sync"], ["Mon 2027-03-01 12:00-13:00", "Öğle"], ["Mon 2027-03-01 15:00-16:00", "Belki"]]);
  const before = world.fake.sent("mcp-calendar-list-events").length;
  const long = await run(0, "list", "--from", "2027-02-01", "--to", "2027-04-30", "--find", "sync");
  assert.equal(world.fake.sent("mcp-calendar-list-events").length - before, 4);
  assert.equal(long.events.length, 1);
  assert.match((await run(0, "2027-05-01")).events, /^0 events/);
  assert.match(JSON.stringify(await run(2, "list", "--from", "2027-02-30")), /is no day or time/);
  assert.deepEqual((await run(0, "list", "--from", "2027-03-01", "--days", "1", "--with", "ada")).events.map((one: any) => [one.title, one.person]), [["Ders", "Ada"]]);
});

test("one event with its people, by id, by title and by link", async () => {
  await run(0, "2027-03-01");
  const one = await run(0, "show", "ev1");
  assert.deepEqual(one.people, ["Ada, ada@example.com, yes", "reader@example.com, not answered"]);
  assert.equal(one.place, "Oda 2");
  assert.match((await run(0, "show", event("ev9", "", "2027-01-01", "2027-01-02").webUrl)).note, /known by its link only/);
  assert.match(JSON.stringify(await run(1, "show", "No such")), /no event 'No such'/);
});

test("make an event, with every part of it", async () => {
  const out = await run(0, "add", "Gözden geçirme", "--at", "2027-03-02 14:00", "--for", "45m", "--with", "ada", "--optional", "b@example.com", "--room", "room-1@example.com", "--place", "Lab", "--text", "a", "--repeat", "every 2 weeks on mo,we x10", "--calendar", "İş & <Ev>", "--no-call");
  assert.equal(out.outcome, "applied");
  assert.deepEqual(desk.sent[0].events, [{ summary: "Gözden geçirme", period: { type: "DATE_TIME", start: { dateTime: "2027-03-02T14:00:00", timeZone: "Europe/Istanbul" }, end: { dateTime: "2027-03-02T14:45:00", timeZone: "Europe/Istanbul" } }, description: "a", location: "Lab", recurrenceRules: ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10"], attendees: [{ email: "ada@example.com" }, { email: "b@example.com", isOptional: true }], resources: [{ email: "room-1@example.com", isOptional: false }], calendar: { accountId: "acc-1", calendarId: "cal-1" }, disableConferencing: true }]);
  await run(0, "add", "Tatil", "--at", "2027-03-05", "--for", "2d");
  assert.deepEqual(desk.sent[1].events[0].period, { type: "DATE", start: { date: "2027-03-05" }, end: { date: "2027-03-07" } });
  assert.match(JSON.stringify(await run(2, "add", "x")), /when is it/);
  assert.match(JSON.stringify(await run(2, "add", "x", "--at", "2027-03-05 14:00", "--until", "13:00")), /would end before it starts/);
  assert.match(JSON.stringify(await run(2, "add", "x", "--at", "tomorrow", "--with", "nobody")), /nobody is called 'nobody'/);
});

test("move, change, answer and cancel events", async () => {
  await run(0, "2027-03-01");
  await run(0, "set", "ev1", "--at", "2027-03-03 09:15", "--invite", "c@example.com", "--drop", "ada@example.com");
  assert.deepEqual(desk.sent[0].updates[0].update, { period: { type: "DATE_TIME", start: { dateTime: "2027-03-03T09:15:00", timeZone: "Europe/Istanbul" }, end: { dateTime: "2027-03-03T10:00:00", timeZone: "Europe/Istanbul" } }, attendees: [{ email: "reader@example.com" }, { email: "c@example.com" }] });
  await run(0, "answer", "maybe", "ev1", "ev2", "--comment", "Geç kalırım");
  assert.deepEqual(desk.sent[1].updates.map((one: any) => [one.updateType, one.event.eventId, one.rsvp.responseStatus]), [["RSVP", "ev1", "tentative"], ["RSVP", "ev2", "tentative"]]);
  assert.match(JSON.stringify(await run(2, "set", "ev1")), /nothing to change/);
  assert.match(JSON.stringify(await run(2, "answer", "perhaps", "ev1")), /is no answer/);
  assert.equal((await run(0, "cancel", "ev2", "--dry-run")).dry_run, "nothing was sent");
  assert.ok(desk.events.ev2);
  await run(0, "cancel", "ev2");
  assert.equal(desk.events.ev2, undefined);
  // The site answers 200 and names what went wrong in the answer.
  const out = await run(0, "answer", "yes", "ev2");
  assert.deepEqual([out.outcome, out.changed[0].after], ["unknown", "Event not found in this calendar."]);
  desk.events.ev2 = event("ev2", "Öğle", "2027-03-01T12:00", "2027-03-01T13:00");
});

test("the gaps of a day, alone and with a coworker", async () => {
  const alone = await run(0, "free", "2027-03-01", "--for", "1h");
  assert.deepEqual(alone.gaps.map((one: any) => one.free), ["09:00-10:00", "10:45-12:00", "13:00-18:00"]);
  assert.match(alone.all_day[0], /Yol/);
  const both = await run(0, "free", "2027-03-01", "--with", "ada@example.com", "--hours", "10-13");
  assert.deepEqual(both.gaps.map((one: any) => one.free), ["11:30-12:00"]);
  assert.match((await run(0, "free", "2027-03-06")).gaps, /^no gap/);
  assert.match(JSON.stringify(await run(2, "free", "--hours", "18-9")), /is not understood/);
});

test("calendars, contacts and rooms, and what to do when nothing is connected", async () => {
  assert.equal((await plain(0, "calendars")).calendars[0].is, "main");
  assert.equal((await plain(0, "contacts", "ada")).contacts[0].email, "ada@example.com");
  const rooms = await run(0, "rooms", "--at", "2027-03-01 14:00", "--people", "6", "--anywhere", "--limit", "5");
  assert.deepEqual(rooms.rooms[0], { at: "2027-03-01 14:00", room: "Lab & Atölye", holds: "8", where: "A, 2", email: "room-1@resource.example.com" });
  assert.deepEqual((world.fake.sent("mcp-calendar-list-calendar-resources").at(-1)?.body as any).params.arguments.timeSlots, [{ startAt: "2027-03-01T14:00:00+03:00", endAt: "2027-03-01T15:00:00+03:00" }]);
  const kept = desk.accounts.splice(0);
  const none = await run(0, "2027-04-01");
  assert.match(JSON.stringify(none), /no calendar is connected.*ui connect calendar/);
  desk.accounts.push(...kept);
});
