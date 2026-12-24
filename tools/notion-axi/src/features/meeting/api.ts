import { defineApi, multipart } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official, tool } from "../../ways.ts";

export const operations = {
  "mcp-query-meeting-notes": tool("query-meeting-notes", { write: false, summary: "the meeting notes of the person, filtered" }),
  "mcp-create-meeting-note": tool("create-meeting-note", { write: true, summary: "a new meeting note, or the one of a calendar event" }),
  "mcp-convert-to-meetings-database": tool("convert-to-meetings-database", { write: true, summary: "a database whose rows can be meeting notes" }),
  "rest-meeting-link": official("PATCH", "/v1/meeting_notes/{id}", { summary: "link a meeting note to a calendar event" }),
  "rest-meeting-record": official("POST", "/v1/blocks/meeting_notes", { requires: ["id:string"], summary: "a meeting note written by Notion from a recording" }),
  "rest-meeting-status": official("GET", "/v1/blocks/{id}", { requires: ["id:string"], summary: "how far Notion is with the notes of a recording" }),
  "rest-meeting-upload": official("POST", "/v1/file_uploads", { requires: ["id:string"], summary: "a place for a recording" }),
  "rest-meeting-send": { ...multipart("/v1/file_uploads/{id}/send", { summary: "the recording, or one part of it" }), host: "api", fixed: { headers: { "notion-version": "2026-12-01" } } },
  "rest-meeting-uploaded": official("POST", "/v1/file_uploads/{id}/complete", { summary: "all parts of the recording are there" }),
  "meeting-usage": internal("getTranscriptionUsage", { write: false, requires: ["usage"], summary: "how much of the free time for transcripts is used" }),
};

export const api = defineApi(site, operations);
