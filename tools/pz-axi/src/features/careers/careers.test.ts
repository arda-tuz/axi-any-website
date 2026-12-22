import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, rpcError, type TestWorld } from "../../../test/e2e/harness.ts";
import { PROF_CLASS, STUDENT_CLASS, TA_CLASS, type CareersState } from "./fake.ts";

/**
 * End-to-end tests of `pz-axi careers`: the CLI runs as a subprocess against the fake Piazza of fake.ts,
 * and the tests read what an agent reads. parity.md names them by title.
 */
let world: TestWorld;
let site: CareersState;

const ACCOUNT = "page-account";
const UNREAD = "careers.unread";
const DASHBOARD = "careers.dashboard";
const EVENTS = "careers.events";
const CONVERSATIONS = "careers.conversations";
const UPDATE = "careers.update-profile";
const SETTINGS = "careers.update-settings";
const TAGS = "careers.update-tags";
const RESUME = "careers.upload-resume";
const PICTURE = "careers.upload-picture";
const CROP = "careers.crop-picture";
const NETWORK = "careers.network";
const SEARCH_MINE = "careers.search-network";
const SEARCH_ALL = "careers.search-all";
const PROFILES = "careers.profiles";
const STUDENT = "careers.student";
const CONNECT = "careers.connect";
const COMPANY = "careers.company";
const FOLLOW = "careers.follow";
const HIDE = "careers.hide";
const UPVOTE = "careers.upvote";
const RSVP = "careers.rsvp";
const RSVP2 = "careers.rsvp-v2";
const REPLY = "careers.reply-employer";
const REPLY_CAMPAIGN = "careers.reply-campaign";
const STUDENT_MESSAGE = "careers.message-student";
const ATTACHMENT = "careers.message-attachment";
const READ = "careers.message-read";
const SPAM = "careers.message-spam";
const BLOCK = "careers.message-block";
const ROLES = "careers.open-roles";
const POSTS = "careers.job-posts";
const APPLY = "careers.job-resume";
const IDS = [COMPANY, FOLLOW, HIDE, UPVOTE, RSVP, RSVP2, REPLY, REPLY_CAMPAIGN, STUDENT_MESSAGE, ATTACHMENT, READ, SPAM, BLOCK, ROLES, POSTS, APPLY, ACCOUNT, UNREAD, DASHBOARD, EVENTS, CONVERSATIONS, UPDATE, SETTINGS, TAGS, RESUME, PICTURE, CROP, NETWORK, SEARCH_MINE, SEARCH_ALL, PROFILES, STUDENT, CONNECT];
const NOT_PUBLISHED = "Your profile is not published. To allow companies to discover and contact you, publish your profile.";
const NOT_OPTED_IN = "You are not opted in to Piazza Careers. To access privacy settings, opt in to Piazza Careers via your account settings page.";

before(async () => {
  world = await openWorld();
  site = world.stateOf<CareersState>("careers");
  await world.signIn();
  // The account page, the unread count and the network's page have no id to tell the groups apart: these win.
  for (const id of IDS) world.fake.select(id, 1_000_000);
});

beforeEach(() => site.reset());

after(async () => {
  const unmatched = world.fake.unmatched.map((r) => `${r.method} ${r.path} ${JSON.stringify((r.body as { method?: string } | undefined)?.method ?? "")}`);
  const problems = [...world.fake.problems];
  await world.close();
  // Nothing else was sent: no mark-read, no "last saw events", no view counter (they have no fixture).
  assert.deepEqual(unmatched, []);
  assert.deepEqual(problems, []);
});

const counts = (): Record<string, number> => Object.fromEntries(IDS.map((id) => [id, world.fake.sent(id).length]));
const delta = (start: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(counts()).map(([id, n]) => [id, n - (start[id] ?? 0)]).filter(([, n]) => n !== 0));
const lastParams = (id: string): unknown => (world.fake.sent(id).at(-1)?.body as { params?: unknown } | undefined)?.params;
const run = async (args: string[]) => {
  const result = await world.run(["careers", ...args, "--json"]);
  let out: Record<string, any> = {};
  try {
    out = result.json() as Record<string, any>;
  } catch {
    // An error the CLI prints as text: the test looks at stdout.
  }
  return { code: result.code, out, stdout: result.stdout };
};
const publish = () => {
  site.profile.profile_settings = { ...(site.profile.profile_settings as Record<string, unknown>), published: true };
};

// ---------------------------------------------------------------------------------------------- careers-menu

test("careers menu in a class where the account is a student shows the Employers menu with its four items and the unread badge, in 2 requests", async () => {
  site.unread = 2;
  const start = counts();
  const { code, out, stdout } = await run(["menu", "--class", STUDENT_CLASS]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1, [UNREAD]: 1 });
  assert.equal(out.view, `The Employers menu of class ${STUDENT_CLASS}, the top bar of the class page`);
  assert.equal(out.class, "CAR 101: Careers Sample, Spring 2027");
  assert.equal(out.shown, "yes");
  assert.equal(out.title, "Employers (2)");
  assert.equal(out.unread_messages, 2);
  assert.deepEqual(out.actions, [
    { action: "Piazza Employer Network", link: "https://piazza.com/careers/dashboard#/companies", command: "pz-axi careers companies" },
    { action: "Edit Employer Network Profile", link: "https://piazza.com/careers/dashboard#/my_profile", command: "pz-axi careers profile" },
    { action: "Messages (2)", link: "https://piazza.com/careers/dashboard#/messages/reload_2", command: "pz-axi careers messages" },
    { action: "Upcoming Events", link: "https://piazza.com/careers/dashboard#/events", command: "pz-axi careers events" },
  ]);
  assert.equal(out.unread_messages, 2);
});

test("careers menu in a class the account teaches says the page shows no menu there, in 1 request; so does a TA's class and a turned-off Piazza Network", async () => {
  const start = counts();
  const prof = await run(["menu", "--class", PROF_CLASS]);
  assert.equal(prof.code, 0, prof.stdout);
  assert.deepEqual(delta(start), { [ACCOUNT]: 1 });
  assert.equal(prof.out.shown, "no");
  assert.equal(prof.out.why, "the account is a professor in this class: the page shows the Employers menu to the class's students only");
  assert.match(prof.out.unavailable[0], /^open the Employers menu here: the account is a professor/);
  const ta = await run(["--class", TA_CLASS]);
  assert.equal(ta.out.shown, "no");
  assert.match(ta.out.why, /^the account is a TA in this class/);
  (site.user.config as { email_prefs: Record<string, unknown> }).email_prefs.careers = { no_careers: true };
  const off = await run(["menu", "--class", STUDENT_CLASS]);
  assert.equal(off.out.shown, "no");
  assert.match(off.out.why, /^the Piazza Network is turned off for this account/);
  assert.deepEqual(delta(start), { [ACCOUNT]: 3 });
});

test("careers menu without unread messages shows the plain Messages item; a class the account is not in is NOT_FOUND", async () => {
  const { out } = await run(["menu", "--class", STUDENT_CLASS]);
  assert.equal(out.title, "Employers");
  assert.equal(out.actions[2].action, "Messages");
  assert.equal(out.actions[2].link, "https://piazza.com/careers/dashboard#/messages/reload_0");
  const missing = await run(["menu", "--class", "knotmine000001"]);
  assert.notEqual(missing.code, 0);
  assert.equal(missing.out.error, "class knotmine000001 is not one of this account's classes");
});

// ---------------------------------------------------------------------------------------------- careers-companies

test("careers companies lists the published companies the page shows this account, in 1 request, with the not-published bar", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["companies"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1 });
  assert.equal(out.notice, NOT_PUBLISHED);
  assert.equal(out.heading, "Showing all companies");
  assert.equal(out.filters_on, undefined);
  // Draft Co is not published (show_profile false); Branded Co shows only to another school's students.
  assert.deepEqual(out.companies, [
    { id: "exampleco", name: "Example Co", location: "Example City, EX", employees: "1001-5000 Employees", views: 120, following: "no" },
    { id: "sampleworks", name: "Sample Works", location: "Sample Town, SA", employees: "700+ Employees", views: 75, following: "no" },
    { id: "quietlabs", name: "Quiet Labs", location: "Quiet Village, QV", employees: "1-50 employees Employees", views: 9, following: "no" },
  ]);
  assert.equal(out.hidden_companies, undefined);
});

test("careers companies narrows and orders them by the account's filters, marks the followed ones, and keeps the hidden ones for --hidden", async () => {
  site.profile.preference = { size: { "1000_5000": { from: 1000, to: 5000 }, "500_1000": { from: 500, to: 1000 } }, location: {}, industry: { finance: true, software_tech: true } };
  site.profile.following = ["sampleworks"];
  site.profile.hidden = ["co_ksample000001"];
  publish();
  const { out, stdout } = await run(["companies"]);
  assert.equal(out.notice, undefined, stdout);
  assert.deepEqual(out.filters_on, { employees: "500-1,000, 1,000-5,000", location: "All", industry: "Software/Tech, Finance" });
  // Quiet Labs has no matching size; Sample Works is hidden.
  assert.equal(out.heading, "Showing 1 company");
  assert.deepEqual(out.companies.map((c: { name: string }) => c.name), ["Example Co"]);
  assert.match(out.tabs, /Show hidden companies \(1\): `pz-axi careers companies --hidden`/);
  assert.equal(out.open, "`pz-axi careers company <id>`");
  const hidden = await run(["companies", "--hidden"]);
  assert.equal(hidden.out.heading, "Showing: 1 hidden companies");
  assert.deepEqual(hidden.out.companies, [{ id: "sampleworks", name: "Sample Works", location: "Sample Town, SA", employees: "700+ Employees", views: 75, following: "yes" }]);
});

test("careers companies --hidden without hidden companies says none; a page without the companies is an error", async () => {
  const { code, out } = await run(["companies", "--hidden"]);
  assert.equal(code, 0);
  assert.equal(out.heading, "Showing: 0 hidden companies");
  assert.equal(out.companies, "none: the account has hidden no company of the network");
  world.fake.override(DASHBOARD, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: "<!DOCTYPE html><html><body>Piazza Careers</body></html>", unchecked: true }, 1);
  const broken = await run(["companies"]);
  assert.notEqual(broken.code, 0);
  assert.match(broken.stdout, /ALL_COMPANIES|companies/);
});

// ---------------------------------------------------------------------------------------------- careers-events

test("careers events lists the upcoming events of the companies the page shows, soonest first, with new marks and RSVPs, in 2 requests", async () => {
  site.following = ["kevt0000000001"];
  const start = counts();
  const { code, out, stdout } = await run(["events"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1, [EVENTS]: 1 });
  assert.equal(out.notice, "Your profile is not published. To let companies see you're attending, publish your profile.");
  assert.equal(out.count, "2 upcoming events, 2 new");
  // The past event, the child session and the active-only company's event are left out, as the page does.
  assert.deepEqual(out.events, [
    { date: "02/01/2099", time: "", title: "deneme Career Fair", company: "all companies", location: "Main Hall", new: "yes", rsvp: "not RSVP'd", rsvps: 0, description: "", rsvp_link: "https://piazza.com/checkin/kevt0000000003", id: "kevt0000000003" },
    {
      date: "03/05/2099",
      time: "6:00 PM - 7:30 PM",
      title: "deneme Tech Talk",
      company: "Example Co",
      location: "Example School",
      new: "yes",
      rsvp: "RSVP'd",
      rsvps: 3,
      attending: "Attending: Student A, Student B and 1 more",
      description: "An invented talk about sample work: https://example.com/talk",
      links: ["http://example.com/talk"],
      rsvp_link: "https://piazza.com/rsvp/exampleco/kevt0000000001/03052099",
      id: "kevt0000000001",
    },
  ]);
});

test("careers events after the account last opened Upcoming Events marks nothing new; no events is an explicit none", async () => {
  site.profile.profile_settings = { ...(site.profile.profile_settings as Record<string, unknown>), last_saw_events: "2099-01-15T00:00:00.000Z" };
  const { out } = await run(["events"]);
  // Both were published before the last visit.
  assert.equal(out.count, "2 upcoming events");
  assert.deepEqual(out.events.map((e: { new: string }) => e.new), ["no", "no"]);
  site.events = [];
  const none = await run(["events"]);
  assert.equal(none.code, 0);
  assert.equal(none.out.count, "0 upcoming events");
  assert.equal(none.out.events, "none: the network has no upcoming event for this account");
});

test("careers events when the site refuses is an error with its sentence", async () => {
  world.fake.override(EVENTS, rpcError("deneme refusal of the events"), 1);
  const { code, out, stdout } = await run(["events"]);
  assert.notEqual(code, 0);
  assert.match(String(out.error ?? stdout), /deneme refusal of the events/);
});

// ---------------------------------------------------------------------------------------------- careers-messages

test("careers messages lists the Inbox newest first with unread marks and the last message, in 2 requests, and marks nothing read", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["messages"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [CONVERSATIONS]: 1, [DASHBOARD]: 1 });
  assert.deepEqual(lastParams(CONVERSATIONS), { box_type: "inbox", limit: 20 });
  assert.equal(out.view, "Messages of the Piazza Employer Network: Inbox, newest first");
  assert.equal(out.notice, NOT_PUBLISHED);
  assert.equal(out.heading, "2 conversations");
  assert.equal(out.unread, 1);
  assert.deepEqual(out.conversations, [
    { id: "kconv00000001", from: "Recruiter One", company: "Example Co", date: "Jan 5", unread: "yes", text: "Hello, we would like to talk about an invented role.", messages: 1 },
    { id: "kconv00000002", from: "Recruiter Two", company: "Sample Works", date: "Jan 3", unread: "no", text: "Thank you, deneme reply.", replied: "yes", messages: 2 },
  ]);
  const thread = await run(["messages", "--show", "kconv00000002"]);
  assert.equal(thread.code, 0, thread.stdout);
  assert.equal(thread.out.with, "Recruiter Two - Sample Works");
  assert.deepEqual(thread.out.messages, [
    { from: "Recruiter Two", affiliation: "Sample Works", date: "2099-12-30 00:00 UTC", text: "Thanks for your interest." },
    { from: "Test Student", affiliation: "Example School", date: "2099-12-31 00:00 UTC", text: "Thank you, deneme reply." },
  ]);
  const outbox = await run(["messages", "--box", "outbox"]);
  assert.deepEqual(lastParams(CONVERSATIONS), { box_type: "outbox", limit: 20 });
  assert.equal(outbox.out.heading, "1 conversation");
  assert.equal(outbox.out.unread, undefined);
});

test("careers messages pages 20 at a time with the page's cursor; an empty mailbox prints the page's sentence", async () => {
  const [first] = site.inbox as [Record<string, unknown>];
  site.inbox = Array.from({ length: 23 }, (_, i) => ({ ...structuredClone(first), conversation_key: `kconvpage${String(i).padStart(4, "0")}`, last_other: 4102444800000 - i * 1000, unread: false }));
  const page1 = await run(["messages"]);
  assert.equal(page1.out.heading, "23 conversations");
  assert.equal(page1.out.conversations.length, 20);
  const cursor = 4102444800000 - 19 * 1000;
  assert.ok(page1.out.help.some((line: string) => line.includes(`pz-axi careers messages --after ${cursor}`)), page1.stdout);
  const page2 = await run(["messages", "--after", String(cursor)]);
  assert.deepEqual(lastParams(CONVERSATIONS), { box_type: "inbox", limit: 20, updated_before: cursor });
  assert.equal(page2.out.conversations.length, 3);
  assert.equal(page2.out.showing, "3 rows below the cursor; more above, this is the end");
  site.inbox = [];
  const none = await run(["messages"]);
  assert.equal(none.code, 0);
  assert.equal(none.out.heading, "0 conversations");
  assert.equal(none.out.conversations, 'none: "Messages will appear here as companies begin to contact you."');
});

test("careers messages --show of a key not on the page is NOT_FOUND; a wrong mailbox is a usage error", async () => {
  const missing = await run(["messages", "--show", "knope"]);
  assert.notEqual(missing.code, 0);
  assert.equal(missing.out.error, "no conversation with key 'knope' in this page of the Inbox");
  const wrong = await run(["messages", "--box", "flagged"]);
  assert.notEqual(wrong.code, 0);
  assert.equal(wrong.out.error, "--box must be one of: inbox, outbox");
  assert.equal(wrong.out.code, "VALIDATION_ERROR");
});

// ---------------------------------------------------------------------------------------------- careers-profile

test("careers profile shows the network profile's sections as the page does, in 1 request", async () => {
  const start = counts();
  const { code, out, stdout } = await run(["profile"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1 });
  assert.equal(out.notice, "Your profile is not published. For your profile to be visible to others, publish your profile.");
  assert.equal(out.name, "Test Student");
  assert.equal(out.privacy_settings, NOT_OPTED_IN);
  assert.deepEqual(out.academic_information, { program: "Undergraduate 2027", graduation: "June 2027", major: "Sample Major", minor: "" });
  assert.deepEqual(out.company_preferences, { size: "Any size", locations: "Any location", industries: "Any industry" });
  // Upper-level classes come first, then the newest term.
  assert.deepEqual(out.classes_taken_on_piazza, ["CAR 201: Careers Upper", "TS CAR 101: Careers Sample"]);
  // "i_am_ta" is a tag the page has no badge for.
  assert.deepEqual(out.badges, ["Participated in Competition"]);
  assert.equal(out.additional_profile_attributes, "Not set");
  assert.equal(out.visa_requirement_to_work, "Not set");
  assert.equal(out.links, "none (Click to add personal links)");
  assert.equal(out.blocked_companies, "none");
});

test("careers profile of a published profile shows the privacy box and the blocked companies", async () => {
  publish();
  (site.profile.profile_settings as Record<string, unknown>).companies_view_settings = { view_mode: "2" };
  site.profile.company = { co_ksample000001: { blocked: true } };
  site.profile.visa = "not required";
  const { out } = await run(["profile"]);
  assert.equal(out.notice, undefined);
  assert.deepEqual(out.privacy_settings, { students: "All students in the Piazza Network can view my profile", companies: "No companies can view my profile" });
  assert.deepEqual(out.blocked_companies, ["Sample Works"]);
  assert.equal(out.visa_requirement_to_work, "To work in the US, I do not require sponsorship for an employment authorizing status or visa immediately, nor in the future");
});

test("careers profile-set saves one section as the page does: visa, academics and links whole, coding since, projects; then reads the profile back", async () => {
  let start = counts();
  const visa = await run(["profile-set", "visa", "not required"]);
  assert.equal(visa.code, 0, visa.stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 2, [UPDATE]: 1 });
  assert.deepEqual(lastParams(UPDATE), { set: { visa: "not required" } });
  assert.match(JSON.stringify(visa.out), /I do not require sponsorship/);
  start = counts();
  const academics = await run(["profile-set", "academics", "--program", "Masters", "--minor", "Minor A, Minor B"]);
  assert.equal(academics.code, 0, academics.stdout);
  // The whole object, the other fields kept.
  assert.deepEqual(lastParams(UPDATE), { set: { academics: { program: "Masters", major: "Sample Major", minor: "Minor A, Minor B", grad_year: "2027", grad_month: "6" } } });
  await run(["profile-set", "links", "--github", "https://github.com/deneme"]);
  assert.deepEqual(lastParams(UPDATE), { set: { links: { twitter: null, github: "https://github.com/deneme", facebook: null, linkedin: null, stackoverflow: null } } });
  await run(["profile-set", "coding-since", "12"]);
  assert.deepEqual(lastParams(UPDATE), { set: { coding_since: 12 } });
  await run(["profile-set", "projects", "deneme", "project"]);
  assert.deepEqual(lastParams(UPDATE), { set: { projects: "deneme project" } });
  const after = await run(["profile"]);
  assert.equal(after.out.coding_since_the_age_of, "12");
  assert.equal(after.out.personal_projects, "deneme project");
  assert.deepEqual(after.out.links, ["Github: https://github.com/deneme"]);
  assert.equal(after.out.academic_information.program, "Masters 2027");
});

test("careers profile-set --dry-run sends nothing; a section that already says that sends nothing; a wrong value is a usage error", async () => {
  const start = counts();
  const dry = await run(["profile-set", "visa", "required", "--dry-run"]);
  assert.equal(dry.code, 0, dry.stdout);
  assert.equal(dry.out.dry_run, "nothing was sent");
  assert.match(JSON.stringify(dry.out.would_send), /"visa":"required"/);
  assert.equal(delta(start)[UPDATE], undefined);
  site.profile.coding_since = 12;
  const same = await run(["profile-set", "coding-since", "12"]);
  assert.equal(same.code, 0, same.stdout);
  assert.match(JSON.stringify(same.out), /already says that/);
  assert.equal(delta(start)[UPDATE], undefined);
  const bad = await run(["profile-set", "visa", "maybe"]);
  assert.notEqual(bad.code, 0);
  assert.match(bad.stdout, /not \\?"maybe\\?"/);
  const old = await run(["profile-set", "coding-since", "99"]);
  assert.notEqual(old.code, 0);
  assert.equal(delta(start)[UPDATE], undefined);
});

test("careers profile-privacy is refused before the profile is published, with the page's sentence; once published it sends both settings whole", async () => {
  const start = counts();
  const refused = await run(["profile-privacy", "--companies", "none"]);
  assert.notEqual(refused.code, 0);
  assert.equal(refused.out.error, `the profile's privacy box is not there: "${NOT_OPTED_IN}"`);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1 });
  publish();
  const saved = await run(["profile-privacy", "--companies", "none"]);
  assert.equal(saved.code, 0, saved.stdout);
  assert.deepEqual(lastParams(SETTINGS), { students_view_settings: { view_mode: 1 }, companies_view_settings: { view_mode: "2" } });
  const both = await run(["profile-privacy", "--students", "none", "--companies", "all"]);
  assert.equal(both.code, 0, both.stdout);
  assert.deepEqual(lastParams(SETTINGS), { students_view_settings: { view_mode: "3" }, companies_view_settings: { view_mode: "1" } });
  const read = await run(["profile"]);
  assert.deepEqual(read.out.privacy_settings, { students: "No students can view my profile", companies: "All companies in the Piazza Network can view my profile" });
});

test("careers profile-unblock unsets the company's block as Settings does; a company that is not blocked is NOT_FOUND", async () => {
  site.profile.company = { co_ksample000001: { blocked: true, has_viewed: 1 } };
  const done = await run(["profile-unblock", "sample works"]);
  assert.equal(done.code, 0, done.stdout);
  assert.deepEqual(lastParams(UPDATE), { unset: { "company.co_ksample000001.blocked": true } });
  const after = await run(["profile"]);
  assert.equal(after.out.blocked_companies, "none");
  const again = await run(["profile-unblock", "Sample Works"]);
  assert.notEqual(again.code, 0);
  assert.equal(again.out.error, "Sample Works is not blocked by this account");
});

// ---------------------------------------------------------------------------------------------- careers-profile-* (the sections with a dialog or form of their own)

const saved = (id = UPDATE): Record<string, any> => (lastParams(id) as { set: Record<string, any> }).set;

test("careers profile-preferences saves sizes, places, industries and roles whole as the dialog does, keeps the rest, and refuses an unknown choice with the list", async () => {
  site.profile.preference = { company: { industry: { finance: true }, locations_custom: [{ formatted_address: "Sample Town", address_components: { locality: "Sample Town" } }] } };
  let start = counts();
  const { code, out, stdout } = await run(["profile-preferences", "--size", "1_100,5000_", "--location", "sf,European Union", "--roles", "mobile", "--only-match", "yes"]);
  assert.equal(code, 0, stdout);
  assert.equal(out.outcome, "applied", stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 2, [UPDATE]: 1 });
  const sent = lastParams(UPDATE) as Record<string, any>;
  assert.equal(sent.opted_in, true);
  assert.deepEqual(sent.set.roles, ["Engineering - Software", "Mobile"]);
  const company = sent.set["preference.company"];
  assert.deepEqual(company.size, { "1_100": { from: 1, to: 100 }, "5000_": { from: 5000, to: null } });
  assert.deepEqual(Object.keys(company.location), ["sf", "europe"]);
  assert.deepEqual(company.location.sf, [{ area_level_1: "California", area_level_1_short: "CA", colloquial_area: "San Francisco Bay Area", country: "United States" }]);
  assert.deepEqual(company.industry, { finance: true });
  assert.deepEqual(company.locations_custom, [{ formatted_address: "Sample Town", address_components: { locality: "Sample Town" } }]);
  assert.deepEqual([company.roles, company.settings], [{ Mobile: true }, { only_match_prefs: true }]);
  const read = await run(["profile"]);
  assert.deepEqual(read.out.company_preferences, { size: "1-100, 5,000+", locations: "European Union, SF Bay Area, Sample Town", industries: "Finance" });
  start = counts();
  const any = await run(["profile-preferences", "--location", "any", "--dry-run"]);
  assert.match(any.out.effect, /locations Any location; industries Finance; .*the dialog also sends opted_in: true/);
  assert.deepEqual(any.out.would_send.body.params.set["preference.company"].locations_custom, []);
  const wrong = await run(["profile-preferences", "--location", "atlantis"]);
  assert.equal(wrong.code, 2, wrong.stdout);
  assert.match(wrong.out.error, /there is no location "atlantis"/);
  assert.match(wrong.out.help[0], /sf \(SF Bay Area\).*uk \(United Kingdom\)/);
  assert.equal(delta(start)[UPDATE], undefined);
});

test("careers profile-badges sends every tag as the dialog's Save does, with the resume switch; keeps tags it does not know; a dry run shows both requests", async () => {
  site.profile.tags = ["competition", "i_am_ta", "started_company", "started_company_0"];
  let start = counts();
  const dry = await run(["profile-badges", "--add", "Student Club Member", "--dry-run"]);
  assert.match(dry.out.effect, /sent first: student_careers.update_profile_settings \{resume_visible_to_students: false\}/);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1 });
  start = counts();
  const { out, stdout } = await run(["profile-badges", "--add", "Student Club Member", "--add", "citizen_of_community", "--remove", "competition", "--raised", "10k"]);
  assert.equal(out.outcome, "applied", stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 2, [SETTINGS]: 1, [TAGS]: 1 });
  assert.deepEqual(lastParams(SETTINGS), { resume_visible_to_students: true });
  const { add, pull } = lastParams(TAGS) as { add: string[]; pull: string[] };
  assert.deepEqual([...add].sort(), ["citizen_of_community", "started_company", "started_company_10k", "student_club_member"]);
  assert.ok(pull.includes("competition") && pull.includes("started_company_0") && !pull.includes("i_am_ta"));
  assert.ok((site.profile.tags as string[]).includes("i_am_ta"));
  assert.deepEqual((await run(["profile"])).out.badges, ["Started a Company, Raised Financing of 10K-100K", "Student Club Member", "Citizen of the Community"]);
  start = counts();
  assert.equal((await run(["profile-badges", "--add", "student_club_member"])).out.outcome, "no-op");
  assert.deepEqual(delta(start), { [DASHBOARD]: 1 });
  const wrong = await run(["profile-badges", "--add", "Has Resume"]);
  assert.equal(wrong.code, 2, wrong.stdout);
  assert.match(wrong.out.help[0], /eagle_scout \(Eagle Scout\)/);
  assert.equal((await run(["profile-badges", "--remove", "started_company", "--raised", "1m"])).code, 2);
});

test("careers profile-headed-to and profile-worked-at save the one work list whole, tell coming from past work apart, and find an entry by place or company", async () => {
  const year = new Date().getFullYear();
  const ahead = { type: "intern", company: "Example Co", role: "Engineer", city: "", quarter: "Summer", year: year + 1 };
  const start = counts();
  const headed = await run(["profile-headed-to", "--company", "Example Co", "--role", "Engineer", "--quarter", "Summer", "--year", String(year + 1)]);
  assert.equal(headed.out.outcome, "applied", headed.stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 2, [UPDATE]: 1 });
  assert.deepEqual(saved(), { work_experience: [ahead] });
  const added = await run(["profile-worked-at", "add", "--company", "Sample Works", "--role", "Analyst", "--type", "full", "--start", "2020-03", "--end", "present"]);
  assert.equal(added.out.outcome, "applied", added.stdout);
  const job = { type: "full", company: "Sample Works", role: "Analyst", city: "", start_month: 3, start_year: 2020, end_month: null, end_year: null };
  assert.deepEqual(saved(), { work_experience: [ahead, job] });
  await run(["profile-worked-at", "add", "--company", "Sample Works", "--role", "Intern", "--quarter", "Fall", "--year", "2019"]);
  const twice = await run(["profile-worked-at", "delete", "sample works"]);
  assert.equal(twice.code, 2, twice.stdout);
  assert.match(twice.out.help[0], /1: Sample Works - Analyst, March 2020 to Present; 2: Sample Works - Intern, Fall 2019/);
  const edited = await run(["profile-worked-at", "edit", "1", "--end", "2021-05"]);
  assert.equal(edited.out.outcome, "applied", edited.stdout);
  assert.deepEqual(saved().work_experience[1], { ...job, end_month: 5, end_year: 2021 });
  await run(["profile-worked-at", "delete", "2"]);
  const cleared = await run(["profile-headed-to", "--clear"]);
  assert.equal(cleared.out.outcome, "applied", cleared.stdout);
  assert.equal(saved().work_experience.length, 1);
  const read = await run(["profile"]);
  assert.deepEqual([read.out.headed_to, read.out.worked_at], ["Not set", ["Sample Works - Analyst, March 2020 to May 2021"]]);
  const sent = counts();
  for (const args of [
    ["profile-headed-to", "--company", "X", "--role", "Y", "--quarter", "Fall", "--year", "2019"],
    ["profile-headed-to", "--company", "X", "--quarter", "Fall", "--year", String(year + 1)],
    ["profile-worked-at", "add", "--company", "X", "--role", "Y", "--quarter", "Fall", "--year", String(year + 1)],
    ["profile-worked-at", "add", "--company", "X", "--role", "Y", "--type", "part", "--start", "2020-13"],
  ]) assert.equal((await run(args)).code, 2, args.join(" "));
  assert.equal((await run(["profile-worked-at", "delete", "Nowhere"])).code, 1);
  assert.equal(delta(sent)[UPDATE], undefined);
});

test("careers profile-skills, profile-status and profile-roles save the whole section, and a save the site changes is not called applied", async () => {
  site.profile.skills = [{ name: "Python", level: 1 }, { name: "SQL", level: 2 }];
  const skills = await run(["profile-skills", "--set", "python=expert", "--set", "C++=familiar", "--remove", "SQL"]);
  assert.equal(skills.out.outcome, "applied", skills.stdout);
  assert.deepEqual(saved(), { skills: [{ name: "Python", level: 3 }, { name: "C++", level: 1 }] });
  assert.equal((await run(["profile-skills", "--set", "Python=great"])).code, 2);
  assert.equal((await run(["profile-skills", "--remove", "Rust"])).code, 1);
  const year = new Date().getFullYear();
  const status = await run(["profile-status", "internship", "--year", String(year)]);
  assert.equal(status.out.outcome, "applied", status.stdout);
  assert.deepEqual(saved(), { status: `Seeking Internship for ${year}`, status_what: "internship", status_when: year });
  assert.equal((await run(["profile-status", "internship", "--year", "2001"])).code, 2);
  const none = await run(["profile-status", "none"]);
  assert.deepEqual(none.out.changed, [{ what: "job_status", before: `Seeking Internship for ${year}`, after: "Not set" }]);
  const roles = await run(["profile-roles", "Mobile,data science,Product Design"]);
  assert.equal(roles.out.outcome, "applied", roles.stdout);
  assert.deepEqual(saved(), { roles: ["Engineering - Software", "Mobile", "Data Science", "Product & Design", "Product Design"] });
  assert.match((await run(["profile-roles", "Astronaut"])).out.help[0], /Backend \(web\)/);
  site.onSet = (set) => ({ ...set, roles: ["Mobile"] });
  const dropped = await run(["profile-roles", "Mobile,Product Design"]);
  assert.equal(dropped.out.outcome, "unknown", dropped.stdout);
});

test("careers resume uploads, hides, shows and deletes the resume with the page's tags; careers picture uploads and crops to the square in the middle", async () => {
  const pdf = join(world.work, "sample-resume.pdf");
  writeFileSync(pdf, "%PDF-1.4 deneme");
  assert.equal((await run(["resume", "hide"])).code, 1);
  let start = counts();
  assert.equal((await run(["resume", "upload", pdf, "--dry-run"])).out.dry_run, "nothing was sent");
  assert.deepEqual(delta(start), { [DASHBOARD]: 1 });
  start = counts();
  const up = await run(["resume", "upload", pdf]);
  assert.equal(up.out.outcome, "applied", up.stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 2, [TAGS]: 1, [RESUME]: 1 });
  assert.deepEqual(lastParams(TAGS), { add: ["i_have_resume"], pull: [] });
  const show = await run(["resume", "show"]);
  assert.deepEqual(show.out.changed, [{ what: "students_can_view_it", before: "no", after: "yes" }]);
  assert.deepEqual([lastParams(SETTINGS), lastParams(TAGS)], [{ resume_visible_to_students: true }, { add: ["citizen_of_community"], pull: [] }]);
  assert.equal((await run(["resume", "show"])).out.outcome, "no-op");
  const gone = await run(["resume", "delete"]);
  assert.equal(gone.out.outcome, "applied", gone.stdout);
  assert.deepEqual(lastParams(TAGS), { add: [], pull: ["i_have_resume", "citizen_of_community"] });
  assert.deepEqual(saved(), { resume: "", resume_internal: "", resume_original: "", resume_text: [], resume_text_string: "" });
  const png = join(world.work, "sample-face.png");
  const header = Buffer.alloc(33);
  header.writeUInt32BE(0x89504e47, 0);
  header.writeUInt32BE(400, 16);
  header.writeUInt32BE(300, 20);
  writeFileSync(png, header);
  start = counts();
  const picture = await run(["picture", png]);
  assert.equal(picture.out.outcome, "applied", picture.stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 2, [PICTURE]: 1, [CROP]: 1 });
  assert.deepEqual(lastParams(CROP), { uid: "ktest0000000001", cropArea: { x: 50, y: 0, x2: 350, y2: 300, w: 300, h: 300 }, size: 375, visibleDimensions: { width: 400, height: 300 }, naturalDimensions: { width: 400, height: 300 }, ret_all: true });
  assert.equal((await run(["picture", png, "--crop", "200,0,300"])).code, 2);
  assert.equal((await run(["picture", pdf])).code, 2);
});

// ---------------------------------------------------------------------------------------------- careers-network, careers-student, careers-connect

test("careers network lists the network by tab, pages by the ids the site gives, and searches with the site's query language", async () => {
  let start = counts();
  const { code, out, stdout } = await run(["network"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1, [NETWORK]: 1 });
  assert.deepEqual(lastParams(NETWORK), { from: "all", dont_ignore: true });
  assert.equal(out.count, "2 of 3 students");
  assert.deepEqual(out.students[0], { id: "kstud000000001", name: "Sample Student One", school: "Example School", program: "Undergraduate June 2027", major: "Sample Major", badges: "Participated in Competition", connection: "connected" });
  // What the page hides from students is not printed.
  assert.equal(out.students[1].badges, "Part of Dean's List");
  start = counts();
  const next = await run(["network", "--page", "2"]);
  assert.deepEqual(next.out.students.map((one: { name: string }) => one.name), ["Sample Student Three"]);
  assert.deepEqual(lastParams(PROFILES), { uids: ["kstud000000003"], common_classes_only: true });
  assert.equal((await run(["network", "--tab", "added"])).out.students, "none");
  start = counts();
  const search = await run(["network", "--skill", "C++", "--skill", "Python", "--school", "mine", "--class", "car 101", "--badge", "Eagle Scout"]);
  assert.equal(search.code, 0, search.stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1, [SEARCH_MINE]: 1 });
  assert.deepEqual(site.queries, [' @school "ksch0000000001"  @classes "network_kcareers000001"  @tmp_field "C++" | "Python"  @tags "eagle_scout" ']);
  assert.deepEqual(search.out.students.map((one: { connection: string }) => one.connection), ["connected", "none"]);
  await run(["network", "--name", "deneme", "--all-piazza"]);
  assert.deepEqual(lastParams(SEARCH_ALL), { query: ' @name "deneme" ' });
  assert.equal((await run(["network", "--all-piazza"])).code, 2);
});

test("careers student shows a student's profile dialog and the account's own as a company sees it; careers connect asks once and accepts a request", async () => {
  const other = await run(["student", "kstud000000002"]);
  assert.equal(other.code, 0, other.stdout);
  assert.deepEqual([other.out.name, other.out.skills, other.out.resume, other.out.connection], ["Sample Student Two", ["Python (Expert)"], "not shown to students", "none"]);
  assert.equal("privacy_settings" in other.out, false);
  await run(["student", "--as-company"]);
  assert.deepEqual(lastParams(STUDENT), { user_id: "ktest0000000001", asCompany: true });
  assert.equal((await run(["student", "kstud000000009"])).code, 1);
  const start = counts();
  const dry = await run(["connect", "kstud000000002", "--dry-run"]);
  assert.equal(dry.out.effect, "ask Sample Student Two (kstud000000002) to connect: the student gets the request");
  assert.equal(delta(start)[CONNECT], undefined);
  const asked = await run(["connect", "kstud000000002"]);
  assert.deepEqual(asked.out.changed, [{ what: "connection", before: "none", after: "asked by the account" }]);
  assert.equal((await run(["connect", "kstud000000002"])).out.outcome, "no-op");
  site.profile.connect = { requestsReceived: ["kstud000000003"] };
  const accepted = await run(["connect", "kstud000000003"]);
  assert.equal(accepted.out.result, "accepted the request of Sample Student Three (kstud000000003)");
  assert.equal(accepted.out.outcome, "applied");
  assert.deepEqual(site.connects, ["kstud000000002", "kstud000000003"]);
});

// ---------------------------------------------------------------------------------------------- the screens' buttons

test("careers companies --size, --location and --industry filter as the page's panel does and save nothing", async () => {
  const start = counts();
  const finance = await run(["companies", "--industry", "Finance"]);
  assert.deepEqual(finance.out.companies.map((c: { name: string }) => c.name), ["Example Co"], finance.stdout);
  assert.deepEqual(finance.out.filters_on, { employees: "All", location: "All", industry: "Finance" });
  const sized = await run(["companies", "--size", "500_1000", "--size", "1000_5000"]);
  assert.deepEqual(sized.out.companies.map((c: { name: string }) => c.name), ["Example Co", "Sample Works"]);
  const wrong = await run(["companies", "--location", "mars"]);
  assert.equal(wrong.code, 2);
  assert.equal(wrong.out.error, 'there is no location filter "mars"');
  assert.match(wrong.stdout, /sf \(SF Bay Area\)/);
  assert.deepEqual(delta(start), { [DASHBOARD]: 3 });
});

test("careers company-follow and company-hide press the card's buttons and take them back; an account that is not published is sent to the terms", async () => {
  const closed = await run(["company-follow", "Example Co"]);
  assert.equal(closed.out.code, "FORBIDDEN");
  assert.match(closed.stdout, /account network join/);
  assert.equal(world.fake.sent(FOLLOW).length, 0);
  publish();
  const start = counts();
  const dry = await run(["company-follow", "example co", "--dry-run"]);
  assert.equal(dry.out.target, "Example Co in the Piazza Employer Network");
  assert.equal(delta(start)[FOLLOW], undefined);
  const followed = await run(["company-follow", "example co"]);
  assert.equal(followed.out.outcome, "applied", followed.stdout);
  assert.deepEqual(followed.out.changed, [{ what: "following", before: "no", after: "yes" }]);
  assert.deepEqual(lastParams(FOLLOW), { internal_id: "exampleco" });
  assert.equal((await run(["company-follow", "exampleco"])).out.outcome, "no-op");
  assert.equal((await run(["company-follow", "exampleco", "--undo"])).out.outcome, "applied");
  assert.deepEqual(lastParams(FOLLOW), { internal_id: "exampleco", unfollow: true });
  const hidden = await run(["company-hide", "co_kexample00001"]);
  assert.deepEqual(hidden.out.changed, [{ what: "hidden", before: "no", after: "yes" }]);
  assert.equal((await run(["companies", "--hidden"])).out.companies[0].name, "Example Co");
  assert.equal((await run(["company-hide", "Example Co", "--undo"])).out.outcome, "applied");
  assert.deepEqual(lastParams(HIDE), { id: "co_kexample00001", unhide: true });
  const missing = await run(["company-hide", "Nobody Inc"]);
  assert.equal(missing.out.code, "NOT_FOUND");
  assert.match(missing.stdout, /The companies: Example Co, Sample Works, Quiet Labs/);
});

test("careers company shows a company's page with its lists and stories; company-upvote upvotes one and takes it back", async () => {
  const start = counts();
  const { out, stdout, code } = await run(["company", "Example Co"]);
  assert.equal(code, 0, stdout);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1, [COMPANY]: 1 });
  assert.deepEqual(out.key_details, { headquarters: "Example City, EX", other_locations: "Sample Town, SA", size: "1001-5000 Employees", industry: "Finance", visa_sponsorship: "Yes", hiring: "Interns", positions: "Engineers" });
  assert.match(out.about, /^Example Co is invented\.\n+- First point\n- Second & last point$/);
  assert.deepEqual(out.what_recruiters_say, [{ question: "What do you look for?", answer: "Curiosity." }]);
  // The account's own school comes first; a question without an answer is not shown, and keeps its place in the index.
  assert.deepEqual(out.stories, [
    { story: 1, employee: "Employee Own", title: "Analyst", school: "Example School", question: "What surprised you?", answer: "The view.", upvotes: 1, upvoted_by_the_account: "no" },
    { story: 2, employee: "Employee Zed", title: "Engineer", school: "Other School", question: "A day at work?", answer: "Meetings.", upvotes: 4, upvoted_by_the_account: "no" },
  ]);
  const up = await run(["company-upvote", "Example Co", "1"]);
  assert.equal(up.out.outcome, "applied", up.stdout);
  assert.deepEqual(lastParams(UPVOTE), { alum_id: "kalum0002", internal_id: "exampleco", index: 1, downvote: false });
  assert.deepEqual(up.out.changed, [{ what: "upvotes", before: "1", after: "2" }, { what: "upvoted_by_the_account", before: "no", after: "yes" }]);
  assert.equal((await run(["company-upvote", "Example Co", "1", "--undo"])).out.outcome, "applied");
  assert.equal((await run(["company-upvote", "Example Co", "7"])).out.code, "NOT_FOUND");
});

test("careers rsvp says who sees it, sends the event and takes it back; an event of the second version goes its own way", async () => {
  const closed = await run(["rsvp", "kevt0000000001"]);
  assert.equal(closed.out.code, "FORBIDDEN");
  publish();
  const done = await run(["rsvp", "kevt0000000001"]);
  assert.equal(done.out.outcome, "applied", done.stdout);
  assert.deepEqual(done.out.changed, [{ what: "rsvp", before: "not RSVP'd", after: "RSVP'd" }]);
  assert.deepEqual(lastParams(RSVP), { event_id: "kevt0000000001" });
  assert.equal((await run(["rsvp", "kevt0000000001", "--undo"])).out.outcome, "applied");
  assert.deepEqual(lastParams(RSVP), { event_id: "kevt0000000001", unfollow: true });
  site.events.push({ ...structuredClone(site.events[0] as Record<string, unknown>), id: "ev2kevt0000009" });
  assert.equal((await run(["rsvp", "ev2kevt0000009"])).out.outcome, "applied");
  assert.deepEqual(lastParams(RSVP2), { event_id: "ev2kevt0000009" });
  assert.equal((await run(["rsvp", "knope"])).out.code, "NOT_FOUND");
});

test("careers message-reply sends the text whole, with a file and to a campaign; blocked and resume conversations are refused as on the page", async () => {
  const closed = await run(["message-reply", "kconv00000001", "--text", "deneme"]);
  assert.equal(closed.out.code, "FORBIDDEN");
  publish();
  const text = "deneme: if a<b and c>d\nsecond line\n\nList<String> & more";
  const dry = await run(["message-reply", "kconv00000001", "--text", text, "--dry-run"]);
  assert.equal(dry.out.target, "the conversation with Recruiter One - Example Co");
  assert.equal(site.messagesSent.length, 0);
  const file = join(world.work, "deneme.pdf");
  writeFileSync(file, "%PDF-1.4 deneme");
  const sent = await run(["message-reply", "kconv00000001", "--text", text, "--attach", file]);
  assert.equal(sent.out.outcome, "applied", sent.stdout);
  assert.deepEqual(lastParams(REPLY), { secondary_id: "cu_k00000001", content: "<p>deneme: if a<b and c>d<br />second line</p><p>List&lt;String> & more</p>".replace("a<b", "a&lt;b"), attachment_url: "/redirect/s3?bucket=uploads&prefix=attach%2Fdeneme.pdf", attachment_name: "deneme.pdf" });
  const thread = await run(["messages", "--show", "kconv00000001"]);
  assert.match(thread.out.messages[1].text, /if a<b and c>d\nsecond line\n+List<String> & more/);
  (site.inbox[1] as Record<string, unknown>).secondary_user_id = "cc_kcamp0001";
  assert.equal((await run(["message-reply", "kconv00000002", "--text", "deneme"])).out.outcome, "applied");
  assert.equal(world.fake.sent(REPLY_CAMPAIGN).length, 1);
  (site.inbox[0] as Record<string, unknown>).type = "resume_request";
  assert.equal((await run(["message-reply", "kconv00000001", "--text", "deneme"])).out.code, "FORBIDDEN");
  assert.equal((await run(["message-reply", "knope", "--text", "deneme"])).out.code, "NOT_FOUND");
  assert.equal((await run(["message-reply", "kconv00000001"])).code, 2);
});

test("careers message-read, message-spam and message-block press the conversation's buttons and read them back", async () => {
  const read = await run(["message-read", "kconv00000001"]);
  assert.equal(read.out.outcome, "applied", read.stdout);
  assert.deepEqual(lastParams(READ), { secondary_id: "cu_k00000001", secondary_user_type: "company_user", memo_type: "company_user" });
  assert.equal((await run(["message-read", "kconv00000001"])).out.outcome, "no-op");
  assert.equal((await run(["message-spam", "kconv00000001"])).out.outcome, "applied");
  assert.deepEqual(lastParams(SPAM), { user_id: "ktest0000000001", secondary_id: "cu_k00000001", status: "spam", type: "company_user" });
  assert.equal((await run(["message-spam", "kconv00000001", "--undo"])).out.outcome, "applied");
  assert.equal((lastParams(SPAM) as { status: string }).status, "not_spam");
  const blocked = await run(["message-block", "kconv00000001"]);
  assert.deepEqual(blocked.out.changed, [{ what: "blocked", before: "no", after: "yes" }]);
  assert.deepEqual(lastParams(BLOCK), { user_id: "ktest0000000001", company_user_id: "cu_k00000001", company_id: "co_kexample00001", status: "blocked" });
  assert.match((await run(["messages", "--show", "kconv00000001"])).out.blocked, /not interested in Example Co/);
  publish();
  const refused = await run(["message-reply", "kconv00000001", "--text", "deneme"]);
  assert.match(refused.stdout, /message-block kconv00000001 --undo/);
  assert.equal((await run(["message-block", "kconv00000001", "--undo"])).out.outcome, "applied");
});

test("careers student-message names the student before it sends; an unknown student is NOT_FOUND", async () => {
  const start = counts();
  const dry = await run(["student-message", "kstud000000002", "--text", "deneme", "--dry-run"]);
  assert.equal(dry.out.effect, 'send the message to Sample Student Two: "deneme"');
  assert.equal(delta(start)[STUDENT_MESSAGE], undefined);
  const sent = await run(["student-message", "kstud000000002", "--text", "deneme"]);
  assert.equal(sent.code, 0, sent.stdout);
  assert.deepEqual(lastParams(STUDENT_MESSAGE), { secondary_id: "kstud000000002", content: "<p>deneme</p>" });
  assert.equal((await run(["student-message", "kstud000000009", "--text", "deneme"])).out.code, "NOT_FOUND");
});

test("careers jobs shows the matches of the profile, all postings and their filters; job-resume submits once, and a link posting is refused with its address", async () => {
  const start = counts();
  const mine = await run(["jobs"]);
  assert.deepEqual(delta(start), { [DASHBOARD]: 1, [ROLES]: 1, [POSTS]: 1 });
  assert.match(mine.out.tabs, /^Your Matches \(1\) \(this one\), All Postings \(3\): `pz-axi careers jobs --all`/, mine.stdout);
  assert.deepEqual(mine.out.jobs, [{ id: "krole000001", title: "deneme Engineer", company: "Example Co", type: "Full Time", location: "Example City, EX; Remote", posted_on: "12/01/2098", apply: "pz-axi careers job-resume krole000001 <file>", visa: "Sponsoring for this position", summary: "Build invented things." }]);
  const wide = await run(["jobs", "--all"]);
  assert.deepEqual(wide.out.jobs.map((j: { id: string; apply: string }) => [j.id, j.apply]), [["krole000001", "pz-axi careers job-resume krole000001 <file>"], ["krole000002", "https://example.com/jobs/2"], ["kpost000001", "https://example.com/jobs/3"]]);
  assert.deepEqual((await run(["jobs", "--type", "internship"])).out.jobs.map((j: { id: string }) => j.id), ["krole000002"]);
  assert.deepEqual((await run(["jobs", "--company", "sample works"])).out.jobs.length, 2);
  assert.equal((await run(["jobs", "--company", "Nobody Inc"])).out.code, "NOT_FOUND");
  const file = join(world.work, "deneme-cv.pdf");
  writeFileSync(file, "%PDF-1.4 deneme");
  const dry = await run(["job-resume", "krole000001", file, "--dry-run"]);
  assert.equal(dry.out.target, '"deneme Engineer" at Example Co');
  assert.equal(world.fake.sent(APPLY).length, 0);
  const done = await run(["job-resume", "krole000001", file, "--update-profile"]);
  assert.equal(done.out.outcome, "applied", done.stdout);
  assert.equal((await run(["job-resume", "krole000001", file])).out.outcome, "no-op");
  assert.equal((await run(["jobs"])).out.jobs[0].apply, "resume submitted");
  const link = await run(["job-resume", "krole000002", file]);
  assert.equal(link.out.code, "FORBIDDEN");
  assert.match(link.stdout, /https:\/\/example\.com\/jobs\/2/);
});
