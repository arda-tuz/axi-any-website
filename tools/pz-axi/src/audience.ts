import { fail, flagList, usage, type FlagSpec, type Parsed, dict, str, type Dict } from "axi-site-kit";
import type { ClassGroup, ClassPage } from "./class-page.ts";
import { BIN } from "./piazza.ts";
import { classArg, audienceWords } from "./post.ts";

/**
 * Post To, as every command that writes a post takes it: `--to class` (Entire Class), `--to
 * group:<name>` (Class Group), or `--to instructors`, `me` and user ids (Individual Student(s) /
 * Instructor(s)). A private post's recipients always include the author, as the page sends them.
 */

export interface Audience {
  kind: "class" | "group" | "private";
  /** The group as given (`group:<name>`), and the group itself once the class page is read. */
  groupRef?: string;
  group?: ClassGroup;
  instructors: boolean;
  /** The account itself was chosen (`me`): alone, a post only the author sees. */
  me: boolean;
  users: string[];
}

export const TO_FLAG: FlagSpec = {
  name: "to",
  type: "list",
  value: "<class|group:<name>|instructors|me|user ids>",
  desc: "Post To: `class` (Entire Class, the default); `group:<name>` (Class Group, one of the account's own); or a private post to `instructors` (All Instructors), `me` and/or user ids, comma-separated (the author is always a recipient)",
};

const nobody = { instructors: false, me: false, users: [] };
/** A list flag is split at its commas; a group's name may hold one, so both sides are compared without the space around it. */
const plainName = (name: string): string => name.replace(/\s*,\s*/g, ",").trim();

/** `--to` as an audience; the group of `group:<name>` is found later, by `ownGroup`, on the class page. */
export function audienceOf(parsed: Parsed): Audience {
  const to = flagList(parsed, "to");
  const first = to[0];
  if (first === undefined || (to.length === 1 && first === "class")) return { kind: "class", ...nobody };
  if (/^group:/i.test(first)) {
    const ref = to.join(",").slice("group:".length).trim();
    if (!ref) usage("--to group:<name> needs the group's name or id");
    if (to.slice(1).some((one) => /^(?:class|instructors|me|group:.*)$/i.test(one))) usage("--to group:<name> cannot be combined with other recipients: a post goes to the entire class, one group or chosen people");
    return { kind: "group", groupRef: ref, ...nobody };
  }
  if (to.includes("class") || to.some((one) => /^group:/i.test(one))) usage("--to class and --to group:<name> cannot be combined with private recipients", ["Use `--to instructors`, `--to <user id>`, or both, for a private post"]);
  const users = to.filter((one) => one !== "instructors" && one !== "me");
  for (const id of users) if (!/^[a-z0-9]{6,30}$/.test(id)) usage(`--to takes class, group:<name>, instructors, me or user ids, not '${id}'`, [`Run \`${BIN} instr-posting form\` for the members of a class you teach, with their ids`]);
  return { kind: "private", instructors: to.includes("instructors"), me: to.includes("me"), users };
}

/** `--to group:all`: the page's "All my groups". */
export const isAllGroups = (who: Audience): boolean => who.kind === "group" && who.groupRef?.toLowerCase() === "all";

const named = (groups: ClassGroup[], ref: string): ClassGroup | undefined => {
  const wanted = plainName(ref);
  return groups.find((one) => one.id === wanted || plainName(one.name) === wanted) ?? groups.find((one) => plainName(one.name).toLowerCase() === wanted.toLowerCase());
};

/** A group of the class by name or id. */
export function classGroup(page: ClassPage, ref: string): ClassGroup {
  const hit = named(page.groups, ref);
  if (!hit) fail("NOT_FOUND", page.groups.length ? `class ${page.nid} has no group "${ref.trim()}"; its groups: ${page.groups.map((one) => one.name).join(", ")}` : `class ${page.nid} has no groups`, [`Run \`${BIN} class-extra groups ${classArg(page.nid)}\``]);
  return hit;
}

/** A group a post may go to: Post To: Class Group offers only the poster's own groups, to a professor too. */
export function ownGroup(page: ClassPage, ref: string): ClassGroup {
  const group = classGroup(page, ref);
  if (page.mine.some((one) => one.id === group.id)) return group;
  fail("FORBIDDEN", `the account is not in the group "${group.name}": the page's Post To: Class Group offers only the account's own groups (${page.mine.map((one) => one.name).join(", ") || "none"})`, [`Run \`${BIN} class-extra group-join "${group.name}" ${classArg(page.nid)}\` to join it first, when the class lets the account`]);
}

/** The recipients as the page sends them (`config.feed_groups`): the instructors' group, the chosen users, the account itself. */
export const recipients = (who: Audience, nid: string, me: string): string =>
  [...(who.instructors ? [`instr_${nid}`] : []), ...who.users, me].filter((id, i, all) => id && all.indexOf(id) === i).join(",");

/** The ids of a `config.feed_groups`, in one order; none for the entire class. */
export const recipientIds = (list: unknown): string => str(list).split(",").filter(Boolean).sort().join(",");

/**
 * `post_to` of a saved post as a write asked for it: the post's own words when it went to exactly the
 * recipients sent, else the words of those asked for (so the two differ and the write says so).
 */
export const audienceAsked = (who: Audience, sent: unknown, post: Dict, nid: string, groups: ClassGroup[]): string =>
  recipientIds(sent) === recipientIds(dict(post.config).feed_groups) ? audienceWords(post, nid, groups) : toWords(who);

/** The audience in the page's words, as `audienceWords` of src/post.ts prints a stored post's. */
export function toWords(who: Audience): string {
  if (who.kind === "class") return "Entire Class";
  if (who.kind === "group") return `Class Group: ${who.group?.name ?? who.groupRef ?? "?"}`;
  const names = [...(who.instructors ? ["Instructors"] : []), ...who.users.map((id) => `user ${id}`)];
  return `private: ${names.join(", ") || "only the author"}`;
}

/** The audience inside a sentence: "to the entire class", "to the group "x"", "privately to Instructors". */
export function toPhrase(who: Audience): string {
  if (who.kind === "class") return "to the entire class";
  if (who.kind === "group") return `to the group "${who.group?.name ?? who.groupRef ?? "?"}"`;
  return `privately to ${toWords(who).replace(/^private: /, "")}`;
}
