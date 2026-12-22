import { dict, type Dict } from "axi-site-kit";
import { type Member } from "../../members.ts";

/**
 * The roster as Enroll Students and Enroll Instructors build it (configure_classes_react bundle):
 * who is listed, in which order and how, how pasted text becomes addresses, and the page's words.
 */

/** The page's `H`: "First Middle Last" is shown "Last, First Middle". */
export function lastFirst(name: string): string {
  const words = name.split(/\s/).filter((w) => w.length);
  if (!words.length) return name;
  const last = `${words.pop()},`;
  return [last, ...words].join(" ");
}

/** The page's `K`: by name, case-insensitive; a member without a name after every named one, then by address. */
function byPage(a: { name: string; email: string }, b: { name: string; email: string }): number {
  if (a.name && b.name) return a.name.toLowerCase() > b.name.toLowerCase() ? 1 : -1;
  if (a.name) return -1;
  return b.name || a.email > b.email ? 1 : -1;
}

export interface Listed extends Member {
  /** The name as the list shows it: "Last, First" by default, as kept with "Sort by First Name". */
  shown: string;
}

/** The list as the page draws it: names turned "Last, First" unless sorted by first name, then sorted. */
export function pageOrder(list: Member[], firstName: boolean): Listed[] {
  return list.map((m) => ({ ...m, shown: firstName || !m.name ? m.name : lastFirst(m.name) })).sort((a, b) => byPage({ name: a.shown, email: a.email }, { name: b.shown, email: b.email }));
}

/** The page's `Ct`: every address in any text (a pasted list, a CSV file), sorted, without repeats. */
export function parseEmails(text: string): string[] {
  return (text || "")
    .split(/[^\w@!#%$&'*+\-/=?^_`{}~.]/gi)
    .filter((t) => t && t.length > 3 && t.indexOf("@") > 0)
    .sort()
    .filter((t, i, all) => t !== all[i - 1]);
}

/** The member a command names: by id, or by any of its addresses (case-insensitive). */
export function findMember(list: Member[], ref: string): Member | undefined {
  const wanted = ref.trim();
  const lower = wanted.toLowerCase();
  return list.find((m) => m.id === wanted) ?? list.find((m) => m.addresses.some((a) => a.toLowerCase() === lower));
}

/** The member an address belongs to, if it is in the class. */
export const memberOf = (list: Member[], address: string): Member | undefined => list.find((m) => m.addresses.some((a) => a.toLowerCase() === address.toLowerCase()));

/** LMS roster sync: the page shows no enrolment form and the lists cannot be edited. */
export const rosterSync = (network: Dict): boolean => dict(dict(network.lti).roster_sync).enabled === true;

// The page's words.
export const STUDENTS_ABOUT = "The following students are enrolled in your class.";
export const INSTRUCTORS_ABOUT = "The following instructors are enrolled in your class.";
export const ACTIVATED = "Those who've activated their accounts will have names alongside their email addresses.";
export const STUDENT_HELPER = "Have all of your students been enrolled yet? Has each activated his/her account? You can always re-send the welcome emails to students who have not yet activated their Piazza accounts.";
export const INSTRUCTOR_HELPER = "Make sure all instructors are enrolled in the course. The more folks you have responding to student questions, the better!";
export const WELCOME = "Once added, they receive a Welcome email with a link to activate their Piazza account.";
export const LTI_ONLY = "Enrollment only allowed through LTI when automatic roster sync is enabled";
export const NO_EMAILS = "Please enter one or more email address";
export const FILE_NO_EMAILS = "File does not contain any emails";
export const INVITES_SENT = "Your invites have been sent!";
export const UPLOAD_DONE = "Your students have been enrolled successfully. Check the Student Roster below to see your updated roster.";
export const ADD_DROP_HELPER = "Check this option if you're uploading your latest roster or pasting it in. We will detect the newly added/missing names. You'll be able to confirm whether to add and/or drop those students in the next step.";
export const ADD_DROP_TITLE = "Please confirm that the following students will be added to or removed from your roster. Un-select those you would not like to add or drop.";
export const ADD_DROP_DONE = (added: number, removed: number): string => `Success! You've added ${added} new student(s) and removed ${removed} student(s).`;
export const UNENROLL_ALL_STUDENTS = "Un-enroll student(s)? (the page shows a warning before un-enrolling every student, and \"Learn more about cloning classes...\")";
export const UNENROLL_ALL_INSTRUCTORS = "Un-enroll instructor(s)? You are about to un-enroll the only instructor(s) in this class. If so, no instructors will have access.";
export const ENROLL_INST_TITLE = "Add Professors/TAs";
export const ENROLL_INST_BODY = "Please indicate whether each instructor is a professor or TA:";
export const notActivated = (count: number): string => (count === 1 ? "1 student has not activated his/her account." : `${count} students has not activated their account.`);
export const resendPrompt = (count: number): string => `The activation email will be re-sent to ${count} student(s). Do you wish to continue?`;
export const resent = (count: number): string => (count === 1 ? "Activation email resent to 1 student." : `Activation email resent to ${count} students.`);
export const enrolledBar = (count: number, estimated: unknown): string => `${count} enrolled out of ${estimated === undefined || estimated === null ? "" : String(estimated)} (estimated)`;
export const currentlyEnrolled = (count: number): string => `${count} Currently Enrolled`;
