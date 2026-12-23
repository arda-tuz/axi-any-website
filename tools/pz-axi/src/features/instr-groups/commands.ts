import { readFileSync } from "node:fs";
import { defineWrite, dict, empty, fail, flagInt, flagString, head, listView, moves, place, str, usage, view, type Command, type Group, type Output, type Parsed, type State } from "axi-site-kit";
import { site } from "../../site.ts";
import { manageTabs, manageUrl } from "../../around.ts";
import { isStudent, members as classMembers, membersOf, type Member } from "../../members.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { api } from "./api.ts";
import * as g from "./groups.ts";

/**
 * Create Groups and Manage Class Groups of Manage Class, and the instructors' box of the
 * teammate-search post ("Search for Teammates!").
 *
 * - `list` and `members` are two requests at the same time (the Manage Class page and
 *   `network.get_all_users`). They change nothing.
 * - A change of the list of groups (create, rename, delete, allow-join) reads the list right before
 *   it sends the WHOLE list with only the named entries changed, as the page does; the answer is the
 *   roster, so the page is read again after it: three requests.
 * - Members are added or removed one group at a time; the answer is the roster after it.
 * - The teammate commands find the post in the feed (no post is opened, so nothing becomes read).
 */

const IG = `${BIN} instr-groups`;
const inClass = (parsed: Parsed): string => (flagString(parsed, "class") ? ` --class ${classOf(parsed).value}` : "");
const SECTION = "Manage Class, Create Groups";
const MANAGE = "Manage Class Groups";
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const quoted = (names: string[]): string => names.map((name) => `"${name}"`).join(", ");
const classLine = (v: g.ClassView): string => `${str(v.network.course_number)}: ${str(v.network.name)}`;

const ALLOW_ON = "Students can assign themselves to a particular group under Resources > Groups by clicking Join next to a group name. They can also drop themselves from a particular group by clicking Drop Group next to a group name. Once added to a group, they see \"you are in this group\" next to that group name.";
const ALLOW_OFF = "Students can look up their group membership under Resources > Groups. If a student is a member of a group, they see \"you are in this group\" next to that group name.";
const ABOUT = "Group Based Discussion allows instructors and students to post to a subset of students in the class, suitable for when your class consists of multiple sections or project teams.";
const ADD_INSTRUCTORS = "\"Enroll as class instructors?\" \"You are about to enroll these users as instructors in this group. They will become instructors for this class if they are not already.\"";
const REMOVE_ALL_INSTRUCTORS = "\"Un-enroll instructor(s)?\" \"You are un-enrolling all instructors from this group. You will no longer see any student activity.\"";
const NOT_ENROLLED = "\"Some users were not enrolled\"";

/** The state the plan read (the output's "before", at no second request) and the read after the change. */
const firstThen = (first: State, read: () => Promise<State>): { first: State; read: () => Promise<State> } => ({ first, read });

const listNow = async (nid: string): Promise<State> => g.listState(await g.readClass(nid));

// ---------------------------------------------------------------------------------------------
// Reads

const list: Command = {
  spec: {
    path: "instr-groups list",
    screen: "list",
    summary: "Manage Class Groups of a class (Manage Class, Create Groups): every group in the page's order with \"(N students, M instructors)\", its id, and whether students may join groups themselves",
    flags: [CLASS_FLAG],
    examples: [`${IG} list`, `${IG} list --class <id>`],
    notes: ["Two requests at the same time: the Manage Class page (the groups) and network.get_all_users (who is in each). They change nothing"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const [v, all] = await Promise.all([g.readClass(nid), classMembers(nid)]);
    return listView({
      name: "groups",
      noun: "group",
      view: view(`groups of class ${nid}`, "the page's order (Manage Class Groups)"),
      page: manageUrl(nid),
      tabs: manageTabs(parsed, "Create Groups"),
      open: `${IG} members <id>${here}`,
      rows: v.sections.map((one) => ({ id: one.id, name: one.name, members: g.counts(one, all).text })),
      total: v.sections.length,
      offset: 0,
      emptyScope: `in class ${nid}`,
      extra: {
        class: classLine(v),
        allow_students_to_join: g.yesNo(g.allows(v)),
        about: g.allows(v) ? ALLOW_ON : ALLOW_OFF,
        ...(v.sections.length ? {} : { enable: `Enable Group Based Discussion: ${ABOUT}` }),
      },
      help: [
        ...(v.sections.length ? [`Run \`${IG} rename <id> <new name>${here}\` or \`${IG} delete <id>${here}\` to rename or delete one`] : []),
        ...(v.lti ? ["The roster is synced from the LMS: members are added to groups without the question \"Enroll as class instructors?\""] : []),
        `Run \`${IG} create <name>${here}\` to add a group (\`--numbered <n>\`: "<name> 1" to "<name> n")`,
        `Run \`${IG} allow-join ${g.allows(v) ? "no" : "yes"}${here}\` to ${g.allows(v) ? "stop students joining" : "let students join"} groups themselves`,
      ],
    });
  },
};

const members: Command = {
  spec: {
    path: "instr-groups members",
    screen: "item",
    summary: "Who is in one group (Manage Class Groups, Manage): \"Manage Professors/TAs in this group\" and \"Manage students in this group\", each member with the address and id",
    positionals: [{ name: "group", desc: "The group: its name or its id, as `instr-groups list` shows them", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IG} members deneme-grup`, `${IG} members <group id> --class <id>`],
    notes: ["Two requests at the same time: the Manage Class page and network.get_all_users. They change nothing"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const [v, all] = await Promise.all([g.readClass(nid), classMembers(nid)]);
    const group = g.findGroup(v, String(parsed.positionals[0] ?? ""), here);
    const { students, instructors, text } = g.counts(group, all);
    const out: Output = head(view(`members of group "${group.name}" of class ${nid}`, "as the site lists the class's members"), { page: manageUrl(nid) });
    out.group = group.name;
    out.id = group.id;
    out.members = text;
    out.instructors = instructors.length ? instructors.map((m) => ({ name: m.name || "-", email: g.emailOf(m), role: m.role, id: m.id })) : empty("instructor", "in this group");
    out.students = students.length ? students.map((m) => ({ name: m.name || "-", email: g.emailOf(m), id: m.id })) : empty("student", "in this group");
    if (instructors.length) out.instructors_heading = "The following instructors are in this group.";
    if (students.length) out.students_heading = "The following students are in this group.";
    const filled = instructors.length + students.length > 0;
    return {
      ...out,
      ...place(site, group.id),
      ...moves([
        { action: "Add Students", command: `${IG} members-add "${group.name}" <address> --as student${here}` },
        { action: "Add Instructors", command: `${IG} members-add "${group.name}" <address> --as instructor${here}` },
        ...(filled ? [{ action: "Remove Selected", command: `${IG} members-remove "${group.name}" <address or id>${here}` }] : []),
        { action: "read the group's posts", command: `${BIN} feed --folder "${group.name}"${here}` },
        { action: "rename it", command: `${IG} rename "${group.name}" <new name>${here}` },
        { action: "delete it", command: `${IG} delete "${group.name}"${here}` },
      ]),
    };
  },
};

// ---------------------------------------------------------------------------------------------
// The list of groups: create, rename, delete, allow-join

const create = defineWrite(api, {
  spec: {
    path: "instr-groups create",
    summary: "Add a group (Create Groups, \"Enter new group name\", Add), or several numbered ones (\"Make multiple groups with number suffixes\", \"numbered; suffix #s:\")",
    positionals: [{ name: "name", desc: "The group's name: at most 30 characters (the page's check)", required: true }],
    flags: [CLASS_FLAG, { name: "numbered", type: "int", value: "<n>", desc: "Make n groups named \"<name> 1\" to \"<name> n\" (\"Choose the number of groups\": 1 to 100)" }],
    examples: [`${IG} create deneme-grup --dry-run`, `${IG} create deneme-takim --numbered 3 --class <id>`],
    notes: ["Requests: the Manage Class page, the whole list with the new groups after the others (network.set_class_sections), the page again. --dry-run reads the page and sends nothing", "Each new group gets an id made as the page makes it (11 random characters, \"_\", the class id)"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const name = g.checkName(String(parsed.positionals[0] ?? ""));
    const n = flagInt(parsed, "numbered");
    if (n !== undefined && !(n >= 1 && n <= 100)) usage(`--numbered takes 1 to 100 (the page's "Choose the number of groups"), not ${n}`, ["Give a number of groups from 1 to 100"]);
    const v = await g.readClass(nid);
    const fresh = n === undefined ? [{ id: g.newId(nid), name }] : Array.from({ length: n }, (_, i) => ({ id: g.newId(nid), name: `${name} ${i + 1}` }));
    const names = fresh.map((one) => one.name);
    const same = v.sections.filter((one) => names.includes(one.name)).map((one) => one.name);
    return {
      target: `class ${nid}: ${SECTION}`,
      effect: `add ${fresh.length === 1 ? "the group" : `${fresh.length} groups`} ${quoted(names)} ${v.sections.length ? `after the class's ${plural(v.sections.length, "group")}; the page sends the whole list` : `as the class's first ${fresh.length === 1 ? "group" : "groups"}`}. Seen live: the class's only instructor, who made the group, was in it at once${same.length ? `. The class already has a group named ${quoted(same)}: the page allows that, and the commands then name it by id` : ""}`,
      operation: "instr-groups-save",
      input: { body: g.saveBody(v, [...v.sections, ...fresh]) },
      done: `created ${fresh.length === 1 ? "the group" : `${fresh.length} groups`} ${quoted(names)} in class ${nid}`,
      ...firstThen(g.listState(v), () => listNow(nid)),
      sets: Object.fromEntries(fresh.map((one) => [one.id, one.name])),
      noop: () => undefined,
      check: `${IG} list${here}`,
      help: [`Run \`${IG} list${here}\` to see the groups`, `Run \`${IG} delete ${fresh.map((one) => one.id).join(" ")}${here}\` to delete ${fresh.length === 1 ? "it" : "them"} again`, `Run \`${IG} members-add ${fresh[0]?.id} <address>... --as <student|instructor>${here}\` to add members`],
    };
  },
});

const rename = defineWrite(api, {
  spec: {
    path: "instr-groups rename",
    summary: "Rename a group (Manage Class Groups, Manage, \"Group name\", Update Name)",
    positionals: [
      { name: "group", desc: "The group: its name or its id", required: true },
      { name: "name", desc: "The new name: at most 30 characters", required: true },
    ],
    flags: [CLASS_FLAG],
    examples: [`${IG} rename deneme-grup deneme-grup-yeni --dry-run`, `${IG} rename <group id> deneme-takim --class <id>`],
    notes: ["Requests: the Manage Class page, the whole list with the entry's name changed (network.set_class_sections), the page again; the same name sends nothing (as the page). --dry-run reads the page and sends nothing"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const name = g.checkName(String(parsed.positionals[1] ?? ""));
    const v = await g.readClass(nid);
    const group = g.findGroup(v, String(parsed.positionals[0] ?? ""), here);
    return {
      target: `class ${nid}: ${MANAGE}, group ${group.id}`,
      effect: `rename the group "${group.name}" to "${name}" (Update Name); the page sends the whole list`,
      operation: "instr-groups-save",
      input: { body: g.saveBody(v, v.sections.map((one) => (one.id === group.id ? { ...one, name } : one))) },
      done: `renamed the group "${group.name}" to "${name}"`,
      ...firstThen(g.listState(v), () => listNow(nid)),
      sets: { [group.id]: name },
      noop: (before) => (before[group.id] === name ? `the group ${group.id} is already named "${name}" (the page sends nothing)` : undefined),
      check: `${IG} list${here}`,
      help: [`Run \`${IG} rename ${group.id} "${group.name}"${here}\` to put the old name back`],
    };
  },
});

const remove = defineWrite(api, {
  spec: {
    path: "instr-groups delete",
    summary: "Delete groups (Manage Class Groups, Delete, Ok on \"Are you sure you want to delete group ...?\")",
    positionals: [{ name: "group", desc: "The groups: names or ids; several are left out of the list in one request", required: true, variadic: true }],
    flags: [CLASS_FLAG],
    examples: [`${IG} delete deneme-grup --dry-run`, `${IG} delete <group id> <group id> --class <id>`],
    notes: ["Requests: the Manage Class page, the whole list without the groups (network.set_class_sections), the page again. --dry-run reads the page and sends nothing", "The page deletes one group per click and asks first; the effect line gives its question"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const v = await g.readClass(nid);
    const chosen = [...new Map(parsed.positionals.map(String).map((ref) => g.findGroup(v, ref, here)).map((one) => [one.id, one])).values()];
    const gone = new Set(chosen.map((one) => one.id));
    return {
      target: `class ${nid}: ${MANAGE}`,
      effect: `delete ${chosen.map((one) => `the group "${one.name}" (${one.id})`).join(", ")}; the page asks first: ${chosen.map((one) => `Are you sure you want to delete group "${one.name}"?`).join(" ")} and sends the whole list without ${chosen.length === 1 ? "it" : "them"}`,
      operation: "instr-groups-save",
      input: { body: g.saveBody(v, v.sections.filter((one) => !gone.has(one.id))) },
      done: `deleted ${quoted(chosen.map((one) => one.name))} from class ${nid}`,
      ...firstThen(g.listState(v), () => listNow(nid)),
      noop: () => undefined,
      check: `${IG} list${here}`,
      help: [`Run \`${IG} list${here}\` to see the groups`, `Run \`${IG} create <name>${here}\` to make a group again (a new id; its members are not put back)`],
    };
  },
});

const allowJoin = defineWrite(api, {
  spec: {
    path: "instr-groups allow-join",
    summary: "Set \"Allow students to join groups:\" Yes or No (Create Groups): students join and drop groups themselves under Resources > Groups",
    positionals: [{ name: "choice", desc: "yes or no", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IG} allow-join yes --dry-run`, `${IG} allow-join no --class <id>`],
    notes: ["Requests: the Manage Class page, the whole list with allow_enroll 1 or 0 (network.set_class_sections), the page again; the value it has already sends nothing. --dry-run reads the page and sends nothing"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const choice = String(parsed.positionals[0] ?? "").toLowerCase();
    if (choice !== "yes" && choice !== "no") usage(`say yes or no, not "${choice}"`, [`Run \`${IG} allow-join yes${here}\` or \`${IG} allow-join no${here}\``]);
    const on = choice === "yes";
    const v = await g.readClass(nid);
    return {
      target: `class ${nid}: ${SECTION}, "Allow students to join groups:"`,
      effect: `set "Allow students to join groups:" to ${g.yesNo(on)}: ${on ? ALLOW_ON : ALLOW_OFF}`,
      operation: "instr-groups-save",
      input: { body: g.saveBody(v, v.sections, on) },
      done: `set "Allow students to join groups:" of class ${nid} to ${g.yesNo(on)}`,
      ...firstThen(g.listState(v), () => listNow(nid)),
      sets: { allow_students_to_join: g.yesNo(on) },
      noop: (before) => (before.allow_students_to_join === g.yesNo(on) ? `"Allow students to join groups:" is already ${g.yesNo(on)} in class ${nid}` : undefined),
      check: `${IG} list${here}`,
      help: [`Run \`${IG} allow-join ${on ? "no" : "yes"}${here}\` to put it back`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Members of one group

/** Each named member's standing with the group, from a roster. */
function memberState(all: Member[], group: g.Section, keys: Array<{ key: string; ref: string }>): State {
  const out: State = {};
  for (const { key, ref } of keys) out[key] = g.standing(g.findMember(all, ref), group);
  return out;
}

/** The roster in a members answer (`users`), when the site sent it. */
const rosterIn = (answer: unknown): Member[] | undefined => {
  const users = dict(answer).users;
  return Array.isArray(users) ? membersOf(users) : undefined;
};

let lastAnswer: unknown;

const membersAddWrite = defineWrite(api, {
  spec: {
    path: "instr-groups members-add",
    needs: ["as"],
    summary: "Add members to a group by email address (Manage Class Groups, Manage: Add Students, or Add Instructors and \"Enroll as instructors\")",
    positionals: [
      { name: "group", desc: "The group: its name or its id", required: true },
      { name: "address", desc: "Email addresses, in any format (the page parses them out of whatever is pasted); `me`: the signed-in account's address", required: true, variadic: true },
    ],
    flags: [CLASS_FLAG, { name: "as", type: "string", value: "<student|instructor>", choices: ["student", "instructor"], desc: "student: the students' box (Add Students); instructor: the instructors' box, \"Enroll as instructors\" (is_prof: 1). Required" }],
    examples: [`${IG} members-add deneme-grup a@example.com --as student --dry-run`, `${IG} members-add <group id> me --as instructor --class <id>`],
    notes: ["Requests: the Manage Class page and the roster (at the same time), then the change (network.manage_users_to_sections {nid, section, add_emails, is_prof?}), whose answer is the roster after it. --dry-run reads the two and sends nothing", `The instructors' box asks first: ${ADD_INSTRUCTORS} ("Enroll as students" sends the students' request)`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const as = flagString(parsed, "as");
    if (as !== "student" && as !== "instructor") usage("say how to add them: --as student (Add Students) or --as instructor (Add Instructors, \"Enroll as instructors\")", [`Run \`${IG} members-add --help\``]);
    const typed = parsed.positionals.slice(1).map(String);
    const self = typed.some((one) => one.toLowerCase() === g.ME);
    const given = g.parseEmails(typed.filter((one) => one.toLowerCase() !== g.ME).join(" "));
    if (!given.length && !self) usage("Please enter one or more email address", ["Give the members' email addresses (`me`: the signed-in account)"]);
    const [v, all] = await Promise.all([g.readClass(nid), classMembers(nid)]);
    const group = g.findGroup(v, String(parsed.positionals[0] ?? ""), here);
    const mine = all.find((m) => m.id === v.me)?.addresses[0] || str(v.user.email);
    const emails = self ? g.parseEmails([...given, mine].join(" ")) : given;
    const instructor = as === "instructor";
    const keys = emails.map((a) => ({ key: a, ref: a }));
    const outside = emails.filter((a) => !g.findMember(all, a));
    const crossing = emails.map((a) => g.findMember(all, a)).filter((m): m is Member => !!m && isStudent(m) === instructor);
    const notes = [
      instructor && !v.lti ? `The page asks first: ${ADD_INSTRUCTORS}` : "",
      outside.length ? `Not in the class: ${outside.join(", ")}; ${instructor ? "the page says they become instructors of the class" : "what the site does with an address outside the class was never tried (under LMS roster sync it refuses: \"Please enroll users via your LMS before adding them to groups.\")"}` : "",
      crossing.length ? `Already in the class with another role: ${crossing.map((m) => `${g.emailOf(m)} (${m.role})`).join(", ")}; ${instructor ? "the page says they become instructors of the class" : "what the site does with an instructor added as a student was never tried"}` : "",
    ].filter(Boolean);
    lastAnswer = undefined;
    // Nothing to do only when every address is in the group already, on the side of the box used.
    const already = emails.every((a) => {
      const m = g.findMember(all, a);
      return !!m && m.sections.includes(group.id) && isStudent(m) !== instructor;
    });
    return {
      target: `class ${nid}: ${MANAGE}, group "${group.name}" (${group.id}), ${instructor ? "Add Instructors" : "Add Students"}`,
      effect: `add ${plural(emails.length, "address", "addresses")} to the group "${group.name}" as ${instructor ? "instructors" : "students"}: ${emails.join(", ")}.${notes.length ? ` ${notes.join(". ")}` : ""}`,
      operation: "instr-groups-members",
      input: { body: { nid, section: group.id, add_emails: emails.join(","), ...(instructor ? { is_prof: 1 } : {}) } },
      done: `added ${emails.join(", ")} to the group "${group.name}"`,
      after: (answer) => {
        lastAnswer = answer;
        const after = rosterIn(answer);
        return after ? memberState(after, group, keys) : undefined;
      },
      ...firstThen(memberState(all, group, keys), async () => memberState(await classMembers(nid), group, keys)),
      noop: (before) => (already ? `every address is already in the group "${group.name}" as ${instructor ? "an instructor" : "a student"}: ${emails.map((a) => `${a} (${before[a]})`).join(", ")}` : undefined),
      check: `${IG} members ${group.id}${here}`,
      help: [`Run \`${IG} members ${group.id}${here}\` to see the group`, `Run \`${IG} members-remove ${group.id} ${emails.join(" ")}${here}\` to remove them again`],
    };
  },
});

/** The page's "Some users were not enrolled" after an add, from the answer's `failed_to_add`. */
const membersAdd: Command = {
  spec: membersAddWrite.spec,
  run: async (parsed) => {
    const out = await membersAddWrite.run(parsed);
    const answer = dict(lastAnswer);
    const failed = Array.isArray(answer.failed_to_add) ? answer.failed_to_add.map(String) : [];
    if (failed.length) {
      const added = Array.isArray(answer.added) ? answer.added.length : 0;
      const name = /group "([^"]*)"/.exec(str(out.target))?.[1] ?? "";
      out.site_says = `${NOT_ENROLLED}: "Successfully added ${added} users to group ${name}" "The following addresses could not be added: ${failed.join(", ")}" "Please enroll users via your LMS before adding them to groups."`;
    }
    return out;
  },
};

const membersRemove = defineWrite(api, {
  spec: {
    path: "instr-groups members-remove",
    summary: "Remove members from a group (Manage Class Groups, Manage, select, \"Remove selected student(s) from this group\" or \"Remove selected instructor(s) from this group\")",
    positionals: [
      { name: "group", desc: "The group: its name or its id", required: true },
      { name: "member", desc: "Members of the group: email addresses or user ids, as `instr-groups members` lists them; `me`: the signed-in account", required: true, variadic: true },
    ],
    flags: [CLASS_FLAG],
    examples: [`${IG} members-remove deneme-grup a@example.com --dry-run`, `${IG} members-remove <group id> me --class <id>`],
    notes: ["Requests: the Manage Class page and the roster (at the same time), then the change (network.manage_users_to_sections {nid, section, remove_ids}), whose answer is the roster after it. --dry-run reads the two and sends nothing", `Removing every instructor of a group asks first: ${REMOVE_ALL_INSTRUCTORS}`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const [v, all] = await Promise.all([g.readClass(nid), classMembers(nid)]);
    const group = g.findGroup(v, String(parsed.positionals[0] ?? ""), here);
    const chosen = [
      ...new Map(
        parsed.positionals
          .slice(1)
          .map(String)
          .map((ref) => {
            const m = ref.toLowerCase() === g.ME ? all.find((one) => one.id === v.me) : g.findMember(all, ref);
            if (!m) fail("NOT_FOUND", `class ${nid} has no member ${ref}`, [`Run \`${IG} members ${group.id}${here}\` for the group's members`]);
            if (!m.sections.includes(group.id)) fail("NOT_FOUND", `${g.emailOf(m)} is not in the group "${group.name}"`, [`Run \`${IG} members ${group.id}${here}\` for the group's members`]);
            return [m.id, m] as const;
          }),
      ).values(),
    ];
    const inst = all.filter((m) => !isStudent(m) && m.sections.includes(group.id));
    const allInstructors = inst.length > 0 && inst.every((m) => chosen.some((c) => c.id === m.id));
    const self = chosen.some((m) => m.id === v.me);
    const keys = chosen.map((m) => ({ key: g.emailOf(m), ref: m.id }));
    return {
      target: `class ${nid}: ${MANAGE}, group "${group.name}" (${group.id})`,
      effect: `remove ${plural(chosen.length, "member")} from the group "${group.name}": ${chosen.map((m) => (m.name ? `${m.name} (${g.emailOf(m)}, ${m.role})` : `${g.emailOf(m)} (${m.role})`)).join("; ")}.${allInstructors ? ` The page asks first: ${REMOVE_ALL_INSTRUCTORS}` : ""}${self ? " This is the signed-in account: it no longer reads or posts in the group (\"Students and instructors need to be in a group to post to it or read posts in it.\")" : ""}`,
      operation: "instr-groups-members",
      input: { body: { nid, section: group.id, remove_ids: chosen.map((m) => m.id) } },
      done: `removed ${chosen.map((m) => g.emailOf(m)).join(", ")} from the group "${group.name}"`,
      after: (answer) => {
        const after = rosterIn(answer);
        return after ? memberState(after, group, keys) : undefined;
      },
      ...firstThen(memberState(all, group, keys), async () => memberState(await classMembers(nid), group, keys)),
      noop: () => undefined,
      check: `${IG} members ${group.id}${here}`,
      help: [`Run \`${IG} members ${group.id}${here}\` to see the group`, `Run \`${IG} members-add ${group.id} ${chosen.map((m) => g.emailOf(m)).join(" ")} --as <student|instructor>${here}\` to add them again`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Create groups from a CSV file

const csv = defineWrite(api, {
  spec: {
    path: "instr-groups csv",
    summary: "Create groups and assign members from a CSV file (Create Groups, \"Create groups from a CSV file\", Upload CSV, \"Confirm group assignments\")",
    positionals: [{ name: "file", desc: "The file: one line per member, `email,group,group...` (a first cell without \"@\" is skipped, as a header)", required: true }],
    flags: [CLASS_FLAG, { name: "mode", type: "string", value: "<update|create>", choices: ["update", "create"], desc: "update: \"Update existing groups and group assignments\" (the default); create: \"Create new groups and group assignments (resets all existing groups and group assignments)\"" }],
    examples: [`${IG} csv groups.csv --dry-run`, `${IG} csv groups.csv --mode create --dry-run --class <id>`],
    notes: [
      "Requests: the Manage Class page and the roster (at the same time), then every change at once (network.set_users_to_sections {nid, class_sections: {allow_enroll: 0, section_list}, diffs: [{id, add, del}]}), then the page and the roster again. --dry-run reads the two and sends nothing",
      "The page reads the file in the browser and shows \"Please review and confirm group assignments\" first: the effect line is that review",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const path = String(parsed.positionals[0] ?? "");
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      return usage(`Failed to load file data: cannot read ${path}`, ["Give the path of a CSV file"]);
    }
    const createMode = flagString(parsed, "mode") === "create";
    const [v, all] = await Promise.all([g.readClass(nid), classMembers(nid)]);
    const imp = g.readImport(v, all, text, createMode);
    if (!imp.diffs.length && !imp.newGroups.length && !imp.removedGroups.length) usage(`${path} names no member of class ${nid}: nothing to assign${imp.notEnrolled.length ? ` (not in the class: ${imp.notEnrolled.join(", ")})` : ""}`, [`Run \`${BIN} instr-roster students${here}\` for the class's members`]);
    const emails = [...new Set(imp.changes.map((one) => one.email))];
    const state = (sections: g.ClassView, roster: Member[]): State => {
      const out = g.listState(sections);
      for (const email of emails) {
        const m = g.findMember(roster, email);
        out[email] = m && m.sections.length ? m.sections.map((id) => sections.sections.find((one) => one.id === id)?.name ?? id).join(", ") : "no group";
      }
      return out;
    };
    const more = (list: string[]): string => (list.length > 10 ? `${list.slice(0, 10).join(", ")} and ${list.length - 10} more` : list.join(", "));
    const review = [
      imp.newGroups.length ? `groups added: ${quoted(imp.newGroups)}` : "",
      imp.removedGroups.length ? `groups removed: ${quoted(imp.removedGroups)}` : "",
      ...imp.changes.map((one) => `${one.email}: ${[one.add.length ? `joins ${quoted(one.add)}` : "", one.del.length ? `leaves ${quoted(one.del)}` : ""].filter(Boolean).join(", ") || "no change"}`),
      imp.notEnrolled.length ? `not in the class, skipped: ${more(imp.notEnrolled)}` : "",
      imp.missingStudents.length ? `students the file leaves out: ${more(imp.missingStudents)}` : "",
      createMode && imp.missingInstructors.length ? `instructors the file leaves out, put in every group: ${imp.missingInstructors.map((m) => g.emailOf(m)).join(", ")}` : "",
      g.allows(v) ? "the page sends allow_enroll 0: \"Allow students to join groups:\" becomes No" : "",
    ].filter(Boolean);
    return {
      target: `class ${nid}: ${SECTION}, Create groups from a CSV file (${createMode ? "Create new groups and group assignments (resets all existing groups and group assignments)" : "Update existing groups and group assignments"})`,
      effect: `${createMode ? "Review group assignments:" : "Review group assignment changes:"} ${review.join("; ")}`,
      operation: "instr-groups-import",
      input: { body: { nid, class_sections: { allow_enroll: 0, section_list: imp.sectionList.map((one) => ({ id: one.id, name: one.name })) }, diffs: imp.diffs } },
      done: `saved the group assignments of ${path} in class ${nid}`,
      ...firstThen(state(v, all), async () => {
        const [after, roster] = await Promise.all([g.readClass(nid), classMembers(nid)]);
        return state(after, roster);
      }),
      noop: () => undefined,
      check: `${IG} list${here}`,
      help: [`Run \`${IG} list${here}\` to see the groups`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// The teammate-search post: its audience and its requests

const POST_FLAG = { name: "post", type: "string" as const, value: "<@nr|id>", desc: "The teammate-search post (default: the note titled \"Search for Teammates!\" that Piazza puts in every class)" };

const visibility = defineWrite(api, {
  spec: {
    path: "instr-groups teammates-visibility",
    summary: "Make the teammate-search post public or private (post \"Search for Teammates!\", Instructors: Make Post Public / Make Post Private)",
    positionals: [{ name: "audience", desc: "public: the whole class sees the post; private: instructors only", required: true }],
    flags: [CLASS_FLAG, POST_FLAG],
    examples: [`${IG} teammates-visibility public --dry-run`, `${IG} teammates-visibility private --post @5 --class <id>`],
    notes: [
      "Requests: the Manage Class page and the class feed (at the same time; 170 posts a page, as the page loads them), then content.make_public {cid} or content.make_private {cid}, then the feed again. --dry-run reads and sends nothing",
      "The post's audience is read from the feed (its feed_groups): no post is opened, so nothing becomes read",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const choice = String(parsed.positionals[0] ?? "").toLowerCase();
    if (choice !== "public" && choice !== "private") usage(`say public or private, not "${choice}"`, [`Run \`${IG} teammates-visibility public${here}\` or \`${IG} teammates-visibility private${here}\``]);
    const ref = flagString(parsed, "post");
    const [, found] = await Promise.all([g.readClass(nid), g.teammatePost(nid, ref, here)]);
    const post = found.post;
    const pub = choice === "public";
    const word = (p: g.FeedPost): State => ({ audience: g.audience(p, nid) });
    return {
      target: `post @${post.nr} "${post.subject}" (${post.id}) of class ${nid}, Instructors`,
      effect: pub
        ? `Make Post Public: every student of the class sees the post and can post requests ("If you anticipate your students needing to find teammates for project work, make this post public.")`
        : "Make Post Private: only instructors see the post and its requests",
      operation: pub ? "instr-groups-make-public" : "instr-groups-make-private",
      input: { body: { cid: post.id } },
      done: `made post @${post.nr} ${choice}`,
      ...firstThen(word(post), async () => word((await g.teammatePost(nid, post.id, here)).post)),
      noop: (before) => (before.audience?.startsWith(choice) ? `post @${post.nr} is already ${choice} (${before.audience})` : undefined),
      check: `${BIN} class-extra teammates${here}`,
      help: [`Run \`${IG} teammates-visibility ${pub ? "private" : "public"} --post ${post.id}${here}\` to put it back`],
    };
  },
});

const closeAll = defineWrite(api, {
  spec: {
    path: "instr-groups teammates-close-all",
    summary: "Mark every teammate-search request closed (post \"Search for Teammates!\", Instructors: \"You can mark all open requests as closed.\", Mark all requests as closed)",
    flags: [CLASS_FLAG],
    examples: [`${IG} teammates-close-all --dry-run`, `${IG} teammates-close-all --class <id>`],
    notes: [
      "Requests: the Manage Class page and the requests (at the same time), then network.close_all_groups {network_id}, whose answer is every request after it; none open sends nothing. --dry-run reads and sends nothing",
      "Only a request's author has its Open/Closed switch: the help lines say how to reopen the account's own requests; the others stay closed until their authors reopen them",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const [v, before] = await Promise.all([g.readClass(nid), api.call("instr-groups-requests", { body: { network_id: nid } }).then(g.requestsOf)]);
    const open = before.filter(g.isOpen);
    const mine = open.filter((raw) => str(raw.user_id) === v.me);
    const theirs = open.length - mine.length;
    return {
      target: `the teammate-search requests of class ${nid} (post "Search for Teammates!", Instructors)`,
      effect: `mark ${plural(open.length, "open request")} closed${open.length ? `: ${open.map((raw) => `${str(raw._id)} (${str(raw.name) || "-"})`).join(", ")}` : ""}.${theirs ? ` ${plural(theirs, "of them is", "of them are")} not the account's: only the author can open it again` : ""}`,
      operation: "instr-groups-close-all",
      input: { body: { network_id: nid } },
      done: `closed every open teammate-search request of class ${nid}`,
      after: (answer) => (Array.isArray(dict(answer).groups) ? g.requestState(g.requestsOf(answer)) : undefined),
      ...firstThen(g.requestState(before), async () => g.requestState(g.requestsOf(await api.call("instr-groups-requests", { body: { network_id: nid } })))),
      noop: () => (open.length ? undefined : `no teammate-search request of class ${nid} is open`),
      check: `${BIN} class-extra teammates${here}`,
      help: [
        ...mine.map((raw) => `Run \`${BIN} class-extra teammate-status ${str(raw._id)} open${here}\` to open the account's request ${str(raw._id)} again`),
        ...(theirs ? [`${plural(theirs, "other request")} can be opened again only by ${theirs === 1 ? "its author" : "their authors"} (the page gives instructors no switch)`] : []),
      ],
    };
  },
});

const group: Group = {
  name: "instr-groups",
  summary: "Class groups of Manage Class (instructors): the groups with their members, creating, renaming and deleting them, who may join, adding and removing members, groups from a CSV file, and the instructors' box of the teammate-search post",
  subcommands: {
    list,
    members,
    create,
    rename,
    delete: remove,
    "allow-join": allowJoin,
    "members-add": membersAdd,
    "members-remove": membersRemove,
    csv,
    "teammates-visibility": visibility,
    "teammates-close-all": closeAll,
  },
  fallback: "list",
};

export default group;
