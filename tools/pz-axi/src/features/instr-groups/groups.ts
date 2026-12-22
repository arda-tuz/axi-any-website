import { dict, dicts, fail, num, str, usage, type Dict, type State } from "axi-site-kit";
import { readClass as readManagedClass } from "../../manage-class.ts";
import { isStudent, type Member } from "../../members.ts";
import { BIN } from "../../piazza.ts";
import { api } from "./api.ts";

/**
 * The class's groups as Manage Class holds them, their members, and the page's rules for them
 * (configure_classes_react bundle, read 2026-12-21; docs/api-notes.md has the details).
 *
 * READ: `GET /configure-classes/<nid>` carries `window.USER`; the class is its `networks[]` entry,
 * whose `config.class_sections` is `{section_list: [{id, name}], allow_enroll}`; `can_admin[<nid>]`
 * is the account's role. The members are `network.get_all_users {nid}`, each with `class_sections`
 * (the ids of its groups; absent when it is in none).
 *
 * WRITE: every change of the list sends the WHOLE list (`network.set_class_sections`), with
 * `allow_enroll` as the class has it unless the change is that switch. So a plan reads the list
 * right before it sends and changes only the entries it names.
 */

export interface Section {
  id: string;
  name: string;
}

export interface ClassView {
  nid: string;
  /** `window.USER`. */
  user: Dict;
  network: Dict;
  /** The account's id. */
  me: string;
  /** The account's role (`can_admin`): 0 student, 5 TA, above 5 professor. */
  role: number;
  sections: Section[];
  /** `allow_enroll` as the class has it: 1, 0, or undefined when the class never had one. */
  allow: unknown;
  /** LMS roster sync: the instructors' box adds without asking. */
  lti: boolean;
}

/** The class as Manage Class shows it: one request. A class that is not the account's, or not taught by it, is an error. */
export async function readClass(nid: string): Promise<ClassView> {
  const { user, network, role } = await readManagedClass(nid, "Create Groups", `Run \`${BIN} class-extra groups --class ${nid}\` for the groups as a student sees them`);
  const groups = dict(dict(network.config).class_sections);
  return {
    nid,
    user,
    network,
    me: str(user.id),
    role,
    sections: dicts(groups.section_list).map((one) => ({ id: str(one.id), name: str(one.name) })).filter((one) => one.id),
    allow: groups.allow_enroll,
    lti: dict(dict(network.lti).roster_sync).enabled === true,
  };
}

/** The address of a member that the page lists: the first. */
export const emailOf = (m: Member): string => m.addresses[0] ?? "";
/** The word that names the signed-in account where a member is asked for. */
export const ME = "me";
export const allows = (v: ClassView): boolean => num(v.allow, 0) === 1;
export const yesNo = (on: boolean): string => (on ? "Yes" : "No");

/** "(2 students, 1 instructor)" as the list prints it after each group's name (a no-break space after the comma). */
export function counts(group: Section, all: Member[]): { students: Member[]; instructors: Member[]; text: string } {
  const inside = all.filter((m) => m.sections.includes(group.id));
  const students = inside.filter(isStudent);
  const instructors = inside.filter((m) => !isStudent(m));
  const s = students.length === 1 ? "1 student" : `${students.length} students`;
  const i = instructors.length === 1 ? "1 instructor" : `${instructors.length} instructors`;
  return { students, instructors, text: `(${s},\u00a0${i})` };
}

// ---------------------------------------------------------------------------------------------
// The page's rules

export const NAME_EMPTY = "Group name must not be empty";
export const NAME_TOO_LONG = "Group name must not be longer than 30 characters";

/** The page's check of a typed name: trimmed, not empty, at most 30 characters. */
export function checkName(raw: string): string {
  const name = raw.trim();
  if (!name) usage(NAME_EMPTY, ["Give the group a name"]);
  if (name.length > 30) usage(`${NAME_TOO_LONG} ("${name}" has ${name.length})`, ["Give a shorter name"]);
  return name;
}

/** A new group's id, made as the page makes it: 11 random characters, "_", the class id. */
export const newId = (nid: string): string => `${(Math.random().toString(36) + Date.now().toString(36)).substring(2, 13)}_${nid}`;

/** The group a command names: by id, else by its name (exactly, then ignoring case). */
export function findGroup(v: ClassView, ref: string, here: string): Section {
  const wanted = ref.trim();
  const byId = v.sections.find((one) => one.id === wanted);
  if (byId) return byId;
  for (const same of [(one: Section) => one.name === wanted, (one: Section) => one.name.toLowerCase() === wanted.toLowerCase()]) {
    const found = v.sections.filter(same);
    if (found.length === 1) return found[0] as Section;
    if (found.length > 1) usage(`${found.length} groups of class ${v.nid} are named "${wanted}": name one by its id (${found.map((one) => one.id).join(", ")})`, [`Run \`${BIN} instr-groups list${here}\` for the groups and their ids`]);
  }
  return fail("NOT_FOUND", v.sections.length ? `class ${v.nid} has no group "${wanted}"; its groups: ${v.sections.map((one) => `"${one.name}"`).join(", ")}` : `class ${v.nid} has no group`, [`Run \`${BIN} instr-groups list${here}\` for the groups and their ids`]);
}

/** The body of a save of the list: `allow_enroll` as the class has it unless the save is that switch (then 1 or 0). */
export function saveBody(v: ClassView, list: Section[], allow?: boolean): Dict {
  const value = allow === undefined ? v.allow : allow ? 1 : 0;
  return { nid: v.nid, class_sections: { section_list: list.map((one) => ({ id: one.id, name: one.name })), ...(value === undefined ? {} : { allow_enroll: value }) } };
}

/** What a save of the list is about: every group's name by id, and the switch. */
export function listState(v: ClassView): State {
  const out: State = {};
  for (const one of v.sections) out[one.id] = one.name;
  out.allow_students_to_join = yesNo(allows(v));
  return out;
}

/** The page's parsing of pasted text into addresses: any text, the pieces that look like an address, sorted, no repeats. */
export function parseEmails(text: string): string[] {
  return (text || "")
    .split(/[^\w@!#%$&'*+\-/=?^_`{}~.]/gi)
    .filter((t) => t && t.length > 3 && t.indexOf("@") > 0)
    .sort()
    .filter((t, i, all) => t !== all[i - 1]);
}

/** The member a command names: by id, or by any of its addresses (ignoring case). */
export function findMember(list: Member[], ref: string): Member | undefined {
  const wanted = ref.trim();
  const lower = wanted.toLowerCase();
  return list.find((m) => m.id === wanted) ?? list.find((m) => m.addresses.some((a) => a.toLowerCase() === lower));
}

/** Where a member stands with one group, in the words the commands print. */
export function standing(m: Member | undefined, group: Section): string {
  if (!m) return "not in the class";
  return m.sections.includes(group.id) ? `${m.role} in the group` : `${m.role}, not in the group`;
}

// ---------------------------------------------------------------------------------------------
// Create groups from a CSV file (the page's reading of the file and of "Confirm group assignments")

export interface Import {
  /** The list sent: the new groups first, then the kept ones (create mode: without the groups no line names). */
  sectionList: Section[];
  diffs: Array<{ id: string; add: string[]; del: string[] }>;
  newGroups: string[];
  removedGroups: string[];
  changes: Array<{ email: string; add: string[]; del: string[] }>;
  /** Addresses of the file that are not in the class (the page lists the first 10). */
  notEnrolled: string[];
  /** Students of the class the file does not name (the page lists the first 10). */
  missingStudents: string[];
  /** Instructors the file does not name: create mode puts them in every group. */
  missingInstructors: Member[];
}

/**
 * The page's reading of a group file: one line per member, `email,group,group...` (cells trimmed,
 * empty cells dropped, a line whose first cell has no "@" skipped). A known group the member is in is
 * kept, a known one it is not in is added, an unknown name is a new group (one id per name); the
 * member's other groups are left. Create mode also drops every group no line names and puts every
 * instructor the file leaves out in every group.
 */
export function readImport(v: ClassView, all: Member[], text: string, create: boolean): Import {
  const byName = new Map<string, string>();
  const byId = new Map<string, string>();
  for (const one of v.sections) {
    byId.set(one.id, one.name);
    if (one.name) byName.set(one.name, one.id);
  }
  const named = new Set<string>();
  const newGroups = new Map<string, string>();
  const seen = new Map<string, { m: Member; add: Map<string, string>; keep: Set<string> }>();
  const notEnrolled = new Set<string>();
  for (const line of text.split("\n")) {
    const cells = line.split(",").map((cell) => cell.trim()).filter(Boolean);
    const address = cells.shift();
    if (!address || address.indexOf("@") < 0) continue;
    const m = findMember(all, address);
    if (!m) {
      notEnrolled.add(address);
      continue;
    }
    const entry = seen.get(m.id) ?? { m, add: new Map<string, string>(), keep: new Set<string>() };
    seen.set(m.id, entry);
    for (const name of cells) {
      const known = byName.get(name);
      if (known) {
        if (m.sections.includes(known)) entry.keep.add(known);
        else entry.add.set(known, name);
        named.add(known);
      } else {
        let id = newGroups.get(name);
        if (!id) {
          id = newId(v.nid);
          newGroups.set(name, id);
        }
        entry.add.set(id, name);
      }
    }
  }
  const fresh = [...newGroups].map(([name, id]) => ({ id, name }));
  const missing = v.sections.filter((one) => !named.has(one.id));
  const kept = create ? v.sections.filter((one) => named.has(one.id)) : v.sections;
  const sectionList = [...fresh, ...kept];
  const changes: Import["changes"] = [];
  const diffs: Import["diffs"] = [];
  for (const { m, add, keep } of seen.values()) {
    const del = m.sections.filter((id) => !keep.has(id) && !add.has(id));
    diffs.push({ id: m.id, add: [...add.keys()], del });
    changes.push({ email: emailOf(m), add: [...add.values()], del: del.map((id) => byId.get(id) ?? id) });
  }
  const others = all.filter((m) => !seen.has(m.id));
  const missingInstructors = others.filter((m) => !isStudent(m));
  if (create) {
    const ids = new Set(sectionList.map((one) => one.id));
    for (const m of missingInstructors) {
      const add = sectionList.filter((one) => !m.sections.includes(one.id)).map((one) => one.id);
      const del = m.sections.filter((id) => !ids.has(id));
      diffs.push({ id: m.id, add, del });
      changes.push({ email: emailOf(m), add: add.map((id) => sectionList.find((one) => one.id === id)?.name ?? id), del: del.map((id) => byId.get(id) ?? id) });
    }
  }
  return {
    sectionList,
    diffs,
    newGroups: fresh.map((one) => one.name),
    removedGroups: create ? missing.map((one) => one.name) : [],
    changes,
    notEnrolled: [...notEnrolled],
    missingStudents: others.filter(isStudent).map((m) => emailOf(m)),
    missingInstructors,
  };
}

// ---------------------------------------------------------------------------------------------
// The teammate-search post and its requests

export const TEAMMATE_SUBJECT = "Search for Teammates!";
const FEED_PAGE = 170;

export interface FeedPost {
  id: string;
  nr: number;
  subject: string;
  type: string;
  /** The post's audience (`config.feed_groups`): "" for the whole class, `instr_<nid>` for instructors only. */
  feedGroups: string;
}

const postOf = (raw: Dict): FeedPost => ({ id: str(raw.id), nr: num(raw.nr), subject: str(raw.subject), type: str(raw.type), feedGroups: str(raw.feed_groups) });

/**
 * The teammate-search post, from the class feed as the page loads it (date_desc, 170 at a time): the
 * post named by `ref` (its id, its number or @number), or else the one note titled
 * "Search for Teammates!" (Piazza puts it in every class). Opens no post, so nothing becomes read.
 */
export async function teammatePost(nid: string, ref: string | undefined, here: string): Promise<{ post: FeedPost; requests: number }> {
  const wanted = ref?.trim().replace(/^@/, "");
  const found: FeedPost[] = [];
  let requests = 0;
  for (let offset = 0; ; offset += FEED_PAGE) {
    const answer = dict(await api.call("instr-groups-feed", { body: { nid, sort: "date_desc", offset, limit: FEED_PAGE } }));
    requests += 1;
    const items = dicts(answer.feed).map(postOf);
    if (wanted) {
      const hit = items.find((one) => one.id === wanted || String(one.nr) === wanted);
      if (hit) return { post: hit, requests };
    } else {
      found.push(...items.filter((one) => one.subject === TEAMMATE_SUBJECT && one.type === "note"));
    }
    if (answer.more !== true || items.length === 0) break;
  }
  if (wanted) fail("NOT_FOUND", `class ${nid} has no post ${ref}`, [`Run \`${BIN} feed${here}\` for the class's posts`]);
  if (found.length !== 1) {
    usage(found.length ? `${found.length} notes of class ${nid} are titled "${TEAMMATE_SUBJECT}" (${found.map((one) => `@${one.nr}`).join(", ")}): name the teammate post with --post` : `class ${nid} has no note titled "${TEAMMATE_SUBJECT}": name the teammate post with --post`, [`Run \`${BIN} feed${here}\` for the class's posts`]);
  }
  return { post: found[0] as FeedPost, requests };
}

/** The post's audience in the words of its instructors' box. */
export function audience(post: FeedPost, nid: string): string {
  if (!post.feedGroups) return "public: This post is currently public to your students.";
  if (post.feedGroups === `instr_${nid}`) return "private: This post is currently private and visible only to instructors.";
  return `private: visible to ${post.feedGroups} only`;
}

/** The requests in the post's order: open first, then the newest. */
export function requestsOf(answer: unknown): Dict[] {
  return [...dicts(dict(answer).groups)].sort((a, b) => num(b.status) - num(a.status) || str(b.created_at).localeCompare(str(a.created_at)));
}

export const isOpen = (raw: Dict): boolean => num(raw.status) > 0;

/** Each request's status by id, as the post shows it. */
export function requestState(list: Dict[]): State {
  const out: State = {};
  for (const raw of list) out[str(raw._id)] = isOpen(raw) ? "Open" : "Closed";
  return out;
}
