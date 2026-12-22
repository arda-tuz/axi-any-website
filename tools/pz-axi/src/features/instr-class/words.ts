import { dict, dicts, num, str, type Dict } from "axi-site-kit";

/**
 * What Manage Class and the menus show, computed from the class entry the way the page's own code
 * does it (the configure_classes and qa bundles; docs/api-notes.md names the places).
 */

export const ORIGIN = "https://piazza.com";

// ---------------------------------------------------------------------------------------------
// Links

/** The page's `signup` of a class: the school's email domain, else its name in lower case with its first space as "_". */
export const signupOf = (network: Dict): string => str(network.school_ext) || str(network.school).toLowerCase().replace(" ", "_");
/** Signup Link: where students and instructors sign up for the class. */
export const signupLink = (network: Dict): string => `${ORIGIN}/${signupOf(network)}/${str(network.term_key)}/${str(network.short_number)}`;
/** Class Link: the course page. */
export const classLink = (network: Dict): string => `${signupLink(network)}/home`;
/** Create a New Class: the school's create page. */
export const createLink = (network: Dict): string => `${ORIGIN}/instructors/${str(network.school_ext)}`;
/** Clone This Class: the clone page of the class. */
export const cloneLink = (network: Dict): string => `${ORIGIN}/clone-class/${str(network.term_key)}/${str(network.short_number)}`;
/** Join Another Class: the school's join page. */
export const joinLink = (network: Dict): string => `${ORIGIN}/signup/${str(network.school_ext)}`;
/** The class's address. */
export const classUrl = (nid: string): string => `${ORIGIN}/class/${nid}`;

/** How output names a class: `DEN 300: deneme 300, Spring 2027` (course number, name, term). */
export const classLabel = (network: Dict): string => `${str(network.course_number)}: ${str(network.name)}${network.term ? `, ${str(network.term)}` : ""}`;

// ---------------------------------------------------------------------------------------------
// Enrolment: `auto_join` is a comma list (all: anyone signs up; code: with the access code;
// no-profs: instructors cannot sign themselves up; free-email: any email address, with the code)

export const joinList = (network: Dict): string[] =>
  str(network.auto_join)
    .split(",")
    .map((one) => one.trim())
    .filter(Boolean);
export const codeOn = (network: Dict): boolean => joinList(network).includes("code");
export const selfSignupOn = (network: Dict): boolean => !joinList(network).includes("no-profs");

/**
 * The `auto_join` the page sends when it saves the access code or Instructor Self-Signup: it keeps
 * free-email (only for a class without a school email), adds code and no-profs as chosen, and
 * drops every other value (`all` too).
 */
export function pageAutoJoin(network: Dict, choice: { code: boolean; selfSignup: boolean }): string {
  const out: string[] = [];
  if (network.no_email && joinList(network).includes("free-email")) out.push("free-email");
  if (choice.code) out.push("code");
  if (!choice.selfSignup) out.push("no-profs");
  return out.join(",");
}

/** LTI as the page reads it: `lti` may be null. */
export const ltiOf = (network: Dict): { rosterSync: boolean; syncedAt: string; integrations: Record<string, Dict> } => {
  const lti = dict(network.lti);
  const sync = dict(lti.roster_sync);
  return { rosterSync: sync.enabled === true, syncedAt: str(sync.synced_at), integrations: Object.fromEntries(Object.entries(dict(lti.integrations)).map(([id, one]) => [id, dict(one)])) };
};

// ---------------------------------------------------------------------------------------------
// Piazza License

export const LICENCE_WORDS: Record<string, string> = {
  instructor: "Instructor license",
  donation: "Contribution-supported",
  non_class: "Non-class",
  k12: "K-12/Waived",
};

/** The licence type the General Settings radios show (the page's normalisation of `licensing`). */
export function licenceType(network: Dict): string {
  const l = dict(network.licensing);
  const how = dict(l.how);
  if (how.invalid_term) return "non_class";
  if (how.is_k12) return "k12";
  if (!l.type || l.licensed_by_instructor) return "instructor";
  if (l.type === "student" || l.license_expired) return "donation";
  return str(l.type);
}

/** The helper lines under the radios, for the type shown. */
export function licenceNotes(network: Dict): string[] {
  const l = dict(network.licensing);
  const how = dict(l.how);
  const type = licenceType(network);
  if (type === "donation") {
    return [
      "Users are prompted to make an optional financial contribution if they find this service valuable. Once they make a contribution, the prompt will no longer be displayed for the remainder of the term.",
      l.donations_small ? "Students and instructors see prompts to make $1, $2 and $3 contributions." : "Students see prompts to make $4, $5 and $8 contributions, instructors see prompts to make $8, $20 and custom contributions.",
    ];
  }
  if (type === "instructor") {
    const out: string[] = [];
    if (!l.licensed_by_instructor) out.push(how.small_class ? "This class currently has 25 students or less. Classes with 25 students or less do not need a license." : "This class is currently not covered by an instructor license.");
    out.push("To purchase an instructor license, visit our License Portal (also located under the gear menu in the top right of the Piazza screen).");
    out.push("If you have a license code, enter it below to cover your class this term.");
    return out;
  }
  return [];
}

/** "License Status" of Class at a Glance (the qa bundle), for the setup and manage views. */
export function licenceStatus(network: Dict): string {
  const l = dict(network.licensing);
  const how = dict(l.how);
  if (how.old_class || l.hide_contribution) return "license not needed";
  if (l.type === "k12" || how.is_k12) return "K-12/Waived";
  if (l.type === "non_class" || how.invalid_term) return "non-class";
  if (l.licensed_by_instructor) return how.school_license && how.school_license_last ? `active instructor license until the end of ${str(how.school_license_last)}` : "active instructor license";
  if (l.type === "donation") return "contribution-supported";
  if (how.small_class) return "not needed (25 students or less)";
  if (l.license_expired) return "contribution-supported";
  if (l.license_required) return `pending instructor license (${num(l.days_to_expire)} day${num(l.days_to_expire) > 1 ? "s" : ""} left)`;
  return "license not required";
}

// ---------------------------------------------------------------------------------------------
// Class status and scheduled locks

export const statusWord = (network: Dict): string => (str(network.status) === "inactive" ? "Inactive" : "Active");

/** The time zones of the lock schedule's select (the page's list: id, label, offset in ms). */
export const TIMEZONES: Array<{ id: string; label: string; value: number }> = [
  ["M11", "GMT-11:00", -11], ["M10", "GMT-10:00", -10], ["M09", "GMT-09:00", -9], ["M08", "GMT-08:00", -8], ["M07", "GMT-07:00", -7], ["M06", "GMT-06:00", -6],
  ["M05", "GMT-05:00", -5], ["M04", "GMT-04:00", -4], ["M03", "GMT-03:00", -3], ["M02", "GMT-02:00", -2], ["M01", "GMT-01:00", -1], ["GMT", "GMT", 0],
  ["P01", "GMT+1:00", 1], ["P02", "GMT+2:00", 2], ["P03", "GMT+3:00", 3], ["P04", "GMT+4:00", 4], ["P05", "GMT+5:00", 5], ["P055", "GMT+5:30", 5.5],
  ["P06", "GMT+6:00", 6], ["P07", "GMT+7:00", 7], ["P08", "GMT+8:00", 8], ["P09", "GMT+9:00", 9], ["P095", "GMT+9:30", 9.5], ["P10", "GMT+10:00", 10],
  ["P105", "GMT+10:30", 10.5], ["P11", "GMT+11:00", 11], ["P12", "GMT+12:00", 12], ["P13", "GMT+13:00", 13],
].map(([id, label, hours]) => ({ id: String(id), label: String(label), value: Number(hours) * 3_600_000 }));

/** A time zone by its label as the select shows it (`GMT+3:00`), or `+3`, `+03:00`, `-5`, `GMT`. */
export function timezoneOf(text: string): { id: string; label: string; value: number } | undefined {
  const t = text.trim().toUpperCase().replace(/^GMT|^UTC/, "");
  if (t === "" || t === "0" || t === "+0") return TIMEZONES.find((z) => z.id === "GMT");
  const m = /^([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(t);
  if (!m) return TIMEZONES.find((z) => z.label.toUpperCase() === text.trim().toUpperCase());
  const ms = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3_600_000 + Number(m[3] ?? 0) * 60_000);
  return TIMEZONES.find((z) => z.value === ms);
}

/** `2027-01-10 14:00` in the lock's time zone. */
export function zoned(ms: number, offset: number): string {
  return new Date(ms + offset).toISOString().slice(0, 16).replace("T", " ");
}

/** One scheduled lock as the page shows it. */
export function lockRow(lock: Dict, index: number): Dict {
  const zone = TIMEZONES.find((z) => z.id === str(lock.timezone)) ?? TIMEZONES.find((z) => z.id === "GMT")!;
  const from = lock.i === undefined || lock.i === null ? "(no start date)" : `${zoned(num(lock.i), zone.value)} ${zone.label}`;
  const to = lock.manual ? "Manually reset to active" : lock.i_to === undefined || lock.i_to === null ? "(no end date)" : `${zoned(num(lock.i_to), zone.value)} ${zone.label}`;
  const when = lock.block ? "When inactive, block access to all content" : lock.private ? "When inactive, allow private posts to instructors" : "no posts";
  return { lock: index + 1, inactive_from: from, to, while_inactive: when };
}

export const locksOf = (config: Dict): Dict[] => dicts(config.locks).filter((lock) => !lock._deleted);

// ---------------------------------------------------------------------------------------------
// The account's role, and the class menu (copied from the account group's user.ts: the same rules)

/** Piazza's role numbers (`can_admin`): absent or 0 student, 5 TA, above 5 professor. */
export const roleLevel = (user: Dict, nid: string): number => num(dict(user.can_admin)[nid], 0);
export function roleWord(user: Dict, nid: string): string {
  const named = str(dict(dict(user.config).roles)[nid]);
  if (named) return named;
  const level = roleLevel(user, nid);
  return level > 5 ? "professor" : level === 5 ? "ta" : "student";
}
export const isActive = (network: Dict): boolean => str(network.status) === "active";
export const tempInactive = (network: Dict): boolean => dict(network.config).inactive_private === true;
export const menuStatus = (network: Dict): string => (isActive(network) ? "active" : tempInactive(network) ? "temp inactive" : "inactive");

/** The classes of the class menu, in its order: active and temp inactive ones (all with Show inactive classes), by the saved places. */
export function menuClasses(user: Dict, showInactive: boolean): Dict[] {
  const positions = dict(dict(user.config).class_list);
  return dicts(user.networks)
    .filter((network) => isActive(network) || tempInactive(network) || showInactive)
    .sort((a, b) => Number(positions[str(a.id)]) - Number(positions[str(b.id)]));
}
export const newPosts = (user: Dict, nid: string): number => num(dict(user.new_questions)[nid], 0);

/**
 * Import Settings: the account's other classes it teaches, created in the same term or before this
 * class (the page compares class ids, which grow with time), newest first.
 */
export function importSources(user: Dict, nid: string, term: string): Dict[] {
  return dicts(user.networks)
    .filter((one) => (str(one.id) < nid || str(one.term) === term) && str(one.id) !== nid && roleLevel(user, str(one.id)) > 0)
    .sort((a, b) => (str(a.id) > str(b.id) ? -1 : 1));
}
