import { count, defineWrite, flagString, head, moves, str, usage, view, type Action, type Command, type Dict, type Group, type Output, type Parsed, type State } from "axi-site-kit";
import { manageTabs, manageUrl } from "../../around.ts";
import { readClass, settingSave, type ClassView } from "../../manage-class.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { api } from "./api.ts";
import * as w from "./words.ts";

/**
 * Customize Q&A of Manage Class: the class-wide Q&A settings, each shown with the page's words and
 * saved on its own.
 *
 * - `show` is one request (the Manage Class page, `window.USER`) and changes nothing.
 * - Every other subcommand saves one setting with `network.update` and only the keys that change
 *   (src/manage-class.ts): the class, the save, the class again, so before and after come from the
 *   site. The same value is a no-op after the first request.
 * - What the page couples, the command couples: turning Private Posts off also clears its two
 *   options, Only Allow Private Posts also checks Private Posts as Default. A setting the page does
 *   not show (an option of a switch that is off, Posting Anonymously of a class without anonymous
 *   posts, AI Summaries turned off for the school) is refused before anything is sent.
 */

const QA = `${BIN} instr-qa-settings`;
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
const { enabled } = w;

// ---------------------------------------------------------------------------------------------
// What the class holds, as the page reads it

const anonymityShown = (v: ClassView): boolean => str(v.network.anonymity) !== "no";
const privatePosts = (v: ClassView): boolean => str(v.network.private_posts) !== "no";
const privateDefault = (v: ClassView): boolean => v.config.default_posts_to_private === true;
const privateOnly = (v: ClassView): boolean => v.config.private_posts_only === true;
const codeRunner = (v: ClassView): boolean => v.config.code_runner_disabled !== true;
const tagging = (v: ClassView): boolean => v.config.disable_mentions !== true;
const aiShown = (v: ClassView): boolean => (v.network.school_ai_config as Dict | null | undefined)?.disable_summaries !== true;
const languageName = (v: ClassView): string => {
  const { id, name } = w.codeLanguage(v.config);
  return name ?? `${id} (a language the page's select does not offer)`;
};

/** The refusal of a setting the page does not show in this class, or undefined when it does. */
type Shown = (v: ClassView, nid: string, here: string) => { why: string; help: string[] } | undefined;
const underPrivatePosts: Shown = (v, nid, here) =>
  privatePosts(v) ? undefined : { why: `Private Posts is Disabled in class ${nid}: the page shows its options only while it is Enabled`, help: [`Run \`${QA} private-posts on${here}\` first`] };
const underCodeRunner: Shown = (v, nid, here) =>
  codeRunner(v) ? undefined : { why: `Runnable Code Snippets is Disabled in class ${nid}: the page shows the default programming language only while it is Enabled`, help: [`Run \`${QA} code-runner on${here}\` first`] };
const underTagging: Shown = (v, nid, here) =>
  tagging(v) ? undefined : { why: `Instructor Tagging in Posts is Disabled in class ${nid}: the page shows "Students can tag instructors" only while it is Enabled`, help: [`Run \`${QA} tagging on${here}\` first`] };
const aiBlock: Shown = (v, nid, here) => (aiShown(v) ? undefined : { why: `AI Summaries are turned off for the school of class ${nid}: the page does not show them`, help: [`Run \`${QA} show${here}\` to see the settings the page shows`] });
const refuse = (shown: Shown | undefined, v: ClassView, nid: string, here: string): void => {
  const no = shown?.(v, nid, here);
  if (no) usage(no.why, no.help);
};

// ---------------------------------------------------------------------------------------------
// Customize Q&A (read)

/** One setting: what it is, how it stands and the command that changes it. */
interface Row extends Action {
  state: string;
  means: string;
}

const show: Command = {
  spec: {
    path: "instr-qa-settings show",
    screen: "item",
    summary: "Customize Q&A of a class (for its instructors): every Q&A setting in the page's order, Enabled or Disabled or its value, what it means in the page's words, and the command that changes it",
    flags: [CLASS_FLAG],
    examples: [`${QA}`, `${QA} show --class <id>`],
    notes: [
      "One request (the Manage Class page); it changes nothing",
      "As on the page, an option of a switch that is off is not listed (not_shown says which), Posting Anonymously is not listed for a class without anonymous posts, and AI Summaries not when the school turned them off",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const v = await readClass(nid, "Customize Q&A");
    const here = inClass(parsed);
    const c = v.config;
    const flip = (name: string, on: boolean): string => `${QA} ${name} ${on ? "off" : "on"}${here}`;
    const rows: Row[] = [];
    const hidden: string[] = [];
    const add = (action: string, state: string, means: string, command: string): void => void rows.push({ action, state, means, command });

    if (anonymityShown(v)) {
      const on = str(v.network.anonymity) === "full";
      add(w.ANONYMITY.label, enabled(on), `${w.ANONYMITY.on} ${w.ANONYMITY.off}`, flip("anonymity", on));
    } else hidden.push(`${w.ANONYMITY.label}: the class has no anonymous posts at all (anonymity "no"), so the page shows no switch`);
    const pp = privatePosts(v);
    add(w.PRIVATE_POSTS.label, enabled(pp), `${w.PRIVATE_POSTS.on} ${w.PRIVATE_POSTS.off}`, flip("private-posts", pp));
    if (pp) {
      const only = privateOnly(v);
      add(w.PRIVATE_DEFAULT.label, enabled(privateDefault(v)), only ? `${w.PRIVATE_DEFAULT.on} (Greyed out while Only Allow Private Posts is Enabled: the command switches that off first.)` : w.PRIVATE_DEFAULT.on, only ? flip("private-only", only) : flip("private-default", privateDefault(v)));
      add(w.PRIVATE_ONLY.label, enabled(only), w.PRIVATE_ONLY.on, flip("private-only", only));
    } else hidden.push(`${w.PRIVATE_DEFAULT.label}, ${w.PRIVATE_ONLY.label}: shown only while ${w.PRIVATE_POSTS.label} is Enabled`);
    const syntax = c.disable_syntax !== true;
    add(w.SYNTAX.label, enabled(syntax), w.SYNTAX.note, flip("syntax", syntax));
    const runner = codeRunner(v);
    add(w.CODE_RUNNER.label, enabled(runner), w.CODE_RUNNER.on, flip("code-runner", runner));
    if (runner) add(w.CODE_LANGUAGE.label, languageName(v), w.CODE_LANGUAGE.note, `${QA} code-language <${w.LANGUAGES.map((one) => one.name).join("|")}>${here}`);
    else hidden.push(`${w.CODE_LANGUAGE.label}: shown only while ${w.CODE_RUNNER.label} is Enabled`);
    const polls = c.disable_student_polls !== true;
    add(w.STUDENT_POLLS.label, enabled(polls), `${w.STUDENT_POLLS.on} ${w.STUDENT_POLLS.off}`, flip("student-polls", polls));
    const paste = c.enable_context_paste === true;
    add(w.COPY_PASTE.label, enabled(paste), w.COPY_PASTE.on, flip("copy-paste", paste));
    const tags = tagging(v);
    add(w.TAGGING.label, enabled(tags), `${w.TAGGING.on} ${w.TAGGING.off}`, flip("tagging", tags));
    if (tags) {
      const students = c.enable_mentions_students === true;
      add(w.STUDENT_TAGGING.label, enabled(students), w.STUDENT_TAGGING.on, flip("student-tagging", students));
    } else hidden.push(`${w.STUDENT_TAGGING.label}: shown only while ${w.TAGGING.label} is Enabled`);
    const edit = c.disable_student_edit_post !== true;
    add(w.STUDENT_EDIT.label, enabled(edit), `${w.STUDENT_EDIT.on} ${w.STUDENT_EDIT.off}`, flip("student-edit", edit));
    const dupes = c.show_dupes === true;
    add(w.DUPLICATES.label, enabled(dupes), `${w.DUPLICATES.on} ${w.DUPLICATES.off}`, flip("duplicates", dupes));
    const resolve = c.disable_followup_resolve !== true;
    add(w.FOLLOWUP_RESOLVE.label, enabled(resolve), w.FOLLOWUP_RESOLVE.note, flip("followup-resolve", resolve));
    const reading = c.must_read === true;
    add(w.READING_LIST.label, enabled(reading), `${w.READING_LIST.on} ${w.READING_LIST.off}`, flip("reading-list", reading));
    const timer = w.timerOf(c);
    add(w.TIMER.label, enabled(timer.enabled), w.TIMER.note, flip("timer", timer.enabled));
    if (timer.enabled) {
      add(w.TIMER_LENGTH.label, w.lengthLabel(timer.delay), w.TIMER_LENGTH.note, `${QA} timer on --length <${w.TIMER_LENGTHS.map((one) => one.word).join("|")}>${here}`);
      add(w.TIMER_DEFAULT.label, enabled(timer.default), w.TIMER_DEFAULT.note, `${QA} timer on --default ${timer.default ? "off" : "on"}${here}`);
    } else hidden.push(`${w.TIMER_LENGTH.label}, ${w.TIMER_DEFAULT.label}: shown only while ${w.TIMER.label} is Enabled`);
    if (aiShown(v)) {
      add(`${w.AI.label}: ${w.SUMMARY_LANGUAGE.label}`, w.summaryLanguage(c), w.AI.note, `${QA} summary-language <language>${here}`);
      const followups = c.summarize_followups === true;
      add(`${w.AI.label}: ${w.FOLLOWUP_SUMMARIES.label}`, enabled(followups), `${w.FOLLOWUP_SUMMARIES.on} (${w.FOLLOWUP_SUMMARIES.tip})`, flip("followup-summaries", followups));
      const folders = c.summarize_folders === true;
      add(`${w.AI.label}: ${w.FOLDER_SUMMARIES.label}`, enabled(folders), `${w.FOLDER_SUMMARIES.on} (${w.FOLDER_SUMMARIES.tip})`, flip("folder-summaries", folders));
    } else hidden.push(`${w.AI.label}: turned off for the school of the class`);

    const out: Output = {
      ...head(view(`${w.SECTION} of class ${nid}`, `${w.HEADING} in the page's order`), { page: manageUrl(nid), tabs: manageTabs(parsed, "Customize Q&A") }),
      class: w.classLabel(v.network),
      about: w.ABOUT,
      count: count(rows.length, rows.length, "setting"),
      ...moves(rows),
    };
    if (hidden.length) out.not_shown = hidden;
    out.help = ["Each command saves one setting for the whole class; add --dry-run to see the exact save before sending it"];
    return out;
  },
};

// ---------------------------------------------------------------------------------------------
// One switch of Customize Q&A (write)

interface Switch {
  /** The subcommand. */
  name: string;
  /** The page's label. */
  label: string;
  /** The key of the state in the output. */
  field: string;
  summary: string;
  /** What the save sends and where the site keeps it, for the notes. */
  sends: string;
  read: (v: ClassView) => boolean;
  /** The keys sent next to `id` (only those that change). */
  params: (on: boolean, v: ClassView) => Dict;
  /** The settings the page changes with this one, in the output's words. */
  also?: (v: ClassView) => State;
  shown?: Shown;
  notes?: string[];
  /** More help lines: how to put back what the page changed with this switch. */
  undo?: (on: boolean, v: ClassView, here: string) => string[];
}

function switchCommand(one: Switch): Command {
  return defineWrite(api, {
    spec: {
      path: `instr-qa-settings ${one.name}`,
      summary: one.summary,
      positionals: [{ name: "state", desc: "on (Enabled) or off (Disabled)", required: true }],
      flags: [CLASS_FLAG],
      examples: [`${QA} ${one.name} off --dry-run`, `${QA} ${one.name} on --class <id>`],
      notes: [
        `Three requests: the class, the save (${one.sends}), the class again; the same state is a no-op after the first. --dry-run reads the class too (one request) to print the exact save`,
        ...(one.notes ?? []),
      ],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const on = onOff(positional(parsed, 0), one.label);
      const here = inClass(parsed);
      const v = await readClass(nid, "Customize Q&A");
      refuse(one.shown, v, nid, here);
      return settingSave({
        nid,
        view: v,
        params: one.params(on, v),
        target: `class ${nid}: ${w.SECTION}, ${one.label}`,
        effect: `${one.label} is ${enabled(on)} for the whole class`,
        done: `turned ${one.label} ${on ? "on" : "off"} in class ${nid}`,
        state: (now) => ({ [one.field]: enabled(one.read(now)), ...(one.also?.(now) ?? {}) }),
        sets: { [one.field]: enabled(on) },
        noop: (before) => (before[one.field] === enabled(on) ? `${one.label} is already ${enabled(on)} in class ${nid}` : undefined),
        check: `${QA} show${here}`,
        help: [`Run \`${QA} ${one.name} ${on ? "off" : "on"}${here}\` to switch it back`, ...(one.undo?.(on, v, here) ?? [])],
      });
    },
  });
}

const privateOptions = (v: ClassView): State => ({ private_posts_as_default: enabled(privateDefault(v)), only_allow_private_posts: enabled(privateOnly(v)) });

const SWITCHES: Switch[] = [
  {
    name: "anonymity",
    label: w.ANONYMITY.label,
    field: "posting_anonymously",
    summary: 'Posting Anonymously on or off: on, students can show up as "Anonymous" to classmates and instructors; off, to classmates only',
    sends: "network.update {id, anonymity: full|stud}",
    read: (v) => str(v.network.anonymity) === "full",
    params: (on) => ({ anonymity: on ? "full" : "stud" }),
    shown: (v, nid, here) => (anonymityShown(v) ? undefined : { why: `class ${nid} has no anonymous posts at all (anonymity "no"): the page shows no Posting Anonymously switch for it`, help: [`Run \`${QA} show${here}\` to see the settings the page shows`] }),
  },
  {
    name: "private-posts",
    label: w.PRIVATE_POSTS.label,
    field: "private_posts",
    summary: "Private Posts on or off: on, instructors and students can post privately to instructors; off, only instructors can (and its two options are cleared, as the page does)",
    sends: "network.update {id, private_posts: yes|no}; off also sends default_posts_to_private false and config.private_posts_only false when they are on",
    read: privatePosts,
    params: (on, v) => (on ? { private_posts: "yes" } : { private_posts: "no", ...(privateDefault(v) ? { default_posts_to_private: false } : {}), ...(privateOnly(v) ? { config: { private_posts_only: false } } : {}) }),
    also: privateOptions,
    undo: (on, v, here) => [
      ...(!on && privateOnly(v) ? [`Then run \`${QA} private-only on${here}\`: Only Allow Private Posts was Enabled and is cleared with it`] : []),
      ...(!on && privateDefault(v) && !privateOnly(v) ? [`Then run \`${QA} private-default on${here}\`: Private Posts as Default was Enabled and is cleared with it`] : []),
    ],
  },
  {
    name: "private-default",
    label: w.PRIVATE_DEFAULT.label,
    field: "private_posts_as_default",
    summary: 'Private Posts as Default on or off: on, the "post to" option of a new post defaults to the instructors (an option of Private Posts)',
    sends: "network.update {id, default_posts_to_private}, read back as config.default_posts_to_private",
    read: privateDefault,
    params: (on) => ({ default_posts_to_private: on }),
    shown: (v, nid, here) =>
      underPrivatePosts(v, nid, here) ?? (privateOnly(v) ? { why: `Only Allow Private Posts is Enabled in class ${nid}: the page greys out Private Posts as Default while it is`, help: [`Run \`${QA} private-only off${here}\` first`] } : undefined),
  },
  {
    name: "private-only",
    label: w.PRIVATE_ONLY.label,
    field: "only_allow_private_posts",
    summary: "Only Allow Private Posts on or off: on, students may post only privately to instructors (an option of Private Posts; as on the page, either change also checks Private Posts as Default)",
    sends: "network.update {id, config: {private_posts_only}}, plus default_posts_to_private true when it is off",
    read: privateOnly,
    params: (on, v) => ({ config: { private_posts_only: on }, ...(privateDefault(v) ? {} : { default_posts_to_private: true }) }),
    also: (v) => ({ private_posts_as_default: enabled(privateDefault(v)) }),
    shown: underPrivatePosts,
    undo: (on, v, here) =>
      privateDefault(v) ? [] : [on ? `Then run \`${QA} private-default off${here}\`: the page checked Private Posts as Default with this change` : `Run \`${QA} private-default off${here}\` to clear Private Posts as Default: the page checked it with this change`],
    notes: [`The page checks Private Posts as Default whenever this option changes, both ways; run \`${QA} private-default off\` after \`private-only off\` to clear it`],
  },
  {
    name: "syntax",
    label: w.SYNTAX.label,
    field: "syntax_highlighting",
    summary: "Syntax Highlighting within <pre> tags on or off",
    sends: "network.update {id, disable_syntax}, read back as config.disable_syntax",
    read: (v) => v.config.disable_syntax !== true,
    params: (on) => ({ disable_syntax: !on }),
  },
  {
    name: "code-runner",
    label: w.CODE_RUNNER.label,
    field: "runnable_code_snippets",
    summary: "Runnable Code Snippets on or off: on, instructors and students can run code snippets on published posts",
    sends: "network.update {id, config: {code_runner_disabled}}",
    read: codeRunner,
    params: (on) => ({ config: { code_runner_disabled: !on } }),
  },
  {
    name: "student-polls",
    label: w.STUDENT_POLLS.label,
    field: "student_polls",
    summary: "Student Polls on or off: on, students can post polls too; off, only instructors can",
    sends: "network.update {id, config: {disable_student_polls}}",
    read: (v) => v.config.disable_student_polls !== true,
    params: (on) => ({ config: { disable_student_polls: !on } }),
  },
  {
    name: "copy-paste",
    label: w.COPY_PASTE.label,
    field: "context_aware_copy_paste",
    summary: "Context-Aware Copy-Paste on or off: on, text copied within the class is pasted as a block quote with its author and post number",
    sends: "network.update {id, enable_context_paste}, read back as config.enable_context_paste",
    read: (v) => v.config.enable_context_paste === true,
    params: (on) => ({ enable_context_paste: on }),
  },
  {
    name: "tagging",
    label: w.TAGGING.label,
    field: "instructor_tagging",
    summary: "Instructor Tagging in Posts on or off: on, instructors can tag fellow instructors in posts (a tagged instructor gets an email at once); off, no one can tag instructors",
    sends: "network.update {id, disable_mentions}, read back as config.disable_mentions",
    read: tagging,
    params: (on) => ({ disable_mentions: !on }),
  },
  {
    name: "student-tagging",
    label: w.STUDENT_TAGGING.label,
    field: "students_can_tag_instructors",
    summary: "Students can tag instructors on or off (an option of Instructor Tagging in Posts)",
    sends: "network.update {id, enable_mentions_students}, read back as config.enable_mentions_students",
    read: (v) => v.config.enable_mentions_students === true,
    params: (on) => ({ enable_mentions_students: on }),
    shown: underTagging,
  },
  {
    name: "student-edit",
    label: w.STUDENT_EDIT.label,
    field: "collaborative_post_editing",
    summary: "Collaborative Post Editing for Students on or off: on, students can edit other students' questions, notes and polls; off, only their own",
    sends: "network.update {id, config: {disable_student_edit_post}}",
    read: (v) => v.config.disable_student_edit_post !== true,
    params: (on) => ({ config: { disable_student_edit_post: !on } }),
  },
  {
    name: "duplicates",
    label: w.DUPLICATES.label,
    field: "duplicate_post_suggestions",
    summary: "Duplicate Post Suggestions on or off: on, whoever posts is shown posts that may be similar",
    sends: "network.update {id, config: {show_dupes}}",
    read: (v) => v.config.show_dupes === true,
    params: (on) => ({ config: { show_dupes: on } }),
  },
  {
    name: "followup-resolve",
    label: w.FOLLOWUP_RESOLVE.label,
    field: "resolved_unresolved_toggle",
    summary: "Resolved/Unresolved Toggle on Followups on or off",
    sends: "network.update {id, config: {disable_followup_resolve}}",
    read: (v) => v.config.disable_followup_resolve !== true,
    params: (on) => ({ config: { disable_followup_resolve: !on } }),
  },
  {
    name: "reading-list",
    label: w.READING_LIST.label,
    field: "reading_list",
    summary: 'Reading List on or off: on, instructors can flag posts for the students\' "my reading list" bin',
    sends: "network.update {id, config: {must_read}}",
    read: (v) => v.config.must_read === true,
    params: (on) => ({ config: { must_read: on } }),
  },
  {
    name: "followup-summaries",
    label: `${w.AI.label}, ${w.FOLLOWUP_SUMMARIES.label}`,
    field: "followup_summarization",
    summary: "AI Summaries, Followup Summarization on or off: on, a post with 5 or more followups shows a Summarize button",
    sends: "network.update {id, config: {summarize_followups}}",
    read: (v) => v.config.summarize_followups === true,
    params: (on) => ({ config: { summarize_followups: on } }),
    shown: aiBlock,
  },
  {
    name: "folder-summaries",
    label: `${w.AI.label}, ${w.FOLDER_SUMMARIES.label}`,
    field: "folder_summarization",
    summary: "AI Summaries, Folder Summarization on or off: on, folders with at least 5 posts can be summarized",
    sends: "network.update {id, config: {summarize_folders}}",
    read: (v) => v.config.summarize_folders === true,
    params: (on) => ({ config: { summarize_folders: on } }),
    shown: aiBlock,
  },
];

// ---------------------------------------------------------------------------------------------
// The selects and the timer (write)

const codeLanguage = defineWrite(api, {
  spec: {
    path: "instr-qa-settings code-language",
    summary: "Default programming language of code snippets (an option of Runnable Code Snippets): by name, as the page's select lists it, or by its id",
    positionals: [{ name: "language", desc: w.LANGUAGES.map((one) => one.name).join(", "), required: true }],
    flags: [CLASS_FLAG],
    examples: [`${QA} code-language Python --dry-run`, `${QA} code-language JavaScript --class <id>`],
    notes: ["Three requests: the class, the save (network.update {id, config: {default_coding_language: <the language's id, as text>}}), the class again; the same language is a no-op after the first. --dry-run reads the class too", "A class with no language saved shows JavaScript, as on the page"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const text = positional(parsed, 0) ?? "";
    const language = w.LANGUAGES.find((one) => one.name.toLowerCase() === text.toLowerCase() || one.id === text);
    if (!language) usage(`'${text}' is not a language of the page's select`, [`The languages: ${w.LANGUAGES.map((one) => one.name).join(", ")}`]);
    const v = await readClass(nid, "Customize Q&A");
    refuse(underCodeRunner, v, nid, here);
    const before = languageName(v);
    return settingSave({
      nid,
      view: v,
      params: { config: { default_coding_language: language.id } },
      target: `class ${nid}: ${w.SECTION}, ${w.CODE_LANGUAGE.label}`,
      effect: `code snippets default to ${language.name}`,
      done: `set the default programming language of class ${nid} to ${language.name}`,
      state: (now) => ({ default_programming_language: languageName(now) }),
      sets: { default_programming_language: language.name },
      noop: (state) => (state.default_programming_language === language.name ? `code snippets of class ${nid} already default to ${language.name}` : undefined),
      check: `${QA} show${here}`,
      help: [`Run \`${QA} code-language ${before.split(" ")[0]}${here}\` to put the old language back`],
    });
  },
});

const summaryLanguage = defineWrite(api, {
  spec: {
    path: "instr-qa-settings summary-language",
    summary: "AI Summaries, Language: the language summaries are written in, as the page's select lists it (English (default), Arabic, ...)",
    positionals: [{ name: "language", desc: w.SUMMARY_LANGUAGES.join(", "), required: true }],
    flags: [CLASS_FLAG],
    examples: [`${QA} summary-language German --dry-run`, `${QA} summary-language "English (default)" --class <id>`],
    notes: [
      "Three requests: the class, the save (network.update {id, config: {summarize_language}}), the class again; the same language is a no-op after the first. --dry-run reads the class too",
      "English (default) is saved as null, as the page does; `English` is taken for it",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const text = positional(parsed, 0) ?? "";
    const language = text.toLowerCase() === "english" ? w.ENGLISH : w.SUMMARY_LANGUAGES.find((one) => one.toLowerCase() === text.toLowerCase());
    if (!language) usage(`'${text}' is not a language of the page's select`, [`The languages: ${w.SUMMARY_LANGUAGES.join(", ")}`]);
    const v = await readClass(nid, "Customize Q&A");
    refuse(aiBlock, v, nid, here);
    const before = w.summaryLanguage(v.config);
    return settingSave({
      nid,
      view: v,
      params: { config: { summarize_language: language === w.ENGLISH ? null : language } },
      target: `class ${nid}: ${w.SECTION}, ${w.AI.label}, ${w.SUMMARY_LANGUAGE.label}`,
      effect: `AI summaries of the class are written in ${language}`,
      done: `set the AI summaries language of class ${nid} to ${language}`,
      state: (now) => ({ ai_summaries_language: w.summaryLanguage(now.config) }),
      sets: { ai_summaries_language: language },
      noop: (state) => (state.ai_summaries_language === language ? `the AI summaries of class ${nid} are already in ${language}` : undefined),
      check: `${QA} show${here}`,
      help: [`Run \`${QA} summary-language "${before}"${here}\` to put the old language back`],
    });
  },
});

const timerState = (v: ClassView): State => {
  const timer = w.timerOf(v.config);
  return timer.enabled ? { timer_delays: "Enabled", default_timer_length: w.lengthLabel(timer.delay), default_to_timer_on: enabled(timer.default) } : { timer_delays: "Disabled" };
};

const timer = defineWrite(api, {
  spec: {
    path: "instr-qa-settings timer",
    summary: "Timer Delays on or off, with the default timer length and whether every instructor answer starts with a timer (Default to timer on)",
    positionals: [{ name: "state", desc: "on (Enabled) or off (Disabled)", required: true }],
    flags: [
      CLASS_FLAG,
      { name: "length", type: "string", value: "<30m|2h|4h|8h|24h>", choices: w.TIMER_LENGTHS.map((one) => one.word), desc: "Default timer length: 30 minutes, 2, 4, 8 or 24 hours (with on; kept when not given, 30 minutes for a timer that was off)" },
      { name: "default", type: "string", value: "<on|off>", choices: ["on", "off"], desc: "Default to timer on: every instructor answer is set to a timer (with on; kept when not given, off for a timer that was off)" },
    ],
    examples: [`${QA} timer on --length 2h --dry-run`, `${QA} timer on --default on`, `${QA} timer off`],
    notes: [
      "Three requests: the class, the save (network.update {id, config: {timer: {enabled: true, default, delay}}}, or config.timer {} for off), the class again; the same timer is a no-op after the first. --dry-run reads the class too",
      "The site keeps the length in half hours (delay 1, 4, 8, 16, 48); turning the timer off forgets its length and default, as on the page",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const here = inClass(parsed);
    const on = onOff(positional(parsed, 0), w.TIMER.label);
    const lengthWord = flagString(parsed, "length");
    const defaultWord = flagString(parsed, "default");
    if (!on && (lengthWord !== undefined || defaultWord !== undefined)) usage("--length and --default go with `timer on`: turning the timer off forgets them", [`Run \`${QA} timer off${here}\``]);
    const v = await readClass(nid, "Customize Q&A");
    const now = w.timerOf(v.config);
    const delay = lengthWord ? (w.TIMER_LENGTHS.find((one) => one.word === lengthWord)?.delay as number) : now.delay;
    const startsOn = defaultWord ? defaultWord === "on" : now.default;
    const wanted: State = on ? { timer_delays: "Enabled", default_timer_length: w.lengthLabel(delay), default_to_timer_on: enabled(startsOn) } : { timer_delays: "Disabled" };
    const old = now.enabled ? `${QA} timer on --length ${w.TIMER_LENGTHS.find((one) => one.delay === now.delay)?.word ?? "30m"} --default ${now.default ? "on" : "off"}${here}` : `${QA} timer off${here}`;
    return settingSave({
      nid,
      view: v,
      params: { config: { timer: on ? { enabled: true, default: startsOn, delay } : {} } },
      target: `class ${nid}: ${w.SECTION}, ${w.TIMER.label}`,
      effect: on ? `Timer Delays is Enabled, default timer length ${w.lengthLabel(delay)}, Default to timer on ${enabled(startsOn)}` : "Timer Delays is Disabled",
      done: on ? `set the timer delays of class ${nid}` : `turned Timer Delays off in class ${nid}`,
      state: timerState,
      sets: wanted,
      noop: (before) => (Object.keys(wanted).length === Object.keys(before).length && Object.entries(wanted).every(([key, value]) => before[key] === value) ? `the timer of class ${nid} already reads ${Object.values(wanted).join(", ")}` : undefined),
      check: `${QA} show${here}`,
      help: [`Run \`${old}\` to put the old timer back`],
    });
  },
});

const switches = Object.fromEntries(SWITCHES.map((one) => [one.name, switchCommand(one)])) as Record<string, Command>;
/** The page's order: the subcommands are listed as the settings appear. */
const ORDER = ["anonymity", "private-posts", "private-default", "private-only", "syntax", "code-runner", "code-language", "student-polls", "copy-paste", "tagging", "student-tagging", "student-edit", "duplicates", "followup-resolve", "reading-list", "timer", "summary-language", "followup-summaries", "folder-summaries"];
const writes: Record<string, Command> = { ...switches, "code-language": codeLanguage, timer, "summary-language": summaryLanguage };

const group: Group = {
  name: "instr-qa-settings",
  summary: "Customize Q&A of Manage Class (instructors): every class-wide Q&A setting, each saved on its own",
  subcommands: { show, ...Object.fromEntries(ORDER.map((name) => [name, writes[name] as Command])) },
  fallback: "show",
};

export default group;
