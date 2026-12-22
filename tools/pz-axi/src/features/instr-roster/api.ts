import { defineApi, rest } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-roster group: Enroll Students and Enroll Instructors of Manage Class.
 * The page is the Manage Class document (the class's estimated size and LMS roster sync in
 * `window.USER`); the members come from `network.get_all_users`; every change of the roster is the
 * class's partial `network.update` (src/manage-class.ts), whose
 * answer is the roster after it. What each request was seen sending: docs/api-notes.md.
 */
export const operations = {
  // Enable Add/Drop's first step: `{id, add_drop: true, no_downgrade: true, add_students}`. Answers [addresses to add, "uid,email" to drop] (code).
  "instr-roster-add-drop-check": piazzaRpc("network.update", {
    write: true,
    requires: ["[]:array"],
    summary: "compare a pasted or uploaded roster with the class: which addresses would be added and which students dropped",
  }),
  // "Resend activation email?": the welcome email again to every student who has not activated. The page ignores the answer.
  "instr-roster-resend": piazzaRpc("network.resend_activate", { write: true, summary: "send the welcome email again to every student who has not activated an account" }),
  // "Download Roster as CSV": a CSV file served as text/html, `?order=lastname` unless the list is sorted by first name.
  "instr-roster-csv": rest("GET", "/download_roster/{nid}", { response: "text", summary: "the student roster of a class as a CSV file (name, email, role, groups)" }),
};

export const api = defineApi(site, operations);
