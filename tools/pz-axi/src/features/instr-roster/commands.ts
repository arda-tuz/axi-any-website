import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  asOf,
  defineWrite,
  fail,
  flagList,
  flagString,
  formatBytes,
  listView,
  preview,
  safeFilename,
  splitExt,
  str,
  usage,
  view,
  type Command,
  type FlagSpec,
  type Group,
  type Parsed,
  type State,
  type WritePlan,
} from "axi-site-kit";
import { manageTabs, manageUrl } from "../../around.ts";
import { readClass, settingSave, type ClassView } from "../../manage-class.ts";
import { isStudent, members, membersOf, type Member } from "../../members.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import * as r from "./roster.ts";

/**
 * Enroll Students and Enroll Instructors of Manage Class: the two rosters as the page lists them,
 * the CSV download, the estimated class size, and every enrolment change the page makes.
 *
 * - `students` and `instructors` are two requests at the same time (the Manage Class page and
 *   `network.get_all_users`); `download` is one. They change nothing.
 * - Every roster change is the class's partial `network.update`, whose answer is the roster after it:
 *   the plan reads the page and the roster (two requests at the same time; on `--dry-run` too, which
 *   then sends nothing), the change is sent once, and the state after comes from its answer. Adding an
 *   address sends that person Piazza's welcome email at once; the page asks nothing first.
 * - `estimate` is the bar's Edit: the class is read again after it (the answer has no estimate).
 * - The page's rules are kept: its parsing of pasted text and files into addresses, its alerts, its
 *   confirmations (in the effect line), no enrolment form while LMS roster sync is on.
 */

const IR = `${BIN} instr-roster`;
const inClass = (parsed: Parsed): string => (flagString(parsed, "class") ? ` --class ${classOf(parsed).value}` : "");
const SECTION_STUDENTS = "Enroll Students";
const SECTION_INSTRUCTORS = "Enroll Instructors";

const SORT_FLAG: FlagSpec = { name: "sort", type: "string", value: "<last|first>", choices: ["last", "first"], desc: "last: the page's order, names shown \"Last, First\" (default); first: Sort by First Name" };
const FILE_FLAG: FlagSpec = { name: "file", type: "string", value: "<path>", desc: "\"upload a file\": read the addresses from this file (a CSV or any text; the page parses out every address)" };
const MEMBER_ARG = (who: string) => ({ name: "member", desc: `A ${who}: an email address or the user id, as \`instr-roster ${who === "student" ? "students" : "instructors"}\` lists them; several may be named`, required: true, variadic: true });

const rosterNow = async (nid: string): Promise<{ v: ClassView; all: Member[] }> => {
  const [v, all] = await Promise.all([readClass(nid, "Enroll Students, Enroll Instructors"), members(nid)]);
  return { v, all };
};
const classLine = (v: ClassView): string => `${str(v.network.course_number)}: ${str(v.network.name)}`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** What one address is in the class: the words of the states before and after a roster change. */
const NOT_IN = "not in the class";
function standing(member: Member | undefined): string {
  if (!member) return NOT_IN;
  if (isStudent(member)) return member.name ? "student" : "student (not activated)";
  return member.role || "instructor";
}

function noSync(v: ClassView, nid: string): void {
  if (r.rosterSync(v.network)) fail("FORBIDDEN", `class ${nid} syncs its roster from the LMS: "${r.LTI_ONLY}"`, [`Run \`${BIN} instr-class settings --class ${nid}\` to see the LMS link of the class`]);
}

/** The addresses a command was given: pasted (the arguments, parsed as the page parses its box) or a file ("upload a file"). */
function addressesOf(parsed: Parsed): { emails: string[]; file: boolean } {
  const file = flagString(parsed, "file");
  const typed = parsed.positionals.map(String);
  if (file !== undefined && typed.length) usage("give the addresses as arguments or with --file, not both");
  if (file === undefined) {
    const emails = r.parseEmails(typed.join(" "));
    if (!emails.length) usage(r.NO_EMAILS, [`Run \`${IR} enroll <address>...\` or \`${IR} enroll --file <path>\``]);
    return { emails, file: false };
  }
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    fail("IO_ERROR", `cannot read the file ${file}: ${(error as Error).message}`, ["Check the path and try again"]);
  }
  const emails = r.parseEmails(text);
  if (!emails.length) usage(r.FILE_NO_EMAILS, ["The page reads every email address in the file, in any format"]);
  return { emails, file: true };
}

/** The state of some addresses in a roster answer, for before and after. */
const standingOf = (emails: string[], list: Member[]): State => Object.fromEntries(emails.map((a) => [a, standing(r.memberOf(list, a))]));

/** A roster change: its state before is the plan's own read, after it the change's answer (the roster). */
function rosterChange(nid: string, all: Member[], keys: (list: Member[]) => State, plan: Omit<WritePlan, "operation" | "read" | "after"> & { operation?: string }): WritePlan {
  return {
    ...plan,
    operation: plan.operation ?? "class-update",
    first: keys(all),
    read: async () => keys(await members(nid)),
    after: (answer) => (Array.isArray(answer) ? keys(membersOf(answer)) : undefined),
  };
}

// ---------------------------------------------------------------------------------------------
// The two rosters (read)

function rosterRead(kind: "students" | "instructors"): Command {
  const studentsList = kind === "students";
  return {
    spec: {
      path: `instr-roster ${kind}`,
      screen: "list",
      summary: studentsList
        ? "Students Roster of a class (Manage Class, Enroll Students): \"N enrolled out of M (estimated)\", every student in the page's order with the address, and who has not activated an account"
        : "Instructor Roster of a class (Manage Class, Enroll Instructors): \"N Currently Enrolled\", every professor and TA in the page's order with the address and role",
      flags: [CLASS_FLAG, SORT_FLAG],
      examples: [`${IR} ${kind}`, `${IR} ${kind} --sort first --class <id>`],
      notes: ["Two requests at the same time: the Manage Class page and the class's members (network.get_all_users); it changes nothing", "A name appears once the account is activated; until then the page lists the address alone"],
    },
    run: async (parsed) => {
      const nid = classOf(parsed).value;
      const here = inClass(parsed);
      const first = flagString(parsed, "sort") === "first";
      const { v, all } = await rosterNow(nid);
      const list = r.pageOrder(all.filter((m) => (studentsList ? isStudent(m) : !isStudent(m))), first);
      const sync = r.rosterSync(v.network);
      const unreg = studentsList ? list.filter((m) => !m.name).length : 0;
      const does = studentsList
        ? [
            `Run \`${IR} enroll <address>...${here}\` to enrol students (each gets a welcome email at once), \`${IR} add-drop --file <roster>${here}\` to compare a roster with the class first`,
            ...(unreg ? [`Run \`${IR} resend-activation${here}\` to send the welcome email again to the ${unreg === 1 ? "student who has" : `${unreg} students who have`} not activated`] : []),
            `Run \`${IR} download --out <folder>${here}\` for the roster as CSV, \`${IR} estimate <n>${here}\` to change the estimated class size`,
          ]
        : [`Run \`${IR} enroll-instructors --professor <address,...> --ta <address,...>${here}\` to enrol professors or TAs (each gets a welcome email at once)`];
      const remove = studentsList ? "remove" : "remove-instructor";
      return listView({
        name: kind,
        noun: studentsList ? "student" : "instructor",
        view: view(`${studentsList ? "Students Roster" : "Instructor Roster"} of class ${nid}`, first ? "sorted by first name (Sort by First Name)" : "the page's order: by last name, names shown \"Last, First\""),
        page: manageUrl(nid),
        tabs: manageTabs(parsed, studentsList ? "Enroll Students" : "Enroll Instructors"),
        open: `nothing: the page shows no more of a member than the row${sync ? "" : `; \`${IR} ${remove} <id>${here}\` un-enrolls one`}`,
        rows: list.map((m) => ({ id: m.id, name: m.shown || "-", email: m.email, ...(studentsList ? { activated: m.name ? "yes" : "no" } : { role: m.role }) })),
        total: list.length,
        offset: 0,
        emptyScope: `in class ${nid}`,
        extra: {
          class: classLine(v),
          enrolled: studentsList ? r.enrolledBar(list.length, v.network.enrollment) : r.currentlyEnrolled(list.length),
          enrolment: `${studentsList ? r.STUDENT_HELPER : r.INSTRUCTOR_HELPER} ${sync ? r.LTI_ONLY : r.WELCOME}`,
          about: `${studentsList ? r.STUDENTS_ABOUT : r.INSTRUCTORS_ABOUT} ${r.ACTIVATED}`,
          ...(unreg ? { not_activated: `${r.notActivated(unreg)} Resend activation email?` } : {}),
        },
        help: sync ? ["The roster comes from the LMS: the page has no enrolment form and the lists cannot be edited"] : does,
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Download Roster as CSV (read)

/** The fields of one CSV line (double quotes around a field that holds a comma). */
function csvFields(line: string): string[] {
  const fields: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      fields.push(cur);
      cur = "";
    } else cur += ch;
  }
  fields.push(cur);
  return fields;
}

const CSV_HEADER = "name,email,role,groups";

/** A free name in the folder, as a browser names a second download: "roster (1).csv". */
function freeName(dir: string, name: string, text: string): { path: string; exists: boolean } {
  const [base, ext] = splitExt(name);
  for (let n = 0; ; n++) {
    const path = join(dir, n === 0 ? name : `${base} (${n})${ext}`);
    if (!existsSync(path)) return { path, exists: false };
    if (readFileSync(path, "utf8") === text) return { path, exists: true };
  }
}

const download: Command = {
  spec: {
    path: "instr-roster download",
    screen: { none: "a CSV file saved into a folder: `instr-roster students` is the screen it comes from" },
    summary: "Download Roster as CSV (Students Roster): the class's members as a CSV file (name, email, role, groups), saved under the site's file name",
    flags: [CLASS_FLAG, { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }, SORT_FLAG],
    examples: [`${IR} download --out ./roster`, `${IR} download --sort first --class <id>`],
    notes: [
      "One request (GET /download_roster/<id>, with ?order=lastname unless --sort first, as the page's link); it changes nothing",
      "A file is never overwritten: the same file again is `exists`, a different one is saved as \"<name> (1).csv\", as a browser does",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const first = flagString(parsed, "sort") === "first";
    const outDir = resolve(flagString(parsed, "out") ?? ".");
    const { data, response } = await api.client().exchange("instr-roster-csv", { path: { nid }, ...(first ? {} : { query: { order: "lastname" } }) });
    const text = String(data ?? "");
    if (!text.startsWith(CSV_HEADER)) {
      fail(site.errorCode, `${site.name} answered the roster download of class ${nid} with something that is not the roster (it starts "${preview(text.replace(/\s+/g, " "), 60)}")`, [`Run \`${IR} students${here}\` to see the roster`, "The account may not teach this class"]);
    }
    const disposition = /filename="?([^";]+)"?/i.exec(response.headers["content-disposition"] ?? "");
    const name = safeFilename(disposition?.[1] ?? `roster-${nid}.csv`, `roster-${nid}.csv`);
    try {
      mkdirSync(outDir, { recursive: true });
    } catch (error) {
      fail("IO_ERROR", `cannot make the folder ${outDir}: ${(error as Error).message}`, ["Check the path and try again"]);
    }
    const spot = freeName(outDir, name, text);
    if (!spot.exists) {
      try {
        writeFileSync(spot.path, text, { flag: "wx", mode: 0o644 });
      } catch (error) {
        fail("IO_ERROR", `cannot write ${spot.path}: ${(error as Error).message}`, ["Check the folder and try again"]);
      }
    }
    const rows = text.split(/\r?\n/).slice(1).filter((line) => line.trim()).map(csvFields);
    const roles = new Map<string, number>();
    for (const row of rows) roles.set(row[2] ?? "", (roles.get(row[2] ?? "") ?? 0) + 1);
    return {
      view: view(`Students Roster of class ${nid} as CSV`, first ? "sorted by first name" : "sorted by last name (order=lastname)"),
      as_of: asOf(),
      result: spot.exists ? "already downloaded: the same file is in the folder (no-op)" : "saved",
      file: spot.path,
      size: formatBytes(Buffer.byteLength(text)),
      columns: CSV_HEADER,
      rows: rows.length ? `${plural(rows.length, "member")}: ${[...roles].map(([role, n]) => `${n} ${role || "(no role)"}`).join(", ")}` : "0 members",
      help: [`Run \`${IR} students${here}\` and \`${IR} instructors${here}\` for the rosters as the page lists them`],
    };
  },
};

// ---------------------------------------------------------------------------------------------
// The estimated class size (write)

const estimate = defineWrite(api, {
  spec: {
    path: "instr-roster estimate",
    summary: "Set the estimated class size (Students Roster, \"N enrolled out of M (estimated)\", Edit, Ok)",
    positionals: [{ name: "size", desc: "The estimated number of students: a whole number, at least 1", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IR} estimate 40 --dry-run`, `${IR} estimate 40 --class <id>`],
    notes: ["Three requests: the class, the save (network.update {id, enrollment}), the class again; the same size is a no-op after the first. --dry-run reads the class too", "The page turns an empty box or 0 into 1; here they are refused"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const text = String(parsed.positionals[0] ?? "");
    if (!/^\d+$/.test(text) || Number(text) < 1) usage(`the estimated class size is a whole number of at least 1, not '${text}'`);
    const size = Number(text);
    const v = await readClass(nid, "Enroll Students, Enroll Instructors");
    const old = v.network.enrollment;
    return settingSave({
      nid,
      view: v,
      params: { enrollment: size },
      target: `class ${nid}: Students Roster, the estimated class size`,
      effect: `set the estimated class size to ${size} (the bar then reads "N enrolled out of ${size} (estimated)")`,
      done: `set the estimated class size of class ${nid} to ${size}`,
      state: (now) => ({ estimated_class_size: now.network.enrollment === undefined || now.network.enrollment === null ? "(none)" : String(now.network.enrollment) }),
      sets: { estimated_class_size: String(size) },
      noop: (before) => (before.estimated_class_size === String(size) ? `the estimated class size of class ${nid} is already ${size}` : undefined),
      check: `${IR} students${here}`,
      help: typeof old === "number" ? [`Run \`${IR} estimate ${old}${here}\` to put back ${old}`] : [],
    });
  },
});

// ---------------------------------------------------------------------------------------------
// Enroll Students: Add Students, upload a file, Enable Add/Drop (write)

const enroll = defineWrite(api, {
  spec: {
    path: "instr-roster enroll",
    summary: "Enrol students by email address (Enroll Students, Add Students) or from a file (\"upload a file\"): each address gets Piazza's welcome email at once",
    positionals: [{ name: "address", desc: "Email addresses, in any format (the page parses them out of whatever is pasted)", variadic: true }],
    flags: [CLASS_FLAG, FILE_FLAG],
    examples: [`${IR} enroll deneme@example.com --dry-run`, `${IR} enroll --file roster.csv --dry-run`],
    notes: [
      "Requests: the class page and the roster (at the same time), then the enrolment (network.update {id, no_downgrade: true, add_students: \"a,b\"}), whose answer is the roster after it. --dry-run reads the two and sends nothing",
      `The page sends it at the first click, with no confirmation: "${r.WELCOME}" An address that is already an instructor stays one (no_downgrade); every address already in the class is a no-op`,
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const { emails, file } = addressesOf(parsed);
    const { v, all } = await rosterNow(nid);
    noSync(v, nid);
    const fresh = emails.filter((a) => !r.memberOf(all, a));
    return rosterChange(nid, all, (list) => standingOf(emails, list), {
      target: `class ${nid}: ${SECTION_STUDENTS}${file ? ", upload a file" : ", Add Students"}`,
      effect: `enrol ${plural(emails.length, "address", "addresses")} as students: ${emails.join(", ")}${fresh.length ? ` (${fresh.length} not in the class yet)` : ""}. ${r.WELCOME} The page sends this at the first click, with no confirmation`,
      input: { body: { id: nid, no_downgrade: true, add_students: emails.join(",") } },
      done: `enrolled ${emails.join(", ")} in class ${nid}: "${file ? r.UPLOAD_DONE : r.INVITES_SENT}"`,
      noop: (before) => (emails.every((a) => before[a] !== NOT_IN) ? `every address is already in class ${nid}: ${emails.map((a) => `${a} (${before[a]})`).join(", ")}` : undefined),
      check: `${IR} students${here}`,
      help: [`Run \`${IR} students${here}\` to see the roster`, `Run \`${IR} remove <address>...${here}\` to un-enroll a student (the welcome email is sent already)`],
    });
  },
});

const DROP_TOKEN = "<the drop list the site answers>";
const ADD_TOKEN = "<the add list the site answers>";

const addDropCheck = defineWrite(api, {
  spec: {
    path: "instr-roster add-drop",
    summary: "Enable Add/Drop, then Add/Drop Students (or upload a file): the site compares the roster pasted or uploaded with the class's students and answers which addresses it would add and which students it would drop; nothing is enrolled or dropped until `add-drop-confirm`",
    positionals: [{ name: "address", desc: "The class's whole roster as email addresses, in any format", variadic: true }],
    flags: [CLASS_FLAG, FILE_FLAG],
    examples: [`${IR} add-drop --file roster.csv --dry-run`, `${IR} add-drop a@example.com b@example.com --dry-run`],
    notes: [
      "Requests: the class page and the roster (at the same time), then the comparison (network.update {id, add_drop: true, no_downgrade: true, add_students}); its answer is the two lists. --dry-run reads the two and sends nothing",
      `"${r.ADD_DROP_HELPER}" The page then opens the confirmation: "${r.ADD_DROP_TITLE}"`,
    ],
  },
  noDiff: "it only compares and changes no student: its answer is the difference",
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const { emails, file } = addressesOf(parsed);
    const { v } = await rosterNow(nid);
    noSync(v, nid);
    return {
      target: `class ${nid}: ${SECTION_STUDENTS}, Enable Add/Drop${file ? ", upload a file" : ""}`,
      effect: `compare ${plural(emails.length, "address", "addresses")} with the students of class ${nid}: the site answers who would be added and who dropped (the page's next step, "${r.ADD_DROP_TITLE}", is \`add-drop-confirm\`)`,
      operation: "instr-roster-add-drop-check",
      input: { body: { id: nid, add_drop: true, no_downgrade: true, add_students: emails.join(",") } },
      done: `compared ${plural(emails.length, "address", "addresses")} with the roster of class ${nid}`,
      after: (answer) => {
        if (!Array.isArray(answer)) return undefined;
        const [add, drop] = [answer[0], answer[1]].map((one) => (Array.isArray(one) ? one.map(String) : []));
        const drops = (drop ?? []).map((one) => one.split(",")).sort((a, b) => ((a[1] ?? "") > (b[1] ?? "") ? 1 : -1));
        return {
          would_add: add?.length ? [...add].sort().join(", ") : "nobody",
          would_drop: drops.length ? drops.map(([id, email]) => `${email} (${id})`).join(", ") : "nobody",
        };
      },
      check: `${IR} students${here}`,
      help: [`Run \`${IR} add-drop-confirm --add ${ADD_TOKEN} --drop ${DROP_TOKEN}${here}\` to add and drop them, leaving out any you would not ("Add/drop selected students")`],
    };
  },
});

/** The confirm line with the lists the site answered (the page selects every entry). */
const addDrop: Command = {
  spec: addDropCheck.spec,
  run: async (parsed) => {
    const out = await addDropCheck.run(parsed);
    const rows = Array.isArray(out.changed) ? (out.changed as Array<Record<string, unknown>>) : [];
    const after = (what: string): string => str(rows.find((row) => row.what === what)?.after);
    const add = after("would_add");
    const drop = after("would_drop");
    if (Array.isArray(out.help) && add) {
      const adds = add === "nobody" ? "" : add.split(", ").join(",");
      const drops = drop === "nobody" ? "" : drop.split(", ").map((one) => /\(([^)]+)\)$/.exec(one)?.[1] ?? one).join(",");
      out.help = (out.help as string[]).map((line) => (adds || drops ? line.replace(` --add ${ADD_TOKEN}`, adds ? ` --add ${adds}` : "").replace(` --drop ${DROP_TOKEN}`, drops ? ` --drop ${drops}` : "") : `Nothing to add or drop: the roster matches the class's students`));
    }
    return out;
  },
};

const addDropConfirm = defineWrite(api, {
  spec: {
    path: "instr-roster add-drop-confirm",
    summary: "Add/drop selected students (the Add/Drop confirmation): enrol the addresses and un-enroll the students in one request; each added address gets the welcome email at once",
    flags: [
      CLASS_FLAG,
      { name: "add", type: "list", value: "<address,...>", desc: "The addresses to add (Add Students), as `add-drop` listed them" },
      { name: "drop", type: "list", value: "<member,...>", desc: "The students to drop (Drop Students): addresses or user ids, as `add-drop` listed them" },
    ],
    examples: [`${IR} add-drop-confirm --add a@example.com --drop kfake0001 --dry-run`],
    notes: ["Requests: the class page and the roster (at the same time), then the change (network.update {id, no_downgrade: true, add_students, remove_users: [id]}), whose answer is the roster after it. --dry-run reads the two and sends nothing", `Afterwards the page says "${r.ADD_DROP_DONE(0, 0).replace(/0/g, "N")}"`],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const adds = r.parseEmails(flagList(parsed, "add").join(" "));
    const dropRefs = flagList(parsed, "drop");
    if (!adds.length && !dropRefs.length) usage("say whom to add (--add) or drop (--drop)", [`Run \`${IR} add-drop --file <roster>${here}\` to have the site compare a roster with the class first`]);
    const { v, all } = await rosterNow(nid);
    noSync(v, nid);
    const drops = dropRefs.map((ref) => {
      const m = r.findMember(all, ref);
      if (!m) return fail("NOT_FOUND", `class ${nid} has no member ${ref}`, [`Run \`${IR} students${here}\` for its students`]);
      if (!isStudent(m)) return usage(`${ref} is an instructor of class ${nid} (${m.role}): Add/Drop drops students only`);
      return m;
    });
    const watched = [...adds, ...drops.map((m) => m.addresses[0] ?? m.id)];
    const keys = (list: Member[]): State => ({ ...standingOf(adds, list), ...Object.fromEntries(drops.map((m) => [m.addresses[0] ?? m.id, standing(list.find((one) => one.id === m.id))])) });
    return rosterChange(nid, all, keys, {
      target: `class ${nid}: ${SECTION_STUDENTS}, Add/Drop`,
      effect: `add ${plural(adds.length, "student")}${adds.length ? ` (${adds.join(", ")})` : ""} and drop ${plural(drops.length, "student")}${drops.length ? ` (${drops.map((m) => m.email).join("; ")})` : ""} ("Add/drop selected students"). ${adds.length ? r.WELCOME : ""}`.trim(),
      input: { body: { id: nid, no_downgrade: true, add_students: adds.join(","), remove_users: drops.map((m) => m.id) } },
      done: r.ADD_DROP_DONE(adds.length, drops.length),
      noop: (before) => (adds.every((a) => before[a] !== NOT_IN) && drops.every((m) => before[m.addresses[0] ?? m.id] === NOT_IN) ? `class ${nid} already reads so: ${watched.map((a) => `${a} (${before[a]})`).join(", ")}` : undefined),
      check: `${IR} students${here}`,
      help: [`Run \`${IR} students${here}\` to see the roster`],
    });
  },
});

// ---------------------------------------------------------------------------------------------
// Un-enroll selected students / instructors (write)

function removeCommand(kind: "student" | "instructor"): Command {
  const studentsList = kind === "student";
  const path = studentsList ? "instr-roster remove" : "instr-roster remove-instructor";
  return defineWrite(api, {
    spec: {
      path,
      summary: studentsList ? "Un-enroll selected students (Students Roster, select, \"Un-enroll selected student(s)\")" : "Un-enroll selected instructors (Instructor Roster, select, \"Un-enroll selected instructor(s)\"); un-enrolling the account itself takes Manage Class away from it",
      positionals: [MEMBER_ARG(kind)],
      flags: [CLASS_FLAG],
      examples: [`${BIN} ${path} deneme@example.com --dry-run`, `${BIN} ${path} <id> --class <id>`],
      notes: [
        "Requests: the class page and the roster (at the same time), then the change (network.update {id, remove_users: [id]}), whose answer is the roster after it. --dry-run reads the two and sends nothing",
        `Selecting every ${kind} makes the page ask first: "${studentsList ? r.UNENROLL_ALL_STUDENTS : r.UNENROLL_ALL_INSTRUCTORS}" That question is in the effect line`,
      ],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const here = inClass(parsed);
      const { v, all } = await rosterNow(nid);
      if (r.rosterSync(v.network)) fail("FORBIDDEN", `class ${nid} syncs its roster from the LMS: the page's lists cannot be edited ("${r.LTI_ONLY}")`);
      const pool = all.filter((m) => (studentsList ? isStudent(m) : !isStudent(m)));
      const chosen = parsed.positionals.map(String).map((ref) => {
        const m = r.findMember(all, ref);
        if (!m) return fail("NOT_FOUND", `class ${nid} has no member ${ref}`, [`Run \`${IR} ${studentsList ? "students" : "instructors"}${here}\` for its ${studentsList ? "students" : "instructors"}`]);
        if (isStudent(m) !== studentsList) return usage(`${ref} is ${studentsList ? `an instructor (${m.role})` : "a student"} of class ${nid}: use \`${studentsList ? `${IR} remove-instructor` : `${IR} remove`}\``);
        return m;
      });
      const ids = [...new Set(chosen.map((m) => m.id))];
      const named = ids.map((id) => chosen.find((m) => m.id === id) as Member);
      const label = (m: Member): string => m.addresses[0] ?? m.id;
      const allOfThem = ids.length === pool.length;
      const me = str(v.user.id);
      const self = named.some((m) => m.id === me);
      const keys = (list: Member[]): State => Object.fromEntries(named.map((m) => [label(m), standing(list.find((one) => one.id === m.id))]));
      const ask = allOfThem ? ` The page asks first: "${studentsList ? r.UNENROLL_ALL_STUDENTS : r.UNENROLL_ALL_INSTRUCTORS}"` : "";
      return rosterChange(nid, all, keys, {
        target: `class ${nid}: ${studentsList ? `${SECTION_STUDENTS}, Students Roster` : `${SECTION_INSTRUCTORS}, Instructor Roster`}`,
        effect: `un-enroll ${plural(ids.length, kind)} from class ${nid}: ${named.map((m) => (m.name ? `${m.name} (${m.email})` : m.email)).join("; ")}.${ask}${self ? " This is the signed-in account: it stops being an instructor of the class and loses Manage Class" : ""}`,
        input: { body: { id: nid, remove_users: ids } },
        done: `un-enrolled ${named.map(label).join(", ")} from class ${nid}`,
        noop: (before) => (named.every((m) => before[label(m)] === NOT_IN) ? `none of them is in class ${nid}` : undefined),
        check: `${IR} ${studentsList ? "students" : "instructors"}${here}`,
        help: [studentsList ? `Run \`${IR} enroll <address>...${here}\` to enrol a student again (Piazza sends the welcome email again)` : `Run \`${IR} enroll-instructors --professor <address> --ta <address>${here}\` to enrol an instructor again`],
      });
    },
  });
}

// ---------------------------------------------------------------------------------------------
// Resend activation email? (write)

const resend = defineWrite(api, {
  spec: {
    path: "instr-roster resend-activation",
    summary: "Send Piazza's welcome email again to every student who has not activated an account (Students Roster, \"Resend activation email?\", Yes)",
    flags: [CLASS_FLAG],
    examples: [`${IR} resend-activation --dry-run`, `${IR} resend-activation --class <id>`],
    notes: [
      "Requests: the class page and the roster (at the same time), then the request (network.resend_activate {id}); the site's answer says nothing more, so the output is `accepted`. --dry-run reads the two and sends nothing",
      "The page shows the link only while a student has not activated; here that is refused the same way",
    ],
  },
  noDiff: `it sends emails and changes nobody's entry: \`${BIN} instr-roster students\` shows who has activated since`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const { all } = await rosterNow(nid);
    const waiting = all.filter((m) => isStudent(m) && !m.name);
    if (!waiting.length) fail("NOT_FOUND", `every student of class ${nid} has activated an account: the page shows no "Resend activation email?" link`, [`Run \`${IR} students${here}\``]);
    return {
      target: `class ${nid}: ${SECTION_STUDENTS}, Students Roster`,
      effect: `${r.resendPrompt(waiting.length)} (${waiting.map((m) => m.email).join("; ")})`,
      operation: "instr-roster-resend",
      input: { body: { id: nid } },
      done: `sent the activation email again to ${plural(waiting.length, "student")} (the page then says "${r.resent(waiting.length)}")`,
      sets: { activation_email: `re-sent to ${plural(waiting.length, "student")}` },
      check: `${IR} students${here}`,
      help: [`Run \`${IR} students${here}\` to see who has activated since`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Enroll Instructors: Add Instructors, the Add Professors/TAs modal (write)

const enrollInstructors = defineWrite(api, {
  spec: {
    path: "instr-roster enroll-instructors",
    summary: "Enrol professors and TAs by email address (Enroll Instructors, Add Instructors, the modal \"Add Professors/TAs\", Add instructor(s)): each address gets Piazza's welcome email at once",
    flags: [
      CLASS_FLAG,
      { name: "professor", type: "list", value: "<address,...>", desc: "Addresses to add as Professor" },
      { name: "ta", type: "list", value: "<address,...>", desc: "Addresses to add as TA (the modal's default for every address)" },
    ],
    examples: [`${IR} enroll-instructors --ta deneme@example.com --dry-run`, `${IR} enroll-instructors --professor a@example.com --ta b@example.com`],
    notes: [
      "Requests: the class page and the roster (at the same time), then the enrolment (network.update {id, add_inst: \"a,b\", add_ta: \"c\"}), whose answer is the roster after it. --dry-run reads the two and sends nothing",
      `The modal: "${r.ENROLL_INST_BODY}" (TA unless Professor is chosen). "${r.WELCOME}"`,
      "The current page has no other way to change an instructor's role than adding the address again with the other role; what the site does with an address already enrolled was never tried",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const profs = r.parseEmails(flagList(parsed, "professor").join(" "));
    const tas = r.parseEmails(flagList(parsed, "ta").join(" "));
    if (!profs.length && !tas.length) usage(r.NO_EMAILS, [`Run \`${IR} enroll-instructors --professor <address,...> --ta <address,...>\``]);
    const both = profs.filter((a) => tas.includes(a));
    if (both.length) usage(`an address is a professor or a TA, not both: ${both.join(", ")}`);
    const { v, all } = await rosterNow(nid);
    noSync(v, nid);
    const emails = [...profs, ...tas];
    const wanted = (a: string): string => (profs.includes(a) ? "professor" : "ta");
    const fresh = emails.filter((a) => !r.memberOf(all, a));
    const moved = emails.filter((a) => {
      const m = r.memberOf(all, a);
      return m && m.role !== wanted(a);
    });
    return rosterChange(nid, all, (list) => standingOf(emails, list), {
      target: `class ${nid}: ${SECTION_INSTRUCTORS}, Add Instructors (${r.ENROLL_INST_TITLE})`,
      effect: [
        `enrol as instructors: ${profs.length ? `Professor ${profs.join(", ")}` : ""}${profs.length && tas.length ? "; " : ""}${tas.length ? `TA ${tas.join(", ")}` : ""} ("Add instructor(s)").`,
        fresh.length ? `${fresh.length} not in the class yet. ${r.WELCOME}` : "",
        moved.length ? `Already in the class with another role: ${moved.map((a) => `${a} (${standing(r.memberOf(all, a))})`).join(", ")}; the page has no other way to change a role, and what the site does here was never tried.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      input: { body: { id: nid, ...(profs.length ? { add_inst: profs.join(",") } : {}), ...(tas.length ? { add_ta: tas.join(",") } : {}) } },
      done: `enrolled ${emails.join(", ")} as instructors of class ${nid}`,
      sets: Object.fromEntries(emails.map((a) => [a, wanted(a)])),
      noop: (before) => (emails.every((a) => before[a] === wanted(a)) ? `every address already has that role in class ${nid}: ${emails.map((a) => `${a} (${before[a]})`).join(", ")}` : undefined),
      check: `${IR} instructors${here}`,
      help: [`Run \`${IR} instructors${here}\` to see the instructor roster`, `Run \`${IR} remove-instructor <address>...${here}\` to un-enroll one again`],
    });
  },
});

const group: Group = {
  name: "instr-roster",
  summary: "Enroll Students and Enroll Instructors of Manage Class (instructors): the student and instructor rosters, the CSV download, the estimated class size, and enrolling, adding and dropping or un-enrolling members",
  subcommands: {
    students: rosterRead("students"),
    instructors: rosterRead("instructors"),
    download,
    estimate,
    enroll,
    "add-drop": addDrop,
    "add-drop-confirm": addDropConfirm,
    remove: removeCommand("student"),
    "resend-activation": resend,
    "enroll-instructors": enrollInstructors,
    "remove-instructor": removeCommand("instructor"),
  },
  fallback: "students",
};

export default group;
