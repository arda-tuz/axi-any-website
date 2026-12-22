import { dict, dicts, fail, num, str, strings, type Dict } from "axi-site-kit";
import { learn } from "../../known.ts";
import { BIN, classId } from "../../piazza.ts";
import { api } from "../../api.ts";

/**
 * The account as the pages hold it: `window.USER` of /account_settings. Everything the Account
 * Settings page and the class menu show is computed here the way the page's own code does it
 * (the account bundle: its class menu, its Class & Email Settings, its Interface Settings).
 */

export type User = Dict;

/** The whole account: one request, never kept (the class menu's badges change all the time). */
export async function readUser(): Promise<User> {
  const user = dict(dict(await api.call("account-page")).user);
  learn(user);
  return user;
}

export const configOf = (user: User): Dict => dict(user.config);
export const networksOf = (user: User): Dict[] => dicts(user.networks);
export const isActive = (network: Dict): boolean => str(network.status) === "active";
/** A class the instructors made inactive for a while ("temp inactive" in the menu): still listed with the active ones. */
export const tempInactive = (network: Dict): boolean => dict(network.config).inactive_private === true;

/** The page's word for a class's state in the class menu: "(inactive)" and "(temp inactive)" come before the course number. */
export const statusWord = (network: Dict): string => (isActive(network) ? "active" : tempInactive(network) ? "temp inactive" : "inactive");

/** Piazza's role numbers (`can_admin`): 0 student, 5 TA, 10 professor, 15 head professor. */
const roleLevel = (user: User, nid: string): number => num(dict(user.can_admin)[nid], 0);
/** The page's test for an instructor of a class (TA or professor): `!!can_admin[nid]`. */
export const isInstructor = (user: User, nid: string): boolean => roleLevel(user, nid) > 0;
export function roleWord(user: User, nid: string): string {
  const named = str(dict(configOf(user).roles)[nid]);
  if (named) return named;
  const level = roleLevel(user, nid);
  return level > 5 ? "professor" : level === 5 ? "ta" : "student";
}

/** The account's class by id; a class the account is not in is NOT_FOUND with the command that lists them. */
export function networkOf(user: User, text: string): Dict {
  const nid = classId(text);
  const network = networksOf(user).find((one) => str(one.id) === nid);
  if (!network) fail("NOT_FOUND", `class ${nid} is not one of this account's classes`, [`Run \`${BIN} account classes --inactive\` to see every class of the account with its id`]);
  return network;
}

/** How output names a class: `CS 101: Sample Course, Spring 2027` (as the Account Settings page heads its box). */
export const classLabel = (network: Dict): string => `${str(network.course_number)}: ${str(network.name)}${network.term ? `, ${str(network.term)}` : ""}`;

// ---------------------------------------------------------------------------------------------
// The class menu (the top bar's Class selection)

/**
 * The classes of the class menu, in its order: the account's classes as USER lists them, without the
 * inactive ones unless Show inactive classes is on (a temp inactive class is always there), sorted by
 * the saved `class_list` positions. Ids without a saved position compare as NaN, which keeps their
 * order: the same comparator on the same engine (V8) as the page, so the order is the page's.
 */
export function menuClasses(user: User, showInactive: boolean): Dict[] {
  const positions = dict(configOf(user).class_list);
  return networksOf(user)
    .filter((network) => isActive(network) || tempInactive(network) || showInactive)
    .sort((a, b) => Number(positions[str(a.id)]) - Number(positions[str(b.id)]));
}

/** The new-post badge of a class in the menu (`new_questions`); the top bar shows their sum over the active classes. */
export const newPosts = (user: User, nid: string): number => num(dict(user.new_questions)[nid], 0);

/** The menu's positions after dragging the class at `from` to `to` (the page's onSortEnd): every class of the list gets one. */
export function movedPositions(ids: string[], from: number, to: number): Record<string, number> {
  const out: Record<string, number> = {};
  ids.forEach((id, o) => {
    out[id] = o === from ? to : o > from && o <= to ? o - 1 : o < from && o >= to ? o + 1 : o;
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Account Settings: Class & Email Settings

/** The page's order of the active class boxes: by course number (`>`, as the page compares). */
export const activeClasses = (user: User): Dict[] => networksOf(user).filter(isActive).sort((a, b) => (str(a.course_number) > str(b.course_number) ? 1 : -1));

/**
 * The inactive classes table (Show Inactive Classes): by course number like the boxes, then the
 * table's own sort on COURSE No., which compares with localeCompare. Pinned to "en": the page's
 * order treats I and İ alike (a Turkish collation would not), and Node's default follows the machine.
 */
export const inactiveClasses = (user: User): Dict[] =>
  networksOf(user)
    .filter((network) => !isActive(network))
    .sort((a, b) => (str(a.course_number) > str(b.course_number) ? 1 : -1))
    .sort((a, b) => str(a.course_number).localeCompare(str(b.course_number), "en"));

/** The page's values of a class's email settings (`config.email_prefs[nid]`), with the page's defaults. */
export interface EmailPrefs {
  new: string;
  updates: string;
  throttle: number;
  autoFollow: boolean;
  instructorOnly: boolean;
}

export const NEW_VALUES: Record<string, string> = { realtime: "realtime", digest: "digest", smart: "auto_throttle", none: "no-emails" };
export const UPDATE_VALUES: Record<string, string> = { realtime: "realtime", none: "no-emails" };

export function emailPrefs(user: User, nid: string): EmailPrefs {
  const saved = dict(dict(configOf(user).email_prefs)[nid]);
  const has = Object.keys(saved).length > 0;
  return {
    new: has ? str(saved.new, "realtime") : "realtime",
    updates: has ? str(saved.updates, "realtime") : "realtime",
    throttle: num(saved.throttle, 2) || 2,
    autoFollow: saved.auto_follow === "follow",
    instructorOnly: saved.new_inst === true,
  };
}

/** The page's words for an email setting (`emailNotificationToText`): anything else reads "Real Time". */
export function emailWord(value: string): string {
  if (value === "no-emails") return "No Emails";
  if (value === "digest") return "Daily Digest";
  if (value === "auto_throttle") return "Smart Digest";
  return "Real Time";
}

/** The box's summary line, `Smart Digest • Real Time`: new posts, then updates to followed posts. */
export const emailSummary = (prefs: EmailPrefs): string => `${emailWord(prefs.new)} • ${emailWord(prefs.updates)}`;

/** Push notifications of a class (only the installed app shows them): `config.push_prefs[nid]`, both on by default. */
export function pushPrefs(user: User, nid: string): { new: boolean; updates: boolean } {
  const saved = dict(dict(configOf(user).push_prefs)[nid]);
  return { new: saved.new === undefined ? true : saved.new === true, updates: saved.updates === undefined ? true : saved.updates === true };
}

// ---------------------------------------------------------------------------------------------
// The top bar colour of a class (Theme), as the colour picker names them, in its order

export const COLORS: Array<{ key: string; name: string; word: string }> = [
  { key: "", name: "Default Blue", word: "default-blue" },
  { key: "teal", name: "Dark Green", word: "dark-green" },
  { key: "purple", name: "Purple", word: "purple" },
  { key: "grey", name: "Grey", word: "grey" },
  { key: "orange", name: "Brown", word: "brown" },
  { key: "green", name: "Green", word: "green" },
  { key: "aqua", name: "Classic Blue", word: "classic-blue" },
  { key: "pink", name: "Mauve", word: "mauve" },
];

export const colorKey = (user: User, nid: string): string => str(dict(configOf(user).topbar_colors)[nid]);
export function colorName(key: string): string {
  if (key.startsWith("custom:")) return `Custom (${key.slice("custom:".length)})`;
  return COLORS.find((color) => color.key === key)?.name ?? `"${key}" (a colour the picker does not name)`;
}

// ---------------------------------------------------------------------------------------------
// Interface Settings and the rest of the page

export const darkMode = (user: User): boolean => Boolean(configOf(user).dark_mode);
export const compactMode = (user: User): boolean => Boolean(dict(configOf(user).feed).compact_mode);
/** The installed app's Enable Push Notifications switch: on unless `no_qa_push`. */
export const pushOn = (user: User): boolean => !configOf(user).no_qa_push;
export const onOff = (value: boolean): string => (value ? "on" : "off");

/** The other emails of Personal Settings: every email but the preferred one (none when there is one only), as the page lists them. */
export const otherEmails = (user: User): string[] => {
  const emails = strings(user.emails);
  return emails.length > 1 ? emails.filter((email) => email !== str(user.email)) : [];
};

/**
 * Whether the page shows the Piazza Network section: hidden for an account that is a professor in one
 * of its classes, or that the careers side turned off, unless the account's careers settings say otherwise.
 */
export function networkSectionShown(user: User): boolean {
  const careers = dict(dict(configOf(user).email_prefs).careers);
  if (careers.no_careers !== undefined && !careers.no_careers) return true;
  const professor = networksOf(user).some((network) => roleLevel(user, str(network.id)) > 5);
  return !(professor || (Boolean(user.careers_disabled) && Boolean(configOf(user).published)));
}
