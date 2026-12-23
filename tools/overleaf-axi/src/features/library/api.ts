import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The account's own library of references. */
export const operations = {
  "lib-list": rest("GET", "/library/references", { requires: ["items:array"], summary: "the entries of the library, or of its trash" }),
  "lib-add": rest("POST", "/library/references", { requires: ["items:array"], summary: "add entries" }),
  "lib-edit": rest("PUT", "/library/references/{entry}", { requires: ["id:string"], summary: "change an entry" }),
  "lib-delete": rest("POST", "/library/references/delete", { requires: ["deletedCount:number"], summary: "put entries into the trash, or delete them for good" }),
  "lib-restore": rest("POST", "/library/references/restore", { requires: ["restoredCount:number"], summary: "take entries out of the trash" }),
  "lib-file": rest("POST", "/library/references/download", { write: false, requires: ["downloadUrl:string"], summary: "make a .bib file of entries" }),
};

export const api = defineApi(site, operations);
