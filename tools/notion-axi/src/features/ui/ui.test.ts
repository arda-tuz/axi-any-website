import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";

const PAGE = "0e0e6666-aaaa-4aaa-8aaa-000000000001";
const NOTE = "0e0e6666-aaaa-4aaa-8aaa-000000000002";
const HEX = PAGE.replace(/-/g, "");
let world: TestWorld;

before(async () => {
  world = await openWorld();
  await world.signIn();
  world.fake.handle("records", ({ body }) => {
    const map: any = { __version__: 3 };
    for (const { pointer } of (body as any).requests) (map[pointer.table] ??= {})[pointer.id] = { spaceId: "s", value: { role: "editor", value: { id: pointer.id, type: pointer.id === NOTE ? "meeting_note_page" : "page", content: [], properties: { title: [["Sunum | <taslak>"]] } } } };
    return { body: { recordMap: map }, unchecked: true };
  });
});

after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

/** A hand-over ends with exit code 1: nothing is done yet. */
const run = async (code: number, ...args: string[]): Promise<any> => {
  const ran = await world.run(["ui", ...args, "--json"]);
  assert.equal(ran.code, code, ran.stdout);
  return ran.json();
};
const handed = async (...args: string[]): Promise<any> => {
  const out = await run(1, ...args);
  assert.equal(out.code, "NEEDS_BROWSER");
  return out;
};

test("open a page, a view or a settings page", async () => {
  assert.equal((await handed("open", PAGE, "--view", NOTE)).page, `https://app.notion.com/p/${HEX}?v=${NOTE.replace(/-/g, "")}`);
  assert.match((await handed("open", "imports")).page, /\/\?target=imports&spaceId=/);
  assert.match(JSON.stringify(await run(2, "open")), /page/);
});

test("present a page", async () => {
  const out = await handed("present", PAGE);
  assert.match(JSON.stringify(out.batch), /Present/);
  assert.match(out.about?.note ?? JSON.stringify(out), /page is empty/);
});

test("record a meeting", async () => {
  assert.match(JSON.stringify(await handed("record", NOTE)), /Start transcribing/);
  assert.match(JSON.stringify(await run(2, "record", PAGE)), /is no meeting note/);
});

test("draw in a page", async () => {
  assert.match(JSON.stringify(await handed("draw", PAGE)), /\/excalidraw/);
});

test("connect an outside account", async () => {
  assert.match((await handed("connect", "calendar")).page, /target=mail_and_calendar/);
  assert.match(JSON.stringify((await handed("connect", "google", "drive")).batch), /Search connections.*Connect\|Manage\) Google Drive/);
});

test("import through a sign-in", async () => {
  const out = await handed("import", "Monday.com");
  assert.equal(out.target, "Monday.com");
  assert.match(JSON.stringify(out), /export the board as \.xlsx/);
  assert.match(JSON.stringify(await run(2, "import", "basecamp")), /does not import from 'basecamp'/);
});

test("email, password, passkey and two-factor window", async () => {
  for (const what of ["email", "password", "passkey", "two-step"]) assert.match((await handed(what)).page, /target=profile/);
});

test("plans and credits", async () => {
  assert.match((await handed("plan")).page, /target=plans/);
  assert.match((await handed("plan", "--credits")).page, /target=creditdash/);
});

test("install an app", async () => {
  assert.equal((await handed("app")).page, "https://www.notion.com/desktop");
  assert.match(JSON.stringify(await run(2, "app", "phone")), /no app 'phone'/);
});
