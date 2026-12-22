import { dict, str, type Dict } from "axi-site-kit";

/**
 * The words of Customize Q&A, as the page's bundle (configure_classes_react) writes them: labels
 * without their colon, the "If Enabled:" / "If Disabled:" helpers without their markup, the
 * options of the selects and radios. Kept in one place so the commands print the page's words.
 */

export const SECTION = "Customize Q&A";
export const HEADING = "Q&A Settings";
export const ABOUT = "Fine tune your class Q&A by enabling private or anonymous posts.";

export const ANONYMITY = {
  label: "Posting Anonymously",
  on: 'If Enabled: Students can show up as "Anonymous" to both classmates and instructors.',
  off: 'If Disabled: Students can show up as "Anonymous" to classmates, but not to instructors.',
};
export const PRIVATE_POSTS = {
  label: "Private Posts",
  on: "If Enabled: Instructors and students will be able to post privately to instructors.",
  off: "If Disabled: Only instructors will be able to post privately to instructors.",
};
export const PRIVATE_DEFAULT = { label: "Private Posts as Default", on: 'If Enabled: The "post to" option will default to post privately to instructors.' };
export const PRIVATE_ONLY = {
  label: "Only Allow Private Posts",
  on: "If Enabled: Students will only be allowed to post privately to instructors. Instructors can change private posts into anonymous public posts.",
};
export const SYNTAX = { label: "Syntax Highlighting within <pre> tags", note: "If our syntax highlighter doesn't make sense for your class, you can disable this feature here" };
export const CODE_RUNNER = { label: "Runnable Code Snippets", on: "If Enabled: Instructors and students can run code snippets on published posts." };
export const CODE_LANGUAGE = { label: "Default programming language", note: "Code snippets will default to the selected programming language." };
export const STUDENT_POLLS = {
  label: "Student Polls",
  on: "If Enabled: Instructors and students will be able to post polls.",
  off: "If Disabled: Only instructors will be able to post polls.",
};
export const COPY_PASTE = {
  label: "Context-Aware Copy-Paste",
  on: "If Enabled: Text copied and pasted within your class will include attribution (author and post number) and use block quote formatting.",
};
export const TAGGING = {
  label: "Instructor Tagging in Posts",
  on: "If Enabled: Instructors will be able to tag fellow instructors in posts. When tagged, instructors receive real-time email updates bypassing email preferences.",
  off: "If Disabled: No one will be able to tag instructors in posts.",
};
export const STUDENT_TAGGING = { label: "Students can tag instructors", on: "If Enabled: Students will be also able to tag instructors in posts." };
export const STUDENT_EDIT = {
  label: "Collaborative Post Editing for Students",
  on: "If Enabled: Students can collaborate and edit other students' questions, notes, and polls.",
  off: "If Disabled: Students can only edit their own questions, notes, and polls.",
};
export const DUPLICATES = {
  label: "Duplicate Post Suggestions",
  on: "If Enabled: When instructors and students are posting, they will be prompted with suggestions of posts that may be similar.",
  off: "If Disabled: Instructors and students will not be prompted with post suggestions.",
};
export const FOLLOWUP_RESOLVE = {
  label: "Resolved/Unresolved Toggle on Followups",
  note: 'If resolved/unresolved designators for followups are irrelevant, disable these actions (recommended when students use followups to generate discussions with no single "right" answer). To display followup count in your feed, click "Show Followup Count" in the dropdown menu above your feed.',
};
export const READING_LIST = {
  label: "Reading List",
  on: 'If Enabled: Help your students catch up if they haven\'t been keeping up-to-date on Piazza posts in your class, by flagging posts as part of their Reading List. You can set an additional flag that requires a student to have read the post before they can create a new one. Reading List posts appear in a "my reading list" bin for students\u2019 easy access, right below the "pinned" bin.',
  off: "If Disabled: Instructors are not able to add posts to a reading list.",
};
export const TIMER = {
  label: "Timer Delays",
  note: "Timer delays allow instructors to hold off on answering student questions immediately, thereby encouraging other students to answer questions in the meanwhile. You can see when the timers are up and questions are due to be answered. Only instructors can see the timer.",
};
export const TIMER_LENGTH = { label: "Default timer length", note: "You will be able to set the timer on a post by post basis, but it defaults to the time selected here" };
export const TIMER_DEFAULT = { label: "Default to timer on", note: "By default, every instructor answer will be set to a timer." };
export const AI = { label: "AI Summaries", note: "Summaries may contain inaccuracies. Be sure to check individual posts or comments for accuracy." };
export const SUMMARY_LANGUAGE = { label: "Language" };
export const FOLLOWUP_SUMMARIES = {
  label: "Followup Summarization",
  on: "If Enabled: Posts with 5+ followups will have the ability to summarize them",
  tip: "Any post with 5 or more followup comments will display a \u2018Summarize\u2019 button. Once someone clicks this button, a summary of the followup comments will appear for everyone that can view the post. An updated summary can be generated once new followup comments are made.",
};
export const FOLDER_SUMMARIES = {
  label: "Folder Summarization",
  on: "If Enabled: Folders with at least 5 posts will have the ability to summarize them",
  tip: "Everyone will see a \u2018Folder Summary\u2019 box beneath the \u2018Class at a Glance\u2019 box. Folders with at least 5 posts will show in a drop-down in which you can select which folder you\u2019d like to summarize. This summary is generated for each individual user.",
};

/** Runnable Code Snippets' languages (the page's id -> name), in the select's order (by name). */
const LANGUAGE_NAMES: Record<string, string> = { 3: "Perl", 10: "Java", 11: "C", 17: "Ruby", 27: "C#", 28: "Bash", 29: "PHP", 35: "JavaScript", 41: "C++", 47: "Kotlin", 50: "VB", 85: "Swift", 95: "Racket", 116: "Python", 117: "R" };
/** The language the select shows when the class has none saved. */
export const DEFAULT_LANGUAGE = "35";
// The page sorts with `a.label > b.label`: by UTF-16 code unit, so "PHP" comes before "Perl".
export const LANGUAGES = Object.entries(LANGUAGE_NAMES)
  .map(([id, name]) => ({ id, name }))
  .sort((a, b) => (a.name > b.name ? 1 : -1));

/** The language a class's snippets default to, as the select shows it (undefined: a saved id the select does not have). */
export function codeLanguage(config: Dict): { id: string; name: string | undefined } {
  const id = str(config.default_coding_language) || DEFAULT_LANGUAGE;
  return { id, name: LANGUAGE_NAMES[id] };
}

/** AI Summaries' languages, in the select's order. The first is the default, saved as null. */
export const ENGLISH = "English (default)";
export const SUMMARY_LANGUAGES = [ENGLISH, "Arabic", "Chinese (Simplified)", "Chinese (Traditional)", "French", "German", "Greek", "Hebrew", "Italian", "Japanese", "Korean", "Portuguese", "Russian", "Spanish"];
export const summaryLanguage = (config: Dict): string => str(config.summarize_language) || ENGLISH;

/** Timer Delays' lengths: what is saved (`delay`, in half hours), the radio's label, the word a command takes. */
export const TIMER_LENGTHS = [
  { delay: 1, label: "30 minutes", word: "30m" },
  { delay: 4, label: "2 hours", word: "2h" },
  { delay: 8, label: "4 hours", word: "4h" },
  { delay: 16, label: "8 hours", word: "8h" },
  { delay: 48, label: "24 hours", word: "24h" },
];

export interface Timer {
  enabled: boolean;
  /** The saved delay; 1 (30 minutes) when none is saved, as the page reads it. */
  delay: number;
  default: boolean;
}
export function timerOf(config: Dict): Timer {
  const timer = dict(config.timer);
  return { enabled: timer.enabled === true, delay: typeof timer.delay === "number" && timer.delay > 0 ? timer.delay : 1, default: timer.default === true };
}
export const lengthLabel = (delay: number): string => TIMER_LENGTHS.find((one) => one.delay === delay)?.label ?? `${delay * 30} minutes (a length the page's radios do not offer)`;

export const enabled = (on: boolean): string => (on ? "Enabled" : "Disabled");
export const classLabel = (network: Dict): string => `${str(network.course_number)}: ${str(network.name)}${network.term ? `, ${str(network.term)}` : ""}`;
