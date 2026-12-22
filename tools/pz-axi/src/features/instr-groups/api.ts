import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-groups group: Create Groups and Manage Class Groups of Manage Class, and
 * the instructors' box of the teammate-search post. The groups are the class's
 * `config.class_sections` in the Manage Class document (`window.USER`); the members and their groups
 * come from `network.get_all_users`. Every change of the list of groups sends the WHOLE list
 * (`network.set_class_sections`); members are added and removed one group at a time
 * (`network.manage_users_to_sections`). What each request was seen sending: docs/api-notes.md.
 */
export const operations = {
  // Create, rename, delete, allow-join: the WHOLE list `{nid, class_sections: {section_list, allow_enroll}}`. Answers the roster.
  "instr-groups-save": piazzaRpc("network.set_class_sections", {
    write: true,
    requires: ["[].id:string"],
    summary: "save the class's whole list of groups and whether students may join them; answers the class's roster",
  }),
  // Manage, Add Students / Add Instructors `{nid, section, add_emails, is_prof?}`, Remove Selected `{nid, section, remove_ids}`.
  "instr-groups-members": piazzaRpc("network.manage_users_to_sections", {
    write: true,
    summary: "add members to one group by address, or remove members from it; answers who was added, who could not be, and the roster",
  }),
  // Create groups from a CSV file, "Confirm group assignments": the new list and every member's change at once (never captured).
  "instr-groups-import": piazzaRpc("network.set_users_to_sections", {
    write: true,
    summary: "save groups and group assignments read from a CSV file (the whole list, and the groups each member joins and leaves)",
  }),
  // The teammate-search requests of the class (the post "Search for Teammates!").
  "instr-groups-requests": piazzaRpc("network.get_groups", { write: false, requires: ["groups:array"], summary: "the teammate-search requests of a class, open and closed" }),
  // Instructors: "Mark all requests as closed". Answers every request after it.
  "instr-groups-close-all": piazzaRpc("network.close_all_groups", { write: true, requires: ["groups:array"], summary: "mark every teammate-search request of a class closed" }),
  // The class feed (date_desc, 170 at a time, as the page): the teammate post and its audience (`feed_groups`). Opens no post.
  "instr-groups-feed": piazzaRpc("network.get_my_feed", {
    write: false,
    requires: ["feed:array", "more:boolean", "feed[].id:string", "feed[].nr:number", "feed[].subject:string"],
    summary: "the class feed, for the teammate post and its audience",
  }),
  // Instructors: Make Post Public / Make Post Private (the post's config.feed_groups to "" or `instr_<nid>`).
  "instr-groups-make-public": piazzaRpc("content.make_public", { write: true, summary: "make the teammate-search post visible to the whole class" }),
  "instr-groups-make-private": piazzaRpc("content.make_private", { write: true, summary: "make the teammate-search post visible to instructors only" }),
};

export const api = defineApi(site, operations);
