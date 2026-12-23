import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/** Compiling, what a compile makes, the ways between a line of the source and a place on a page, and other formats. */
export const operations = {
  compile: rest("POST", "/project/{project}/compile", { write: false, requires: ["status:string"], summary: "compile a project" }),
  "output-text": rest("GET", "/zone/{zone}/project/{project}/user/{user}/build/{build}/output/{file}", { host: "compiles", response: "text", surfaceKey: "/output", tokens: false, summary: "one text file that a compile made: the log" }),
  "compile-stop": rest("POST", "/project/{project}/compile/stop", { body: "none", response: "text", summary: "stop the compile that runs" }),
  "output-clear": rest("DELETE", "/project/{project}/output", { response: "text", summary: "throw away what earlier compiles left" }),
  "sync-code": rest("GET", "/project/{project}/sync/code", { requires: ["pdf:array"], summary: "the place on the page of a line of the source" }),
  "sync-pdf": rest("GET", "/project/{project}/sync/pdf", { requires: ["code:array"], summary: "the line of the source of a place on a page" }),
  convert: rest("GET", "/project/{project}/download/conversion/{format}", { requires: ["downloadUrl:string"], summary: "turn the project into Word, Markdown or HTML" }),
};

export const api = defineApi(site, operations);
