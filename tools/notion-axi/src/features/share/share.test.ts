import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ANN, BOB, FORM, GROUP, HOME, ME, NEW, PLAN, SECRET, TABLE, TEAM, type Desk, type Json } from "./fake.ts";

let world: TestWorld;
let desk: Desk & { requests: Json[]; domains: Json[]; invited: Json[] };

before(async () => {
  world = await openWorld();
  await world.signIn();
  desk = world.stateOf("share");
});
after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

const ok = async (...args: string[]): Promise<Json> => {
  const result = await world.run(["share", ...args, "--json"]);
  assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
  return result.json();
};
const no = async (code: string, ...args: string[]): Promise<string> => {
  const result = await world.run(["share", ...args, "--json"]);
  assert.notEqual(result.code, 0, result.stdout);
  assert.equal(result.json().code, code, result.stdout);
  return result.stdout;
};
const after_ = (answer: Json): Json => Object.fromEntries(answer.changed.map((row: Json) => [row.what, row.after]));
const items = (id: string): Json[] => ((desk.tables.block as Json)[id].permissions ?? []) as Json[];
const item = (id: string, key: string, value: string): Json | undefined => items(id).find((one) => one[key] === value);

test("who can open a page, and from where they have it", async () => {
  const plan = await ok(PLAN);
  assert.deepEqual(plan.who.map((row: Json) => [row.who, row.kind, row.can]), [["Sample Reader", "person", "full"], ["Ann Page", "person", "edit"]]);
  assert.match(plan.who[0].from, /page 'Home base'/);
  assert.equal(plan.link.link, "off");
  assert.equal(plan.site, "not published");
  // A page with a list of its own takes nothing from above.
  const secret = await ok("show", SECRET);
  assert.equal(secret.access_from, "its own list");
  assert.deepEqual(secret.who.map((row: Json) => [row.who, row.can, row.from]), [["Sample Reader", "full", "here"], ["Design", "view", "here"]]);
  assert.match(await no("NOT_FOUND", "show", "0e0e0000-0000-4000-8000-000000000777"), /no page/);
});

test("a link is made, changed and turned off", async () => {
  const made = await ok("link", PLAN, "--can", "view", "--expires", "2030-01-31", "--duplicate", "off");
  assert.deepEqual(after_(made), { link: "view", expires: "2030-01-31 00:00 UTC", duplicate: "off" });
  assert.equal((await ok("link", PLAN, "--can", "view")).outcome, "no-op");
  assert.deepEqual(after_(await ok("link", PLAN, "--can", "edit", "--expires", "never")), { link: "edit", expires: "never" });
  assert.equal(item(PLAN, "type", "public_permission")?.role, "read_and_write");
  assert.equal(after_(await ok("link", PLAN, "--can", "off")).link, "off");
  assert.equal(item(PLAN, "type", "public_permission"), undefined);
  await no("VALIDATION_ERROR", "link", PLAN, "--expires", "soon");
  await no("VALIDATION_ERROR", "link", PLAN, "--can", "fill");
});

test("a form is opened to everyone and closed, named by its database", async () => {
  assert.equal(after_(await ok("link", TABLE, "--can", "fill")).link, "fill");
  const site = Object.values(desk.tables.site as Json)[0] as Json;
  assert.deepEqual([site.type, site.parent_id, (desk.tables.block as Json)[FORM].format.site_id], ["form", FORM, site.id]);
  assert.equal((await ok("show", TABLE)).form.link, "fill");
  assert.equal(after_(await ok("link", TABLE, "--can", "off")).link, "off");
});

test("people and groups get access, get less, and lose it", async () => {
  assert.deepEqual(after_(await ok("add", PLAN, "bob@example.com", "group:Design", "team:Makers", "--can", "comment")), { "bob@example.com": "comment", "group:Design": "comment", "team:Makers": "comment" });
  assert.deepEqual([item(PLAN, "user_id", BOB)?.role, item(PLAN, "group_id", GROUP)?.role, item(PLAN, "team_id", TEAM)?.type], ["comment_only", "comment_only", "explicit_team_permission"]);
  assert.equal(desk.invited.length, 0);
  assert.equal(after_(await ok("set", PLAN, "Bob Block", "--can", "view"))["Bob Block"], "view");
  assert.equal(after_(await ok("remove", PLAN, "bob@example.com", "group:Design", "team:Makers"))["bob@example.com"], "nothing");
  assert.equal(items(PLAN).length, 0);
  assert.match(await no("NOT_FOUND", "remove", PLAN, "bob@example.com"), /share show/);
  assert.match(await no("VALIDATION_ERROR", "add", PLAN, "group:Nobody"), /Design/);
  // Ann has edit from the page above: less than that needs a list of the page's own.
  const less = after_(await ok("set", PLAN, "ann@example.com", "--can", "view"));
  assert.deepEqual(less, { "ann@example.com": "view", access_from: "its own list" });
  assert.deepEqual([item(PLAN, "user_id", ANN)?.role, item(PLAN, "user_id", ME)?.role], ["reader", "editor"]);
  assert.equal(after_(await ok("inherit", PLAN)).access_from, "the pages above it, and its own");
  assert.equal(items(PLAN).length, 0);
});

test("somebody from outside is invited, with a message or without an email", async () => {
  const answer = after_(await ok("add", PLAN, "new@example.net", "known@example.org", "--can", "view", "--message", "Hello"));
  assert.deepEqual(answer, { "new@example.net": "view", "known@example.org": "view" });
  const [invitation] = desk.invited.splice(0);
  assert.deepEqual([invitation?.message, invitation?.disableInviteEmail, invitation?.target.id, invitation?.invitees[0]], ["Hello", false, PLAN, { userId: NEW, role: "reader" }]);
  assert.match(item(PLAN, "user_id", NEW)?.invite_id, /^0e0e/);
  await ok("add", PLAN, "bob@example.com", "--quiet");
  assert.equal(desk.invited.splice(0)[0]?.disableInviteEmail, true);
  const dry = await ok("add", PLAN, "third@example.net", "--dry-run");
  assert.match(JSON.stringify(dry), /third@example.net/);
  assert.equal(desk.invited.length, 0);
  await ok("inherit", PLAN);
});

test("a page is opened to the workspace, and given its own list", async () => {
  assert.equal(after_(await ok("workspace", PLAN, "--can", "view")).workspace, "view");
  assert.equal(after_(await ok("workspace", PLAN, "--can", "off")).workspace, "nothing");
  assert.equal(after_(await ok("restrict", PLAN)).access_from, "its own list");
  assert.equal(items(PLAN).filter((one) => one.type === "user_permission").length, 2);
  assert.equal(after_(await ok("restrict", PLAN, "--only-me")).in_its_list, "1");
  assert.equal((await ok("restrict", PLAN)).outcome, "no-op");
  await ok("inherit", PLAN);
  assert.equal((await ok("inherit", PLAN)).outcome, "no-op");
});

test("a page is published with its look, changed, listed and taken down", async () => {
  const made = after_(await ok("publish", PLAN, "--slug", "the-plan", "--title", "The plan", "--search", "on", "--theme", "dark", "--breadcrumbs", "off", "--nav", HOME));
  assert.deepEqual([made.site, made.slug, made.title, made.search, made.theme, made.breadcrumbs, made.nav], ["https://example.notion.site/the-plan", "the-plan", "The plan", "on", "dark", "off", HOME.replace(/-/g, "")]);
  assert.equal(world.fake.sent("share-scan").length, 1);
  assert.deepEqual(after_(await ok("publish", PLAN, "--title", "", "--nav", "none", "--duplicate", "off")), { title: "-", duplicate: "off", nav: "-" });
  assert.equal((await ok("publish", PLAN)).outcome, "no-op");
  assert.equal((await ok("show", PLAN)).site.slug, "the-plan");
  assert.equal((await ok("sites")).pages[0].address, "https://example.notion.site/the-plan");
  assert.match(JSON.stringify(await ok("sites", "--type", "links")), /0 pages/);
  await no("VALIDATION_ERROR", "publish", PLAN, "--domain", "nowhere.example");
  assert.equal(after_(await ok("unpublish", PLAN))[`site of ${PLAN.replace(/-/g, "")}`], "off");
  assert.equal((await ok("unpublish", PLAN)).outcome, "no-op");
});

test("a refused slug says which steps were done", async () => {
  assert.match(await no("NOTION_ERROR", "publish", PLAN, "--slug", "No Good"), /not a valid slug/);
  await ok("unpublish", PLAN);
});

test("requests for access are listed and answered", async () => {
  const [request] = (await ok("requests")).requests;
  assert.deepEqual([request.who, request.for, request.can, request.message], ["Bob Block", "Project plan", "comment", "For the review"]);
  await ok("answer", request.id, "yes", "--can", "view");
  assert.deepEqual([(world.fake.sent("share-resolve").at(-1)?.body as Json).status, (world.fake.sent("share-resolve").at(-1)?.body as Json).permissionRole], ["approved", "reader"]);
  assert.match(JSON.stringify(await ok("requests")), /0 requests/);
  await no("VALIDATION_ERROR", "answer", request.id, "perhaps");
  await no("NOT_FOUND", "answer", request.id, "no");
});

test("the addresses for sites: add, rename, home page, delete", async () => {
  assert.equal((await ok("domains")).domains[0].address, "example.notion.site");
  assert.match(after_(await ok("domain", "deneme.notion.site", "--add")).addresses, /deneme\.notion\.site/);
  assert.match(after_(await ok("domain", "deneme.notion.site", "--rename", "deneme-iki")).addresses, /deneme-iki\.notion\.site/);
  await ok("domain", "deneme-iki.notion.site", "--home", PLAN);
  assert.equal((world.fake.sent("share-domain-home")[0]?.body as Json).publicHomePage, PLAN);
  await ok("domain", "deneme-iki.notion.site", "--delete", "--move-to", "example.notion.site");
  await ok("domain", "deneme.example", "--add");
  await ok("domain", "deneme.example", "--delete");
  assert.equal((await ok("domains")).domains.length, 1);
  await no("VALIDATION_ERROR", "domain", "example.notion.site");
});
