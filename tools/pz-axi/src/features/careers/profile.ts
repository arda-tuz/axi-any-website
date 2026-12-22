import { defineWrite, dict, dicts, fail, flagString, head, moves, num, str, strings, usage, view, type Action, type Command, type Dict, type Output, type Parsed, type State, type WritePlan } from "axi-site-kit";
import { BIN } from "../../piazza.ts";
import { careersTabs, DASHBOARD, INDUSTRIES, JOIN_CMD, LOCATIONS, notPublished, PROFILE_CMD, published, readDashboard, SIZE_RANGES, visaText, type Dashboard } from "./network.ts";
import { api } from "./api.ts";

/**
 * careers-profile: Edit Employer Network Profile (/careers/dashboard#/my_profile, the student_profile_sv
 * screen of student_profile.js) and Settings' Blocked companies (students_settings.js). The page saves one
 * section at a time with `user_profile.update_profile {set: {<field>: <value>}}`, the academics and the
 * links as whole objects; the privacy box (shown only once the profile is published) with
 * `student_careers.update_profile_settings {students_view_settings, companies_view_settings}`; unblocking a
 * company with `user_profile.update_profile {unset: {"company.<id>.blocked": true}}`.
 *
 * Built here: visa, academics, coding since, personal projects, links, privacy, unblock. The sections with a dialog or
 * a form of their own (preferences, badges and attributes, headed to, worked at, skills, job status, roles, resume,
 * picture) are in sections.ts, the Network tab and the profile dialog in people.ts.
 */

export const GRAD_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PROGRAMS = ["Undergraduate", "Masters", "PhD"];
const NOT_OPTED_IN = "You are not opted in to Piazza Careers. To access privacy settings, opt in to Piazza Careers via your account settings page.";

/** The page's `indicators` service (tag: name, group): the profile's tags that are badges or attributes; any other tag is not shown. */
export const INDICATORS: Record<string, [string, string]> = {
  started_company_0: ["Did not raise Financing", "started_company"],
  started_company_10k: ["Raised Financing of 10K-100K", "started_company"],
  started_company_100k: ["Raised Financing of 100K-1MM", "started_company"],
  started_company_1m: ["Raised Financing of Above 1MM", "started_company"],
  i_am_smart: ["Part of Dean's List", "i_am_smart"],
  i_am_athlete: ["College Level Varsity Athlete", "i_am_athlete"],
  started_company: ["Started a Company", "started_company"],
  published_app: ["Published Mobile App", "published_app"],
  competition: ["Participated in Competition", "competition"],
  competition_won: ["Finalist in Competition", "competition_won"],
  scholarship: ["Received a Scholarship ", "scholarship"],
  i_have_leadership: ["Leadership Position", "i_have_leadership"],
  student_club_member: ["Student Club Member", "student_club_member"],
  i_have_exp: ["Full Time Work Exp", "i_have_exp"],
  i_have_parttime: ["Internship Work Exp", "i_have_parttime"],
  i_am_valedictorian: ["Valedictorian/Salutatorian", "i_am_valedictorian"],
  eagle_scout: ["Eagle Scout", "eagle_scout"],
  girl_scout_gold_award: ["Girl Scout Gold Award", "girl_scout_gold_award"],
  citizen_of_community: ["Citizen of the Community", "citizen_of_community"],
  olympiad_participant: ["National Olympiad Participant", "olympiad_participant"],
  olympiad_international: ["International Olympiad Participant", "olympiad_international"],
  diversity_women: ["Female", "diversity_women"],
  diversity_nonbinary: ["Non-binary", "diversity_lgbt"],
  diversity_lgbt: ["LGBTQ", "diversity_lgbt"],
  diversity_african_american: ["African American or Black", "diversity_lgbt"],
  diversity_hispanic: ["Hispanic or Latino", "diversity_lgbt"],
  diversity_pacific_islander: ["Pacific Islander", "diversity_lgbt"],
  diversity_native_american: ["Native American/Indigenous Peoples", "diversity_lgbt"],
  diversity_1g: ["1st Generation College", "diversity_lgbt"],
  diversity_military: ["Military/Armed Services", "diversity_lgbt"],
  diversity_disability: ["Student with a Disability", "diversity_lgbt"],
  i_have_a_personal_project: ["Has Side Projects", "i_have_a_personal_project"],
  coding_since_hs: ["Coding Since High School", "coding_since_hs"],
  i_have_resume: ["Has Resume", "has_resume"],
  diversity_nsbe: ["National Society of Black Engineers (NSBE)", "diversity_lgbt"],
  diversity_shpe: ["Society of Hispanic Professional Engineers (SHPE)", "diversity_lgbt"],
  diversity_swe: ["Society of Women Engineers (SWE)", "diversity_lgbt"],
  diversity_wics: ["Women in Computer Science (WiCS)", "diversity_lgbt"],
};

/** `badgeIndicators` and `isBadge`: the known tags by group (names of one group together), badges apart from the attributes (the diversity groups). */
function indicators(profile: Dict): { badges: string[]; attributes: string[] } {
  const groups = new Map<string, string[]>();
  for (const tag of strings(profile.tags)) {
    const known = INDICATORS[tag];
    if (!known) continue;
    const names = groups.get(known[1]) ?? [];
    names.push(known[0]);
    groups.set(known[1], names);
  }
  const badges: string[] = [];
  const attributes: string[] = [];
  for (const [group, names] of groups) (group.startsWith("diversity") ? attributes : badges).push(names.join(", "));
  return { badges, attributes };
}

/** The page's "starts later than today" test of a work entry (`workIsFuture`): the first entry is "Headed to" when it is. */
export function workIsFuture(work: Dict, date: Date): boolean {
  if (work.type === "intern") {
    const year = num(work.year);
    if (year > date.getFullYear()) return true;
    if (year < date.getFullYear()) return false;
    const quarter = str(work.quarter);
    if (quarter === "Winter") return false;
    if (quarter === "Spring" && date.getMonth() >= 3) return false;
    if (quarter === "Summer" && date.getMonth() >= 6) return false;
    if (quarter === "Fall" && date.getMonth() >= 9) return false;
    return true;
  }
  const year = num(work.start_year);
  if (year > date.getFullYear()) return true;
  if (year < date.getFullYear()) return false;
  return num(work.start_month) > date.getMonth();
}

/** A work entry as the page writes it: "Company - Role", "Summer 2027" or "June 2025 to Present". */
export function workLine(exp: Dict): string {
  const head = `${str(exp.company)}${exp.role ? ` - ${str(exp.role)}` : ""}`;
  const month = (m: unknown): string => GRAD_MONTHS[num(m) - 1] ?? "";
  const when = exp.quarter ? `${str(exp.quarter)} ${str(exp.year)}` : exp.start_year ? `${month(exp.start_month)} ${str(exp.start_year)}${exp.end_year ? ` to ${month(exp.end_month)} ${str(exp.end_year)}` : " to Present"}` : "";
  return when ? `${head}, ${when}` : head;
}

/** The profile's Company Preferences line (`getCompPreSize`, `getCompPrefLocations`, `getCompPreIndustries`: `preference.company`). */
function companyPreferences(profile: Dict): Output {
  const prefs = dict(dict(profile.preference).company);
  const sizes = SIZE_RANGES.filter((range) => dict(prefs.size)[range.id] !== undefined).map((range) => range.name);
  const locations = [
    ...Object.keys(dict(prefs.location)).map((id) => LOCATIONS[id]).filter(Boolean),
    ...dicts(prefs.locations_custom).map((one) => {
      const c = dict(one.address_components);
      return str(c.locality) || str(c.colloquial_area) || str(c.area_level_1) || str(c.country) || str(c.continent);
    }).filter(Boolean),
  ].sort();
  const industries = Object.keys(dict(prefs.industry)).map((id) => INDUSTRIES[id]).filter(Boolean).sort();
  return { size: sizes.length ? sizes.join(", ") : "Any size", locations: locations.length ? locations.join(", ") : "Any location", industries: industries.length ? industries.join(", ") : "Any industry" };
}

/** The classes of "Classes taken on Piazza", in the page's order: TA classes, graduate, upper level, then the newest term. */
function classesTaken(profile: Dict): string[] {
  const classes = Object.values(dict(profile.all_classes)).map(dict);
  const rank = (c: Dict): number[] => [c.is_ta ? 0 : 1, c.difficulty === "grad" ? 0 : 1, c.difficulty === "upper_level" ? 0 : 1];
  classes.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return (ra[i] ?? 0) - (rb[i] ?? 0);
    const ta = str(a.term);
    const tb = str(b.term);
    return ta < tb ? 1 : ta > tb ? -1 : 0;
  });
  return classes.map((c) => `${c.is_ta ? "TA " : ""}${c.is_top ? "TS " : ""}${str(c.num)}${c.name ? `: ${str(c.name)}` : ""}`);
}

/** Settings' Blocked companies: `profile.company[<id>].blocked`, named from the network's companies. */
function blocked(dashboard: Dashboard): Array<{ id: string; name: string }> {
  return Object.entries(dict(dashboard.profile.company))
    .filter(([, value]) => dict(value).blocked)
    .map(([id]) => ({ id, name: str(dashboard.byId.get(id)?.name) || id }));
}

const MODES_STUDENTS: Record<string, string> = { "1": "All students in the Piazza Network can view my profile", "2": "Only students in my network can view my profile", "3": "No students can view my profile" };
const MODES_COMPANIES: Record<string, string> = { "1": "All companies in the Piazza Network can view my profile", "2": "No companies can view my profile" };
const viewMode = (settings: unknown): string => str(dict(settings).view_mode) || "1";

/** The privacy box; the page draws it only once the profile is published. */
function privacy(profile: Dict): Output | string {
  if (!published(profile)) return NOT_OPTED_IN;
  const settings = dict(profile.profile_settings);
  return {
    students: MODES_STUDENTS[viewMode(settings.students_view_settings)] ?? viewMode(settings.students_view_settings),
    companies: MODES_COMPANIES[viewMode(settings.companies_view_settings)] ?? viewMode(settings.companies_view_settings),
  };
}

/** The sections of the profile screen, in its order, with its words for what is not set. */
export function profileView(dashboard: Dashboard, now: Date): Output {
  const profile = dashboard.profile;
  const academics = dict(profile.academics);
  const work = dicts(profile.work_experience);
  const firstWork = work[0];
  const headed = firstWork && workIsFuture(firstWork, now) ? firstWork : undefined;
  const pastWork = headed ? work.slice(1) : work;
  const links = dict(profile.links);
  const linkRows = [
    ["Github", links.github],
    ["Stack Overflow", links.stackoverflow],
    ["Personal Website", links.website],
    ["LinkedIn", links.linkedin],
  ].filter(([, url]) => Boolean(url)).map(([label, url]) => `${String(label)}: ${String(url)}`);
  const skills = dicts(profile.skills).map((skill) => `${str(skill.name)}${skill.level !== undefined ? ` (${["N/A", "Familiar", "Proficient", "Expert"][num(skill.level)] ?? str(skill.level)})` : ""}`);
  const classes = classesTaken(profile);
  const badgeList = indicators(profile);
  const out: Output = {
    name: str(profile.name),
    school: str(profile.school),
    privacy_settings: privacy(profile),
    academic_information: academics.program
      ? { program: `${str(academics.program)}${academics.grad_year ? ` ${str(academics.grad_year)}` : ""}`, graduation: academics.grad_month ? `${GRAD_MONTHS[num(academics.grad_month) - 1] ?? str(academics.grad_month)} ${str(academics.grad_year)}` : str(academics.grad_year), major: str(academics.major), minor: str(academics.minor) }
      : "Academic information: None",
    company_preferences: companyPreferences(profile),
    classes_taken_on_piazza: classes.length ? classes : "none",
    badges: badgeList.badges.length ? badgeList.badges : "Not set",
    additional_profile_attributes: badgeList.attributes.length ? badgeList.attributes : "Not set",
    headed_to: headed ? workLine(headed) : "Not set",
    worked_at: pastWork.length ? pastWork.map(workLine) : "Not set",
    personal_projects: str(profile.projects) || "Not set",
    coding_since_the_age_of: profile.coding_since !== undefined && profile.coding_since !== null && profile.coding_since !== "" ? str(profile.coding_since) : "Not set",
    skills: skills.length ? skills : "Not set",
    links: linkRows.length ? linkRows : "none (Click to add personal links)",
    job_status: profile.status_what ? str(profile.status) : "Not set",
    visa_requirement_to_work: visaText(profile.visa, dashboard.visas),
    roles_interested_in: strings(profile.roles).length ? strings(profile.roles).join(", ") : "Not set",
    resume: profile.resume ? "uploaded (Students on Piazza can view my resume: " + (dict(profile.profile_settings).resume_visible_to_students ? "yes" : "no") + ")" : "not uploaded (Upload Resume, PDF format preferred)",
  };
  const blocks = blocked(dashboard);
  out.blocked_companies = blocks.length ? blocks.map((b) => b.name) : "none";
  return out;
}

export const profileRead: Command = {
  spec: {
    path: "careers profile",
    screen: "item",
    summary: "The account's Piazza Employer Network profile as Edit Employer Network Profile shows it: privacy, academics, company preferences, classes, badges and attributes, work, projects, coding since, skills, links, job status, visa, roles, resume, and Settings' blocked companies",
    examples: [`${BIN} careers profile`],
    notes: [
      "One request: the network's page, whose scripts carry the profile",
      "Edit it with `careers profile-set` (visa, academics, coding since, projects, links), `profile-preferences`, `profile-badges`, `profile-headed-to`, `profile-worked-at`, `profile-skills`, `profile-status`, `profile-roles`, `resume`, `picture`, `profile-privacy` and `profile-unblock`",
    ],
  },
  run: async () => {
    const dashboard = await readDashboard();
    const out: Output = { ...head(view("Edit Employer Network Profile", "the screen's sections in its order"), { page: `${DASHBOARD}#/my_profile`, tabs: careersTabs("My Profile") }) };
    const notice = notPublished(dashboard.profile, "profile");
    if (notice) out.notice = notice;
    Object.assign(out, profileView(dashboard, new Date()));
    const does = (action: string, command: string): Action => ({ action, command: `${BIN} careers ${command}` });
    return {
      ...out,
      ...moves([
        ...(notice ? [{ action: "Publish Profile (accepts the network's terms; employers can then find the account)", command: JOIN_CMD }] : [does("change who can view it", "profile-privacy --students <all|none> --companies <all|none>")]),
        does("edit a section: visa, academics, coding-since, projects or links (`--help` shows what each takes)", "profile-set <section> <value>"),
        does("Company Preferences", "profile-preferences --size <sizes> --location <places> --industry <industries> --roles <roles>"),
        does("Badges", 'profile-badges --add "<badge>"'),
        does("Headed to", 'profile-headed-to --company "<company>" --role "<role>"'),
        does("Worked At", "profile-worked-at <add|edit|delete> <entry>"),
        does("Skills", "profile-skills --set <skill>=<level>"),
        does("Job Status", "profile-status <type>"),
        does("Roles Interested In", 'profile-roles "<roles>"'),
        does("Resume", "resume <upload|delete|show|hide> <file>"),
        does("the picture", "picture <file>"),
        ...(blocked(dashboard).length ? [does("Settings, unblock a company", 'profile-unblock "<company>"')] : []),
        does("View Profile As: as a student sees it (--as-company: as a company does)", "student"),
      ]),
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Writes

const SECTIONS = ["visa", "academics", "coding-since", "projects", "links"] as const;
type Section = (typeof SECTIONS)[number];
/** Each section's heading on the screen (the academic one has none: its line reads "Academic information"). */
const HEADINGS: Record<Section, string> = { visa: "Visa Requirement to Work", academics: "Academic information", "coding-since": "Coding since the age of", projects: "Personal Projects", links: "Links" };

/** What the screen shows of one section, for "before" and "after". */
function sectionState(section: Section, dashboard: Dashboard): State {
  const view = profileView(dashboard, new Date());
  if (section === "visa") return { visa_requirement_to_work: String(view.visa_requirement_to_work) };
  if (section === "academics") {
    const a = dict(dashboard.profile.academics);
    return { program: str(a.program), major: str(a.major), minor: str(a.minor), grad_year: str(a.grad_year), grad_month: str(a.grad_month) };
  }
  if (section === "coding-since") return { coding_since_the_age_of: String(view.coding_since_the_age_of) };
  if (section === "projects") return { personal_projects: String(view.personal_projects) };
  const l = dict(dashboard.profile.links);
  return { github: str(l.github), linkedin: str(l.linkedin), stackoverflow: str(l.stackoverflow), website: str(l.website) };
}

/** A link as the dialog's Save completes it: `deneme` becomes `http://github.com/deneme`. */
function linkAddress(key: string, typed: string): string {
  const home: Record<string, [string, string]> = { github: ["github", "github.com/"], stackoverflow: ["stackoverflow", "stackoverflow.com/users/"], linkedin: ["linkedin", "linkedin.com/profile/view?id="] };
  const site = home[key];
  const url = site && !typed.toLowerCase().includes(site[0]) ? `${site[1]}${typed}` : typed;
  return url.toLowerCase().startsWith("http") ? url : `http://${url}`;
}

/** The `set` of one section, as the page sends it, from the current profile and what the command line asks. */
function sectionSet(section: Section, parsed: Parsed, dashboard: Dashboard): { set: Dict; shown: string } {
  const value = parsed.positionals.slice(1).join(" ").trim();
  const profile = dashboard.profile;
  if (section === "visa") {
    if (!value) usage(`visa takes one of: ${[...dashboard.visas.map((v) => `"${str(v.key)}"`), "none"].join(", ")}`);
    if (value === "none") return { set: { visa: null }, shown: "Not applicable / Prefer not to share" };
    const choice = dashboard.visas.find((v) => str(v.key) === value);
    if (!choice) usage(`the visa choice is one of ${dashboard.visas.map((v) => `"${str(v.key)}"`).join(", ")} or none, not "${value}"`);
    return { set: { visa: value }, shown: str(choice.val) };
  }
  if (section === "coding-since") {
    if (!value) usage("coding-since takes an age (7 to 30 on the page) or none");
    if (value === "none") return { set: { coding_since: null }, shown: "Not set" };
    const age = Number(value);
    // The page refuses what is not a number from -1 to 50 ("N/A" is -1, saved as null).
    if (!Number.isInteger(age) || age < -1 || age > 50) usage(`coding-since is an age from 0 to 50 (or none), not "${value}"`);
    return age === -1 ? { set: { coding_since: null }, shown: "Not set" } : { set: { coding_since: age }, shown: String(age) };
  }
  if (section === "projects") {
    if (!value) usage('projects takes the text of the section, e.g. "Founder - XYZ Startup"');
    return { set: { projects: value }, shown: value };
  }
  if (section === "academics") {
    const current = dict(profile.academics);
    const next: Dict = { ...current };
    const program = flagString(parsed, "program");
    if (program !== undefined) {
      if (!PROGRAMS.includes(program)) usage(`--program is one of ${PROGRAMS.join(", ")}, not "${program}"`);
      next.program = program;
    }
    const year = flagString(parsed, "grad-year");
    if (year !== undefined) {
      if (!/^\d{4}$/.test(year)) usage(`--grad-year is a year like 2027, not "${year}"`);
      next.grad_year = year;
    }
    const month = flagString(parsed, "grad-month");
    if (month !== undefined) {
      const n = Number(month);
      if (!Number.isInteger(n) || n < 1 || n > 12) usage(`--grad-month is a month number from 1 to 12, not "${month}"`);
      next.grad_month = String(n);
    }
    // The page keeps majors and minors as lists and saves them joined with ", ".
    for (const [flag, key] of [["major", "major"], ["minor", "minor"]] as const) {
      const text = flagString(parsed, flag);
      if (text !== undefined) next[key] = text.split(/\s*,\s*/).filter(Boolean).join(", ");
    }
    if (JSON.stringify(next) === JSON.stringify(current) && ![program, year, month, flagString(parsed, "major"), flagString(parsed, "minor")].some((v) => v !== undefined)) usage("academics takes --program, --major, --minor, --grad-year or --grad-month");
    return { set: { academics: next }, shown: `${str(next.program)} ${str(next.grad_year)}`.trim() };
  }
  const current = dict(profile.links);
  const next: Dict = { ...current };
  let any = false;
  for (const key of ["github", "linkedin", "stackoverflow", "website"]) {
    const url = flagString(parsed, key);
    if (url === undefined) continue;
    any = true;
    next[key] = url.trim() === "" || url === "none" ? null : linkAddress(key, url.trim());
  }
  if (!any) usage("links takes --github, --linkedin, --stackoverflow or --website (none to remove one)");
  return { set: { links: next }, shown: Object.entries(next).filter(([, v]) => v).map(([k]) => k).join(", ") || "none" };
}

const flag = (name: string, desc: string, value = "<text>") => ({ name, type: "string" as const, value, desc });

export const profileSet = defineWrite(api, {
  spec: {
    path: "careers profile-set",
    summary: "Save one section of the account's Piazza Employer Network profile, as its Save does: visa, academics, coding-since, projects or links",
    positionals: [
      { name: "section", desc: "visa, academics, coding-since, projects or links", required: true },
      { name: "value", desc: "visa: a choice key or none; coding-since: an age or none; projects: the text", required: false, variadic: true },
    ],
    flags: [
      flag("program", "academics: Undergraduate, Masters or PhD", "<program>"),
      flag("major", "academics: the majors, comma separated", "<majors>"),
      flag("minor", "academics: the minors, comma separated", "<minors>"),
      flag("grad-year", "academics: the graduation year", "<YYYY>"),
      flag("grad-month", "academics: the graduation month, 1 to 12", "<1-12>"),
      flag("github", "links: the address (none removes it)", "<url>"),
      flag("linkedin", "links: the address (none removes it)", "<url>"),
      flag("stackoverflow", "links: the address (none removes it)", "<url>"),
      flag("website", "links: the address (none removes it)", "<url>"),
    ],
    examples: [`${BIN} careers profile-set visa "not required" --dry-run`, `${BIN} careers profile-set academics --program Masters --grad-year 2027`, `${BIN} careers profile-set coding-since 12`, `${BIN} careers profile-set links --github https://github.com/<name>`],
    notes: [
      "Two requests: the network's page (the profile as it is: academics and links are sent whole, with the other fields kept), then user_profile.update_profile {set: {<field>: <value>}}; then the page again for the result",
      "Employers in the network see the profile once it is published: this changes what they see",
    ],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const section = String(parsed.positionals[0] ?? "").trim() as Section;
    if (!(SECTIONS as readonly string[]).includes(section)) usage(`the section is one of ${SECTIONS.join(", ")}, not "${section}"`);
    const dashboard = await readDashboard();
    const { set, shown } = sectionSet(section, parsed, dashboard);
    const wanted = sectionState(section, { ...dashboard, profile: { ...dashboard.profile, ...set } });
    let first: Dashboard | undefined = dashboard;
    const read = async (): Promise<State> => {
      const d = first ?? (await readDashboard());
      first = undefined;
      return sectionState(section, d);
    };
    return {
      target: "the Piazza Employer Network profile of the signed-in account",
      effect: `save its ${HEADINGS[section]} section: ${shown}`,
      operation: "careers-update-profile",
      input: { body: { set } },
      done: `saved the ${HEADINGS[section]} section of the network profile`,
      read,
      sets: wanted,
      noop: (before) => (JSON.stringify(wanted) === JSON.stringify(before) ? `the ${HEADINGS[section]} section already says that` : undefined),
      check: PROFILE_CMD,
      help: [`Run \`${PROFILE_CMD}\` for the whole profile`],
    };
  },
});

export const profilePrivacy = defineWrite(api, {
  spec: {
    path: "careers profile-privacy",
    summary: "Who can view the account's Piazza Employer Network profile (the profile's privacy box): all students or none, all companies or none",
    flags: [
      { name: "students", type: "string", value: "<all|none>", choices: ["all", "none"], desc: "How students interact with me: All students in the Piazza Network can view my profile, or No students" },
      { name: "companies", type: "string", value: "<all|none>", choices: ["all", "none"], desc: "How companies interact with me: All companies in the Piazza Network can view my profile, or No companies" },
    ],
    examples: [`${BIN} careers profile-privacy --companies none --dry-run`, `${BIN} careers profile-privacy --students all`],
    notes: [
      "Two requests: the network's page (the settings as they are), then student_careers.update_profile_settings with both settings whole, as each of the box's choices sends them; then the page again for the result",
      "The page shows the box only once the profile is published; before, it says the account is not opted in",
    ],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const students = flagString(parsed, "students");
    const companies = flagString(parsed, "companies");
    if (students === undefined && companies === undefined) usage("privacy takes --students all|none, --companies all|none, or both");
    const dashboard = await readDashboard();
    if (!published(dashboard.profile)) fail("FORBIDDEN", `the profile's privacy box is not there: "${NOT_OPTED_IN}"`, [`Run \`${JOIN_CMD}\` to join the network first (it accepts the network's terms)`]);
    const settings = dict(dashboard.profile.profile_settings);
    // The page's defaults when a setting was never saved: view mode 1 (all).
    const studentsNow = Object.keys(dict(settings.students_view_settings)).length ? dict(settings.students_view_settings) : { view_mode: 1 };
    const companiesNow = Object.keys(dict(settings.companies_view_settings)).length ? dict(settings.companies_view_settings) : { view_mode: 1 };
    // A student radio replaces the students' setting with its mode alone; a company radio changes the mode and keeps the rest.
    const studentsNext = students === undefined ? studentsNow : { view_mode: students === "all" ? "1" : "3" };
    const companiesNext = companies === undefined ? companiesNow : { ...companiesNow, view_mode: companies === "all" ? "1" : "2" };
    let first: Dashboard | undefined = dashboard;
    const state = (d: Dashboard): State => {
      const box = privacy(d.profile);
      return typeof box === "string" ? { privacy: box } : { students: String(box.students), companies: String(box.companies) };
    };
    const read = async (): Promise<State> => {
      const d = first ?? (await readDashboard());
      first = undefined;
      return state(d);
    };
    const wanted = { students: MODES_STUDENTS[viewMode(studentsNext)], companies: MODES_COMPANIES[viewMode(companiesNext)] };
    return {
      target: "the privacy settings of the Piazza Employer Network profile of the signed-in account",
      effect: `set who can view the profile: "${wanted.students}"; "${wanted.companies}"`,
      operation: "careers-update-settings",
      input: { body: { students_view_settings: studentsNext, companies_view_settings: companiesNext } },
      done: "saved who can view the network profile",
      read,
      sets: { students: String(wanted.students), companies: String(wanted.companies) },
      noop: (before) => (before.students === wanted.students && before.companies === wanted.companies ? "the privacy settings already say that" : undefined),
      check: PROFILE_CMD,
    };
  },
});

export const profileUnblock = defineWrite(api, {
  spec: {
    path: "careers profile-unblock",
    summary: "Unblock a company the account blocked (Settings, Blocked companies): it can message the account again",
    positionals: [{ name: "company", desc: "The company: its name as `careers profile` lists it under blocked_companies, or its id (co_...)", required: true }],
    examples: [`${BIN} careers profile-unblock "Example Co" --dry-run`],
    notes: [
      "Two requests: the network's page (the blocked companies), then user_profile.update_profile {unset: {\"company.<id>.blocked\": true}}; then the page again for the result",
      `\`${BIN} careers message-block <key>\` blocks a company, from a conversation as on the page`,
    ],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const wanted = String(parsed.positionals[0] ?? "").trim();
    if (!wanted) usage("unblock takes the company's name or id");
    const dashboard = await readDashboard();
    const blocks = blocked(dashboard);
    const company = blocks.find((b) => b.id === wanted || b.name.toLowerCase() === wanted.toLowerCase());
    if (!company) {
      const known = [...dashboard.byId.values()].find((c) => str(c.id) === wanted || str(c.name).toLowerCase() === wanted.toLowerCase());
      fail("NOT_FOUND", known ? `${str(known.name)} is not blocked by this account` : `no blocked company is called "${wanted}"`, [
        blocks.length ? `The blocked companies: ${blocks.map((b) => b.name).join(", ")}` : "The account has blocked no company",
        `Run \`${PROFILE_CMD}\` for the profile and its blocked companies`,
      ]);
    }
    const read = async (): Promise<State> => ({ blocked: blocked(await readDashboard()).some((b) => b.id === company.id) ? "yes" : "no" });
    return {
      target: `${company.name} (${company.id}) in the Blocked companies of the signed-in account`,
      effect: `unblock ${company.name}: it can message the account again`,
      operation: "careers-update-profile",
      input: { body: { unset: { [`company.${company.id}.blocked`]: true } } },
      done: `unblocked ${company.name}`,
      first: { blocked: "yes" },
      read,
      sets: { blocked: "no" },
      check: PROFILE_CMD,
    };
  },
});

/** For the group's skill and help: the sections `careers profile-set` saves. */
export const PROFILE_SECTIONS = SECTIONS;
