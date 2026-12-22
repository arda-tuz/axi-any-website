import { defineApi, multipart, rpc } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-resources group: the course page of a class as its instructor edits it
 * (`/<school>/<term>/<course>/resources`, the class profile bundle) and the Course Page settings of
 * Manage Class. Ids carry the group's name, so that they cannot clash with another group's operation
 * for the same RPC method. What each one was seen sending is in docs/api-notes.md.
 */
export const operations = {
  // The WHOLE section list `{nid, info: [...]}`. Answers the resources and the sections as saved.
  "instr-resources-sections": piazzaRpc("network.update_resource_sections", {
    write: true,
    requires: ["resources:array", "resource_section_info:array"],
    summary: "save the resource sections of the course page (the whole list: titles, date columns, order, sort)",
  }),
  "instr-resources-link": piazzaRpc("content.create", { write: true, requires: ["id:string"], summary: "add a link to a resource section" }),
  // The note "Post a note" opens New Post with: an announcement unless its box is unticked.
  "instr-resources-note": piazzaRpc("content.create", { write: true, requires: ["id:string", "nr:number"], summary: "post the class note about a resource that \"Post a note\" fills in" }),
  "instr-resources-set-config": piazzaRpc("content.set_config", { write: true, summary: "make a resource visible to everyone or to instructors only" }),
  // The resource as the page holds it, with the change and `cid`. Answers the resource without its content.
  "instr-resources-edit": piazzaRpc("content.update", { write: true, requires: ["id:string", "config"], summary: "change a resource's title, date or link address" }),
  "instr-resources-delete": piazzaRpc("content.delete", { write: true, summary: "delete a resource" }),
  // `call_rb`: /main/api with the method in the body only; the post itself stays.
  "instr-resources-unannounce": rpc("/main/api", "content.unannounce", { write: true, methodIn: "body", paramsKey: "params", unwrap: "result", surfaceKey: "content.unannounce", summary: "take an announcement off the course page" }),
  // Uploads. add_resource answers the new resource; the site keeps `name` with "_" for spaces as its title.
  "instr-resources-add-file": multipart("/class_profile/add_resource", { write: true, unwrap: "result", requires: ["id:string", "subject:string"], summary: "upload a file to a resource section" }),
  "instr-resources-replace-file": multipart("/class_profile/update_resource", { write: true, requires: ["result:string", "updated:string"], summary: "replace a resource's file (its title becomes the new file's name)" }),
  // The two syllabus routes answer {error: false, result: {nid, syllabus, syllabus_old}}.
  "instr-resources-syllabus-upload": multipart("/class_profile/overwrite_syllabus", { write: true, summary: "upload or replace the class syllabus" }),
  "instr-resources-syllabus-delete": multipart("/class_profile/delete_syllabus", { write: true, summary: "delete the class syllabus" }),
};

export const api = defineApi(site, operations);
