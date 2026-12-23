import { defineApi, rest } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";

const of = "/project/{project}";
/** The file tree of the editor: folders, names, places, files from elsewhere. Text goes over the live channel and the upload of `src/api.ts`. */
export const operations = {
  "folder-new": rest("POST", `${of}/folder`, { requires: ["_id:string"], summary: "make a folder" }),
  "entity-rename": rest("POST", `${of}/{kind}/{entity}/rename`, { response: "text", summary: "rename a file or folder" }),
  "entity-move": rest("POST", `${of}/{kind}/{entity}/move`, { response: "text", summary: "move a file or folder" }),
  "entity-delete": rest("DELETE", `${of}/{kind}/{entity}`, { response: "text", summary: "delete a file or folder" }),
  "file-link": rest("POST", `${of}/linked_file`, { requires: ["new_file_id:string"], summary: "take a file from an address or another project" }),
  "file-refresh": rest("POST", `${of}/linked_file/{entity}/refresh`, { summary: "fetch a linked file again" }),
  "compile-for-link": rest("POST", `${of}/compile`, { write: false, requires: ["status:string"], summary: "compile the other project, for a file that its compile makes" }),
};

export const api = defineApi(site, operations);
/** The same with the shared requests, for the changes that need both. */
export const both = defineApi(site, { ...shared, ...operations });
