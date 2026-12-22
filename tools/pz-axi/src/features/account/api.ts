import { defineApi, multipart, pageData } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the account: the Account Settings page, the class menu, the user menu and the
 * join page. Everything the account settings show is `window.USER` of `/account_settings` (also
 * the class menu: its order, its badges); every save is one JSON-RPC method of `/logic/api`
 * (`piazzaRpc` in src/api.ts). How each was found, and which were never sent live: docs/api-notes.md.
 */
export const operations = {
  "account-unread-messages": piazzaRpc("memo.get_unread_message_count", { write: false, summary: "how many messages from employers this account has not read" }),

  // Preferences of the account: dark_mode, feed.compact_mode, class_list (the menu order). Answer "OK".
  "account-set": piazzaRpc("user.set", { write: true, summary: "save one preference of the account (dark mode, compact mode, the class menu order)" }),
  "account-unset": piazzaRpc("user.unset", { write: true, summary: "remove one saved preference of the account (dark mode off)" }),
  // Answers the whole account (USER). Email notifications, name and preferred email, another email, the password.
  "account-update": piazzaRpc("user.update", { write: true, summary: "save account settings: email notifications of a class, name and preferred email, another email, the password" }),
  "account-topbar-color": piazzaRpc("user.set_network_topbar_color", { write: true, summary: "the colour of a class's top bar (Theme)" }),
  "account-push-settings": piazzaRpc("user.update_push_settings", { write: true, summary: "push notifications of the installed app on or off" }),
  "account-remove-email": piazzaRpc("user.remove_email", { write: true, summary: "unlink another email of the account" }),
  "account-remove-photo": piazzaRpc("user.remove_photo", { write: true, summary: "remove the profile picture" }),
  "account-upload-photo": multipart("/upload/upload_photo", { method: "POST", response: "json", unwrap: "result", write: true, summary: "upload a profile picture (the answer is {result: the account}, as an RPC answer)" }),
  "account-drop": piazzaRpc("network.drop", { write: true, summary: "drop a class (leave it)" }),
  // The manage view of the class menu: Make inactive (instructor classes). The class settings form sends more keys.
  "account-make-inactive": piazzaRpc("network.update", { write: true, summary: "make a class inactive (the class menu's manage view)" }),

  // Join Another Class: the legacy page of the school lists its classes in `allClassesData`.
  "account-signup-page": pageData("/signup/{school}", {
    data: { classes: { variable: "allClassesData" }, school_emails: { variable: "schoolEmails" } },
    requires: ["classes.result[].cn:string", "classes.result[].n:string"],
    summary: "the join page of a school (its classes by term, with their ids and how one joins them)",
  }),
  "account-verify-codes": piazzaRpc("network.verify_class_access_codes", { write: false, summary: "check access codes of classes before joining them" }),
  "account-join": piazzaRpc("network.join", { write: true, summary: "join classes (as a student, a TA or a professor)" }),

  // The Piazza Network (careers): join = accept the terms, then opt in; leave = opt out; event digests.
  "account-accept-tos": piazzaRpc("user_profile.accept_tos", { write: true, summary: "accept the terms of the Piazza Network" }),
  "account-opt-in": piazzaRpc("user_profile.opt_in", { write: true, summary: "join the Piazza Network (employers can see the profile)" }),
  "account-opt-out": piazzaRpc("user_profile.opt_out", { write: true, summary: "leave the Piazza Network" }),
  "account-event-emails": piazzaRpc("company_event.toggle_event_emails", { write: true, summary: "event digest emails of the Piazza Network on or off" }),

  "account-logout": piazzaRpc("user.logout", { write: true, summary: "log out (ends the session)" }),
  "account-bug-report": piazzaRpc("generic.bug_report", { write: true, summary: "report a bug to Piazza (reaches the Piazza team)" }),
  "account-licence": piazzaRpc("licensing.create_student_license", { write: true, summary: "start a financial contribution for a class (a payment at Piazza's payment provider, or an invoice)" }),
};

export const api = defineApi(site, operations);
