import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { tool } from "../../ways.ts";

export const operations = {
  "mcp-calendar-list-calendars": tool("calendar-list-calendars", { write: false, cache: 3600, summary: "the connected calendar accounts with their calendars" }),
  "mcp-calendar-list-events": tool("calendar-list-events", { write: false, summary: "events of the connected calendars, a month at most" }),
  "mcp-calendar-list-coworkers-events": tool("calendar-list-coworkers-events", { write: false, summary: "events of people of the same organization" }),
  "mcp-calendar-list-calendar-resources": tool("calendar-list-calendar-resources", { write: false, summary: "rooms that are free at a time" }),
  "mcp-calendar-list-contacts": tool("calendar-list-contacts", { write: false, summary: "people of the connected accounts, with their addresses" }),
  "mcp-calendar-create-events": tool("calendar-create-events", { write: true, summary: "new events" }),
  "mcp-calendar-update-events": tool("calendar-update-events", { write: true, summary: "changes to events, and answers to invitations" }),
  "mcp-calendar-cancel-events": tool("calendar-cancel-events", { write: true, summary: "events are cancelled" }),
};

export const api = defineApi(site, operations);
