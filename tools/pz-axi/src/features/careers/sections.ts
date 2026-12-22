import { defineWrite, dict, dicts, fail, flagBool, flagList, flagString, formatBytes, num, str, strings, usage, type Command, type Dict, type FlagSpec, type Parsed, type State, type WritePlan } from "axi-site-kit";
import { BIN } from "../../piazza.ts";
import { localFile } from "../../text.ts";
import { api } from "./api.ts";
import { INDUSTRIES, LOCATIONS, PROFILE_CMD, readDashboard, SIZE_RANGES, type Dashboard } from "./network.ts";
import { PLACES } from "./places.ts";
import { INDICATORS, profileView, workIsFuture, workLine } from "./profile.ts";

/**
 * careers-profile-*: the sections of Edit Employer Network Profile that have their own dialog or form
 * (student_profile.js, student_company_preferences.js, image_cropper_modal.js). Every one of them edits what
 * employers see of a real person, so none was ever sent: the requests are the page's code, tested against
 * the fake. Each command reads the network's page first (the page sends lists whole) and again for the result.
 */

const TARGET = "the Piazza Employer Network profile of the signed-in account";
const dryRun = (parsed: Parsed): boolean => flagBool(parsed, "dry-run");
const flag = (name: string, desc: string, value: string): FlagSpec => ({ name, type: "string", value, desc });
const many = (name: string, desc: string, value: string): FlagSpec => ({ name, type: "repeat", value, desc });
const words = (items: string[]): string => (items.length ? items.join(", ") : "none");
const listed = (value: unknown): string => (Array.isArray(value) ? value.join("; ") : typeof value === "string" ? value : "");
/** The values of a flag that takes a comma-separated list. */
const split = (text: string): string[] => text.split(",").map((one) => one.trim()).filter(Boolean);
const same = (wanted: State, before: State): boolean => Object.entries(wanted).every(([key, value]) => String(before[key]) === String(value));

/** Finds a choice by its id or its name, without regard to case; an unknown one is an error that lists them all. */
function choice<T extends { id: string; name: string }>(choices: T[], wanted: string, what: string): T {
  const key = wanted.trim().toLowerCase();
  const found = choices.find((one) => one.id.toLowerCase() === key || one.name.toLowerCase() === key);
  return found ?? usage(`there is no ${what} "${wanted}"`, [`The choices: ${choices.map((one) => (one.id === one.name ? one.id : `${one.id} (${one.name})`)).join(", ")}`]);
}

interface Section {
  effect: string;
  done: string;
  body: Dict;
  operation?: "careers-update-profile" | "careers-update-tags";
  /** The state wanted, in the words of `state`. */
  wanted: State;
  /** What the section shows, from the profile. */
  state: (dashboard: Dashboard) => State;
}

/** The plan of one section's save: the page's state is the one just read, then read again after the save. */
function savePlan(dashboard: Dashboard, section: Section): WritePlan {
  return {
    target: TARGET,
    effect: section.effect,
    operation: section.operation ?? "careers-update-profile",
    input: { body: section.body },
    done: section.done,
    first: section.state(dashboard),
    read: async () => section.state(await readDashboard()),
    sets: section.wanted,
    noop: (before) => (same(section.wanted, before) ? "the section already says that" : undefined),
    check: PROFILE_CMD,
  };
}
const isNow = (section: Section, dashboard: Dashboard): boolean => same(section.wanted, section.state(dashboard));

// ---------------------------------------------------------------------------------------------
// Roles Interested In, and Company Preferences (whose dialog saves the roles and the visa with it)

/** The roles with the names of their sections in front, as the preferences dialog sends them (`getRolesArray`). */
function withSections(dashboard: Dashboard, roles: string[]): string[] {
  const out: string[] = [];
  for (const role of roles) {
    const parent = dashboard.roles.find((section) => section.sub.includes(role))?.name;
    if (parent && !out.includes(parent)) out.push(parent);
    if (!out.includes(role)) out.push(role);
  }
  return out;
}
/** The profile's roles without the section names. */
const ownRoles = (dashboard: Dashboard): string[] => strings(dashboard.profile.roles).filter((role) => !dashboard.roles.some((section) => section.name === role));

function rolesAsked(dashboard: Dashboard, asked: string): string[] {
  if (asked.trim().toLowerCase() === "any" || asked.trim().toLowerCase() === "none") return [];
  const all = dashboard.roles.flatMap((section) => section.sub).map((name) => ({ id: name, name }));
  return [...new Set(split(asked).map((one) => choice(all, one, "role").name))];
}

const roles = defineWrite(api, {
  spec: {
    path: "careers profile-roles",
    summary: "Set the profile's Roles Interested In (its checkboxes), all of them at once",
    positionals: [{ name: "roles", desc: 'The roles, comma separated, as the page names them ("Data Science,Mobile"), or none', required: true }],
    examples: [`${BIN} careers profile-roles "Data Science,Mobile" --dry-run`, `${BIN} careers profile-roles none`],
    notes: ["Two requests: the network's page (the choices and the roles as they are), then user_profile.update_profile {set: {roles}}; then the page again for the result", "A role's section (Engineering - Software, ...) is saved with it, as the page does"],
  },
  plan: async (parsed) => {
    const dashboard = await readDashboard();
    const next = withSections(dashboard, rolesAsked(dashboard, String(parsed.positionals[0])));
    return savePlan(dashboard, {
      effect: `set the roles interested in to: ${words(next)}`,
      done: "saved the roles interested in",
      body: { set: { roles: next } },
      wanted: { roles_interested_in: words(next) },
      state: (d) => ({ roles_interested_in: words(strings(d.profile.roles)) }),
    });
  },
});

const locationChoices = Object.entries(LOCATIONS).map(([id, name]) => ({ id, name }));
const industryChoices = Object.entries(INDUSTRIES).map(([id, name]) => ({ id, name }));

const preferences = defineWrite(api, {
  spec: {
    path: "careers profile-preferences",
    summary: "Edit the profile's Company Preferences (its dialog): company sizes, locations, industries, roles, and whether only matching companies may contact the account",
    flags: [
      flag("size", `Company sizes, comma separated, or any: ${SIZE_RANGES.map((one) => one.id).join(", ")}`, "<sizes|any>"),
      flag("location", "Locations, comma separated, or any: sf, ny, boston, west, europe, ... (a wrong one lists them all)", "<places|any>"),
      flag("industry", `Industries, comma separated, or any: ${Object.keys(INDUSTRIES).join(", ")}`, "<industries|any>"),
      flag("roles", "Roles, comma separated, or any", "<roles|any>"),
      { name: "only-match", type: "string", value: "<yes|no>", choices: ["yes", "no"], desc: "The dialog's checkbox: only companies that match the preferences" },
    ],
    examples: [`${BIN} careers profile-preferences --size 1_100,100_500 --location sf,europe --dry-run`, `${BIN} careers profile-preferences --industry any`],
    notes: [
      "Two requests: the network's page, then user_profile.update_profile with the preferences whole, the visa choice and the roles, as the dialog saves them; then the page again for the result",
      "The dialog sends `opted_in: true` with every save. What the site does with it for an account outside the network is not known",
      "A place typed into the dialog's search box comes from Google's place search and cannot be added here; the ones the profile has are kept (--location any removes them too)",
    ],
  },
  plan: async (parsed) => {
    const [size, location, industry, wantedRoles, only] = ["size", "location", "industry", "roles", "only-match"].map((name) => flagString(parsed, name));
    if ([size, location, industry, wantedRoles, only].every((one) => one === undefined)) usage("nothing to change: give --size, --location, --industry, --roles or --only-match");
    const dashboard = await readDashboard();
    const now = dict(dict(dashboard.profile.preference).company);
    const isAny = (text: string): boolean => text.trim().toLowerCase() === "any";
    const pick = <T extends { id: string; name: string }>(text: string, choices: T[], what: string, value: (one: T) => unknown): Dict =>
      isAny(text) ? {} : Object.fromEntries(split(text).map((one) => choice(choices, one, what)).map((one) => [one.id, value(one)]));
    const chosen = wantedRoles === undefined ? ownRoles(dashboard) : rolesAsked(dashboard, wantedRoles);
    const next: Dict = {
      location: location === undefined ? dict(now.location) : pick(location, locationChoices, "location", (one) => PLACES[one.id] ?? []),
      locations_custom: location !== undefined && isAny(location) ? [] : dicts(now.locations_custom),
      industry: industry === undefined ? dict(now.industry) : pick(industry, industryChoices, "industry", () => true),
      roles: Object.fromEntries(chosen.map((role) => [role, true])),
      size: size === undefined ? dict(now.size) : pick(size, SIZE_RANGES, "company size", (one) => ({ from: one.from, to: one.to })),
      settings: only === undefined ? dict(now.settings) : { ...dict(now.settings), only_match_prefs: only === "yes" },
      last_pref_update: Date.now(),
    };
    const saved = withSections(dashboard, chosen);
    const state = (d: Dashboard): State => {
      const shown = dict(profileView(d, new Date()).company_preferences);
      const settings = dict(dict(dict(d.profile.preference).company).settings);
      return { size: str(shown.size), locations: str(shown.locations), industries: str(shown.industries), roles_interested_in: words(strings(d.profile.roles)), only_matching_companies: settings.only_match_prefs === true ? "yes" : "no" };
    };
    const wanted = state({ ...dashboard, profile: { ...dashboard.profile, preference: { ...dict(dashboard.profile.preference), company: next }, roles: saved } });
    return savePlan(dashboard, {
      effect: `set the company preferences to: size ${wanted.size}; locations ${wanted.locations}; industries ${wanted.industries}; roles ${wanted.roles_interested_in}; only matching companies: ${wanted.only_matching_companies} (the dialog also sends opted_in: true)`,
      done: "saved the company preferences",
      body: { set: { "preference.company": next, visa: str(dashboard.profile.visa), roles: saved }, opted_in: true },
      wanted,
      state,
    });
  },
});

// ---------------------------------------------------------------------------------------------
// Badges and Additional Profile Attributes: tags of the profile

const FUNDING: Record<string, string> = { none: "started_company_0", "10k": "started_company_10k", "100k": "started_company_100k", "1m": "started_company_1m" };
const FUNDING_TAGS = Object.values(FUNDING);
/** Set by the site itself; the dialog shows them greyed out. */
const BY_THE_SITE = ["i_have_a_personal_project", "coding_since_hs", "i_have_resume"];
const COMMUNITY = "citizen_of_community";
const pickable = Object.entries(INDICATORS).filter(([tag]) => !FUNDING_TAGS.includes(tag) && !BY_THE_SITE.includes(tag)).map(([tag, [name]]) => ({ id: tag, name: name.trim() }));

const badgeState = (d: Dashboard): State => {
  const shown = profileView(d, new Date());
  return { badges: listed(shown.badges), additional_profile_attributes: listed(shown.additional_profile_attributes) };
};

const badges = defineWrite(api, {
  spec: {
    path: "careers profile-badges",
    summary: "Add or remove the profile's Badges and Additional Profile Attributes (their dialog's checkboxes)",
    flags: [
      many("add", "A badge or attribute to add, by its name or tag; repeat for more", "<badge>"),
      many("remove", "A badge or attribute to remove; repeat for more", "<badge>"),
      { name: "raised", type: "string", value: "<none|10k|100k|1m>", choices: Object.keys(FUNDING), desc: "With the badge Started a Company: the financing raised (none, up to 100K, 100K-1MM, above 1MM)" },
    ],
    examples: [`${BIN} careers profile-badges --add "Student Club Member" --dry-run`, `${BIN} careers profile-badges --add started_company --raised 10k`, `${BIN} careers profile-badges --remove competition`],
    notes: [
      "Three requests: the network's page, student_careers.update_profile_settings {resume_visible_to_students}, user_profile.update_profile_tags {add, pull} with every tag, as the dialog's Save sends both; then the page again for the result",
      "The badge Citizen of the Community is the same switch as \"Students on Piazza can view my resume\"",
      "Never guess an attribute (gender, ethnicity, disability, ...): set only what the user named",
    ],
  },
  plan: async (parsed) => {
    const add = flagList(parsed, "add").map((one) => choice(pickable, one, "badge or attribute").id);
    const remove = flagList(parsed, "remove").map((one) => choice(pickable, one, "badge or attribute").id);
    const raised = flagString(parsed, "raised");
    if (!add.length && !remove.length && raised === undefined) usage("nothing to change: give --add, --remove or --raised");
    const twice = add.find((tag) => remove.includes(tag));
    if (twice) usage(`"${twice}" is both added and removed`);
    const dashboard = await readDashboard();
    const now = strings(dashboard.profile.tags);
    const known = now.filter((tag) => INDICATORS[tag]);
    const chosen = new Set([...known.filter((tag) => !remove.includes(tag) && !FUNDING_TAGS.includes(tag)), ...add]);
    if (raised !== undefined && !chosen.has("started_company")) usage("--raised goes with the badge Started a Company", ["Add it with --add started_company"]);
    if (chosen.has("started_company")) {
      const funding = raised === undefined ? known.find((tag) => FUNDING_TAGS.includes(tag)) : FUNDING[raised];
      if (funding) chosen.add(funding);
    }
    const all = [...chosen];
    const pull = Object.keys(INDICATORS).filter((tag) => !chosen.has(tag));
    const visible = chosen.has(COMMUNITY);
    // The site keeps the tags in its own order: what was there stays in its place, what is new comes last.
    const after = [...now.filter((tag) => !INDICATORS[tag] || chosen.has(tag)), ...all.filter((tag) => !now.includes(tag))];
    const section: Section = {
      effect: `set the badges and attributes to: ${words(all)}; students can view the resume: ${visible ? "yes" : "no"} (sent first: student_careers.update_profile_settings {resume_visible_to_students: ${visible}})`,
      done: "saved the badges and attributes",
      operation: "careers-update-tags",
      body: { add: all, pull },
      wanted: badgeState({ ...dashboard, profile: { ...dashboard.profile, tags: after } }),
      state: badgeState,
    };
    if (!dryRun(parsed) && !isNow(section, dashboard)) await api.call("careers-update-settings", { body: { resume_visible_to_students: visible } });
    return savePlan(dashboard, section);
  },
});

// ---------------------------------------------------------------------------------------------
// Headed to and Worked At: one list, work_experience, whose first entry is "Headed to" when it lies ahead

const TYPES = ["intern", "part", "full"];
const QUARTERS = ["Winter", "Spring", "Summer", "Fall"];
const WORK_FLAGS: FlagSpec[] = [
  flag("company", "The company", "<name>"),
  flag("role", "The role", "<role>"),
  flag("city", "The city (optional; an empty text removes it)", "<city>"),
  { name: "type", type: "string", value: "<intern|part|full>", choices: TYPES, desc: "Internship (its time is a quarter), Part Time or Full Time (their time is a month); a new entry is an internship unless told" },
  { name: "quarter", type: "string", value: "<quarter>", choices: QUARTERS, desc: "Internship: Winter, Spring, Summer or Fall" },
  flag("year", "Internship: the year", "<YYYY>"),
  flag("start", "Part or full time: the first month", "<YYYY-MM>"),
];
const END_FLAG = flag("end", "Part or full time: the last month, or present", "<YYYY-MM|present>");

const parts = (dashboard: Dashboard): { headed?: Dict; past: Dict[] } => {
  const work = dicts(dashboard.profile.work_experience);
  return work[0] && workIsFuture(work[0], new Date()) ? { headed: work[0], past: work.slice(1) } : { past: work };
};
const workState = (d: Dashboard): State => {
  const { headed, past } = parts(d);
  return { headed_to: headed ? workLine(headed) : "Not set", worked_at: past.length ? past.map(workLine).join("; ") : "Not set" };
};

function month(text: string, name: string): { month: number; year: number } {
  const m = /^(\d{4})-(\d{1,2})$/.exec(text.trim());
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) usage(`--${name} is a month like 2027-06, not "${text}"`);
  return { year: Number(m[1]), month: Number(m[2]) };
}

/** The entry the flags describe, from an earlier one (edit) or a new one; the fields of the other kind of time are dropped, as the form does. */
function entry(parsed: Parsed, from: Dict | undefined): Dict {
  const next: Dict = { type: "intern", company: "", role: "", city: "", ...from };
  for (const key of ["company", "role", "city", "type"]) {
    const value = flagString(parsed, key);
    if (value !== undefined) next[key] = value.trim();
  }
  if (!str(next.company).trim() || !str(next.role).trim()) usage("an entry needs a company and a role (the page marks them)", ["Give --company <name> --role <role>"]);
  const [quarter, year, start, end] = ["quarter", "year", "start", "end"].map((name) => flagString(parsed, name));
  if (next.type === "intern") {
    if (start !== undefined || end !== undefined) usage("an internship's time is --quarter and --year, not --start and --end");
    for (const key of ["start_month", "start_year", "end_month", "end_year"]) delete next[key];
    if (quarter !== undefined) next.quarter = quarter;
    if (year !== undefined) next.year = /^\d{4}$/.test(year) ? Number(year) : usage(`--year is a year like 2027, not "${year}"`);
    if (!next.quarter || !next.year) usage("an internship needs its time: --quarter and --year");
    return next;
  }
  if (quarter !== undefined || year !== undefined) usage("a part or full time job's time is --start (and --end), not --quarter and --year");
  for (const key of ["quarter", "year"]) delete next[key];
  if (start !== undefined) {
    const at = month(start, "start");
    Object.assign(next, { start_month: at.month, start_year: at.year });
  }
  if (!next.start_month || !next.start_year) usage("a part or full time job needs --start <YYYY-MM>");
  if (end !== undefined) {
    const present = end.trim().toLowerCase() === "present";
    const at = present ? undefined : month(end, "end");
    Object.assign(next, { end_month: at?.month ?? null, end_year: at?.year ?? null });
    if (at && at.year * 12 + at.month < num(next.start_year) * 12 + num(next.start_month)) usage("--end is before --start");
  }
  return next;
}

function workPlan(dashboard: Dashboard, next: Dict[], effect: string, done: string): WritePlan {
  return savePlan(dashboard, {
    effect,
    done,
    body: { set: { work_experience: next } },
    wanted: workState({ ...dashboard, profile: { ...dashboard.profile, work_experience: next } }),
    state: workState,
  });
}

const WORK_NOTE = "Two requests: the network's page, then user_profile.update_profile {set: {work_experience}} with the whole list (Headed to first, then Worked At), as the page saves both sections; then the page again for the result";

const headedTo = defineWrite(api, {
  spec: {
    path: "careers profile-headed-to",
    summary: "Set or delete the profile's Headed to: the company, role and time of the next internship or job",
    flags: [...WORK_FLAGS, { name: "clear", type: "boolean", desc: "Delete it (the form's \"delete company\")" }],
    examples: [`${BIN} careers profile-headed-to --company "Example Co" --role "Software Engineer" --quarter Summer --year 2027 --dry-run`, `${BIN} careers profile-headed-to --clear`],
    notes: [WORK_NOTE, "Its time must lie ahead: the page shows an entry that has begun under Worked At"],
  },
  plan: async (parsed) => {
    const clear = flagBool(parsed, "clear");
    if (clear && WORK_FLAGS.some((one) => flagString(parsed, one.name) !== undefined)) usage("--clear goes alone");
    const dashboard = await readDashboard();
    const { headed, past } = parts(dashboard);
    if (clear) return workPlan(dashboard, past, `delete Headed to${headed ? `: ${workLine(headed)}` : ""}`, "deleted Headed to");
    const next = entry(parsed, headed);
    if (!workIsFuture(next, new Date())) usage(`${workLine(next)} does not lie ahead: the page takes only a coming job as Headed to`, [`Run \`${BIN} careers profile-worked-at add ...\` for a past or present one`]);
    return workPlan(dashboard, [next, ...past], `set Headed to: ${workLine(next)}`, "saved Headed to");
  },
});

const workedAt = defineWrite(api, {
  spec: {
    path: "careers profile-worked-at",
    summary: "Add, edit or delete an entry of the profile's Worked At",
    positionals: [
      { name: "action", desc: "add, edit or delete", required: true },
      { name: "entry", desc: "edit, delete: its place in the list (1 is the first), or its company when only one has it", required: false },
    ],
    flags: [...WORK_FLAGS, END_FLAG],
    examples: [`${BIN} careers profile-worked-at add --company "Example Co" --role Intern --quarter Summer --year 2025 --dry-run`, `${BIN} careers profile-worked-at edit 1 --role "Data Analyst"`, `${BIN} careers profile-worked-at delete "Example Co"`],
    notes: [WORK_NOTE],
  },
  plan: async (parsed) => {
    const [action, wanted] = parsed.positionals.map((one) => String(one).trim());
    if (!["add", "edit", "delete"].includes(action ?? "")) usage(`the action is add, edit or delete, not "${action ?? ""}"`);
    if (action !== "add" && !wanted) usage(`${action} needs the entry: its place in the list or its company`);
    if (action === "add" && wanted) usage("add takes the entry's fields as flags (--company, --role, ...)");
    const dashboard = await readDashboard();
    const { headed, past } = parts(dashboard);
    const all = (list: Dict[]): Dict[] => [...(headed ? [headed] : []), ...list];
    const past_ = (one: Dict): Dict => (!headed && workIsFuture(one, new Date()) ? usage(`${workLine(one)} lies ahead: that is Headed to`, [`Run \`${BIN} careers profile-headed-to ...\``]) : one);
    if (action === "add") {
      const next = past_(entry(parsed, undefined));
      return workPlan(dashboard, all([...past, next]), `add to Worked At: ${workLine(next)}`, "added the entry to Worked At");
    }
    const listing = past.map((one, i) => `${i + 1}: ${workLine(one)}`);
    const hits = /^\d+$/.test(wanted as string) ? [Number(wanted) - 1].filter((i) => past[i]) : past.flatMap((one, i) => (str(one.company).toLowerCase() === (wanted as string).toLowerCase() ? [i] : []));
    if (!hits.length) fail("NOT_FOUND", `Worked At has no entry "${wanted}"`, [listing.length ? `Its entries: ${listing.join("; ")}` : "It is empty"]);
    if (hits.length > 1) usage(`${hits.length} entries of Worked At are at "${wanted}": give the place in the list`, [`Its entries: ${listing.join("; ")}`]);
    const at = hits[0] as number;
    const old = past[at] as Dict;
    if (action === "delete") return workPlan(dashboard, all(past.filter((_, i) => i !== at)), `delete from Worked At: ${workLine(old)}`, "deleted the entry from Worked At");
    const next = past_(entry(parsed, old));
    return workPlan(dashboard, all(past.map((one, i) => (i === at ? next : one))), `change in Worked At: ${workLine(old)} to ${workLine(next)}`, "saved the entry of Worked At");
  },
});

// ---------------------------------------------------------------------------------------------
// Skills and Job Status

const LEVELS = ["N/A", "Familiar", "Proficient", "Expert"];
const skillState = (d: Dashboard): State => ({ skills: listed(profileView(d, new Date()).skills) });

const skills = defineWrite(api, {
  spec: {
    path: "careers profile-skills",
    summary: "Add, change or remove the profile's Skills (the sliders: familiar, proficient, expert)",
    flags: [many("set", "A skill and its level; repeat for more", "<skill>=<familiar|proficient|expert>"), many("remove", "A skill to remove; repeat for more", "<skill>")],
    examples: [`${BIN} careers profile-skills --set Python=expert --set "C++=familiar" --dry-run`, `${BIN} careers profile-skills --remove Python`],
    notes: ["Two requests: the network's page, then user_profile.update_profile {set: {skills}} with the whole list (the page drops a skill at N/A); then the page again for the result"],
  },
  plan: async (parsed) => {
    const [set, remove] = [flagList(parsed, "set"), flagList(parsed, "remove")];
    if (!set.length && !remove.length) usage("nothing to change: give --set <skill>=<level> or --remove <skill>");
    const asked = set.map((text) => {
      const at = text.lastIndexOf("=");
      const level = LEVELS.findIndex((name) => name.toLowerCase() === text.slice(at + 1).trim().toLowerCase());
      if (at < 1 || !text.slice(0, at).trim() || level < 1) usage(`--set takes <skill>=<familiar|proficient|expert>, not "${text}"`);
      return { name: text.slice(0, at).trim(), level };
    });
    const dashboard = await readDashboard();
    const next = dicts(dashboard.profile.skills).filter((one) => num(one.level) > 0).map((one) => ({ name: str(one.name), level: num(one.level) }));
    const at = (name: string): number => next.findIndex((one) => one.name.toLowerCase() === name.trim().toLowerCase());
    for (const name of remove) {
      if (at(name) < 0) fail("NOT_FOUND", `the profile has no skill "${name}"`, [`Its skills: ${words(next.map((one) => one.name))}`]);
      next.splice(at(name), 1);
    }
    for (const one of asked) {
      const old = next[at(one.name)];
      if (old) old.level = one.level;
      else next.push(one);
    }
    const shown = words(next.map((one) => `${one.name} (${LEVELS[one.level]})`));
    return savePlan(dashboard, { effect: `set the skills to: ${shown}`, done: "saved the skills", body: { set: { skills: next } }, wanted: skillState({ ...dashboard, profile: { ...dashboard.profile, skills: next } }), state: skillState });
  },
});

const JOB_TYPES = [
  { id: "fulltime", name: "Seeking Full Time" },
  { id: "internship", name: "Seeking Internship" },
  { id: "term_internship", name: "Seeking Co-Op/Term Internship" },
  { id: "accepted_position", name: "Accepted Position" },
  { id: "na", name: "Not Applicable" },
];
const statusState = (d: Dashboard): State => ({ job_status: str(profileView(d, new Date()).job_status) });

const status = defineWrite(api, {
  spec: {
    path: "careers profile-status",
    summary: "Set the profile's Job Status: what is sought and for which year",
    positionals: [{ name: "type", desc: `${JOB_TYPES.map((one) => one.id).join(", ")}, or none`, required: true }],
    flags: [flag("year", "For which year: this one, and from August on the next one too", "<YYYY>")],
    examples: [`${BIN} careers profile-status internship --year 2027 --dry-run`, `${BIN} careers profile-status none`],
    notes: ["Two requests: the network's page, then user_profile.update_profile {set: {status, status_what, status_when}}; then the page again for the result"],
  },
  plan: async (parsed) => {
    const asked = String(parsed.positionals[0]);
    const type = asked.trim().toLowerCase() === "none" ? undefined : choice([...JOB_TYPES], asked, "job status");
    const year = flagString(parsed, "year");
    const today = new Date();
    const years = [today.getFullYear(), ...(today.getMonth() >= 7 ? [today.getFullYear() + 1] : [])].map(String);
    if (year !== undefined && !type) usage("--year goes with a job status");
    if (year !== undefined && !years.includes(year)) usage(`the page offers ${years.join(" and ")} as the year, not "${year}"`);
    const dashboard = await readDashboard();
    const text = type ? `${type.name}${year ? ` for ${year}` : ""}` : "";
    const next = { status: text, status_what: type?.id ?? null, status_when: year ? Number(year) : null };
    return savePlan(dashboard, { effect: `set the job status to: ${text || "Not set"}`, done: "saved the job status", body: { set: next }, wanted: statusState({ ...dashboard, profile: { ...dashboard.profile, ...next } }), state: statusState });
  },
});

// ---------------------------------------------------------------------------------------------
// Resume and picture

const resumeState = (d: Dashboard): State => ({ resume: d.profile.resume || d.profile.resume_internal ? "uploaded" : "not uploaded", students_can_view_it: dict(d.profile.profile_settings).resume_visible_to_students === true ? "yes" : "no" });
const NO_RESUME = { resume: "", resume_internal: "", resume_original: "", resume_text: [], resume_text_string: "" };

const resume = defineWrite(api, {
  spec: {
    path: "careers resume",
    summary: "The profile's resume: upload or update it, delete it, or let students on Piazza view it or not",
    positionals: [
      { name: "action", desc: "upload, delete, show (students on Piazza can view it) or hide", required: true },
      { name: "file", desc: "upload: the file (the page prefers PDF)", required: false },
    ],
    examples: [`${BIN} careers resume upload ./resume.pdf --dry-run`, `${BIN} careers resume hide`, `${BIN} careers resume delete --dry-run`],
    notes: [
      "Three requests each, as the page sends them: the network's page; user_profile.update_profile_tags (Has Resume, Citizen of the Community); and the upload (POST /careers/upload_resume), user_profile.update_profile with the resume's fields emptied, or student_careers.update_profile_settings {resume_visible_to_students}; then the page again for the result",
      "Every company that can view the profile sees the resume. A deleted one cannot be brought back, only uploaded again",
    ],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const [action, path] = parsed.positionals.map(String);
    if (!["upload", "delete", "show", "hide"].includes(action ?? "")) usage(`the action is upload, delete, show or hide, not "${action ?? ""}"`);
    if ((action === "upload") !== (path !== undefined)) usage(action === "upload" ? "upload needs the file" : `${action} takes no file`);
    const file = action === "upload" ? localFile(path as string, "the resume") : undefined;
    const dashboard = await readDashboard();
    const now = resumeState(dashboard);
    const read = async (): Promise<State> => resumeState(await readDashboard());
    // The page sends the tags apart from the change itself, and before it.
    const tags = async (add: string[], pull: string[]): Promise<void> => {
      if (!dryRun(parsed)) await api.call("careers-update-tags", { body: { add, pull } });
    };
    const common = { target: `the resume of ${TARGET}`, first: now, read, check: PROFILE_CMD };
    if (file) {
      const add = ["i_have_resume", ...(now.students_can_view_it === "yes" ? [COMMUNITY] : [])];
      await tags(add, []);
      return {
        ...common,
        effect: `upload ${file.name} (${formatBytes(file.bytes.length)}) as the resume every company that can view the profile sees (sent first: user_profile.update_profile_tags {add: [${add.join(", ")}]})`,
        operation: "careers-upload-resume",
        input: { files: { file: { name: file.name, data: file.bytes, type: file.type } } },
        done: `uploaded ${file.name} as the resume`,
        // The address of the file, or {error, message}: the page says the message.
        after: (answer) => {
          const text = String(answer).trim();
          const refused = text.startsWith("{") ? dict(JSON.parse(text)) : {};
          if (refused.error) fail("VALIDATION_ERROR", `the site refused the resume: ${str(refused.message) || str(refused.error)}`);
          return undefined;
        },
        sets: { resume: "uploaded" },
      };
    }
    if (action === "delete") {
      if (now.resume === "uploaded") await tags([], ["i_have_resume", COMMUNITY]);
      return {
        ...common,
        effect: `delete the resume for good (sent first: user_profile.update_profile_tags {pull: [i_have_resume, ${COMMUNITY}]})`,
        operation: "careers-update-profile",
        input: { body: { set: NO_RESUME } },
        done: "deleted the resume",
        sets: { resume: "not uploaded" },
        noop: (before) => (before.resume === "not uploaded" ? "the profile has no resume" : undefined),
      };
    }
    const visible = action === "show";
    const wanted = visible ? "yes" : "no";
    if (now.resume !== "uploaded") fail("NOT_FOUND", "the profile has no resume: the page offers this switch only with one", [`Run \`${BIN} careers resume upload <file>\` first`]);
    if (now.students_can_view_it !== wanted) await tags(visible ? [COMMUNITY] : [], visible ? [] : [COMMUNITY]);
    return {
      ...common,
      effect: `${visible ? "let students on Piazza view the resume" : "hide the resume from students on Piazza"} (sent first: user_profile.update_profile_tags, ${visible ? "add" : "pull"} ${COMMUNITY})`,
      operation: "careers-update-settings",
      input: { body: { resume_visible_to_students: visible } },
      done: visible ? "students on Piazza can view the resume" : "hid the resume from students",
      sets: { students_can_view_it: wanted },
      noop: (before) => (before.students_can_view_it === wanted ? `students ${visible ? "can" : "cannot"} view it already` : undefined),
    };
  },
});

/** Width and height of a PNG, JPEG or GIF, from its header. */
export function imageSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length > 10 && bytes.toString("latin1", 0, 3) === "GIF") return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  if (bytes.length > 4 && bytes.readUInt16BE(0) === 0xffd8) {
    for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff; at += 2 + bytes.readUInt16BE(at + 2)) {
      const marker = bytes[at + 1] as number;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    }
  }
  return undefined;
}

const pictureState = (d: Dashboard): State => {
  const pic = d.profile.profile_pic;
  return { profile_picture: str(dict(pic).large) || (typeof pic === "string" ? pic : "") || "none" };
};

const picture = defineWrite(api, {
  spec: {
    path: "careers picture",
    summary: "Upload the profile's picture and crop it to a square, as the page's upload and its crop dialog do",
    positionals: [{ name: "file", desc: "The image (png, jpg or gif)", required: true }],
    flags: [flag("crop", "The square to keep, in pixels of the image: its left, its top and its side (the largest one in the middle unless told, as the dialog opens)", "<x,y,side>")],
    examples: [`${BIN} careers picture ./me.png --dry-run`, `${BIN} careers picture ./me.jpg --crop 40,0,300`],
    notes: ["Three requests: the network's page, the upload (POST /upload/upload_photo), then generic.crop_profile_image; then the page again for the result", `The picture is the account's own, the one \`${BIN} account photo\` uploads without cropping; \`${BIN} account remove-photo\` removes it`],
  },
  plan: async (parsed) => {
    const file = localFile(String(parsed.positionals[0]), "the picture");
    const size = imageSize(file.bytes) ?? usage(`${file.name} is not a png, jpg or gif image`);
    const side = Math.min(size.width, size.height);
    const asked = flagString(parsed, "crop");
    const m = asked === undefined ? undefined : (/^(\d+),(\d+),(\d+)$/.exec(asked.replace(/\s/g, "")) ?? usage(`--crop is <x,y,side> in pixels, not "${asked}"`));
    const [x, y, w] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [Math.floor((size.width - side) / 2), Math.floor((size.height - side) / 2), side];
    if (w < 1 || x + w > size.width || y + w > size.height) usage(`the square ${x},${y},${w} does not lie inside the image (${size.width}x${size.height})`);
    const dashboard = await readDashboard();
    const uid = str(dashboard.profile.user_id);
    if (!dryRun(parsed)) await api.call("careers-upload-picture", { query: { uid, ret_all: "true" }, files: { "user[photo]": { name: file.name, data: file.bytes, type: file.type } } });
    return {
      target: "the profile picture of the signed-in account",
      effect: `upload ${file.name} (${size.width}x${size.height}, ${formatBytes(file.bytes.length)}) as the profile picture and crop it to the square of ${w} pixels at ${x},${y} (sent first: the upload)`,
      operation: "careers-crop-picture",
      input: { body: { uid, cropArea: { x, y, x2: x + w, y2: y + w, w, h: w }, size: 375, visibleDimensions: size, naturalDimensions: size, ret_all: true } },
      done: `uploaded ${file.name} as the profile picture`,
      read: async () => pictureState(await readDashboard()),
      check: PROFILE_CMD,
    };
  },
});

export const sectionCommands: Record<string, Command> = {
  "profile-preferences": preferences,
  "profile-badges": badges,
  "profile-headed-to": headedTo,
  "profile-worked-at": workedAt,
  "profile-skills": skills,
  "profile-status": status,
  "profile-roles": roles,
  resume,
  picture,
};
