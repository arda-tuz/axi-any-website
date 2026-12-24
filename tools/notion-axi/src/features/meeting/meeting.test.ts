import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ADA, NOTE, PAGE, SOURCE, TABLE, type Notes } from "./fake.ts";

let world: TestWorld;
let site: Notes;

before(async () => {
  world = await openWorld();
  await world.signIn();
  site = world.stateOf<Notes>("meeting");
});
beforeEach(() => void (site.sent.length = 0));

after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

const run = async (code: number, ...args: string[]): Promise<any> => {
  const ran = await world.run(["meeting", ...args, "--json"]);
  assert.equal(ran.code, code, ran.stdout);
  return ran.json();
};
const filter = (): any => (world.fake.sent("mcp-query-meeting-notes").at(-1)?.body as any).params.arguments.filter;

test("the meeting notes, filtered by title, time and people", async () => {
  const all = await run(0);
  assert.deepEqual(all.meetings.map((one: any) => [one.title, one.with, one.made]), [["Haftalık | <sync>", "Ada", "2026-12-21 09:30"], ["Plan", "", "2026-12-14 09:30"]]);
  assert.equal(filter(), undefined);
  assert.equal((await run(0, "list", "sync", "--since", "2026-12-20", "--with", "ada@example.com")).meetings.length, 1);
  assert.deepEqual(filter().filters.map((one: any) => [one.property, one.filter.operator]), [["title", "string_contains"], ["created_time", "date_is_on_or_after"], ["attendees", "person_contains"]]);
  assert.match((await run(0, "list", "no", "such")).meetings, /^0 meeting notes that fit/);
  // The site takes groups only.
  await run(0, "list", "--filter", '{"property":"title","filter":{"operator":"string_contains","value":{"type":"exact","value":"plan"}}}');
  assert.deepEqual([filter().operator, filter().filters.length], ["and", 1]);
  assert.match(JSON.stringify(await run(2, "list", "--filter", "{x")), /--filter is not JSON/);
  site.more = true;
  assert.match(JSON.stringify(await run(0)), /There are more: --until 2026-12-14/);
  site.more = false;
});

test("a note with its summary, what is left to do, and the transcript when asked for", async () => {
  const one = await run(0, "show", NOTE);
  assert.equal(one.people, "Ada");
  assert.deepEqual(one.to_do, [{ done: "no", what: "Raporu yaz" }, { done: "yes", what: "Ada'yı ara" }]);
  assert.equal(one.transcript, undefined);
  assert.match(one.notes, /truncated|\.\.\./);
  assert.match(JSON.stringify(one.actions), /--full/);
  const said = await run(0, "show", NOTE, "--transcript", "--full");
  assert.equal(said.transcript, "Ada: Günaydın.\ns2: Hi <all>");
  assert.match(JSON.stringify(await run(1, "show", PAGE)), /is no meeting note/);
});

test("make a note by itself, in a database, or for an event", async () => {
  const out = await run(0, "create", "Yeni <not>", "--to", TABLE, "--text", "- bir\\n- iki");
  assert.match(out.changed[0].after, /app\.notion\.com/);
  assert.deepEqual(site.sent[0], { parent: { type: "dataSource", url: `collection://${SOURCE}` }, title: "Yeni <not>", content: "- bir\n- iki" });
  await run(0, "create", "--event", "Haftalık");
  assert.deepEqual(site.sent[1], { calendarEvent: { calendar: { accountId: "acc-1", calendarId: "cal-1" }, eventId: "ev1" } });
  assert.match(JSON.stringify(await run(2, "create")), /needs a title, or --event/);
  assert.match(JSON.stringify(await run(2, "create", "x", "--event", "ev1")), /an event gives its note the title/);
});

test("link a note to an event, and make a database one of meetings", async () => {
  await run(0, "link", NOTE, "ev1", "--beside");
  assert.deepEqual(site.sent[0], { calendar_event: { calendar: { account_id: "acc-1", calendar_id: "cal-1" }, event_id: "ev1" }, allow_other_meeting_notes: true });
  assert.match(JSON.stringify(await run(1, "link", NOTE, "No such")), /no event 'No such'/);
  await run(0, "convert", TABLE, "--date", "When", "--people", "Who");
  assert.deepEqual([site.sent[1].dateProperty, site.sent[1].attendeesProperty], ["When", "Who"]);
});

test("a recording becomes a note, in parts when it is long", async () => {
  const path = join(world.work, "Görüşme.m4a");
  writeFileSync(path, "sound");
  const out = await run(0, "transcribe", path, "--to", PAGE, "--language", "tr", "--no-summary");
  assert.deepEqual(out.changed.at(-1).after, "transcription_in_progress");
  assert.deepEqual([site.sent[0].source.type, site.sent[0].language, site.sent[0].options], ["file_upload", "tr", { kickoff_summary: false }]);
  writeFileSync(path, Buffer.alloc(21 * 1024 * 1024));
  await run(0, "transcribe", path, "--to", PAGE);
  assert.equal(world.fake.sent("rest-meeting-send").length, 4);
  await run(0, "transcribe", ADA);
  assert.deepEqual(site.sent.at(-1), { source: { type: "block", block_id: ADA } });
  assert.match(JSON.stringify(await run(2, "transcribe", "notes.txt", "--to", PAGE)), /is no recording/);
  world.fake.override("rest-meeting-record", { status: 400, body: { object: "error", status: 400, code: "validation_error", message: "This endpoint requires a plan with Notetaker enabled." } }, 1);
  assert.match(JSON.stringify(await run(1, "transcribe", ADA)), /requires a plan with Notetaker/);
});

test("how far a note is, and how much free time is left", async () => {
  assert.deepEqual(await run(0, "status"), { transcripts: "0 min of 120 min used", recording: "available" });
  assert.match((await run(0, "status", NOTE)).state, /written by hand/);
});
