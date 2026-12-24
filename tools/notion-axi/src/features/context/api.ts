import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { tool } from "../../ways.ts";

export const operations = {
  "mcp-context": tool("get-context", { write: false, summary: "instructions, skills, memory and related pages for a task" }),
  "mcp-task": tool("get-async-task", { write: false, summary: "the result of work the site does in the background" }),
  "mcp-self": tool("get-self", { write: false, summary: "this account and its workspace" }),
};

export const api = defineApi(site, operations);
