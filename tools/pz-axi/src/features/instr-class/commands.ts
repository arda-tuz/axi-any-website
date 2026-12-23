import {
  asOf,
  count,
  defineWrite,
  dict,
  dicts,
  empty,
  fail,
  flagBool,
  flagString,
  head,
  listView,
  moves,
  num,
  plural,
  str,
  strings,
  usage,
  view,
  type Action,
  type Command,
  type Dict,
  type FlagSpec,
  type Group,
  type Output,
  type Parsed,
  type State,
  type WritePlan,
} from "axi-site-kit";
import { classTabs, classUrl, manageTabs, manageUrl, tabLine } from "../../around.ts";
import { readClass, settingSave, type ClassView } from "../../manage-class.ts";
import { BIN, CLASS_FLAG, classId, classOf, postUrl, when } from "../../piazza.ts";
import { isDryRun } from "../../post.ts";
import { api } from "./api.ts";
import * as w from "./words.ts";

/**
 * The class as its instructor sees it: Manage Class (its sections), General Settings (class
 * information, licence, links, access code, instructor self-signup, status, scheduled locks), the
 * Piazza Network settings, the setup page, the class and user menus, a new class, a clone, the demo
 * link and the licence portal.
 *
 * - Every view is one request (the Manage Class page, `window.USER`), and changes nothing on the site.
 * - Every setting is saved with `network.update` and only the keys that change (src/manage-class.ts);
 *   the output prints the setting before and after, read from the site (three requests).
 * - The page's words are kept: section names, radio and switch labels, helper sentences.
 */

const IC = `${BIN} instr-class`;
const inClass = (parsed: Parsed): string => (flagString(parsed, "class") ? ` --class ${classOf(parsed).value}` : "");
const positional = (parsed: Parsed, index: number): string | undefined => {
  const value = parsed.positionals[index];
  return value === undefined ? undefined : String(value).trim();
};
const onOff = (text: string | undefined, what: string): boolean => {
  if (text === "on") return true;
  if (text === "off") return false;
  return usage(`${what} is on or off, not '${text ?? ""}'`);
};
const enabled = (on: boolean): string => (on ? "Enabled" : "Disabled");
/** The zone the page picks for a new lock and shows as "Detected timezone": the computer's (the first of the select's list at or after its offset). */
const localZone = () => {
  const offset = -new Date().getTimezoneOffset() * 60_000;
  return w.TIMEZONES.find((z) => z.value >= offset) ?? w.TIMEZONES.find((z) => z.id === "GMT")!;
};

// ---------------------------------------------------------------------------------------------
// Manage Class

const SECTIONS: Array<{ section: string; holds: string; command: string }> = [
  {
    section: "General Settings",
    holds: "Edit your course number & name. Access your course signup & direct links. Control whether instructors can enroll themselves in the course. Need to pause the course for a take-home exam? Make the class inactive.",
    command: `${IC} settings`,
  },
  { section: "Customize Q&A", holds: "Fine tune your class Q&A by enabling private or anonymous posts.", command: `${BIN} instr-qa-settings` },
  {
    section: "Manage Folders",
    holds: "Folders are a way of keeping your class content organized. They can only be created by instructors and by default, are mandatory at the time of asking a new question. You, as an instructor, can create, edit or delete folders, as well as disable folders altogether.",
    command: `${BIN} instr-folders`,
  },
  {
    section: "Manage Enrollment",
    holds: "Make sure all instructors are enrolled in the course. The more folks you have responding to student questions, the better! Have all of your students been enrolled yet? Has each activated his/her account? You can always re-send the welcome emails to students who have not yet activated their Piazza accounts.",
    command: `${BIN} instr-roster`,
  },
  { section: "Create Groups", holds: "Create groups to reflect the section or team names for your class.", command: `${BIN} instr-groups` },
  {
    section: "Customize Course Page",
    holds: "Decide how many resources to display within a section at a time. Control access to the sections of your course page by selecting which will be public.",
    command: `${BIN} instr-resources`,
  },
  {
    section: "Piazza Network Settings",
    holds: "Students in the Piazza community opt in to join the Network. Employers sign up to interact with opted-in students on the Piazza Network for career and networking opportunities.",
    command: `${IC} network`,
  },
];

const manage: Command = {
  spec: {
    path: "instr-class manage",
    screen: "item",
    summary: "Manage Class of a class (for its instructors): the sections the page lists, what each holds, and the command that shows or changes it; Import Settings and LTI Settings when the page shows them",
    flags: [CLASS_FLAG],
    examples: [`${IC}`, `${IC} manage --class <id>`],
    notes: ["One request (the Manage Class page); it changes nothing", "Import Settings is listed only when the account teaches another class of the same or an earlier term; LTI Settings only for a class linked to an LMS course"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid);
    // Every command names the class: without --class it would run on the saved one.
    const rows: Array<Action & { holds: string }> = SECTIONS.map(({ section, ...one }) => ({ action: section, ...one, command: `${one.command} --class ${nid}` }));
    const sources = w.importSources(v.user, nid, str(v.network.term));
    if (sources.length) rows.push({ action: "Import Settings", holds: "Save time by copying your course configuration from an existing Piazza class.", command: `${IC} import-settings <class> --qa --folders --resources --info --class ${nid}` });
    const lti = w.ltiOf(v.network);
    if (Object.keys(lti.integrations).length) rows.push({ action: "LTI Settings", holds: "Your class is linked to the following LMS courses (Unlink).", command: `${IC} lti-unlink <lms course> --class ${nid}` });
    return {
      ...head(view(`Manage Class of class ${nid}`, "the sections in the page's order"), { page: manageUrl(nid), tabs: classTabs(parsed, "Manage Class", true) }),
      class: w.classLabel(v.network),
      your_role: w.roleWord(v.user, nid),
      count: count(rows.length, rows.length, "section"),
      ...moves(rows),
      help: [`Run \`${IC} setup${inClass(parsed)}\` for the setup page (Configure Your Class)`],
    };
  },
};

// ---------------------------------------------------------------------------------------------
// General Settings

function accessCode(network: Dict): Output {
  if (w.codeOn(network)) {
    return {
      access_code: str(network.join_code),
      access_code_note: "Students and fellow instructors will need to enter this access code to sign up for your class (Copy, Remove).",
    };
  }
  const stored = str(network.join_code);
  return {
    access_code: 'none (the page shows "Add access code")',
    ...(stored ? { stored_code: `${stored} (not in use; the Add Class Access Code dialog starts with it)` } : {}),
  };
}

function settingsView(v: ClassView, nid: string): Output {
  const n = v.network;
  const c = v.config;
  const type = w.licenceType(n);
  const lti = w.ltiOf(n);
  const linked = Object.keys(lti.integrations).length > 0;
  const out: Output = {
    about: [
      "Edit your course number & name.",
      "Access your course signup & direct links.",
      "Control whether instructors can enroll themselves in the course.",
      "Need to pause the course for a take-home exam? Make the class inactive.",
    ],
    class_information: {
      course_number: str(n.course_number),
      course_name: str(n.name),
      class_term: str(n.term),
      start_date: n.start_date ? when(n.start_date).slice(0, 10) : "not set",
    },
    other_term: `To use Piazza for ${str(n.course_number)} for a different term, create a new class for that term (\`${IC} create-class\`)`,
    piazza_license: `${w.LICENCE_WORDS[type] ?? type} (of: Instructor license, Contribution-supported, Non-class, K-12/Waived)`,
  };
  const notes = w.licenceNotes(n);
  if (notes.length) out.license_notes = notes;
  const LTI_WORDS = "Piazza is currently linked via LTI. Please use your LMS to enroll users.";
  if (lti.rosterSync) Object.assign(out, { signup_link: LTI_WORDS, access_code: LTI_WORDS });
  else {
    out.signup_link = w.signupLink(n);
    out.signup_link_note = "Direct students and fellow instructors to this URL, where they can sign up for this class.";
    Object.assign(out, accessCode(n));
  }
  out.class_link = w.classLink(n);
  out.class_link_note = "This is the link to your course page on Piazza.";
  if (linked) {
    out.automatic_roster_sync = !lti.rosterSync
      ? "Disabled: Automatic roster sync is disabled."
      : lti.syncedAt
        ? `Enabled: Automatic roster sync is enabled. Your Piazza roster will be synchronized with your LMS\u2019s roster on a daily basis. Last synced: ${when(lti.syncedAt)}`
        : "Enabled: Click the 'Sync now' link below to start automatic roster sync. Once roster sync has started, your Piazza roster will be synchronized with your LMS\u2019s roster on a daily basis. If no action is taken, automatic roster sync will start on your class start date.";
  } else {
    const on = w.selfSignupOn(n);
    out.instructor_self_signup = enabled(on);
    out.instructor_self_signup_note = "If Enabled: You will be notified each time someone signs up as an instructor to your class. If Disabled: Instructors cannot sign up from the Piazza home page. You will need to enroll them below.";
  }
  const inactive = str(n.status) === "inactive";
  out.class_status = inactive
    ? `Inactive (${c.inactive_block ? "When inactive, block access to all content" : c.inactive_private ? "When inactive, allow private posts to instructors" : "no new posts"})`
    : "Active";
  out.class_status_note = "Making a class inactive freezes the class, preventing anyone from joining and any new posts from being submitted. This is suggested when the term is over, or for take-home exams.";
  const locks = w.locksOf(c);
  out.schedule_lock_dates = "Schedule times when you want your class to be Inactive, say, while you are holding tests.";
  // As the page prints them: the date's toString() and the GMT offset of its toTimeString().
  const now = new Date();
  out.your_computer_time = now.toString();
  out.detected_timezone = now.toTimeString().slice(9, 17);
  out.scheduled_locks = locks.length ? locks.map(w.lockRow) : empty("scheduled lock", "in this class");
  const links = Object.entries(lti.integrations);
  if (links.length) out.lti_settings = links.map(([id, one]) => ({ lms_course: id, course_title: str(one.title), term: str(dict(one.custom).term) }));
  return out;
}

const settings: Command = {
  spec: {
    path: "instr-class settings",
    screen: "item",
    summary: "General Settings of the class: course number and name, term, start date, Piazza License, Signup Link, access code, Class Link, Instructor Self-Signup, Class Status and the scheduled locks",
    flags: [CLASS_FLAG],
    examples: [`${IC} settings`, `${IC} settings --class <id>`],
    notes: ["One request (the Manage Class page); it changes nothing"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid);
    const here = inClass(parsed);
    return {
      ...head(view(`General Settings of class ${nid}`, "in the page's order (Manage Class, General Settings)"), { page: manageUrl(nid), tabs: manageTabs(parsed, "General Settings") }),
      ...settingsView(v, nid),
      ...moves([
        { action: "change the course number or name", command: `${IC} info --number <course number> --name <course name>${here}` },
        w.codeOn(v.network) ? { action: "remove the access code", command: `${IC} access-code --remove${here}` } : { action: "Add access code", command: `${IC} access-code <code>${here}` },
        w.selfSignupOn(v.network) ? { action: "disable Instructor Self-Signup", command: `${IC} self-signup off${here}` } : { action: "enable Instructor Self-Signup", command: `${IC} self-signup on${here}` },
        str(v.network.status) === "inactive" ? { action: "make the class active", command: `${IC} status active${here}` } : { action: "make the class inactive now", command: `${IC} status inactive${here}` },
        { action: `schedule a time when the class is inactive (the time zone is ${localZone().label}, this computer's, unless --timezone says another)`, command: `${IC} lock-schedule add --from "<YYYY-MM-DD HH:MM>" --to "<YYYY-MM-DD HH:MM>"${here}` },
      ]),
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Class Information

const MAX = { number: 80, name: 150, linked: 260 };

const info = defineWrite(api, {
  spec: {
    path: "instr-class info",
    summary: "Change the course number or the course name of the class (General Settings, Class Information, Save Changes)",
    flags: [
      CLASS_FLAG,
      { name: "number", type: "string", value: "<course number>", desc: "The new Course Number (at most 80 characters; 260 for a class linked to an LMS)" },
      { name: "name", type: "string", value: "<course name>", desc: "The new Course Name (at most 150 characters; 260 for a class linked to an LMS)" },
    ],
    examples: [`${IC} info --name "<course name>" --dry-run`, `${IC} info --number "<course number>" --name "<course name>"`],
    notes: [
      "Three requests: the class, the save (network.update with the keys that change), the class again",
      "The page's Save Changes sends the whole section and is refused for a class without a start date (\"Start date is not in format MM/DD/YYYY\"); this sends only what changes",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const number = flagString(parsed, "number");
    const name = flagString(parsed, "name");
    if (number === undefined && name === undefined) usage("say what changes: --number <course number>, --name <course name>, or both", [`Run \`${IC} settings\` to see them now`]);
    if (number !== undefined && !number.trim()) usage("the course number cannot be empty");
    if (name !== undefined && !name.trim()) usage("the course name cannot be empty");
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    const linked = view ? strings(view.network.lti_ids).length > 0 : false;
    if (number !== undefined && number.length > (linked ? MAX.linked : MAX.number)) usage(`the course number has ${number.length} characters; the page takes at most ${linked ? MAX.linked : MAX.number}`);
    if (name !== undefined && name.length > (linked ? MAX.linked : MAX.name)) usage(`the course name has ${name.length} characters; the page takes at most ${linked ? MAX.linked : MAX.name}`);
    const params: Dict = {};
    if (name !== undefined) params.name = name;
    if (number !== undefined) params.course_number = number;
    const what = [number !== undefined ? `course number '${number}'` : "", name !== undefined ? `course name '${name}'` : ""].filter(Boolean).join(" and ");
    const back = view ? [number !== undefined ? `--number "${str(view.network.course_number)}"` : "", name !== undefined ? `--name "${str(view.network.name)}"` : ""].filter(Boolean).join(" ") : "";
    return settingSave({
      nid,
      view,
      params,
      target: `class ${nid}: General Settings, Class Information`,
      effect: `the class gets the ${what}`,
      done: `saved the ${what} of class ${nid}`,
      state: (now) => ({ course_number: str(now.network.course_number), course_name: str(now.network.name) }),
      sets: { ...(number === undefined ? {} : { course_number: number }), ...(name === undefined ? {} : { course_name: name }) },
      noop: (before) => ((number === undefined || before.course_number === number) && (name === undefined || before.course_name === name) ? `class ${nid} already has the ${what}` : undefined),
      check: `${IC} settings${inClass(parsed)}`,
      help: view ? [`Run \`${IC} info ${back}${inClass(parsed)}\` to put the old value back`] : [],
    });
  },
});

// ---------------------------------------------------------------------------------------------
// Access code and Instructor Self-Signup (both are `auto_join`, computed as the page computes it)

const AUTO_JOIN_PLACEHOLDER = "<the class's auto_join as the page saves it (free-email when kept, code, no-profs), computed from the class when sent>";
const joinState = (now: ClassView): State => ({
  access_code: w.codeOn(now.network) ? str(now.network.join_code) : "none",
  join_code: str(now.network.join_code) || "(empty)",
  instructor_self_signup: enabled(w.selfSignupOn(now.network)),
  auto_join: str(now.network.auto_join) || "(empty)",
});

const accessCodeCmd = defineWrite(api, {
  spec: {
    path: "instr-class access-code",
    summary: "Add or change the class access code (Add Class Access Code, Save), or remove it (Remove): with a code, students and fellow instructors need it to sign up",
    positionals: [{ name: "code", desc: "The access code to set (omit with --remove)" }],
    flags: [CLASS_FLAG, { name: "remove", type: "boolean", desc: "Remove the access code (the page's Remove)" }],
    examples: [`${IC} access-code <code> --dry-run`, `${IC} access-code <code>`, `${IC} access-code --remove`],
    notes: [
      "Three requests: the class, the save (network.update {id, join_code, auto_join}), the class again",
      "As on the page, the saved auto_join keeps only free-email, code and no-profs: a value such as `all` is not sent again",
      "\"You understand by adding an access code, students won't be able to self-sign up for this class and you will have to enroll them manually.\" (the page's warning)",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const code = positional(parsed, 0);
    const remove = flagBool(parsed, "remove");
    if (remove && code) usage("give a code to set it, or --remove to remove it, not both");
    if (!remove && !code) usage("give the access code to set, or --remove", [`Run \`${IC} settings${inClass(parsed)}\` to see the access code now`]);
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    const autoJoin = view ? w.pageAutoJoin(view.network, { code: !remove, selfSignup: w.selfSignupOn(view.network) }) : AUTO_JOIN_PLACEHOLDER;
    const old = view && w.codeOn(view.network) ? str(view.network.join_code) : "";
    return settingSave({
      nid,
      view,
      params: { join_code: remove ? "" : code, auto_join: autoJoin },
      target: `class ${nid}: General Settings, Access Code`,
      effect: remove ? "the class has no access code: students and instructors sign up without one" : `students and fellow instructors need the access code '${code}' to sign up`,
      done: remove ? `removed the access code of class ${nid}` : `set the access code of class ${nid}`,
      state: joinState,
      sets: { access_code: remove ? "none" : (code as string) },
      noop: (before) => (remove ? (before.access_code === "none" ? `class ${nid} has no access code` : undefined) : before.access_code === code ? `class ${nid} already has the access code '${code}'` : undefined),
      check: `${IC} settings${inClass(parsed)}`,
      help: view ? [old ? `Run \`${IC} access-code ${old}${inClass(parsed)}\` to put the old code back` : `Run \`${IC} access-code --remove${inClass(parsed)}\` to remove it again`] : [],
    });
  },
});

const selfSignup = defineWrite(api, {
  spec: {
    path: "instr-class self-signup",
    summary: "Instructor Self-Signup on or off (General Settings; the setup page): on, instructors can sign up from the Piazza home page and you are notified; off, you enroll them yourself",
    positionals: [{ name: "state", desc: "on (Enabled) or off (Disabled)", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IC} self-signup on --dry-run`, `${IC} self-signup off`],
    notes: [
      "Three requests: the class, the save (network.update {id, auto_join}), the class again",
      "As on the page, the saved auto_join keeps only free-email, code and no-profs: a value such as `all` is not sent again",
      "The page's switch also sends the start date and is refused for a class without one; this sends only auto_join",
      "Not offered for a class linked to an LMS course (its roster comes from the LMS)",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const on = onOff(positional(parsed, 0), "Instructor Self-Signup");
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    if (view && Object.keys(w.ltiOf(view.network).integrations).length) fail("VALIDATION_ERROR", `class ${nid} is linked to an LMS course: the page shows Automatic Roster Sync instead of Instructor Self-Signup`, [`Run \`${IC} settings${inClass(parsed)}\` to see it`]);
    const autoJoin = view ? w.pageAutoJoin(view.network, { code: w.codeOn(view.network), selfSignup: on }) : AUTO_JOIN_PLACEHOLDER;
    return settingSave({
      nid,
      view,
      params: { auto_join: autoJoin },
      target: `class ${nid}: General Settings, Instructor Self-Signup`,
      effect: on ? "Instructor Self-Signup is Enabled: instructors can sign up from the Piazza home page" : "Instructor Self-Signup is Disabled: instructors cannot sign up from the Piazza home page",
      done: `turned Instructor Self-Signup ${on ? "on" : "off"} in class ${nid}`,
      state: joinState,
      sets: { instructor_self_signup: enabled(on) },
      noop: (before) => (before.instructor_self_signup === enabled(on) ? `Instructor Self-Signup is already ${enabled(on)} in class ${nid}` : undefined),
      check: `${IC} settings${inClass(parsed)}`,
      help: [`Run \`${IC} self-signup ${on ? "off" : "on"}${inClass(parsed)}\` to switch it back`],
    });
  },
});

// ---------------------------------------------------------------------------------------------
// Piazza License

const LICENCE_CHOICES: Record<string, string> = { instructor: "instructor", contribution: "donation" };

const licence = defineWrite(api, {
  spec: {
    path: "instr-class licence",
    summary: "Choose the Piazza License of the class (General Settings): instructor (Instructor license, bought in the licence portal) or contribution (Contribution-supported, users see prompts to contribute); Non-class and K-12/Waived are shown but cannot be chosen",
    positionals: [{ name: "type", desc: "instructor or contribution", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IC} licence contribution --dry-run`, `${IC} licence instructor --dry-run`],
    notes: [
      "Three requests: the class, the save (network.update {id, licensing: {type}}), the class again",
      "An instructor licence is paid: buy it in the licence portal (`instr-class licence-portal`) or enter a licence code (`instr-class licence-code`)",
      "Not saved for a class whose licence an instructor bought (the page skips it)",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const word = positional(parsed, 0) ?? "";
    const type = LICENCE_CHOICES[word] ?? usage(`the licence is instructor or contribution, not '${word}'`, ["Non-class and K-12/Waived are disabled on the page"]);
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    if (view && dict(view.network.licensing).licensed_by_instructor) fail("VALIDATION_ERROR", `an instructor bought the licence of class ${nid}: the page does not change its licence type`, [`Run \`${IC} settings${inClass(parsed)}\` to see it`]);
    return settingSave({
      nid,
      view,
      params: { licensing: { type } },
      target: `class ${nid}: General Settings, Piazza License`,
      effect: `the class's licence is ${w.LICENCE_WORDS[type]}`,
      done: `chose ${w.LICENCE_WORDS[type]} for class ${nid}`,
      state: (now) => ({ piazza_license: w.LICENCE_WORDS[w.licenceType(now.network)] ?? w.licenceType(now.network), license_status: w.licenceStatus(now.network) }),
      sets: { piazza_license: w.LICENCE_WORDS[type] as string },
      noop: (before) => (before.piazza_license === w.LICENCE_WORDS[type] ? `class ${nid} is already ${w.LICENCE_WORDS[type]}` : undefined),
      check: `${IC} settings${inClass(parsed)}`,
    });
  },
});

const licenceCode = defineWrite(api, {
  spec: {
    path: "instr-class licence-code",
    summary: "Cover the class with a licence code (General Settings, Piazza License: Instructor license, \"If you have a license code, enter it below to cover your class this term\", Submit)",
    positionals: [{ name: "code", desc: "The licence code", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IC} licence-code <code> --dry-run`, `${IC} licence-code <code>`],
    notes: ["Two requests: the code (licensing.grant_department_licenses {access_code, nid}), then the class, for its licence after"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const code = positional(parsed, 0);
    if (!code) usage("Please enter code", ["Pass the licence code as the argument"]);
    return {
      target: `class ${nid}: General Settings, Piazza License`,
      effect: "the class is covered by the licence of the code",
      operation: "instr-class-licence-code",
      input: { body: { access_code: code, nid } },
      done: `entered the licence code for class ${nid} (Code accepted)`,
      read: async () => {
        const now = await readClass(nid);
        return { piazza_license: w.LICENCE_WORDS[w.licenceType(now.network)] ?? w.licenceType(now.network), license_status: w.licenceStatus(now.network) };
      },
      check: `${IC} settings${inClass(parsed)}`,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Class Status, the class page's lock menu, the lock schedule

const statusState = (now: ClassView): State => ({
  class_status: w.statusWord(now.network),
  when_inactive: now.config.inactive_block ? "block access to all content" : now.config.inactive_private ? "allow private posts to instructors" : "no new posts",
});
const ACCOUNT_CHANGE_NOTE = "It shuts the class for every student and instructor: try it with --dry-run first";

const status = defineWrite(api, {
  spec: {
    path: "instr-class status",
    summary: "Class Status (General Settings): Active, or Inactive (no one joins, no new posts), optionally blocking access to all content or allowing private posts to instructors",
    positionals: [{ name: "status", desc: "active or inactive", required: true }],
    flags: [
      CLASS_FLAG,
      { name: "block-access", type: "boolean", desc: "With inactive: When inactive, block access to all content (students and instructors are not able to view posts)" },
      { name: "allow-private", type: "boolean", desc: "With inactive: When inactive, allow private posts to instructors (not with --block-access, as on the page)" },
    ],
    examples: [`${IC} status inactive --allow-private --dry-run`, `${IC} status active --dry-run`],
    notes: ["Three requests: the class, the save (network.update {id, status, config: {inactive_private, inactive_block}}), the class again", ACCOUNT_CHANGE_NOTE],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const word = positional(parsed, 0);
    if (word !== "active" && word !== "inactive") usage(`the class status is active or inactive, not '${word ?? ""}'`);
    const block = flagBool(parsed, "block-access");
    const priv = flagBool(parsed, "allow-private");
    if (word === "active" && (block || priv)) usage("--block-access and --allow-private go with inactive");
    if (block && priv) usage("When inactive, allow private posts to instructors is disabled on the page while access to all content is blocked: choose one");
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    const wanted = word === "active" ? "Active" : "Inactive";
    const how = block ? "block access to all content" : priv ? "allow private posts to instructors" : "no new posts";
    return settingSave({
      nid,
      view,
      params: { status: word, config: { inactive_private: priv, inactive_block: block } },
      target: `class ${nid}: General Settings, Class Status`,
      effect: word === "active" ? "the class is Active: people join and post again" : `the class is Inactive (${how})`,
      done: `made class ${nid} ${wanted}`,
      state: statusState,
      sets: { class_status: wanted, ...(word === "inactive" ? { when_inactive: how } : {}) },
      noop: (before) => (before.class_status === wanted && (word === "active" || before.when_inactive === how) ? `class ${nid} is already ${wanted}${word === "inactive" ? ` (${how})` : ""}` : undefined),
      check: `${IC} settings${inClass(parsed)}`,
      help: [`Run \`${IC} status ${word === "active" ? "inactive" : "active"}${inClass(parsed)}\` to change it back`],
    });
  },
});

const LOCKS: Record<string, { page: string; active: boolean; priv: boolean; block: boolean }> = {
  posts: { page: "Lock this class, no posts allowed", active: false, priv: false, block: false },
  "block-access": { page: "Lock this class, block access to all posts", active: false, priv: false, block: true },
  "allow-private": { page: "Lock this class, private posts to instructors allowed", active: false, priv: true, block: false },
  unlock: { page: "Unlock this class now", active: true, priv: false, block: false },
};

const lock = defineWrite(api, {
  spec: {
    path: "instr-class lock",
    summary: "The class page's lock menu (Class lock options): Lock this class immediately (no posts; block access to all posts; private posts to instructors allowed) or Unlock this class now",
    positionals: [{ name: "how", desc: "posts, block-access, allow-private, or unlock", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IC} lock posts --dry-run`, `${IC} lock unlock --dry-run`],
    notes: ["Three requests: the class, the save (network.update {status, id, config: {inactive_private, inactive_block}}), the class again", "The menu offers the locks while the class is active and Unlock while it is inactive", ACCOUNT_CHANGE_NOTE],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const how = positional(parsed, 0) ?? "";
    const chosen = LOCKS[how] ?? usage(`'${how}' is not in the lock menu: use posts, block-access, allow-private or unlock`);
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    if (view && !chosen.active && str(view.network.status) === "inactive") fail("VALIDATION_ERROR", `class ${nid} is locked (Inactive): the lock menu offers only Unlock this class now`, [`Run \`${IC} lock unlock${inClass(parsed)}\` first, then lock it the other way`]);
    return settingSave({
      nid,
      view,
      params: { status: chosen.active ? "active" : "inactive", config: { inactive_private: chosen.priv, inactive_block: chosen.block } },
      target: `class ${nid}: Class lock options`,
      effect: chosen.page,
      done: `${chosen.active ? "unlocked" : "locked"} class ${nid} (${chosen.page})`,
      state: statusState,
      sets: { class_status: chosen.active ? "Active" : "Inactive" },
      noop: (before) => (chosen.active && before.class_status === "Active" ? `class ${nid} is not locked` : undefined),
      check: `${IC} settings${inClass(parsed)}`,
      help: [chosen.active ? `Run \`${IC} lock posts${inClass(parsed)}\` to lock it again` : `Run \`${IC} lock unlock${inClass(parsed)}\` to unlock it`],
    });
  },
});

/** `2027-01-10 14:00` (or `2027-01-10`, midnight) in a time zone, as epoch milliseconds: the page's `i` and `i_to`. */
function lockTime(text: string, zone: { value: number }, flag: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(text.trim());
  if (!m) usage(`--${flag} is a date and time: YYYY-MM-DD HH:MM (24 hours), not '${text}'`);
  const [, y, mo, d, hh, mm] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh ?? 0), Number(mm ?? 0));
  if (Number.isNaN(ms) || new Date(ms).getUTCDate() !== Number(d)) usage(`--${flag}: '${text}' is not a date`);
  return ms - zone.value;
}

const lockSchedule = defineWrite(api, {
  spec: {
    path: "instr-class lock-schedule",
    needs: ["from"],
    summary: "Schedule Lock Dates/Times (General Settings): add a time when the class is Inactive (\"Add another lock date/time\"), until a date or until it is manually reset to active; or delete one (\"Delete scheduled lock\")",
    positionals: [
      { name: "action", desc: "add or delete", required: true },
      { name: "lock", desc: "With delete: the lock's number as `instr-class settings` lists it" },
    ],
    flags: [
      CLASS_FLAG,
      { name: "from", type: "string", value: "<YYYY-MM-DD HH:MM>", desc: "With add: when the class becomes Inactive (24 hours, in --timezone)" },
      { name: "to", type: "string", value: "<YYYY-MM-DD HH:MM>", desc: "With add: when it becomes Active again" },
      { name: "until-reactivated", type: "boolean", desc: "With add: no end; Manually reset to active (instead of --to)" },
      { name: "timezone", type: "string", value: "<GMT+3:00>", desc: "With add: the time zone of --from and --to, as the page's select names it (GMT-11:00 to GMT+13:00); default: this computer's, as the page picks it" },
      { name: "block-access", type: "boolean", desc: "With add: When inactive, block access to all content" },
      { name: "allow-private", type: "boolean", desc: "With add: When inactive, allow private posts to instructors" },
    ],
    examples: [`${IC} lock-schedule add --from "2027-01-10 14:00" --to "2027-01-10 16:00" --timezone GMT+3:00 --dry-run`, `${IC} lock-schedule delete 1 --dry-run`],
    notes: ["Three requests: the class, the save (network.update {id, config: {locks}} with the whole list), the class again", ACCOUNT_CHANGE_NOTE],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const action = positional(parsed, 0);
    if (action !== "add" && action !== "delete") usage(`the action is add or delete, not '${action ?? ""}'`);
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    const current = view ? w.locksOf(view.config) : [];
    const stateOf = (now: ClassView): State => ({ scheduled_locks: w.locksOf(now.config).map((one, i) => { const row = w.lockRow(one, i); return `${str(row.inactive_from)} to ${str(row.to)} (${str(row.while_inactive)})`; }).join("; ") || "none" });
    let locks: unknown;
    let effect: string;
    if (action === "add") {
      const fromText = flagString(parsed, "from") ?? usage("--from <YYYY-MM-DD HH:MM> says when the class becomes Inactive");
      const toText = flagString(parsed, "to");
      const manual = flagBool(parsed, "until-reactivated");
      if (manual === (toText !== undefined)) usage("give --to <YYYY-MM-DD HH:MM> or --until-reactivated (Manually reset to active)");
      const zoneText = flagString(parsed, "timezone");
      const zone = zoneText ? (w.timezoneOf(zoneText) ?? usage(`'${zoneText}' is not a time zone of the page's select: GMT-11:00 to GMT+13:00`)) : localZone();
      const block = flagBool(parsed, "block-access");
      const priv = flagBool(parsed, "allow-private");
      if (block && priv) usage("choose --block-access or --allow-private: the page allows one");
      const entry: Dict = { timezone: zone.id, i: lockTime(fromText, zone, "from") };
      if (manual) entry.manual = true;
      else entry.i_to = lockTime(toText as string, zone, "to");
      if (!manual && num(entry.i_to) <= num(entry.i)) usage("--to comes after --from");
      if (block) entry.block = true;
      if (priv) entry.private = true;
      locks = view ? [...current, entry] : ["<the scheduled locks the class has, read when sent>", entry];
      effect = `the class is Inactive from ${fromText} ${zone.label} ${manual ? "until it is manually reset to active" : `to ${String(toText)} ${zone.label}`}`;
    } else {
      const n = Number(positional(parsed, 1));
      if (!Number.isInteger(n) || n < 1) usage("delete takes the lock's number as `instr-class settings` lists it", [`Run \`${IC} settings${inClass(parsed)}\``]);
      if (view && n > current.length) fail("NOT_FOUND", `class ${nid} has ${plural(current.length, "scheduled lock")}: there is no lock ${n}`, [`Run \`${IC} settings${inClass(parsed)}\` to see them`]);
      locks = view ? current.filter((_one, i) => i !== n - 1) : `<the scheduled locks the class has, without lock ${n}, read when sent>`;
      effect = `scheduled lock ${n} is deleted`;
    }
    return settingSave({
      nid,
      view,
      params: { config: { locks } },
      target: `class ${nid}: General Settings, Schedule Lock Dates/Times`,
      effect,
      done: action === "add" ? `scheduled a lock of class ${nid}` : `deleted a scheduled lock of class ${nid}`,
      state: stateOf,
      check: `${IC} settings${inClass(parsed)}`,
    });
  },
});

// ---------------------------------------------------------------------------------------------
// Import Settings and LTI

const IMPORTS: Array<{ flag: string; key: string; page: string }> = [
  { flag: "qa", key: "clone_qa", page: "Q&A Settings" },
  { flag: "folders", key: "clone_folders", page: "Folders" },
  { flag: "resources", key: "clone_resources", page: "Resources" },
  { flag: "info", key: "clone_info", page: "Course Information" },
];

const importSettings = defineWrite(api, {
  spec: {
    path: "instr-class import-settings",
    summary: "Import Settings (Manage Class): copy Q&A Settings, Folders, Resources or Course Information from another class the account teaches, created in the same term or before",
    positionals: [{ name: "from", desc: "The class to copy from (its id), as `instr-class manage` lists it under Import Settings", required: true }],
    flags: [CLASS_FLAG, ...IMPORTS.map((one): FlagSpec => ({ name: one.flag, type: "boolean", desc: `Import ${one.page}` }))],
    examples: [`${IC} import-settings <class> --qa --folders --dry-run`, `${IC} import-settings <class> --resources --info`],
    notes: ["Two requests: the class (the classes the page offers), the import (network.import_settings); the page then reloads", "It adds to this class what the other one has; there is no undo"],
  },
  noDiff: `settings, folders, resources and course information stand on several pages: look at \`${BIN} instr-class settings\` before and after`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const from = classId(positional(parsed, 0) ?? "");
    const chosen = IMPORTS.filter((one) => flagBool(parsed, one.flag));
    if (!chosen.length) usage("Please select items to import: --qa, --folders, --resources, --info");
    if (!isDryRun(parsed)) {
      const v = await readClass(nid);
      const sources = w.importSources(v.user, nid, str(v.network.term));
      if (!sources.some((one) => str(one.id) === from)) fail("VALIDATION_ERROR", `the page does not offer class ${from} to import from: ${sources.length ? `it offers ${sources.map((one) => `${str(one.id)} (${w.classLabel(one)})`).join(", ")}` : "the account teaches no other class of this term or before, so the page has no Import Settings"}`, [`Run \`${IC} manage${inClass(parsed)}\``]);
    }
    const body: Dict = { nid_to: nid, nid_from: from };
    for (const one of chosen) body[one.key] = true;
    return {
      target: `class ${nid}: Import Settings`,
      effect: `copy ${chosen.map((one) => one.page).join(", ")} from class ${from} into class ${nid}`,
      operation: "instr-class-import",
      input: { body },
      done: `imported ${chosen.map((one) => one.page).join(", ")} from class ${from}`,
      sets: Object.fromEntries(chosen.map((one) => [one.page, `from class ${from}`])),
      check: `${IC} settings${inClass(parsed)}`,
    };
  },
});

const ltiUnlink = defineWrite(api, {
  spec: {
    path: "instr-class lti-unlink",
    summary: "LTI Settings (Manage Class, a class linked to an LMS): Unlink an LMS course from the class; to relink, launch Piazza from the LMS course",
    positionals: [{ name: "lms-course", desc: "The linked LMS course's id, as `instr-class settings` lists it", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IC} lti-unlink <lms course> --dry-run`, `${IC} lti-unlink <lms course>`],
    notes: ["Three requests: the class, the unlink (network.remove_lti_id {network_id, lti_id}), the class again"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const lti = positional(parsed, 0) ?? "";
    let first: ClassView | undefined;
    if (!isDryRun(parsed)) {
      first = await readClass(nid);
      const links = w.ltiOf(first.network).integrations;
      if (!links[lti]) fail("NOT_FOUND", Object.keys(links).length ? `class ${nid} is not linked to LMS course ${lti}: it is linked to ${Object.keys(links).join(", ")}` : `class ${nid} is not linked to an LMS course (the page has no LTI Settings)`, [`Run \`${IC} settings${inClass(parsed)}\``]);
    }
    const linked = (now: ClassView): State => ({ lms_courses: Object.entries(w.ltiOf(now.network).integrations).map(([id, one]) => `${id} (${str(one.title)})`).join(", ") || "none" });
    let cached = first;
    return {
      target: `class ${nid}: LTI Settings`,
      effect: `Unlink LMS course ${lti} from the class`,
      operation: "instr-class-lti-unlink",
      input: { body: { network_id: nid, lti_id: lti } },
      done: `unlinked LMS course ${lti} from class ${nid}`,
      read: async () => {
        if (cached) {
          const before = linked(cached);
          cached = undefined;
          return before;
        }
        return linked(await readClass(nid));
      },
      noop: () => undefined,
      check: `${IC} settings${inClass(parsed)}`,
    };
  },
});

const ltiSync = defineWrite(api, {
  spec: {
    path: "instr-class lti-sync",
    summary: "Automatic Roster Sync, Sync now (General Settings, a class linked to an LMS): synchronize the Piazza roster with the LMS course's roster immediately",
    flags: [CLASS_FLAG],
    examples: [`${IC} lti-sync --dry-run`, `${IC} lti-sync`],
    notes: ["Three requests: the class, the sync (network.sync_roster {nid}), the class again (its last sync)"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    if (!isDryRun(parsed)) {
      const v = await readClass(nid);
      if (!w.ltiOf(v.network).rosterSync) fail("VALIDATION_ERROR", `class ${nid} has no automatic roster sync: the page shows Sync now only for a class linked to an LMS course with roster sync on`, [`Run \`${IC} settings${inClass(parsed)}\``]);
    }
    return {
      target: `class ${nid}: Automatic Roster Sync`,
      effect: "sync the roster from the LMS course now (Sync now)",
      operation: "instr-class-lti-sync",
      input: { body: { nid } },
      done: `synced the roster of class ${nid} from its LMS course`,
      read: async () => {
        const now = w.ltiOf((await readClass(nid)).network);
        return { last_synced: now.syncedAt ? when(now.syncedAt) : "never" };
      },
      check: `${IC} settings${inClass(parsed)}`,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Piazza Network Settings

const NETWORK_SECTION = "welcomePostNetworkSection";
const WELCOME_SECTION = "welcomePostSection";
const seen = (config: Dict, message: string): boolean => strings(config.seen_message).includes(message);

const network: Command = {
  spec: {
    path: "instr-class network",
    screen: "item",
    summary: "Piazza Network Settings of the class: whether the intro post to students is published, and the Top Student badge",
    flags: [CLASS_FLAG],
    examples: [`${IC} network`, `${IC} network --class <id>`],
    notes: ["One request (the Manage Class page); it changes nothing"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid);
    const published = seen(v.config, NETWORK_SECTION);
    const post = v.config.piazza_network_post;
    const badge = !v.config.disable_top;
    const here = inClass(parsed);
    return {
      ...head(view(`Piazza Network Settings of class ${nid}`, "in the page's order"), { page: manageUrl(nid), tabs: manageTabs(parsed, "Piazza Network Settings") }),
      about: "Students in the Piazza community opt in to join the Network. Employers sign up to interact with opted-in students on the Piazza Network for career and networking opportunities.",
      intro_post_to_students: published ? "Published" : "Not Published",
      intro_post: published
        ? post !== undefined && post !== null && post !== ""
          ? `View intro note to students to inform them of Piazza Network and how it works: ${postUrl(nid, num(post), post)}`
          : "View intro note to students to inform them of Piazza Network and how it works (the page's View link names no post)"
        : "Create an intro note to students to inform them of Piazza Network and how it works.",
      top_student_badge: enabled(badge),
      badge_note: "If enabled: this badge gets assigned to the top 10% of student contributors in your class who\u2019ve received instructor endorsements for their contributions. The Top Student badge signifies to employers a student\u2019s interest in the course material and willingness to contribute to the student community in your Piazza class.",
      badge_advice: "You know your class best. Disable this badge if you don\u2019t think instructor endorsements or student contributions should carry over to students\u2019 profiles in the Piazza Network.",
      ...moves([
        ...(published ? [] : [{ action: "publish the intro note to students (--dry-run shows it first)", command: `${IC} intro-post${here}` }]),
        { action: `${badge ? "disable" : "enable"} the Top Student badge`, command: `${IC} badge ${badge ? "off" : "on"}${here}` },
      ]),
    };
  },
};

const badge = defineWrite(api, {
  spec: {
    path: "instr-class badge",
    summary: "The Top Student badge on or off (Piazza Network Settings, Save Changes): when on, it goes to the top 10% of student contributors endorsed by instructors",
    positionals: [{ name: "state", desc: "on (Enabled) or off (Disabled)", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${IC} badge off --dry-run`, `${IC} badge on`],
    notes: ["Three requests: the class, the save (network.update {id, disable_top}), the class again (it reads back as config.disable_top)"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const on = onOff(positional(parsed, 0), "the Top Student badge");
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    return settingSave({
      nid,
      view,
      params: { disable_top: !on },
      target: `class ${nid}: Piazza Network Settings, Top Student badge`,
      effect: `the Top Student badge is ${enabled(on)}`,
      done: `turned the Top Student badge ${on ? "on" : "off"} in class ${nid}`,
      state: (now) => ({ top_student_badge: enabled(!now.config.disable_top) }),
      sets: { top_student_badge: enabled(on) },
      noop: (before) => (before.top_student_badge === enabled(on) ? `the Top Student badge is already ${enabled(on)} in class ${nid}` : undefined),
      check: `${IC} network${inClass(parsed)}`,
      help: [`Run \`${IC} badge ${on ? "off" : "on"}${inClass(parsed)}\` to switch it back`],
    });
  },
});

/** The note of the page's "Publish this intro note" dialog (the text area's first value). */
const INTRO_NOTE = [
  "Dear students,",
  "",
  "Please find below a note from the Piazza Team regarding Piazza Network, their additional offering that connects you with job and internship opportunities. It is optional to join. Visit piazza.com/piazzanetwork to see all details.",
  "--",
  "You\u2019re taking classes on Piazza. Those classes tell a story about you. We believe we can help tell your story to employers. Here\u2019s how it works:",
  "",
  "- Class posts are never shared with employers",
  "- Participation or lack thereof in the Piazza Network does not have any impact on your course grade",
  "- Instructors do not see your interactions with companies in the Piazza Network",
  "- You can control what employers see: piazza.com/myprofile",
  "- You\u2019ll receive invitations to career events happening on campus",
  "- You\u2019ll be contacted for relevant job / internship opportunities",
  "",
  "Thanks,",
  "The Piazza Team",
  "--",
  "Need the nitty gritty details? Visit piazza.com/piazzanetwork",
  "Questions? Contact team@piazza.com",
].join("\n");

/** The welcome post of the setup page (its text area's first value), signed with the instructor's name. */
const welcomeText = (name: string): string =>
  `Students,\n\nWelcome to Piazza! We'll be conducting all class-related discussion here this term. The quicker you begin asking questions on Piazza (rather than via emails), the quicker you'll benefit from the collective knowledge of your classmates and instructors. We encourage you to ask questions when you're struggling to understand a concept\u2014you can even do so anonymously.\n\n-${name}`;

const TEXT_FLAG: FlagSpec = { name: "text", type: "string", value: "<text>", desc: "The note's text instead of the page's (the dialog's text area can be edited)" };

/**
 * A note the page posts and then marks its section done: `content.create`, then `network.mark_seen`
 * (only after the note was created), then the class again. The plan's read of the class is the state
 * before; a section already done is a no-op, as the page then shows no form.
 */
function sectionPost(options: { parsed: Parsed; nid: string; view: ClassView | undefined; section: string; subject: string; content: string; target: string; done: string; doneWord: string; notDoneWord: string; check: string }): WritePlan {
  const { nid, section } = options;
  let first = options.view;
  let created: { nr: number; id: string } | undefined;
  const stateOf = (now: ClassView): State => ({ section: seen(now.config, section) ? options.doneWord : options.notDoneWord, note: created ? `@${created.nr}` : "none" });
  return {
    target: options.target,
    effect: `post the note "${options.subject}" to the whole class (folder other), then mark the section ${options.doneWord}`,
    operation: "instr-class-post",
    input: { body: { type: "note", nid, subject: options.subject, folders: ["other"], content: options.content } },
    done: options.done,
    after: (answer) => {
      const post = dict(answer);
      created = { nr: num(post.nr), id: str(post.id) };
      return undefined;
    },
    read: async () => {
      if (first) {
        const before = stateOf(first);
        first = undefined;
        return before;
      }
      if (created) await api.call("instr-class-mark-seen", { body: { nid, message: section } });
      return stateOf(await readClass(nid));
    },
    sets: { section: options.doneWord },
    noop: (before) => (before.section === options.doneWord ? `the section already shows ${options.doneWord}: the page offers no form to post it again` : undefined),
    check: options.check,
    // Read after the send, so it names the note that was created.
    get help() {
      return [`Run \`${BIN} post-write delete ${created ? created.nr : "<post>"} --class ${nid}\` to delete the note (the section stays ${options.doneWord})`];
    },
  };
}

const introPost = defineWrite(api, {
  spec: {
    path: "instr-class intro-post",
    summary: "Publish the Piazza Network intro note to the students (Piazza Network Settings, View and publish, Post): a note \"The Piazza Network\" in the folder other, then the section shows Published",
    flags: [CLASS_FLAG, TEXT_FLAG],
    examples: [`${IC} intro-post --dry-run`, `${IC} intro-post`],
    notes: [
      "Four requests: the class, the note (content.create), the section marked Published (network.mark_seen), the class again",
      "The note goes to the whole class. Deleting it later does not bring the section back to Not Published",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const text = flagString(parsed, "text");
    if (text !== undefined && !text.trim()) usage("the note's text cannot be empty");
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    return sectionPost({
      parsed,
      nid,
      view,
      section: NETWORK_SECTION,
      subject: "The Piazza Network",
      content: text ?? INTRO_NOTE,
      target: `class ${nid}: Piazza Network Settings, Intro post to students`,
      done: `published the Piazza Network intro note in class ${nid}`,
      doneWord: "Published",
      notDoneWord: "Not Published",
      check: `${IC} network${inClass(parsed)}`,
    });
  },
});

const welcomePost = defineWrite(api, {
  spec: {
    path: "instr-class welcome-post",
    summary: "Add the welcome post of the setup page (Introduce Piazza to your students, Add Post): a note \"Welcome to Piazza!\" in the folder other, signed with your name; then the page shows Welcome post added!",
    flags: [CLASS_FLAG, TEXT_FLAG],
    examples: [`${IC} welcome-post --dry-run`, `${IC} welcome-post --text "<text>"`],
    notes: ["Four requests: the class, the note (content.create; line breaks become <br/> as on the page), the section marked done (network.mark_seen), the class again"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const text = flagString(parsed, "text");
    if (text !== undefined && !text.trim()) usage("the post's text cannot be empty");
    const view = isDryRun(parsed) ? undefined : await readClass(nid);
    const body = text ?? (view ? welcomeText(str(view.user.name)) : welcomeText("<your name, read when sent>"));
    return sectionPost({
      parsed,
      nid,
      view,
      section: WELCOME_SECTION,
      subject: "Welcome to Piazza!",
      content: body.replace(/\n/g, "<br/>"),
      target: `class ${nid}: setup page, Introduce Piazza to your students`,
      done: `added the welcome post in class ${nid}`,
      doneWord: "Welcome post added!",
      notDoneWord: "Add a welcome post",
      check: `${IC} setup${inClass(parsed)}`,
    });
  },
});

// ---------------------------------------------------------------------------------------------
// The setup page


const setup: Command = {
  spec: {
    path: "instr-class setup",
    screen: "item",
    summary: "The setup page of the class (Configure Your Class): its steps in order with what each shows now: basic information, enrolment or the signup link, Q&A settings, folders, the welcome post and the syllabus blurb",
    flags: [CLASS_FLAG],
    examples: [`${IC} setup`, `${IC} setup --class <id>`],
    notes: ["One request (the Manage Class page); it changes nothing (the page itself marks its first visit seen; this does not)"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid);
    const n = v.network;
    const c = v.config;
    const here = inClass(parsed);
    const rosterSync = w.ltiOf(n).rosterSync;
    const welcome = seen(c, WELCOME_SECTION);
    const sources = w.importSources(v.user, nid, str(n.term));
    const steps: Output[] = [];
    const NOTHING = "nothing to set here";
    if (sources.length) {
      steps.push({
        step: "(Optional) Import settings from a previous class",
        about: "Save time by copying your course configuration from an existing Piazza class.",
        now: `${plural(sources.length, "class", "classes")} to import from: ${sources.map((one) => `${str(one.id)} (${w.classLabel(one)})`).join(", ")}`,
        command: `${IC} import-settings <class> --qa --folders --resources --info${here}`,
      });
    }
    steps.push({
      step: "Confirm basic class information",
      about: "Fill out a few basic details.",
      now: `Start date: ${n.start_date ? when(n.start_date).slice(0, 10) : "not set"}; Instructor Self-Signup: ${enabled(w.selfSignupOn(n))}`,
      command: `${IC} self-signup <on|off>${here}`,
    });
    steps.push({
      step: "Enroll students and instructors, or share your class signup link",
      about: rosterSync
        ? "Automatic roster sync is enabled. Students and instructors will be enrolled via the LMS course roster."
        : "(If you\u2019re not ready to enroll your students now, you can do this step later from 'Manage Class'.) Enroll students and instructors by adding their email addresses in the boxes below, or share your class signup link with students and instructors in your class. If you enroll students and instructors yourself, they will receive a Welcome email with a link to activate their Piazza account. You can also upload a student roster as a CSV file.",
      now: rosterSync ? NOTHING : `Signup Link: ${w.signupLink(n)}; Access Code: ${w.codeOn(n) ? str(n.join_code) : "none (Add access code)"}`,
      command: `${BIN} instr-roster`,
    });
    const anonymity = str(n.anonymity);
    steps.push({
      step: "Configure your class Q&A settings",
      about: "Fine tune your class Q&A by enabling private or anonymous posts. You can configure additional settings in your \u2018Manage Class\u2019 tab.",
      now: [
        // The page hides the switch for a class without anonymous posts.
        ...(anonymity === "no" ? [] : [`Posting Anonymously: ${enabled(anonymity === "full")}`]),
        `Private Posts: ${enabled(str(n.private_posts) !== "no")}`,
        `Collaborative Post Editing for Students: ${enabled(!c.disable_student_edit_post)}`,
      ].join("; "),
      command: `${BIN} instr-qa-settings`,
    });
    const folders = strings(n.folders);
    steps.push({
      step: "Configure Class Folders",
      about: "(If you\u2019re not ready to configure class folders now, you can do this step later from \u2018Manage Class\u2019.)",
      now: folders.length ? `${plural(folders.length, "folder")}: ${folders.join(", ")}` : "no folders",
      command: `${BIN} instr-folders`,
    });
    steps.push({
      step: "Navigate between 'Manage Class', 'Q & A', 'Resources', 'Statistics'",
      about: "Become familiar with the different Piazza tabs in your top bar. 'Q & A' will be your primary place for discussion. 'Manage Class' will be where you configure your preferences.",
      now: NOTHING,
      command: `${BIN} feed${here}`,
    });
    steps.push({
      step: "Introduce Piazza to your students",
      about: "Create your first post on Piazza, welcoming students to their new class. Add a blurb to your syllabus as well.",
      now: welcome ? "Welcome post added!" : "Add a welcome post: not added yet (Add Post)",
      command: welcome ? `${BIN} feed --folder other${here}` : `${IC} welcome-post${here}`,
    });
    const tips = num(c.tips_tricks_nr, 0);
    steps.push({
      step: "Read tips & tricks for a successful Piazza class",
      about: "Once taken to your class, navigate to the left where you'll see a series of default private posts. Navigate to 'Tips & Tricks for a successful class' to read a compilation of best practices with Piazza.",
      now: NOTHING,
      command: tips > 0 ? `${BIN} post-read view ${tips}${here}` : `${BIN} feed search "Tips & Tricks"${here}`,
    });
    return {
      ...head(view(`the setup page of class ${nid} (Configure Your Class ${str(n.course_number)})`, "its steps in order"), { page: manageUrl(nid) }),
      notice: "We\u2019ve changed our class setup flow to make it easier for you. Follow the steps below to get started setting up your class. Or skip this setup if you\u2019re already familiar with how to set up your class via the \u2018Manage Class\u2019 tab.",
      about: "Follow the guided setup below to get your class started on Piazza. Contact us at team@piazza.com if you need help getting started with your class.",
      tutorial: "See a tutorial for step by step guidance: https://support.piazza.com/support/solutions/articles/48001141422-configure-your-class",
      count: count(steps.length, steps.length, "step"),
      steps,
      syllabus_blurb: `This term we will be using Piazza for class discussion. The system is highly catered to getting you help fast and efficiently from classmates, the TA, and myself. Rather than emailing questions to the teaching staff, I encourage you to post your questions on Piazza. If you have any problems or feedback for the developers, email team@piazza.com. Find our class signup link at: ${w.signupLink(n)}`,
      finish: "The changes you've made so far are saved. You can visit 'Manage Class' at any time to make further edits. You can also come back to this Setup page to continue setting up your class if you select the \"I'll do this later\" link below.",
      // Finish Setup also sends network.mark_seen {message: "exp"} (the page's own record that setup was finished): not sent here.
      ...moves([
        { action: "Finish Setup and Continue to Class Q&A, or I\u2019ll do this later", command: `${BIN} feed${here}` },
        { action: "open Manage Class", command: `${IC} manage${here}` },
      ]),
    };
  },
};

// ---------------------------------------------------------------------------------------------
// The class menu and the user menu

const menu: Command = {
  spec: {
    path: "instr-class menu",
    screen: "list",
    summary: "The class menu of the top bar as an instructor sees it: the account's classes in the menu's order (new posts, status, role), then Create a New Class, Join Another Class and Clone This Class",
    flags: [CLASS_FLAG, { name: "inactive", type: "boolean", desc: "Show the inactive classes too (Show inactive classes)" }],
    examples: [`${IC} menu`, `${IC} menu --inactive`],
    notes: ["One request (the Manage Class page of the class); it changes nothing"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid);
    const all = flagBool(parsed, "inactive");
    const shown = w.menuClasses(v.user, all);
    const hidden = dicts(v.user.networks).length - w.menuClasses(v.user, false).length;
    const rows = shown.map((one) => {
      const id = str(one.id);
      return { id, course_number: str(one.course_number), name: str(one.name), term: str(one.term), new_posts: w.newPosts(v.user, id), status: w.menuStatus(one), role: w.roleWord(v.user, id) };
    });
    const out = listView({
      name: "classes",
      noun: "class",
      view: view(all ? "the class menu with Show inactive classes on" : "the class menu (Class selection)", "in the menu's order"),
      page: classUrl(nid),
      tabs: tabLine([{ name: "active classes", command: `${IC} menu` }, { name: "Show inactive classes", command: `${IC} menu --inactive` }], all ? "Show inactive classes" : "active classes"),
      open: `${BIN} feed --class <id>`,
      rows,
      total: rows.length,
      offset: 0,
      extra: { this_class: `${nid} (${w.classLabel(v.network)})`, ...(!all && hidden > 0 ? { hidden: plural(hidden, "inactive class", "inactive classes") } : {}) },
    });
    if (rows.length) out.count = count(rows.length, rows.length, "class", "classes");
    else out.classes = empty("class", "in this account", "classes");
    out.buttons = [
      { button: "Create a New Class", command: `${IC} create-class --name <course name> --number <course number> --term <term> --enrollment <estimate>${inClass(parsed)}` },
      { button: "Join Another Class", command: `${BIN} account find-classes` },
      { button: "Clone This Class", command: `${IC} clone-class --term <term> --start-date <MM/DD/YYYY>${inClass(parsed)}` },
    ];
    out.help = [`Run \`${BIN} config set class <id>\` to work in another class`, `Run \`${BIN} account move-class <id> --to <position>\` to reorder the menu (Manage class dropdown)`];
    return out;
  },
};

const userMenu: Command = {
  spec: {
    path: "instr-class user-menu",
    screen: "item",
    summary: "The user menu of the top bar (the gear) as an instructor sees it, item by item with the command that does the same: Account Settings, Theme, dark and compact mode, Piazza License Portal, Support, Report Bug, Piazza Homepage, Create a New Class, Join Another Class, Clone This Class, Log Out",
    flags: [CLASS_FLAG],
    examples: [`${IC} user-menu`],
    notes: ["One request (the Manage Class page of the class); it changes nothing", "Admin Dashboard is listed only for a school administrator; Piazza License Portal only for a professor of a class without a school licence"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid);
    const config = dict(v.user.config);
    const dark = Boolean(config.dark_mode);
    const compact = Boolean(dict(config.feed).compact_mode);
    const isProf = v.role > 5;
    const schoolLicence = Boolean(dict(dict(v.network.licensing).how).school_license);
    const admin = Boolean(dict(v.user.feed_prefetch).can_access_school_admin);
    const here = inClass(parsed);
    const items: Action[] = [
      { action: "Account Settings", command: `${BIN} account settings` },
      { action: "Theme", command: `${BIN} account color ${nid} <colour>` },
      { action: dark ? "Enable Light Mode" : "Enable Dark Mode", command: `${BIN} account theme ${dark ? "light" : "dark"}` },
      { action: compact ? "Exit Compact Mode" : "Enable Compact Mode", command: `${BIN} account compact ${compact ? "off" : "on"}` },
    ];
    if (isProf && !schoolLicence) items.push({ action: "Piazza License Portal", command: `${IC} licence-portal${here}` });
    items.push({ action: "Report Bug", command: `${BIN} account bug-report` });
    items.push({ action: "Create a New Class", command: `${IC} create-class --name <course name> --number <course number> --term <term> --enrollment <estimate>${here}` });
    items.push({ action: "Join Another Class", command: `${BIN} account find-classes` });
    items.push({ action: "Clone This Class", command: `${IC} clone-class --term <term> --start-date <MM/DD/YYYY>${here}` });
    items.push({ action: "Log Out", command: `${BIN} account logout` });
    return {
      ...head(view(`the user menu (Settings menu) in class ${nid}`, "in the menu's order"), { page: classUrl(nid) }),
      signed_in_as: str(v.user.name),
      ...moves(items),
      web_pages: [
        { item: "Support", address: "https://support.piazza.com/" },
        { item: "Piazza Homepage", address: "https://piazza.com/signup" },
        ...(admin ? [{ item: "Admin Dashboard", address: "https://piazza.com/classes/school_export" }] : []),
      ],
    };
  },
};

// ---------------------------------------------------------------------------------------------
// A new class, a clone

const createClass = defineWrite(api, {
  spec: {
    path: "instr-class create-class",
    summary: "Create a New Class at the school of the class (the school's create page): its course number, name, term and estimated enrollment; then join it as its professor",
    flags: [
      CLASS_FLAG,
      { name: "number", type: "string", value: "<course number>", desc: "Course Number (required)" },
      { name: "name", type: "string", value: "<course name>", desc: "Course Name (required)" },
      { name: "term", type: "string", value: "<term>", desc: "Its term as the page's Selected term lists it: Fall 2026, Winter 2027, Spring 2027, ..., Other (required)" },
      { name: "enrollment", type: "int", value: "<number>", desc: "Estimated enrollment, 0 to 1000000 (required)" },
    ],
    examples: [`${IC} create-class --number "<course number>" --name "<course name>" --term "Fall 2027" --enrollment 40 --dry-run`],
    notes: [
      "Two requests: the class (the school's name), the new class (network.create); the page then asks to join it, as `account join <class> --role professor` does",
      "The page's terms checkbox (\"Please agree to our terms and conditions\") is checked in the page only; nothing of it is sent",
      "It adds a class to the account: try it with --dry-run first",
    ],
  },
  noDiff: `a new class has no state before it: \`${BIN} instr-class menu\` lists it once you joined it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const number = flagString(parsed, "number");
    const name = flagString(parsed, "name");
    const term = flagString(parsed, "term");
    const enrollment = parsed.flags.enrollment;
    if (!number?.trim() || !name?.trim() || !term?.trim() || enrollment === undefined) usage("Please fill in all the fields: --number, --name, --term and --enrollment");
    if (typeof enrollment !== "number" || enrollment < 0) usage("Please enter a positive estimated enrollment.");
    if (enrollment > 1_000_000) usage("Estimated enrollment cannot be larger than 1000000.");
    const school = isDryRun(parsed) ? "<the school of class " + nid + ", read when sent>" : str((await readClass(nid)).network.school);
    return {
      target: `the school of class ${nid}: Create a New Class`,
      effect: `a new class ${number}: ${name} (${term}) at the school`,
      operation: "instr-class-create",
      input: { body: { name, course_number: number, term, enrollment: String(enrollment), funnel_event: true, school } },
      done: `created the class ${number}: ${name} (${term})`,
      after: (answer) => ({ new_class: str(dict(answer).id) }),
      help: [`Run \`${BIN} account join <the new class> --role professor\` to join it as its professor, as the page asks next`],
    };
  },
});

const cloneClass = defineWrite(api, {
  spec: {
    path: "instr-class clone-class",
    summary: "Clone This Class for another term (the clone page): a new class with this class's information, Q&A settings, and optionally its folders, resources and course information",
    flags: [
      CLASS_FLAG,
      { name: "term", type: "string", value: "<term>", desc: "Course Term of the new class, as the page's select lists it (required)" },
      { name: "start-date", type: "string", value: "<MM/DD/YYYY>", desc: "Course Start Date (required, as the page's date picker writes it)" },
      { name: "number", type: "string", value: "<course number>", desc: "Course Number; default: this class's" },
      { name: "name", type: "string", value: "<course name>", desc: "Course Name; default: this class's" },
      { name: "enrollment", type: "int", value: "<number>", desc: "Estimated Enrollment; default: this class's" },
      { name: "join-code", type: "string", value: "<code>", desc: "Its access code; default: this class's stored code" },
      { name: "anonymity", type: "string", value: "<on|off>", choices: ["on", "off"], desc: "Posting Anonymously Enable (on) or Disable (off); default: as this class (a class without anonymity keeps none)" },
      { name: "private-posts", type: "string", value: "<on|off>", choices: ["on", "off"], desc: "Private Posts Enable (on) or Disable (off); default on" },
      { name: "instructor-self-signup", type: "string", value: "<on|off>", choices: ["on", "off"], desc: "Instructor Self-Signup; default off (the page's Disable)" },
      { name: "inactive", type: "boolean", desc: "Create it Inactive" },
      { name: "folders", type: "boolean", desc: "Clone Class Folders" },
      { name: "resources", type: "boolean", desc: "Clone my class resources" },
      { name: "info", type: "boolean", desc: "Clone my course information (description, general information)" },
    ],
    examples: [`${IC} clone-class --term "Fall 2027" --start-date 09/01/2027 --folders --resources --dry-run`],
    notes: [
      "Two requests: the class (the values the page fills in), the clone (network.clone); the answer is the new class's address",
      "If the class has already been created, any cloned settings or content will simply be added to the class (the page's words)",
      "It adds a class to the account: try it with --dry-run first",
    ],
  },
  noDiff: `a new class has no state before it: \`${BIN} instr-class menu\` lists it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const term = flagString(parsed, "term");
    if (!term?.trim()) usage("--term <term> is required (the page's select starts at -- Select a term --)");
    const start = flagString(parsed, "start-date");
    if (!start) usage("Please select Course Start Date: --start-date <MM/DD/YYYY>");
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(start)) usage(`--start-date is MM/DD/YYYY, as the page's date picker writes it, not '${start}'`);
    const choice = (flag: string): boolean | undefined => {
      const value = flagString(parsed, flag);
      return value === undefined ? undefined : value === "on";
    };
    const dry = isDryRun(parsed);
    const v = dry ? undefined : await readClass(nid);
    const n = v?.network;
    const pick = (flag: string, key: string): string => flagString(parsed, flag) ?? (n ? str(n[key]) : `<this class's ${key}, read when sent>`);
    const anonymityChoice = choice("anonymity");
    const anonymity = n && str(n.anonymity) === "no" ? "no" : anonymityChoice === undefined ? (n ? (str(n.anonymity) === "stud" ? "stud" : "full") : "<as this class: full or stud, read when sent>") : anonymityChoice ? "full" : "stud";
    const joinCode = pick("join-code", "join_code");
    const coded = n ? (w.codeOn(n) && joinCode !== "") || num(n.no_email) === 1 : false;
    const autoJoin = (n ? (coded ? "code" : "all") : "<all, or code when this class uses its access code, read when sent>") + (choice("instructor-self-signup") ? "" : ",no-profs");
    const enrollment = parsed.flags.enrollment;
    const body: Dict = {
      new_course_name: pick("name", "name"),
      new_course_number: pick("number", "course_number"),
      anonymity,
      old_course_id: nid,
      status: flagBool(parsed, "inactive") ? "inactive" : "active",
      new_term: term,
      join_code: joinCode,
      private_posts: choice("private-posts") === false ? "no" : "yes",
      start_date: start,
      auto_join: autoJoin,
      enrollment: typeof enrollment === "number" ? String(enrollment) : n ? String(num(n.enrollment)) : "<this class's enrollment, read when sent>",
      good: false,
      favorites: false,
      notes: false,
      ...(flagBool(parsed, "folders") ? { clone_tags: 1 } : {}),
      clone_content: "none",
      clone_resources: flagBool(parsed, "resources"),
      clone_info: flagBool(parsed, "info"),
    };
    return {
      target: `class ${nid}: Clone This Class`,
      effect: `a new class ${String(body.new_course_number)}: ${String(body.new_course_name)} for ${term}, from class ${nid}`,
      operation: "instr-class-clone",
      input: { body },
      done: `cloned class ${nid} for ${term}`,
      after: (answer) => ({ new_class: typeof answer === "string" ? (answer.startsWith("/") ? `https://piazza.com${answer}` : answer) : JSON.stringify(answer) }),
      help: [`Run \`${IC} menu\` to see the new class in the class menu`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// The demo link, the licence portal

const demoLink: Command = {
  spec: {
    path: "instr-class demo-link",
    screen: { none: "a link to copy and give to a colleague: opening it signs the account out" },
    summary: "Share Your Class: the class demo link (Copy Class Demo link), a restricted, read only version of the class where all students' names are anonymized and all student information hidden",
    flags: [CLASS_FLAG],
    examples: [`${IC} demo-link`],
    notes: ["One request (the Manage Class page); it changes nothing", "Opening the link in the browser where you are signed in logs you out of Piazza (the page's warning): give it to colleagues, do not open it yourself"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid);
    const auth = str(v.network.auth);
    if (!auth) fail("NOT_FOUND", `the page gives class ${nid} no demo link`, [`Run \`${IC} manage${inClass(parsed)}\``]);
    return {
      view: view(`Share Your Class, class ${nid}`),
      as_of: asOf(),
      about: "Professors appreciate Piazza best when they see how it is being used. Allow colleagues to view your class through a demo link - a restricted, read only version of your class where all students' names are anonymized and all student information hidden.",
      demo_link: `https://piazza.com/demo_login?nid=${nid}&auth=${auth}`,
      warning: `Opening this link in the same browser will log you out as ${str(v.user.email)}`,
    };
  },
};

/** The portal's price list by licence type (its tabs), in the page's words; `prices` keys of INFO.admin_info. */
const PRICE_WORDS: Array<[string, string, string]> = [
  ["individual_400", "Individual instructor license", "400 student max class size"],
  ["individual_700", "Individual instructor license", "700 student max class size"],
  ["individual_unlimited", "Individual instructor license", "Unlimited class size"],
  ["multiple", "Multiple instructor licenses", "each instructor license, regardless of class size"],
  ["department_2000", "Department/Small-Institute license", "Up to 2,000 students"],
  ["department_3000", "Department/Small-Institute license", "Up to 3,000 students"],
];

const licencePortal: Command = {
  spec: {
    path: "instr-class licence-portal",
    screen: "item",
    summary: "The Piazza License Portal (user menu): the licences the account bought or was granted, the prices by maximum class size, the school's terms; buying, invoices and discounts are done on the page",
    flags: [CLASS_FLAG],
    examples: [`${IC} licence-portal`],
    notes: ["One request (the portal page); it changes nothing", `Buying a licence and managing the ones bought need a browser (\`${BIN} coverage --status needs-browser\` has the steps): https://piazza.com/license_portal`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const answer = dict(await api.call("instr-class-licence-portal"));
    const info = dict(answer.info);
    const net = dict(answer.net);
    const admin = dict(info.admin_info);
    const prices = dict(admin.prices);
    const licensing = dict(info.licensing);
    const school = dict(licensing.school);
    const purchased = Object.entries(dict(licensing.licenses_purchased));
    const granted = Object.entries(dict(licensing.licenses_granted));
    const admins = Object.entries(dict(licensing.admin_grants));
    const describe = (entries: Array<[string, unknown]>): Output[] => entries.map(([id, one]) => ({ licence: id, ...Object.fromEntries(Object.entries(dict(one)).filter(([, value]) => typeof value !== "object").map(([key, value]) => [key, String(value)])) }));
    return {
      ...head(view("the Piazza License Portal of the account"), { page: "https://piazza.com/license_portal" }),
      class: `${str(net.name)} (${str(net.term)}): ${w.LICENCE_WORDS[str(dict(net.licensing).type)] ?? str(dict(net.licensing).type)}`,
      note: "Please note that instructors in classes with greater than 25 students do not need a license for the first 21 days of their class. To use the unpaid Piazza version, switch to 'contribution-supported' in 'Manage Class' where users see prompts to make an optional financial contribution.",
      license_types: ["Individual instructor license", "Multiple instructor licenses", "Department/Small-Institute license"],
      prices: PRICE_WORDS.filter(([key]) => prices[key] !== undefined).map(([key, type, size]) => ({ license_type: type, size, price: `$${num(prices[key])}${key.startsWith("department") ? "" : " per term"}` })),
      prices_note: "Please note: When teaching multiple classes in the same term, you will only need 1 license. If there are other instructors in your class, they do not need to purchase a license. Classes of up to 25 students do not require a license.",
      terms: strings(school.terms),
      licensed_terms: strings(school.licensed_terms).length ? strings(school.licensed_terms) : "none",
      available_licenses: num(licensing.available_licenses),
      licenses_purchased: purchased.length ? describe(purchased) : empty("licence", "bought by this account", "licences"),
      licenses_granted: granted.length ? describe(granted) : empty("licence", "granted to this account", "licences"),
      admins: admins.length ? describe(admins) : empty("administrator", "who can buy licences for this account", "administrators"),
      ...moves(
        [{ action: `cover class ${nid} with a licence code`, command: `${IC} licence-code <code>${inClass(parsed)}` }],
        ["buying a licence (Pay now, Request invoice, Split payment, Download a quote), Request a discount and Request a custom option: they are done on the page"],
      ),
    };
  },
};

// ---------------------------------------------------------------------------------------------

const group: Group = {
  name: "instr-class",
  summary: "The class as its instructor sees it: Manage Class and its General Settings (class information, licence, links, access code, self-signup, status, scheduled locks), Piazza Network settings, the setup page and its welcome post, the class and user menus, a new class, a clone, the demo link, the licence portal",
  subcommands: {
    manage,
    settings,
    info,
    "access-code": accessCodeCmd,
    "self-signup": selfSignup,
    licence,
    "licence-code": licenceCode,
    status,
    lock,
    "lock-schedule": lockSchedule,
    "import-settings": importSettings,
    "lti-unlink": ltiUnlink,
    "lti-sync": ltiSync,
    network,
    badge,
    "intro-post": introPost,
    setup,
    "welcome-post": welcomePost,
    menu,
    "user-menu": userMenu,
    "create-class": createClass,
    "clone-class": cloneClass,
    "demo-link": demoLink,
    "licence-portal": licencePortal,
  },
  fallback: "manage",
};

export default group;
