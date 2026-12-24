import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ME, type Json } from "../share/fake.ts";
import { VIEW, type AccountDesk } from "./fake.ts";

let world: TestWorld;
let desk: AccountDesk;
before(async () => {
  world = await openWorld();
  await world.signIn();
  desk = world.stateOf("account");
});
after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});
const ok = async (...args: string[]): Promise<Json> => {
  const result = await world.run(["account", ...args, "--json"]);
  assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
  return result.json();
};
const no = async (code: string, ...args: string[]): Promise<string> => {
  const result = await world.run(["account", ...args, "--json"]);
  assert.notEqual(result.code, 0, result.stdout);
  assert.equal(result.json().code, code, result.stdout);
  return result.stdout;
};
const now = (answer: Json): Json => Object.fromEntries(answer.changed.map((row: Json) => [row.what, row.after]));
const sent = (id: string): Json => world.fake.sent(id).at(-1)?.body as Json;

test("the account: addresses, language, how it signs in", async () => {
  const seen = await ok();
  assert.deepEqual([seen.name, seen.emails.map((one: Json) => [one.email, one.main]), seen.time_zone, seen.sign_in.password, seen.support_access], ["Sample Reader", [["reader@example.com", true], ["second@example.com", false]], "Europe/Lisbon", "disabled", "off"]);
  assert.equal(seen.cookies, "necessary on, preference off, performance off, targeting on");
});

test("settings are listed and changed, those of the account and those of the workspace", async () => {
  const value = async (name: string): Promise<string> => (await ok("settings")).settings.find((row: Json) => row.setting === name).now;
  assert.deepEqual([await value("week-start"), await value("start-page"), await value("notify-slack"), await value("numbers")], ["monday", "top", "connected", "-"]);
  assert.match(JSON.stringify(await ok("settings", "zebra")), /0 settings/);
  assert.deepEqual(now(await ok("set", "week-start=sunday", "language=de-DE", "auto-time-zone=off", "notify-email=off", "start-page=last", "notify-slack=off")), { "week-start": "sunday", language: "de-DE", "auto-time-zone": "off", "notify-email": "off", "start-page": "last", "notify-slack": "off" });
  assert.deepEqual(desk.changes.slice(-3).map((one) => [one.table, one.id, one.path, one.args]), [
    ["user_settings", ME, ["settings"], { start_day_of_week: 0, preferred_locale: "de-DE", disable_auto_set_timezone: true, preferred_locale_origin: "user_selected" }],
    ["space_view", VIEW, [], { notify_email: false }],
    ["space_view", VIEW, ["settings"], { on_app_start: "last_visited_page", notify_slack: null }],
  ]);
  assert.equal((await ok("set", "week-start", "sunday")).outcome, "no-op");
  assert.match(await no("VALIDATION_ERROR", "set", "time-zone=Mars/Base"), /Europe\/Istanbul/);
  await no("VALIDATION_ERROR", "set", "week-start=friday");
});

test("name and picture", async () => {
  assert.deepEqual(now(await ok("profile", "--name", "Ann Reader", "--picture", "https://example.com/a.png")), { name: "Ann Reader", picture: "https://example.com/a.png" });
  assert.equal(now(await ok("profile", "--picture", "none")).picture, "none");
  assert.equal(sent("account-profile").removeProfilePhoto, true);
  assert.equal((await ok("profile", "--name", "Ann Reader")).outcome, "no-op");
  await no("VALIDATION_ERROR", "profile");
});

test("devices: list, sign one out, sign the others out", async () => {
  const { devices } = await ok("devices");
  assert.deepEqual(devices.map((row: Json) => [row.device, row.this_session, row.place, row.last_used]), [["This one", "yes", "Porto", "2026-01-01 03:00 UTC"], ["Example phone", "", "Lisbon", "2026-01-01 01:00 UTC"], ["Example laptop", "", "Porto", "2026-01-01 02:00 UTC"]]);
  assert.deepEqual(Object.values(now(await ok("sign-out", devices[1].id))), ["signed out"]);
  assert.deepEqual(desk.devices.map((one) => one.device_name), ["Example laptop"]);
  await ok("sign-out", "--others");
  assert.equal((await ok("sign-out", "--others")).outcome, "no-op");
  await no("VALIDATION_ERROR", "sign-out");
  await no("VALIDATION_ERROR", "sign-out", devices[1].id);
});

test("addresses: another main one, one removed", async () => {
  await no("NOTION_ERROR", "email-remove", "reader@example.com");
  assert.equal(now(await ok("email-main", "second@example.com"))["second@example.com"], "main address");
  assert.equal(now(await ok("email-remove", "reader@example.com"))["reader@example.com"], "none");
  await no("VALIDATION_ERROR", "email-main", "reader@example.com");
});

test("cookies and access for the support", async () => {
  assert.deepEqual(now(await ok("cookies", "--allow", "preference")), { preference: "on", targeting: "off" });
  assert.deepEqual([sent("account-cookies").document_version, sent("account-cookies").permission.necessary], ["v10", true]);
  assert.equal((await ok("cookies", "--allow", "preference")).outcome, "no-op");
  await no("VALIDATION_ERROR", "cookies", "--allow", "crumbs");
  assert.equal((await ok("support", "off")).outcome, "no-op");
  assert.equal(now(await ok("support", "7")).support, "may look");
  assert.match((await ok()).support_access, /^until /);
  assert.equal(now(await ok("support", "off")).support, "off");
  await no("VALIDATION_ERROR", "support", "soon");
});

test("what only the browser or the person can do is handed over", async () => {
  const theme = await no("NEEDS_BROWSER", "theme", "--look", "dark");
  assert.match(theme, /target=user_settings/);
  assert.match(await no("NEEDS_BROWSER", "theme", "--contrast", "high", "--desktop-links", "off"), /High contrast/);
  await no("VALIDATION_ERROR", "theme");
});

test("the account is deleted", async () => {
  await ok("delete", "--dry-run");
  assert.equal(desk.deleted, false);
  await ok("delete");
  assert.equal(desk.deleted, true);
});
