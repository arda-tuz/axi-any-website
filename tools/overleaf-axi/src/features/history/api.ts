import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The history: versions, what each changed, names for versions, and the ways back. */
export const operations = {
  updates: rest("GET", "/project/{project}/updates", { requires: ["updates:array"], summary: "the versions of a project" }),
  "tree-diff": rest("GET", "/project/{project}/filetree/diff", { requires: ["diff[].pathname:string"], summary: "which files differ between two versions" }),
  "text-diff": rest("GET", "/project/{project}/diff", { requires: ["diff"], summary: "what differs in one file between two versions" }),
  labels: rest("GET", "/project/{project}/labels", { summary: "the versions that have a name" }),
  "label-new": rest("POST", "/project/{project}/labels", { requires: ["id:string"], summary: "give a version a name" }),
  "label-delete": rest("DELETE", "/project/{project}/labels/{label}", { response: "text", summary: "take a name off a version" }),
  "file-restore": rest("POST", "/project/{project}/restore_file", { summary: "bring a deleted file back" }),
  "file-revert": rest("POST", "/project/{project}/revert_file", { summary: "set a file back to a version" }),
  "project-revert": rest("POST", "/project/{project}/revert-project", { summary: "set the whole project back to a version" }),
};

export const api = defineApi(site, operations);
