import { defineApi, pageData } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-class group: the class as its instructor sees it in Manage Class
 * (General Settings, Piazza Network Settings, the setup page), the class and user menus, creating
 * and cloning a class, the demo link and the licence portal. Ids carry the group's name, so that
 * they cannot clash with another group's operation for the same RPC method. What each one was seen
 * sending is in docs/api-notes.md; src/manage-class.ts holds the page and the settings save.
 */
export const operations = {
  // The setup page's welcome post and the Piazza Network intro note: a note in the folder `other`. Answers the new post.
  "instr-class-post": piazzaRpc("content.create", { write: true, requires: ["id:string", "nr:number"], summary: "post a note to the whole class (the welcome post, the Piazza Network intro note)" }),
  // A section of Manage Class marked done (`config.seen_message` of the class gets the name). Answers a text.
  "instr-class-mark-seen": piazzaRpc("network.mark_seen", { write: true, summary: "mark a section of the class's setup as done (Welcome post added!, intro note Published)" }),
  // Never sent live (the brief): a licence code, importing settings, the LMS link, a new class, a clone.
  "instr-class-licence-code": piazzaRpc("licensing.grant_department_licenses", { write: true, summary: "cover the class with a department licence code" }),
  "instr-class-import": piazzaRpc("network.import_settings", { write: true, summary: "copy Q&A settings, folders, resources or course information from another class" }),
  "instr-class-lti-unlink": piazzaRpc("network.remove_lti_id", { write: true, summary: "unlink an LMS course from the class" }),
  "instr-class-lti-sync": piazzaRpc("network.sync_roster", { write: true, summary: "sync the class roster from the linked LMS course now" }),
  "instr-class-create": piazzaRpc("network.create", { write: true, requires: ["id:string"], summary: "create a new class (the account becomes its professor)" }),
  "instr-class-clone": piazzaRpc("network.clone", { write: true, summary: "create a new class from this one (its settings, folders, resources)" }),
  // The Piazza License Portal: the account's licences and the prices are `window.INFO`, the class `window.NET_INFO`.
  "instr-class-licence-portal": pageData("/license_portal", {
    data: { info: { variable: "INFO" }, net: { variable: "NET_INFO" } },
    requires: ["info.admin_info.prices", "info.licensing.school.terms[]:string", "info.licensing.available_licenses:number", "net.licensing.type:string"],
    summary: "the Piazza License Portal (the account's licences, the prices, the school's terms)",
  }),
};

export const api = defineApi(site, operations);
