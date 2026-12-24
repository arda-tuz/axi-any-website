import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ME, SPACE, type Json } from "../share/fake.ts";
import type { SpaceDesk } from "./fake.ts";

let world: TestWorld;
let desk: SpaceDesk;
before(async () => {
  world = await openWorld();
  await world.signIn();
  desk = world.stateOf("workspace");
});
after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});
const ok = async (...args: string[]): Promise<Json> => {
  const result = await world.run(["workspace", ...args, "--json"]);
  assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
  return result.json();
};
const no = async (code: string, ...args: string[]): Promise<string> => {
  const result = await world.run(["workspace", ...args, "--json"]);
  assert.notEqual(result.code, 0, result.stdout);
  assert.equal(result.json().code, code, result.stdout);
  return result.stdout;
};
const now = (answer: Json): Json => Object.fromEntries(answer.changed.map((row: Json) => [row.what, row.after]));
const sent = (id: string): Json => world.fake.sent(id).at(-1)?.body as Json;

test("the workspaces with plan, people and what they hold", async () => {
  const { workspaces } = await ok();
  assert.deepEqual(workspaces.map((row: Json) => [row.name, row.in_use, row.you, row.plan, row.members, row.guests, row.blocks]), [["Örnek 2", "yes", "owner", "personal, student", 3, 2, "0"], ["Örnek 3", "", "member", "team, free", 8, 0, "640 of 1000"], ["(no name)", "", "-", "-", "-", "-", "-"]]);
});

test("settings are listed, changed in their three ways, and refused", async () => {
  const { settings } = await ok("settings");
  const value = (name: string): string => settings.find((row: Json) => row.setting === name).now;
  assert.deepEqual([value("name"), value("ai"), value("guests"), value("connections"), value("create-teamspaces")], ["Workshop", "on", "on (not set)", "any", "everyone (not set)"]);
  assert.match(JSON.stringify(await ok("settings", "zebra")), /0 settings/);
  assert.deepEqual(now(await ok("set", "name=Garden", "export=off", "page-analytics=off", "guests=off", "mcp-feedback=on", "email-domains=example.com, example.org")), { name: "Garden", export: "off", "page-analytics": "off", guests: "off", "mcp-feedback": "on", "email-domains": "example.com,example.org" });
  assert.deepEqual([sent("space-guests").newDisableGuestsValue, sent("space-guests").keepExistingGuests, sent("space-patch").settingsPatch], [true, true, { enable_mcp_tool_feedback: true }]);
  assert.deepEqual(desk.changes.slice(-2).map((one) => [one.command, one.path, one.args]), [["update", [], { name: "Garden", disable_export: true, email_domains: ["example.com", "example.org"] }], ["shallowMerge", ["settings"], { disable_page_analytics: true }]]);
  assert.equal((await ok("set", "export", "off")).outcome, "no-op");
  assert.match(await no("VALIDATION_ERROR", "set", "guests=maybe"), /on\|off/);
  assert.match(await no("VALIDATION_ERROR", "set", "gues=on"), /guests=on\|off/);
  await no("VALIDATION_ERROR", "set", "export");
});

test("plan, bill, invoices and what is used", async () => {
  const plan = await ok("plan");
  assert.deepEqual([plan.plan, plan.next_bill, plan.items[0].price, plan.items[0].number, plan.invoices[0].due, plan.invoices[0].paid], ["personal, student", "2026-02-01", "10.00 USD a month", 3, "12.00 USD", "11.00 USD"]);
  assert.deepEqual(plan.used, { blocks: "0", storage: "2.0 MB", ai_free_credits: "15 of 50", ai_paid_credits_left: 7, meeting_notes_minutes: "10 of 120" });
  desk.owner = false;
  const seen = await ok("plan");
  assert.deepEqual([seen.invoices, seen.next_bill], ["none", "-"]);
  desk.owner = true;
});

test("a workspace is made, exported, left and deleted", async () => {
  assert.equal(now(await ok("create", "Winter", "Garden", "--for", "team")).name, "Winter Garden");
  assert.deepEqual([sent("space-create").planType, sent("space-create").shouldCreateUserPersonaTeam], ["team", true]);
  await ok("export", "--as", "html", "--comments", "--no-files", "--views", "current");
  assert.deepEqual([sent("space-export").exportOptions.exportType, sent("space-export").exportOptions.includeContents, sent("space-export").exportOptions.collectionViewExportType, sent("space-export").shouldExportComments], ["html", "no_files", "currentView", true]);
  assert.match(JSON.stringify(await ok("exports")), /0 exports/);
  await no("NOTION_ERROR", "leave", "Örnek 2");
  assert.equal(now(await ok("leave", "örnek 3")).workspace, "gone");
  assert.deepEqual(sent("space-leave").userIds, [ME]);
  desk.gone = [];
  desk.unverified = true;
  assert.match(await no("NOTION_ERROR", "delete", "Örnek 3"), /confirm this one with a code or password/);
  desk.unverified = false;
  assert.equal(now(await ok("delete", "Örnek 3")).workspace, "gone");
  assert.match(await no("VALIDATION_ERROR", "delete", "Örnek 3"), /Örnek 2/);
  desk.gone = [];
});

test("connections: seen, renamed, cut for one and for all", async () => {
  assert.deepEqual((await ok("connections")).connections.map((row: Json) => [row.kind, row.name, row.of, row.last_used]), [["mcp", "Example client", "Sample Reader, Ann Page", "2026-01-01 01:00 UTC"], ["token", "Backup", "Sample Reader", "2026-01-02 00:00 UTC"]]);
  assert.equal(now(await ok("token-rename", "Backup", "Nightly backup")).name, "Nightly backup");
  await ok("disconnect", "example-key", "--of", "me");
  assert.deepEqual([sent("space-client-off").userId, desk.clients[0]?.connections.length], [ME, 1]);
  assert.equal(now(await ok("disconnect", "Example client")).connection, "gone");
  assert.equal(now(await ok("disconnect", "Nightly backup")).connection, "gone");
  assert.match(await no("VALIDATION_ERROR", "disconnect", "nothing"), /no connection/);
});

test("email domains that may join", async () => {
  assert.match(JSON.stringify(await ok("trusted")), /0 trusted domains/);
  assert.equal(now(await ok("trust", "example.com", "--ask"))["example.com"], "may join");
  assert.equal((await ok("trusted")).domains[0].joins, "request to join");
  await no("NOTION_ERROR", "trust", "gmail.com");
  assert.equal(now(await ok("untrust", "example.com"))["example.com"], "may not join");
  await no("VALIDATION_ERROR", "untrust", "example.com");
});

test("the audit log, and the plan it needs", async () => {
  assert.match(await no("FORBIDDEN", "audit"), /Enterprise/);
  desk.audit = [{ actorId: ME, actionName: "page.viewed", timestamp: 1767225600000, ipAddress: "192.0.2.1" }];
  const log = await ok("audit", "--since", "2026-01-01", "--by", "me", "--action", "page.viewed", "--after", "page-1");
  assert.deepEqual([log.events[0].who, log.events[0].action, log.events[0].from], ["Sample Reader", "page.viewed", "192.0.2.1"]);
  assert.match(JSON.stringify(log), /--after page-2/);
  assert.deepEqual([sent("space-audit").filters.actors, sent("space-audit").filters.timeRange.starting], [[{ type: "user", id: ME }], Date.UTC(2026, 0, 1)]);
  await no("VALIDATION_ERROR", "audit", "--since", "yesterday");
});

test("emojis: list, add from a file, rename, delete", async () => {
  assert.deepEqual((await ok("emoji")).emojis.map((row: Json) => [row.name, row.by, row.picture]), [["shipped", "Ann Page", "https://example.com/shipped.png"]]);
  const file = join(world.state, "leaf.png");
  writeFileSync(file, Buffer.from("89504e47", "hex"));
  assert.equal(now(await ok("emoji-add", ":leaf:", file)).name, "leaf");
  assert.equal(sent("space-emoji-new").url, "data:image/png;base64,iVBORw==");
  assert.equal(now(await ok("emoji-edit", "leaf", "--name", "tree", "--picture", "https://example.com/tree.png")).name, "tree");
  assert.equal((await ok("emoji-edit", "tree", "--name", "tree")).outcome, "no-op");
  await no("NOTION_ERROR", "emoji-add", "tree", "https://example.com/tree.png");
  await no("VALIDATION_ERROR", "emoji-add", "bush", "bush.txt");
  assert.deepEqual(now(await ok("emoji-delete", "tree", "shipped")), { tree: "gone", shipped: "gone" });
  assert.match(JSON.stringify(await ok("emoji")), /0 emojis/);
});

test("another workspace is used, and the connections stay with the one they belong to", async () => {
  const kept = readFileSync(join(world.state, "rest.json"), "utf8");
  const answer = await ok("use", "örnek", "3");
  assert.match(answer.connections, /the official API, the MCP server/);
  assert.equal(answer.before, "Örnek 2");
  assert.equal(readFileSync(join(world.state, `rest-${SPACE}.json`), "utf8"), kept);
  assert.ok(!existsSync(join(world.state, "rest.json")) && existsSync(join(world.state, `mcp-${SPACE}.json`)));
  assert.deepEqual((await ok()).workspaces.map((row: Json) => row.in_use), ["", "yes", ""]);
  assert.equal((await ok("use", "Örnek 3")).result, "in use already");
  assert.equal((await ok("use", SPACE)).connections, "as they were");
  await no("VALIDATION_ERROR", "use", "Nowhere");
});
