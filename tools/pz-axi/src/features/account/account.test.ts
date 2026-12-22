import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ACCESS_CODE, BIO, BIO_I, CODED, EMAIL, FALL, ME, OLD, OLD_I, OPEN, OTHER_EMAIL, PASSWORD, PROF, STUDENTS_ONLY, TA, TEMP, TERM, type AccountState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi account`: the CLI runs as a subprocess against the fake Piazza of
 * fake.ts, and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: AccountState;

const PAGE = "page-account";
const IDS = [PAGE, "account-unread-messages", "account-set", "account-unset", "account-update", "account-topbar-color", "account-push-settings", "account-remove-email", "account-remove-photo", "account-upload-photo", "account-drop", "account-make-inactive", "account-signup-page", "account-verify-codes", "account-join", "account-accept-tos", "account-opt-in", "account-opt-out", "account-event-emails", "account-logout", "account-bug-report", "account-licence"];

/** The account's own copy of /account_settings answers every visit of the page in these tests (the site's copy answers the sign-in). */
const selectPage = () => world.fake.select(PAGE, 1_000_000);

before(async () => {
  world = await openWorld();
  site = world.stateOf<AccountState>("account");
  await world.signIn();
  selectPage();
});

beforeEach(() => site.reset());

after(async () => {
  // Close first: an assertion that fails before `close()` would leave the fake's servers open.
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path}`);
  const problems = [...world.fake.problems];
  await world.close();
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

const counts = (): Record<string, number> => Object.fromEntries(IDS.map((id) => [id, world.fake.sent(id).length]));
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): unknown => (world.fake.sent(id).at(-1)?.body as { params?: unknown } | undefined)?.params;
const run = async (args: string[], stdin?: string) => {
  const result = await world.run(["account", ...args, "--json"], stdin === undefined ? {} : { stdin });
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout, stderr: result.stderr };
};
const config = (): Record<string, any> => site.user.config as Record<string, any>;

// ---------------------------------------------------------------------------------------------
// account-settings

test("account settings prints the page's sections: personal settings, each active class in the page's order, interface settings, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["settings"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.view, "Account Settings of the signed-in account, the page's sections in its order");
  assert.deepEqual(out.personal_settings, { full_name: "Sample Student", preferred_email: "student@example.edu", other_emails: ["sample.student@example.org"], profile_picture: "none (the page offers Upload)" });
  assert.equal(out.class_and_email_settings.count, "4 of 4 active classes");
  // The page orders its boxes by course number as JavaScript compares strings: "BIO 210" before "BİO 110".
  assert.deepEqual(out.class_and_email_settings.classes, [
    { class: BIO, course: "BIO 210: Sample Biology", term: "Spring 2027", email_notifications: "Daily Digest • Real Time", new_post_option: "", auto_follow: "no", theme: "Default Blue" },
    { class: BIO_I, course: "BİO 110: Sample Course", term: "Spring 2027", email_notifications: "Real Time • No Emails", new_post_option: "Instructor posts", auto_follow: "no", theme: "Default Blue" },
    { class: TA, course: "CS 101: Sample Computing", term: "Spring 2027", email_notifications: "Real Time • Real Time", new_post_option: "All posts", auto_follow: "yes", theme: "Default Blue" },
    { class: PROF, course: "DEN 100: deneme 100", term: "Spring 2027", email_notifications: "Smart Digest • Real Time", new_post_option: "2 hours", auto_follow: "no", theme: "Classic Blue" },
  ]);
  assert.equal(out.inactive_classes, "3 inactive classes: `pz-axi account settings --inactive` lists them (Show Inactive Classes)");
  assert.equal(out.push_notifications, "on (Enable Push Notifications; the installed app shows this switch)");
  assert.equal(out.piazza_network, "the page does not show the Piazza Network section to this account (it is a professor in one of its classes)");
  assert.deepEqual(out.interface_settings, { dark_mode: "off", compact_mode: "off" });
});

test("account settings --inactive lists the inactive classes as the page's table sorts them (İ with I), and a student-only account sees the Piazza Network", async () => {
  delete (site.user.can_admin as Record<string, number>)[PROF];
  const { code, out, stdout } = await run(["settings", "--inactive"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(out.inactive_classes, {
    count: "3 of 3 inactive classes",
    rows: [
      { course_no: "İNŞ 200", course_name: "Sample Statics", term: "Fall 2025", class: OLD_I },
      { course_no: "OLD 300", course_name: "Sample Old Course", term: "Fall 2025", class: OLD },
      { course_no: "ZZZ 400", course_name: "Sample Seminar", term: "Spring 2027", class: TEMP },
    ],
  });
  assert.deepEqual(out.piazza_network, { in_piazza_network: "no", event_digests: "on" });
});

test("account settings of an account without classes says so", async () => {
  site.user.networks = [];
  const { code, out } = await run(["settings", "--inactive"]);
  assert.equal(code, 0);
  assert.equal(out.class_and_email_settings.classes, "0 active classes in this account");
  assert.equal(out.inactive_classes, "0 inactive classes in this account");
});

test("account settings when the session has ended is AUTH_REQUIRED", async () => {
  world.fake.override(PAGE, { status: 302, headers: { location: "/" }, body: "" }, 1);
  const { code, stdout } = await run(["settings"]);
  assert.notEqual(code, 0);
  assert.match(stdout, /AUTH_REQUIRED/);
});

// ---------------------------------------------------------------------------------------------
// classes-list

test("account classes prints the class menu in its saved order with new posts and the top bar's total, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["classes"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  assert.equal(out.view, "the class menu (Class selection), in the menu's order");
  assert.equal(out.count, "5 of 5 classes");
  assert.equal(out.new_posts, "6 (the top bar's badge: new posts in the active classes)");
  assert.deepEqual(out.classes.map((row: Record<string, unknown>) => [row.id, row.course_number, row.new_posts, row.status, row.role]), [
    [BIO, "BIO 210", 1, "active", "student"],
    [BIO_I, "BİO 110", 5, "active", "student"],
    [PROF, "DEN 100", 0, "active", "professor"],
    [TA, "CS 101", 0, "active", "ta"],
    [TEMP, "ZZZ 400", 0, "temp inactive", "student"],
  ]);
  assert.equal(out.tabs, "active classes (this one), with the 2 inactive classes: `pz-axi account classes --inactive`");
  assert.equal(out.open, "`pz-axi feed --class <id>`");
});

test("account classes --inactive adds the inactive classes at their places", async () => {
  const { out } = await run(["classes", "--inactive"]);
  assert.equal(out.count, "7 of 7 classes");
  assert.deepEqual(out.classes.slice(5).map((row: Record<string, unknown>) => [row.id, row.status]), [[OLD, "inactive"], [OLD_I, "inactive"]]);
});

test("account classes of an account without classes says so", async () => {
  site.user.networks = [];
  const { code, out } = await run(["classes"]);
  assert.equal(code, 0);
  assert.equal(out.classes, "0 classes active in this account");
  assert.equal(out.new_posts, "0 (the top bar's badge: new posts in the active classes)");
});

// ---------------------------------------------------------------------------------------------
// account-unread-messages

test("account messages prints the unread count from employers, in 1 request", async () => {
  const start = counts();
  const none = await run(["messages"]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.unread, "no unread messages from employers");
  assert.deepEqual(delta(start), { "account-unread-messages": 1 });
  assert.deepEqual(lastParams("account-unread-messages"), {});
  site.unread = 2;
  assert.equal((await run(["messages"])).out.unread, "2 unread messages");
});

test("account messages when the site refuses is an error with its sentence", async () => {
  world.fake.override("account-unread-messages", rpcError("Something went wrong"), 1);
  const { code, stdout } = await run(["messages"]);
  assert.notEqual(code, 0);
  assert.match(stdout, /Something went wrong/);
});

// ---------------------------------------------------------------------------------------------
// account-theme, account-compact, account-push

test("account theme dark sets dark mode and reads it back, light unsets it, in 2 requests each", async () => {
  let start = counts();
  const dark = await run(["theme", "dark"]);
  assert.equal(dark.code, 0, dark.stdout);
  assert.equal(dark.out.result, "turned dark mode on");
  assert.equal(dark.out.outcome, "applied");
  assert.deepEqual(dark.out.changed, [{ what: "dark_mode", after: "on" }]);
  assert.deepEqual(delta(start), { "account-set": 1, [PAGE]: 1 });
  assert.deepEqual(lastParams("account-set"), { stat: "dark_mode", val: 1 });
  assert.equal(config().dark_mode, 1);
  start = counts();
  const light = await run(["theme", "light", "--diff"]);
  assert.equal(light.out.outcome, "applied", light.stdout);
  assert.deepEqual(light.out.changed, [{ what: "dark_mode", before: "on", after: "off" }]);
  assert.deepEqual(delta(start), { "account-unset": 1, [PAGE]: 2 });
  assert.deepEqual(lastParams("account-unset"), { stat: "dark_mode" });
  assert.equal(config().dark_mode, undefined);
});

test("account theme with another word is a usage error and sends nothing", async () => {
  const start = counts();
  const { code, stdout } = await run(["theme", "blue"]);
  assert.equal(code, 2, stdout);
  assert.match(stdout, /the mode is dark or light, not 'blue'/);
  assert.deepEqual(delta(start), {});
});

test("account compact on and off set feed.compact_mode, in 2 requests each", async () => {
  const start = counts();
  const on = await run(["compact", "on"]);
  assert.equal(on.out.outcome, "applied", on.stdout);
  assert.deepEqual(on.out.changed, [{ what: "compact_mode", after: "on" }]);
  assert.deepEqual(lastParams("account-set"), { stat: "feed.compact_mode", val: 1 });
  const off = await run(["compact", "off"]);
  assert.deepEqual(off.out.changed, [{ what: "compact_mode", after: "off" }]);
  assert.deepEqual(lastParams("account-set"), { stat: "feed.compact_mode", val: 0 });
  assert.deepEqual(delta(start), { "account-set": 2, [PAGE]: 2 });
  const wrong = await run(["compact", "maybe"]);
  assert.equal(wrong.code, 2);
  assert.match(wrong.stdout, /compact mode is on or off, not 'maybe'/);
});

test("account push off sends both switches as the page does and reads them back; on undoes it", async () => {
  const start = counts();
  const off = await run(["push", "off"]);
  assert.equal(off.out.outcome, "applied", off.stdout);
  assert.deepEqual(off.out.changed, [{ what: "push_notifications", after: "off" }]);
  assert.deepEqual(lastParams("account-push-settings"), { no_qa_push: true, no_career_msg_push: true });
  assert.equal((await run(["settings"])).out.push_notifications, "off (Enable Push Notifications; the installed app shows this switch)");
  const on = await run(["push", "on"]);
  assert.deepEqual(on.out.changed, [{ what: "push_notifications", after: "on" }]);
  assert.deepEqual(lastParams("account-push-settings"), { no_qa_push: false, no_career_msg_push: false });
  assert.deepEqual(delta(start), { "account-push-settings": 2, [PAGE]: 3 });
  const wrong = await run(["push", "yes"]);
  assert.equal(wrong.code, 2);
});

// ---------------------------------------------------------------------------------------------
// account-notifications

test("account notifications saves one class's form as the page does, shows what changed, and the same form again is a no-op", async () => {
  let start = counts();
  const done = await run(["notifications", PROF, "--new", "digest"]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, `saved the notifications of class ${PROF}`);
  assert.equal(done.out.target, `the notifications of DEN 100: deneme 100, Spring 2027 (class ${PROF})`);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [{ what: "email_notifications", before: "Smart Digest • Real Time", after: "Daily Digest • Real Time" }]);
  assert.match(done.out.as_of, /from the site's answer to the request/);
  // The page's form, every field: what was not asked keeps its saved value.
  assert.deepEqual(lastParams("account-update"), { email_prefs: { [PROF]: { auto_follow: false, new: "digest", throttle: 2, updates: "realtime" } } });
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-update": 1 });
  assert.equal(done.out.help[0], `Run \`pz-axi account notifications ${PROF} --new smart\` to put back what was saved`);

  start = counts();
  const again = await run(["notifications", PROF, "--new", "digest"]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
  assert.equal(again.out.result, `the notifications of class ${PROF} are already so (Daily Digest • Real Time) (no-op)`);
  assert.deepEqual(delta(start), { [PAGE]: 1 });

  const more = await run(["notifications", BIO_I, "--posts", "all", "--followed", "realtime", "--auto-follow", "on", "--hours", "4"]);
  assert.equal(more.out.outcome, "applied", more.stdout);
  assert.deepEqual(more.out.changed, [
    { what: "email_notifications", before: "Real Time • No Emails", after: "Real Time • Real Time" },
    { what: "real_time_posts", before: "Instructor posts", after: "All posts" },
    { what: "smart_digest_every", before: "2 hours", after: "4 hours" },
    { what: "auto_follow", before: "no", after: "yes" },
  ]);
  assert.deepEqual(lastParams("account-update"), { email_prefs: { [BIO_I]: { auto_follow: "follow", new: "realtime", throttle: 4, updates: "realtime" } } });
  assert.equal((await run(["settings"])).out.class_and_email_settings.classes[1].email_notifications, "Real Time • Real Time");

  // The help names the command that puts the saved form back; running it does.
  const undo = /`pz-axi account (.+?)`/.exec(String(more.out.help[0]))?.[1] ?? "";
  assert.equal(undo, `notifications ${BIO_I} --hours 2 --posts instructor --followed none --auto-follow off`);
  const back = await run(undo.split(" "));
  assert.equal(back.out.outcome, "applied", back.stdout);
  assert.deepEqual(lastParams("account-update"), { email_prefs: { [BIO_I]: { auto_follow: false, new: "realtime", throttle: 2, updates: "no-emails", new_inst: true } } });
  const row = (await run(["settings"])).out.class_and_email_settings.classes[1];
  assert.deepEqual([row.email_notifications, row.new_post_option, row.auto_follow], ["Real Time • No Emails", "Instructor posts", "no"]);
});

test("account notifications with push flags sends the class's push settings with the emails; a bad --hours is a usage error", async () => {
  const done = await run(["notifications", PROF, "--push-followed", "on", "--new", "smart", "--hours", "1"]);
  assert.equal(done.out.outcome, "applied", done.stdout);
  assert.deepEqual(done.out.changed, [
    { what: "smart_digest_every", before: "2 hours", after: "1 hour" },
    { what: "push", before: "New Posts", after: "New Posts • Followed" },
  ]);
  assert.deepEqual(lastParams("account-update"), { email_prefs: { [PROF]: { auto_follow: false, new: "auto_throttle", throttle: 1, updates: "realtime" } }, push_prefs: { [PROF]: { new: true, updates: true } } });
  const start = counts();
  const wrong = await run(["notifications", PROF, "--hours", "9"]);
  assert.equal(wrong.code, 2, wrong.stdout);
  assert.match(wrong.stdout, /--hours is 1 to 6 \(Smart Digest\), not 9/);
  const none = await run(["notifications", PROF]);
  assert.equal(none.code, 2);
  assert.match(none.stdout, /say what to change/);
  const unknown = await run(["notifications", "kfakeunknown99", "--new", "none"]);
  assert.equal(unknown.code, 1, unknown.stdout);
  assert.match(unknown.stdout, /NOT_FOUND/);
  assert.match(unknown.stdout, /class kfakeunknown99 is not one of this account's classes/);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
});

// ---------------------------------------------------------------------------------------------
// account-class-color

test("account color sets a class's top bar colour by the picker's names, a custom hue as the page darkens it, and the same colour is not sent again", async () => {
  let start = counts();
  const done = await run(["color", PROF, "dark-green"]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, `coloured the top bar of class ${PROF} Dark Green`);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [{ what: "theme", before: "Classic Blue", after: "Dark Green" }]);
  assert.match(done.out.help[0], /account color kfakeacct0001 classic-blue/);
  assert.deepEqual(lastParams("account-topbar-color"), { network_id: PROF, color: "teal" });
  assert.deepEqual(delta(start), { [PAGE]: 2, "account-topbar-color": 1 });

  start = counts();
  const again = await run(["color", PROF, "Dark Green"]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1 });

  const custom = await run(["color", BIO, "custom", "--hue", "60"]);
  assert.equal(custom.out.outcome, "applied", custom.stdout);
  // Yellow at 40% lightness is too light for white text: the page darkens it by 5% until the contrast is 5.
  assert.deepEqual(lastParams("account-topbar-color"), { network_id: BIO, color: "custom:hsl(60, 75%, 25%)" });
  assert.deepEqual(custom.out.changed, [{ what: "theme", before: "Default Blue", after: "Custom (hsl(60, 75%, 25%))" }]);
  const back = await run(["color", BIO, "default-blue"]);
  assert.deepEqual(lastParams("account-topbar-color"), { network_id: BIO, color: "" });
  assert.deepEqual(back.out.changed, [{ what: "theme", before: "Custom (hsl(60, 75%, 25%))", after: "Default Blue" }]);
});

test("account color with a colour the picker does not have is a usage error", async () => {
  const start = counts();
  const wrong = await run(["color", PROF, "turquoise"]);
  assert.equal(wrong.code, 2, wrong.stdout);
  assert.match(wrong.stdout, /'turquoise' is not a colour of the picker/);
  const hue = await run(["color", PROF, "custom"]);
  assert.equal(hue.code, 2);
  assert.match(hue.stdout, /custom takes --hue <0-360>/);
  assert.deepEqual(delta(start), {});
});

// ---------------------------------------------------------------------------------------------
// classes-manage

test("account move-class saves the place of every listed class after the move and reads the menu back; its own place is a no-op", async () => {
  let start = counts();
  const done = await run(["move-class", PROF, "--to", "1"]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [
    { what: "place", before: "3 of 5", after: "1 of 5" },
    { what: "menu_order", before: "BIO 210, BİO 110, DEN 100, CS 101, ZZZ 400", after: "DEN 100, BIO 210, BİO 110, CS 101, ZZZ 400" },
  ]);
  assert.match(done.out.help[0], /account move-class kfakeacct0001 --to 3/);
  // The page's onSortEnd: every class of the manage view gets its new place.
  assert.deepEqual(lastParams("account-set"), { stat: "class_list", val: { [BIO]: 1, [BIO_I]: 2, [PROF]: 0, [TA]: 3, [TEMP]: 4 } });
  assert.deepEqual(delta(start), { [PAGE]: 2, "account-set": 1 });
  assert.deepEqual((await run(["classes"])).out.classes.map((row: Record<string, unknown>) => row.id), [PROF, BIO, BIO_I, TA, TEMP]);

  start = counts();
  const same = await run(["move-class", PROF, "--to", "1"]);
  assert.equal(same.out.outcome, "no-op", same.stdout);
  assert.equal(same.out.result, `class ${PROF} is already at place 1 of the class menu (no-op)`);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const down = await run(["move-class", PROF, "--to", "5"]);
  assert.deepEqual(lastParams("account-set"), { stat: "class_list", val: { [PROF]: 4, [BIO]: 0, [BIO_I]: 1, [TA]: 2, [TEMP]: 3 } });
  assert.equal(down.out.changed[0].after, "5 of 5");
});

test("account move-class refuses an inactive class and a place past the end", async () => {
  const start = counts();
  const inactive = await run(["move-class", OLD, "--to", "1"]);
  assert.equal(inactive.code, 2, inactive.stdout);
  assert.match(inactive.stdout, /class kfakeacct0006 is inactive: the manage view of the class menu lists the active classes only/);
  const far = await run(["move-class", PROF, "--to", "9"]);
  assert.equal(far.code, 2);
  assert.match(far.stdout, /the class menu has 5 places: --to is 1 to 5/);
  assert.deepEqual(delta(start), { [PAGE]: 2 });
});

test("account make-inactive inactivates an instructor's class and refuses a student's", async () => {
  const start = counts();
  const done = await run(["make-inactive", TA]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [{ what: "status", before: "active", after: "inactive" }]);
  assert.deepEqual(lastParams("account-make-inactive"), { status: "inactive", id: TA, config: { inactive_private: false, inactive_block: false } });
  assert.deepEqual(delta(start), { [PAGE]: 2, "account-make-inactive": 1 });
  assert.equal((await run(["classes"])).out.count, "4 of 4 classes");
  const student = await run(["make-inactive", BIO]);
  assert.equal(student.code, 1, student.stdout);
  assert.match(student.stdout, /FORBIDDEN/);
  assert.match(student.stdout, /only an instructor of BIO 210 can make it inactive/);
  const again = await run(["make-inactive", TA]);
  assert.equal(again.out.outcome, "no-op", again.stdout);
});

// ---------------------------------------------------------------------------------------------
// account-name-email, account-add-email, account-remove-email, account-password

test("account name saves the full name with the preferred email as it is; a new email asks for the password on stdin", async () => {
  let start = counts();
  const done = await run(["name", "--name", "Sample Person"]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [{ what: "full_name", before: "Sample Student", after: "Sample Person" }]);
  assert.deepEqual(lastParams("account-update"), { addEmail: "", email: EMAIL, name: "Sample Person", old_pass: "" });
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-update": 1 });

  const ask = await run(["name", "--email", "new.address@example.edu"]);
  assert.equal(ask.code, 2, ask.stdout);
  assert.match(ask.stdout, /a new preferred email asks for the account's password, as the page does: pass it on stdin with --password-stdin/);

  start = counts();
  const other = await run(["name", "--email", OTHER_EMAIL, "--password-stdin"], `${PASSWORD}\n`);
  assert.equal(other.out.outcome, "applied", other.stdout);
  assert.deepEqual(other.out.changed, [
    { what: "preferred_email", before: EMAIL, after: OTHER_EMAIL },
    { what: "other_emails", before: OTHER_EMAIL, after: EMAIL },
  ]);
  assert.deepEqual(lastParams("account-update"), { addEmail: "", email: OTHER_EMAIL, name: "Sample Person", old_pass: PASSWORD });

  const fresh = await run(["name", "--email", "new.address@example.edu", "--password-stdin"], `${PASSWORD}\n`);
  assert.equal(fresh.out.outcome, "applied", fresh.stdout);
  assert.deepEqual(fresh.out.changed, [{ what: "email_waiting_for_confirmation", before: "none", after: "new.address@example.edu" }]);
  assert.match(fresh.out.help[0], /confirmation link to new.address@example.edu/);
  const wrong = await run(["name", "--email", EMAIL, "--password-stdin"], "not-the-password\n");
  assert.notEqual(wrong.code, 0);
  assert.match(wrong.stdout, /Incorrect password/);
});

test("account add-email sends the email with the password and says a link was sent; an email of the account is refused", async () => {
  const start = counts();
  const done = await run(["add-email", "added@example.org", "--password-stdin"], `${PASSWORD}\n`);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "asked to add added@example.org: the site sends a confirmation link to it");
  assert.deepEqual(done.out.changed, [{ what: "email_waiting_for_confirmation", after: "added@example.org" }]);
  assert.deepEqual(lastParams("account-update"), { addEmail: "added@example.org", old_pass: PASSWORD });
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-update": 1 });
  assert.deepEqual(site.pending, ["added@example.org"]);
  const known = await run(["add-email", OTHER_EMAIL, "--password-stdin"], `${PASSWORD}\n`);
  assert.equal(known.code, 2, known.stdout);
  assert.match(known.stdout, /is already an email of this account/);
  const bad = await run(["add-email", "not-an-email"]);
  assert.equal(bad.code, 2);
  assert.match(bad.stdout, /You must enter a valid email/);
});

test("account remove-email unlinks another email and shows the emails before and after; the preferred one is refused", async () => {
  const start = counts();
  const done = await run(["remove-email", OTHER_EMAIL]);
  assert.equal(done.code, 0, done.stdout);
  assert.deepEqual(done.out.changed, [{ what: "other_emails", before: OTHER_EMAIL, after: "none" }]);
  assert.deepEqual(lastParams("account-remove-email"), { email: OTHER_EMAIL });
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-remove-email": 1 });
  const preferred = await run(["remove-email", EMAIL]);
  assert.equal(preferred.code, 2, preferred.stdout);
  assert.match(preferred.stdout, /is the preferred email: the page unlinks the other emails only/);
  const unknown = await run(["remove-email", "nobody@example.org"]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stdout, /NOT_FOUND/);
});

test("account password sends the old and new password from stdin; a wrong old password is the site's error", async () => {
  const start = counts();
  const done = await run(["password"], `${PASSWORD}\nnew-deneme-password\nnew-deneme-password\n`);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.outcome, "accepted");
  assert.deepEqual(lastParams("account-update"), { old_pass: PASSWORD, pass: "new-deneme-password" });
  assert.equal(site.password, "new-deneme-password");
  assert.deepEqual(delta(start), { "account-update": 1 });
  const mismatch = await run(["password"], "a\nb\nc\n");
  assert.equal(mismatch.code, 2);
  assert.match(mismatch.stdout, /New Passwords must match/);
  const wrong = await run(["password"], "not-the-password\nother\n");
  assert.notEqual(wrong.code, 0);
  assert.match(wrong.stdout, /Old password is incorrect/);
});

// ---------------------------------------------------------------------------------------------
// account-photo

test("account photo uploads an image as the page does and remove-photo removes it; a file that is not an image is refused", async () => {
  const dir = world.work;
  const png = join(dir, "deneme.png");
  writeFileSync(png, Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b10000000049454e44ae426082", "hex"));
  let start = counts();
  const done = await run(["photo", png]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "uploaded deneme.png as the profile picture");
  assert.deepEqual(done.out.changed, [{ what: "profile_picture", after: `https://cdn-uploads.piazza.com/photos/${ME}/deneme.png` }]);
  const sent = world.fake.sent("account-upload-photo").at(-1);
  assert.deepEqual(sent?.query, { uid: ME, ret_user_info: "true" });
  assert.deepEqual(Object.keys(sent?.body as object).sort(), ["name", "photo", "uid"]);
  assert.deepEqual(delta(start), { "account-upload-photo": 1 });
  assert.equal((await run(["settings"])).out.personal_settings.profile_picture, `https://cdn-uploads.piazza.com/photos/${ME}/deneme.png`);

  start = counts();
  const removed = await run(["remove-photo"]);
  assert.equal(removed.out.outcome, "applied", removed.stdout);
  assert.deepEqual(removed.out.changed, [{ what: "profile_picture", before: `https://cdn-uploads.piazza.com/photos/${ME}/deneme.png`, after: "none" }]);
  assert.deepEqual(lastParams("account-remove-photo"), { nid: "" });
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-remove-photo": 1 });
  const none = await run(["remove-photo"]);
  assert.equal(none.out.outcome, "no-op");

  const text = join(dir, "deneme.txt");
  writeFileSync(text, "deneme");
  const refused = await run(["photo", text]);
  assert.equal(refused.code, 2);
  assert.match(refused.stdout, /deneme.txt is not an image the page takes/);
  const big = join(dir, "big.png");
  writeFileSync(big, Buffer.alloc(5 * 1024 * 1024 + 1));
  const tooBig = await run(["photo", big]);
  assert.equal(tooBig.code, 2);
  assert.match(tooBig.stdout, /the page takes a picture of at most 5 MB/);
});

// ---------------------------------------------------------------------------------------------
// account-drop-class, account-join-class

test("account drop drops a class and reads the class list back; a class not in the account is NOT_FOUND", async () => {
  const start = counts();
  const done = await run(["drop", BIO]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.target, `BIO 210: Sample Biology, Spring 2027 (class ${BIO})`);
  assert.deepEqual(done.out.changed, [{ what: "in_this_account", before: "yes", after: "no" }]);
  assert.deepEqual(lastParams("account-drop"), { nid: BIO });
  assert.deepEqual(delta(start), { [PAGE]: 2, "account-drop": 1 });
  const gone = await run(["drop", BIO]);
  assert.equal(gone.code, 1, gone.stdout);
  assert.match(gone.stdout, /NOT_FOUND/);
  assert.match(gone.stdout, /class kfakeacct0002 is not one of this account's classes/);
});

test("account find-classes searches the join page in its term as the page does: most enrolled first, the account's classes apart", async () => {
  const start = counts();
  const found = await run(["find-classes", "sam"]);
  assert.equal(found.code, 0, found.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-signup-page": 1 });
  assert.equal(found.out.view, "the join page of school example_school, Spring 2027, most enrolled first, as the page's search orders them");
  assert.equal(found.out.count, "3 of 3 classes");
  assert.deepEqual(found.out.classes, [
    { id: CODED, course: "SAM 202: Sample Methods", enrolled: "30 Enrolled", instructors: "Sample Instructor", access_code: "asked", roles: "student" },
    { id: OPEN, course: "SAM 101: Sample Introduction", enrolled: "12 Enrolled", instructors: "Sample Instructor", access_code: "not asked", roles: "student, ta, professor" },
    { id: STUDENTS_ONLY, course: "SAM 303: Sample Seminar", enrolled: "5 Enrolled", instructors: "Other Instructor", access_code: "not asked", roles: "student" },
  ]);
  // BIO 210 matches "sam" (Sample Biology) and is the account's: the page lists it above the search, not in it.
  assert.deepEqual(found.out.already_joined.map((row: Record<string, unknown>) => [row.class, row.as]), [[PROF, "Professor"], [BIO, "Student"], [BIO_I, "Student"], [TA, "Teaching Assistant"], [TEMP, "Student"]]);
  assert.equal(found.out.page, "https://piazza.com/signup/example_school");
  assert.match(found.out.tabs, /^terms Fall 2026, Spring 2027 \(this one\), Summer 2027, Other: `pz-axi account find-classes "sam" --term "<term>"`$/);
  const fall = await run(["find-classes", "sam101", "--term", "fall 2026"]);
  assert.deepEqual(fall.out.classes.map((row: Record<string, unknown>) => row.id), [FALL]);
  assert.equal(fall.out.already_joined, "none");
});

test("account find-classes with no match says so, and an unknown term is a usage error", async () => {
  const none = await run(["find-classes", "zzz"]);
  assert.equal(none.code, 0, none.stdout);
  assert.equal(none.out.classes, "0 classes matching \"zzz\" in Spring 2027 at school example_school");
  const term = await run(["find-classes", "sam", "--term", "Winter 1999"]);
  assert.equal(term.code, 2, term.stdout);
  assert.match(term.stdout, /the join page has no term 'Winter 1999'/);
  const school = await run(["find-classes", "sam", "--school", "no_such_school"]);
  assert.notEqual(school.code, 0);
});

test("account join joins an open class with the account's school email; a class with a code needs the right code", async () => {
  let start = counts();
  const done = await run(["join", OPEN]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, `joined class ${OPEN} as a student`);
  assert.equal(done.out.target, `SAM 101: Sample Introduction, ${TERM} (class ${OPEN})`);
  assert.equal(done.out.outcome, "applied");
  assert.deepEqual(done.out.changed, [{ what: "in_this_account", after: "yes" }]);
  assert.deepEqual(lastParams("account-join"), { email: EMAIL, nids: [OPEN], nids_ta: [], nids_prof: [], codes: {}, uid: ME });
  assert.deepEqual(delta(start), { [PAGE]: 2, "account-signup-page": 1, "account-join": 1 });

  const noCode = await run(["join", CODED]);
  assert.equal(noCode.code, 2, noCode.stdout);
  assert.match(noCode.stdout, /SAM 202: Sample Methods, Spring 2027 asks for an access code: pass --code <access code>/);
  const wrongCode = await run(["join", CODED, "--code", "nope"]);
  assert.equal(wrongCode.code, 2, wrongCode.stdout);
  assert.match(wrongCode.stdout, /the access code is not the one of SAM 202/);
  start = counts();
  const coded = await run(["join", CODED, "--code", ACCESS_CODE]);
  assert.equal(coded.out.outcome, "applied", coded.stdout);
  assert.deepEqual(lastParams("account-verify-codes"), { codes: { [CODED]: ACCESS_CODE } });
  assert.deepEqual(lastParams("account-join"), { email: EMAIL, nids: [CODED], nids_ta: [], nids_prof: [], codes: { [CODED]: ACCESS_CODE }, uid: ME });
  assert.deepEqual(delta(start), { [PAGE]: 2, "account-signup-page": 1, "account-verify-codes": 1, "account-join": 1 });
  const twice = await run(["join", OPEN]);
  assert.equal(twice.code, 2);
  assert.match(twice.stdout, /is already one of this account's classes/);
});

test("account join refuses an instructor role where the page takes students only", async () => {
  const start = counts();
  const ta = await run(["join", STUDENTS_ONLY, "--role", "ta"]);
  assert.equal(ta.code, 1, ta.stdout);
  assert.match(ta.stdout, /FORBIDDEN/);
  assert.match(ta.stdout, /SAM 303: Sample Seminar, Spring 2027 takes students only through the join page/);
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-signup-page": 1 });
  const prof = await run(["join", OPEN, "--role", "professor"]);
  assert.equal(prof.out.outcome, "applied", prof.stdout);
  assert.deepEqual(lastParams("account-join"), { email: EMAIL, nids: [], nids_ta: [], nids_prof: [OPEN], codes: {}, uid: ME });
});

// ---------------------------------------------------------------------------------------------
// account-careers-optin

test("account network join accepts the terms, opts in and saves the event digests; leave opts out; event-digests toggles", async () => {
  let start = counts();
  const joined = await run(["network", "join"]);
  assert.equal(joined.code, 0, joined.stdout);
  assert.equal(joined.out.outcome, "applied");
  assert.deepEqual(joined.out.changed, [{ what: "in_piazza_network", before: "no", after: "yes" }]);
  assert.deepEqual(delta(start), { [PAGE]: 2, "account-accept-tos": 1, "account-opt-in": 1, "account-event-emails": 1 });
  assert.deepEqual(lastParams("account-event-emails"), { turn_off: false });
  assert.equal(config().published, true);

  start = counts();
  const off = await run(["network", "event-digests", "off"]);
  assert.deepEqual(off.out.changed, [{ what: "event_digests", before: "on", after: "off" }]);
  assert.deepEqual(lastParams("account-event-emails"), { turn_off: true });
  const same = await run(["network", "event-digests", "off"]);
  assert.equal(same.out.outcome, "no-op", same.stdout);
  assert.deepEqual(delta(start), { [PAGE]: 3, "account-event-emails": 1 });

  start = counts();
  const left = await run(["network", "leave"]);
  assert.equal(left.out.outcome, "applied", left.stdout);
  assert.deepEqual(left.out.changed, [{ what: "in_piazza_network", after: "no" }, { what: "event_digests", after: "off" }]);
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-opt-out": 1, "account-event-emails": 1 });
  assert.equal(config().published, false);
});

test("account network join when already in the network is refused", async () => {
  config().published = true;
  const start = counts();
  const again = await run(["network", "join"]);
  assert.equal(again.code, 2, again.stdout);
  assert.match(again.stdout, /the account is already in the Piazza Network/);
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  const wrong = await run(["network", "subscribe"]);
  assert.equal(wrong.code, 2);
});

// ---------------------------------------------------------------------------------------------
// account-logout, account-delete, account-bug-report, account-licence

test("account logout ends the session on the site and deletes the stored one; then every command is AUTH_REQUIRED", async () => {
  const start = counts();
  const done = await run(["logout"]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.result, "logged out of Piazza and deleted the stored session: the site accepted the request");
  assert.deepEqual(done.out.changed, [{ what: "session", sent: "ended" }]);
  assert.deepEqual(lastParams("account-logout"), {});
  assert.deepEqual(delta(start), { "account-logout": 1 });
  const after = await run(["settings"]);
  assert.notEqual(after.code, 0);
  assert.match(after.stdout, /AUTH_REQUIRED/);
  const again = await run(["logout"]);
  assert.notEqual(again.code, 0, again.stdout);
  assert.match(again.stdout, /AUTH_REQUIRED/);
  assert.equal(site.loggedOut, 1);
  await world.signIn();
  selectPage();
  assert.equal((await run(["settings"])).code, 0);
});

test("account delete prints the way to delete the account and changes nothing; without a session it is AUTH_REQUIRED", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["delete"]);
  assert.equal(code, 0, stdout);
  assert.equal(out.result, "nothing was deleted: Piazza deletes an account only when asked by email");
  assert.equal(out.account, "Sample Student (student@example.edu), in 7 classes (4 active)");
  assert.match(out.how, /^email help@piazza.com from student@example.edu/);
  assert.equal(out.article, "https://support.piazza.com/support/solutions/articles/48000616709-student-delete-your-account");
  assert.deepEqual(delta(start), { [PAGE]: 1 });
  world.fake.override(PAGE, { status: 302, headers: { location: "/" }, body: "" }, 1);
  const ended = await run(["delete"]);
  assert.notEqual(ended.code, 0);
  assert.match(ended.stdout, /AUTH_REQUIRED/);
});

test("account bug-report sends the details with the preferred email and the saved class; no details is a usage error", async () => {
  let start = counts();
  const done = await run(["bug-report", "deneme: the page does not load"]);
  assert.equal(done.code, 0, done.stdout);
  assert.equal(done.out.outcome, "accepted");
  assert.deepEqual(lastParams("account-bug-report"), { details: "deneme: the page does not load", email: EMAIL, nid: "" });
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-bug-report": 1 });
  start = counts();
  await run(["bug-report", "deneme", "--email", "other@example.org", "--class", PROF]);
  assert.deepEqual(lastParams("account-bug-report"), { details: "deneme", email: "other@example.org", nid: PROF });
  assert.deepEqual(delta(start), { "account-bug-report": 1 });
  const empty = await run(["bug-report", ""]);
  assert.equal(empty.code, 2);
});

test("account contribute starts a payment or asks an invoice for a class with the prompt; an amount under the minimum is refused", async () => {
  const start = counts();
  const paid = await run(["contribute", PROF, "--amount", "2"]);
  assert.equal(paid.code, 0, paid.stdout);
  assert.equal(paid.out.outcome, "applied");
  assert.deepEqual(paid.out.changed, [{ what: "payment", after: "checkout session cs_test_fake0000000001 at the payment provider: the class page's prompt opens it to pay" }]);
  assert.deepEqual(lastParams("account-licence"), { term: TERM, sid: "kfakeschool01", nid: PROF, redirect: PROF, amount: 2, invoice: false });
  assert.deepEqual(delta(start), { [PAGE]: 1, "account-licence": 1 });
  const invoice = await run(["contribute", PROF, "--amount", "10", "--invoice"]);
  assert.deepEqual(invoice.out.changed, [{ what: "payment", after: "invoice in_fake0000000001 sent: the prompt goes away once it is paid" }]);
  const low = await run(["contribute", PROF, "--amount", "5"]);
  assert.equal(low.code, 2, low.stdout);
  assert.match(low.stdout, /Amount should be at least 8 USD \(or one of the prompt's buttons: 1, 2, 4 USD\)/);
});

// ---------------------------------------------------------------------------------------------
// Dry runs: what the never-live rows would send

test("the writes that change the account or reach people print their request with --dry-run and send nothing", async () => {
  const start = counts();
  const cases: Array<[string[], string, unknown]> = [
    [["name", "--name", "Sample Person"], "account-update", { addEmail: "", email: "<as saved, read when sent>", name: "Sample Person", old_pass: "" }],
    [["add-email", "added@example.org"], "account-update", { addEmail: "added@example.org", old_pass: "<the password, from stdin; not sent for an account that signs in with a school login>" }],
    [["remove-email", OTHER_EMAIL], "account-remove-email", { email: OTHER_EMAIL }],
    [["password"], "account-update", { old_pass: "<the old password: line 1 of stdin>", pass: "<the new password: line 2 of stdin>" }],
    [["drop", BIO], "account-drop", { nid: BIO }],
    [["make-inactive", TA], "account-make-inactive", { status: "inactive", id: TA, config: { inactive_private: false, inactive_block: false } }],
    [["join", OPEN], "account-join", { email: "<the email the join page picks, read when sent>", nids: [OPEN], nids_ta: [], nids_prof: [], codes: {}, uid: "<the account's user id, read when sent>" }],
    [["network", "leave"], "account-event-emails", { turn_off: true }],
    // These plans send requests of their own before the kit's (the terms and opt-in, the access code check): not in a dry run.
    [["network", "join"], "account-event-emails", { turn_off: "<as saved, read when sent>" }],
    [["network", "event-digests", "off"], "account-event-emails", { turn_off: true }],
    [["join", CODED, "--code", ACCESS_CODE], "account-join", { email: "<the email the join page picks, read when sent>", nids: [CODED], nids_ta: [], nids_prof: [], codes: { [CODED]: ACCESS_CODE }, uid: "<the account's user id, read when sent>" }],
    [["logout"], "account-logout", {}],
    [["bug-report", "deneme"], "account-bug-report", { details: "deneme", email: "<the preferred email, read when sent>", nid: "" }],
    [["contribute", PROF, "--amount", "2"], "account-licence", { term: "<the class's term, read when sent>", sid: "<the class's school id, read when sent>", nid: PROF, redirect: PROF, amount: 2, invoice: false }],
  ];
  for (const [args, operation, params] of cases) {
    const { code, out, stdout } = await run([...args, "--dry-run"]);
    assert.equal(code, 0, stdout);
    assert.equal(out.dry_run, "nothing was sent", args.join(" "));
    assert.equal(out.would_send.operation, operation, args.join(" "));
    assert.deepEqual(out.would_send.body.params, params, args.join(" "));
  }
  assert.deepEqual(delta(start), {});
});
