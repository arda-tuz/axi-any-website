import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ANN, BOB, GROUP, GUEST, ME, TEAM, type Json } from "../share/fake.ts";
import type { PeopleDesk } from "./fake.ts";

let world: TestWorld;
let desk: PeopleDesk;
before(async () => {
  world = await openWorld();
  await world.signIn();
  desk = world.stateOf("people");
});
after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});
const ok = async (...args: string[]): Promise<Json> => {
  const result = await world.run(["people", ...args, "--json"]);
  assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
  return result.json();
};
const no = async (code: string, ...args: string[]): Promise<string> => {
  const result = await world.run(["people", ...args, "--json"]);
  assert.notEqual(result.code, 0, result.stdout);
  assert.equal(result.json().code, code, result.stdout);
  return result.stdout;
};
const now = (answer: Json): Json => Object.fromEntries(answer.changed.map((row: Json) => [row.what, row.after]));
const sent = (id: string): Json => world.fake.sent(id).at(-1)?.body as Json;

test("who is in the workspace, with role, address and last visit", async () => {
  const { people } = await ok();
  assert.deepEqual(people.map((row: Json) => [row.name, row.role]), [["Sample Reader", "owner"], ["Ann Page", "member"], ["Bob Block", "restricted"], ["Gus Guest", "guest"]]);
  assert.equal(people[0].last_seen, "2026-01-01 00:00 UTC");
  assert.match(people[3].last_seen, /^invited 2025-12-31/);
  assert.deepEqual((await ok("list", "ann")).people.map((row: Json) => row.email), ["ann@example.com"]);
  // The list of the MCP server can leave somebody out; the name then comes from the record of the person.
  const gus = desk.people.find((one) => one.id === GUEST) as Json;
  gus.unlisted = true;
  assert.equal((await ok("list", "--role", "guest", "--fresh")).people[0].name, "Gus Guest");
  delete gus.unlisted;
  assert.match(JSON.stringify(await ok("list", "--role", "admin")), /0 people/);
  assert.match(JSON.stringify(await ok("list", "--removed")), /0 people removed lately/);
});

test("one person, and what a guest can open", async () => {
  const { person } = await ok("get", "ann@example.com");
  assert.deepEqual([person.role, person.time_zone, person.groups], ["member", "Europe/Lisbon", "Design"]);
  const gus = await ok("get", "Gus Guest");
  assert.deepEqual([gus.person.pages[0].title, gus.person.pages[0].can], ["Project plan", "comment"]);
  assert.deepEqual((await ok("guests")).pages.map((row: Json) => [row.guest, row.page, row.can]), [["Gus Guest", "Project plan", "comment"]]);
  await no("VALIDATION_ERROR", "get", "Nobody Here");
});

test("people are invited, get another role, and are removed", async () => {
  assert.equal(now(await ok("invite", "new@example.net", "--message", "Welcome", "--until", "2030-01-31"))["new@example.net"], "member");
  assert.deepEqual([sent("people-invite").target.table, sent("people-invite").message, sent("people-add").expirationTime], ["space", "Welcome", Date.UTC(2030, 0, 31)]);
  assert.equal(now(await ok("role", "bob@example.com", "gus@example.org", "--role", "member"))["bob@example.com"], "member");
  assert.equal(sent("people-add").membershipType, "member");
  assert.equal(desk.members[BOB], "member");
  assert.equal((await ok("role", "bob@example.com", "--role", "member")).outcome, "no-op");
  await ok("role", "bob@example.com", "--until", "never");
  assert.equal(sent("people-expiry").expirationTime, null);
  assert.equal(now(await ok("remove", "bob@example.com"))["bob@example.com"], "not in this workspace");
  await no("NOTION_ERROR", "remove", "me");
  await no("VALIDATION_ERROR", "invite", "nobody");
  await ok("transfer", "ann@example.com", "me");
  assert.deepEqual([sent("people-transfer").fromUserId, sent("people-transfer").toUserId], [ANN, ME]);
});

test("the invite link: seen, turned off, replaced", async () => {
  assert.deepEqual([(await ok("link")).works, (await ok("link")).address], ["on", "https://app.notion.com/invite/example-code"]);
  assert.equal(now(await ok("link-set", "--allow", "off")).works, "off");
  assert.match(now(await ok("link-set", "--new")).address, /another-code/);
  assert.equal((await ok("link-set", "--allow", "off")).outcome, "no-op");
  await no("VALIDATION_ERROR", "link-set");
});

test("groups: list, members, make, change, delete", async () => {
  assert.deepEqual((await ok("groups")).groups.map((row: Json) => [row.name, row.members]), [["Design", 2]]);
  assert.deepEqual((await ok("group", "design")).members.map((row: Json) => row.name), ["Sample Reader", "Ann Page"]);
  const { id } = now(await ok("group-create", "Writers", "--add", "me"));
  assert.equal(now(await ok("group-edit", "Writers", "--name", "Authors", "--add", "ann@example.com", "--owner", "me")).people, "Sample Reader, Ann Page");
  assert.equal(now(await ok("group-edit", id, "--remove", "ann@example.com")).people, "Sample Reader");
  assert.equal(now(await ok("group-delete", "Authors")).exists, "no");
  assert.ok(GROUP in (desk.tables.space_permission_group as Json));
  assert.match(await no("VALIDATION_ERROR", "group", "Authors"), /Design/);
});

test("teamspaces: list, settings, make, change, archive, restore", async () => {
  assert.deepEqual((await ok("teams")).teamspaces.map((row: Json) => [row.name, row.access, row.you, row.state]), [["Makers", "open", "owner", "active"]]);
  const makers = await ok("team", "Makers");
  assert.deepEqual([makers["members-can"], makers["others-can"], makers.people[0].name], ["edit", "view", "Sample Reader"]);
  const { id } = now(await ok("team-create", "deneme", "--access", "closed", "--add", "ann@example.com"));
  assert.equal(sent("teams-create").settings.space_member_join_access, "invite_only");
  assert.deepEqual(now(await ok("team-edit", "deneme", "--name", "deneme 2", "--access", "private", "--members-can", "comment", "--guests", "off", "--add-owner", "bob@example.com", "--remove", "ann@example.com")), { name: "deneme 2", access: "private", "members-can": "comment", guests: "off", people: "Sample Reader (owner), Bob Block (owner)" });
  assert.equal(now(await ok("team-archive", id)).state, "archived");
  assert.equal((await ok("team-archive", id)).outcome, "no-op");
  assert.equal(now(await ok("team-restore", id)).state, "active");
  await no("VALIDATION_ERROR", "team", "Nowhere");
});

test("a teamspace is left, joined, and asked for", async () => {
  await no("NOTION_ERROR", "team-leave", "Makers");
  (desk.tables.team as Json)[TEAM].membership.push({ type: "owner", user_id: ANN, entity_type: "user" });
  assert.equal(now(await ok("team-leave", "Makers")).you, "-");
  assert.equal(now(await ok("team-join", "Makers")).you, "member");
  await ok("team-leave", "Makers");
  (desk.tables.team as Json)[TEAM].settings.space_member_join_access = "invite_only";
  await ok("team-join", "Makers", "--message", "Please");
  assert.deepEqual([sent("teams-ask").teamId, sent("teams-ask").message], [TEAM, "Please"]);
});
