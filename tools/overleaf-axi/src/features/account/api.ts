import { defineApi, page, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** What belongs to the account and not to one project. */
export const operations = {
  features: rest("GET", "/user/features", { summary: "what the plan allows" }),
  emails: rest("GET", "/user/emails", { requires: ["[].email:string"], summary: "the addresses of the account" }),
  contacts: rest("GET", "/user/contacts", { requires: ["contacts:array"], summary: "people one has shared projects with" }),
  notifications: rest("GET", "/notifications", { summary: "the notices above the list of projects" }),
  "notification-dismiss": rest("DELETE", "/notifications/{notification}", { response: "text", summary: "put a notice away" }),
  "system-messages": rest("GET", "/system/messages", { summary: "what Overleaf tells everybody" }),
  "mail-prefs": rest("GET", "/notifications/preferences/project/{project}", { summary: "which e-mails a project sends" }),
  "mail-prefs-set": rest("POST", "/notifications/preferences/project/{project}", { response: "text", summary: "choose which e-mails a project sends" }),
  "settings-set": rest("POST", "/user/settings", { response: "text", summary: "change a setting of the editor or the name" }),
  "word-learn": rest("POST", "/spelling/learn", { response: "text", summary: "add a word to the dictionary" }),
  "word-forget": rest("POST", "/spelling/unlearn", { response: "text", summary: "take a word out of the dictionary" }),
  "editor-page": page("/project/{project}", { summary: "the editor's page: settings, themes, dictionary" }),
};
export const api = defineApi(site, operations);
