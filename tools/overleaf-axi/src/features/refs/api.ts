import { defineApi, rest } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";

const of = "/project/{project}";
/** The bibliography of one project: the entries of all its .bib files. */
export const operations = {
  "refs-list": rest("GET", `${of}/references`, { requires: ["items:array"], summary: "the entries of the .bib files" }),
  "refs-add": rest("POST", `${of}/add-bibtex-entry`, { requires: ["citationKey:string"], summary: "add one entry as BibTeX" }),
  "refs-new": rest("POST", `${of}/references`, { requires: ["keys:array"], summary: "add entries field by field" }),
  "refs-dois": rest("POST", `${of}/references/match-dois`, { write: false, requires: ["dois:array"], summary: "which DOIs the project has already" }),
};

export const api = defineApi(site, operations);
/** With the live channel: an entry is changed and deleted in the text of its file. */
export const both = defineApi(site, { ...shared, ...operations });
