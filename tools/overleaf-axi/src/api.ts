import { defineApi, multipart, page, rest, upload } from "axi-site-kit";
import { site } from "./site.ts";

/**
 * The requests that belong to the site as a whole: who is signed in, the list of projects (every command that takes a
 * project by its name needs it), the live channel of the editor, and the pages and program files the surface reader fetches.
 * What one feature needs is declared in its group's `src/features/<group>/api.ts`.
 */
export const operations = {
  me: rest("GET", "/user/personal_info", { requires: ["id:string", "email:string"], summary: "who is signed in", probe: true }),
  projects: rest("POST", "/api/project", { write: false, requires: ["totalSize:number", "projects[].id:string", "projects[].name:string"], summary: "every project of the account", probe: true }),
  tags: rest("GET", "/tag", { requires: ["[]._id:string", "[].name:string", "[].project_ids:array"], summary: "the tags and their projects", probe: true }),
  entities: rest("GET", "/project/{project}/entities", { requires: ["entities[].path:string", "entities[].type:string"], summary: "the paths of the files of a project" }),
  "doc-text": rest("GET", "/project/{project}/doc/{doc}/download", { response: "text", summary: "the text of a document, as it is now" }),
  upload: multipart("/project/{project}/upload", { summary: "put a file into a project, over the one that is there" }),
  "room-open": rest("GET", "/socket.io/1/", { response: "text", tokens: false, surfaceKey: "/socket.io", summary: "open the live channel of a project" }),
  "room-hear": rest("GET", "/socket.io/1/xhr-polling/{sid}", { response: "text", tokens: false, surfaceKey: "/socket.io", summary: "what the live channel says next" }),
  "room-ask": upload("/socket.io/1/xhr-polling/{sid}", { write: false, response: "text", tokens: false, surfaceKey: "/socket.io", summary: "ask on the live channel: a document with its comments" }),
  "room-change": upload("/socket.io/1/xhr-polling/{sid}", { response: "text", tokens: false, surfaceKey: "/socket.io", summary: "change a document on the live channel" }),
  "page-projects": page("/project", { summary: "the list of projects, as a page" }),
  // Algolia, who searches the template gallery and the help for Overleaf's own pages; the key stands in each of those pages.
  search: rest("POST", "/1/indexes/{index}/query", { host: "search", write: false, tokens: false, surfaceKey: "ol-algolia", requires: ["hits:array", "nbHits:number"], summary: "search the templates or the help" }),
  "page-templates": page("/latex/templates", { summary: "the front page of the template gallery" }),
  "asset-part": rest("GET", "/js/{file}", { host: "assets", response: "text", summary: "a program file" }),
  "asset-page": rest("GET", "/js/pages/{file}", { host: "assets", response: "text", summary: "the program file of one page" }),
};

export const api = defineApi(site, operations);
