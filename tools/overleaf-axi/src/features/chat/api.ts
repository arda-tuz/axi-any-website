import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

const of = "/project/{project}/messages";
/** The chat of a project. */
export const operations = {
  chat: rest("GET", of, { requires: ["[].id:string", "[].content:string"], summary: "the messages of the chat, newest first" }),
  "chat-send": rest("POST", of, { response: "text", summary: "write into the chat" }),
  "chat-edit": rest("POST", `${of}/{message}/edit`, { response: "text", summary: "change a message" }),
  "chat-delete": rest("DELETE", `${of}/{message}`, { response: "text", summary: "delete a message" }),
};

export const api = defineApi(site, operations);
