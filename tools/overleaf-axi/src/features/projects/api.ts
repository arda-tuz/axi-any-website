import { defineApi, multipart, page, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** The list of projects and what its rows and its "New project" button do; the settings of one project. */
export const operations = {
  "project-new": rest("POST", "/project/new", { requires: ["project_id:string"], summary: "make an empty project or the example" }),
  "project-zip": multipart("/project/new/upload", { requires: ["project_id:string"], summary: "make a project from a zip file" }),
  "project-import": multipart("/project/new/import-document", { requires: ["project_id:string"], summary: "make a project from a Word or Markdown file" }),
  "project-clone": rest("POST", "/project/{project}/clone", { requires: ["project_id:string"], summary: "copy a project" }),
  "project-rename": rest("POST", "/project/{project}/rename", { response: "text", summary: "rename a project" }),
  "project-archive": rest("POST", "/project/{project}/archive", { body: "none", response: "text", summary: "archive a project" }),
  "project-unarchive": rest("DELETE", "/project/{project}/archive", { response: "text", summary: "take a project out of the archive" }),
  "project-trash": rest("POST", "/project/{project}/trash", { body: "none", response: "text", summary: "put a project into the trash" }),
  "project-untrash": rest("DELETE", "/project/{project}/trash", { response: "text", summary: "take a project out of the trash" }),
  "project-delete": rest("DELETE", "/project/{project}", { response: "text", summary: "delete a project for good" }),
  "project-leave": rest("POST", "/project/{project}/leave", { body: "none", response: "text", summary: "leave somebody else's project" }),
  "project-settings": rest("POST", "/project/{project}/settings", { response: "text", summary: "change a setting of a project" }),
  "project-words": rest("GET", "/project/{project}/wordcount", { requires: ["texcount.textWords:number"], summary: "count the words of a project" }),
  "project-page": page("/project/{project}", { summary: "the editor's page: the TeX Live versions and languages to choose from" }),
};

export const api = defineApi(site, operations);
