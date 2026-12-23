import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed } from "../../../test/e2e/bench.ts";

const it = bench("account");

test("the account says who it is, what the plan allows, and whom one has worked with", async () => {
  const { account, plan_allows: plan } = await it.ok("view");
  assert.equal(account.emails, "sam@example.org (main)");
  assert.equal(plan["seconds a compile may take"], 10);
  assert.deepEqual((await it.ok("contacts")).contacts.map((one: { person: string }) => one.person), ["Ada Example <ada@example.org>", "Cem Örnek <cem@example.org>"]);
});

test("a setting of the editor is read with what it can be, set, and refused when it cannot be that", async () => {
  const size = (await it.ok("settings")).settings.find((one: { setting: string }) => one.setting === "font-size");
  assert.deepEqual([size.value, size.can_be], ["12", "10 to 24"]);
  assert.deepEqual(changed(await it.ok("set", "font-size", "14")), { "font-size": "14" });
  assert.equal(it.site.settings.fontSize, 14);
  await it.ok("set", "theme", "dark");
  assert.equal(it.site.settings.overallTheme, "");
  await it.ok("set", "breadcrumbs", "off");
  assert.equal(it.site.settings.breadcrumbs, false);
  await it.no("VALIDATION_ERROR", "set", "font-size", "99");
  await it.no("VALIDATION_ERROR", "set", "fontSize", "14");
});

test("words are taught to the spelling check and taken back", async () => {
  await it.ok("learn", "LaTeXmk", "göz");
  assert.deepEqual((await it.ok("words")).words.map((one: { word: string }) => one.word), ["arXiv", "göz", "LaTeXmk", "Überleaf"]);
  await it.ok("unlearn", "göz");
  assert.ok(!it.site.words.includes("göz"));
  assert.equal((await it.ok("learn", "arXiv")).outcome, "no-op");
});

test("an invitation among the notices comes with the command that accepts it, and a notice is put away", async () => {
  const { notices } = await it.ok("notifications");
  assert.equal(notices[0].says, 'Cem Örnek would like you to join "Joint grant"');
  assert.match(notices[0].do, /^overleaf-axi share accept https:\/\/www\.overleaf\.com\/project\/\w{24}\/invite\/token\/invite-token-9$/);
  assert.equal(notices[1].says, "Your institution has a plan");
  await it.ok("dismiss", notices[1].id);
  assert.equal(it.site.notices.length, 1);
  await it.no("NOT_FOUND", "dismiss", notices[1].id);
});

test("which e-mails a project sends is read and chosen", async () => {
  assert.deepEqual(changed(await it.ok("email", "Sample thesis", "off")), { emails: "off" });
  assert.equal((await it.ok("emails", "Sample thesis")).emails, "off");
  await it.ok("email", "Sample thesis", "replies");
  assert.equal(it.thesis.mails.repliesOnAuthoredThread, true);
  assert.equal(it.thesis.mails.commentOnOwnProject, false);
  await it.no("VALIDATION_ERROR", "email", "Sample thesis", "some");
});
