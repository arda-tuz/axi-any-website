import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../../../test/e2e/bench.ts";
import { ADA, BOB } from "../../../test/e2e/overleaf.ts";

const it = bench("share");

test("the owner sees members, invitations, requests and links; a member sees the members", async () => {
  const { people, link } = await it.ok("list", "Sample thesis");
  assert.deepEqual(people.map((one: { role: string; state: string }) => [one.role, one.state]), [["owner", "member"], ["can edit", "member"], ["can edit", "asks for more rights"]]);
  assert.match(link, /^off/);
  const other = await it.ok("list", "Group report");
  assert.equal(other.people[0].person, "Ada Example <ada@example.org>");
  assert.match(JSON.stringify(other.help), /Only the owner/);
});

test("an invitation is sent, sent again and taken back; what Overleaf refuses is said in words", async () => {
  assert.equal(changed(await it.ok("invite", "Sample thesis", "new@example.org", "--role", "view")).state, "invited");
  assert.equal((await it.ok("invite", "Sample thesis", "new@example.org", "--role", "view")).outcome, "no-op");
  await it.ok("resend", "Sample thesis", "new@example.org");
  await it.ok("uninvite", "Sample thesis", "new@example.org");
  assert.equal(it.thesis.invites.length, 0);
  assert.match((await it.no("OVERLEAF_ERROR", "invite", "Sample thesis", "other@example.org", "--role", "edit")).error, /plan/);
  assert.match((await it.no("OVERLEAF_ERROR", "invite", "Sample thesis", "not-an-address", "--role", "view")).error, /no e-mail address/);
  await it.no("VALIDATION_ERROR", "invite", "Sample thesis", "x@example.org", "--role", "boss");
});

test("a request is granted or declined, a role changed, a person taken out", async () => {
  await it.ok("grant", "Sample thesis", BOB.email, "--role", "view", "--quiet");
  assert.deepEqual(it.sent("access-grant"), { privilegeLevel: "readOnly", notify: false, source: "share-modal" });
  assert.deepEqual(changed(await it.ok("role", "Sample thesis", ADA.email, "--role", "view")), { role: "can view" });
  await it.ok("remove", "Sample thesis", BOB.id);
  assert.deepEqual(it.thesis.members.map(({ who }) => who.first_name), ["Ada"]);
  it.thesis.asks.push(BOB);
  await it.ok("decline", "Sample thesis", BOB.email);
  assert.equal(it.thesis.asks.length, 0);
});

test("the links are turned on and off, more rights are asked for, an invitation is accepted", async () => {
  assert.equal(changed(await it.ok("link", "Sample thesis", "on")).view, "https://www.overleaf.com/read/viewlink");
  await it.ok("link", "Sample thesis", "off");
  assert.equal(it.thesis.link, "private");
  await it.ok("ask", "Lecture notes");
  assert.deepEqual(it.sent("access-ask"), { privilegeLevel: "readAndWrite" });
  assert.equal((await it.ok("ask", "Sample thesis")).outcome, "no-op");
  await it.ok("accept", "https://www.overleaf.com/project/5effffffffffffffffffffff/invite/token/good-token");
  assert.ok(it.site.named("Joint grant"));
  await it.no("VALIDATION_ERROR", "accept", "https://example.org/x");
});

test("a project gets another owner, and the old one stays a member", async () => {
  await it.ok("transfer", "Sample thesis", ADA.email);
  assert.equal(it.thesis.owner.email, ADA.email);
  assert.equal((await it.ok("list", "Sample thesis")).people[0].person, "Ada Example <ada@example.org>");
});
