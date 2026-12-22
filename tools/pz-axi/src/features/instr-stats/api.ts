import { defineApi, page, rest } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

export const operations = {
  // The rest of the feed: when the prefetched first page says `more`, the page loads up to 170 posts
  // (`{nid, sort, offset: <posts it has>, limit: 170 - that}`) and counts the unread ones over all of them.
  "instr-stats-feed-more": piazzaRpc("network.get_my_feed", {
    write: false,
    requires: ["feed[].id:string", "feed[].is_new:boolean", "more:boolean"],
    summary: "the next posts of the class feed (offset and limit), as the class page loads them after its first page",
  }),
  // The numbers of Class at a Glance; the page asks it once when the class opens.
  "instr-stats-glance": piazzaRpc("network.get_instructor_stats", {
    write: false,
    requires: ["total_posts:number", "total_contributions:number", "unanswered_questions:number", "unanswered_followups:number", "instructors_response:number", "students_response:number"],
    summary: "the numbers of Class at a Glance: posts, contributions, unanswered questions and followups, responses, the average response time",
  }),
  // Statistics, View: everything the tab draws (only with the licence; the page never asks without it).
  "instr-stats-stats": piazzaRpc("network.get_stats", {
    write: false,
    // Never seen live (paid in every class of this account): the lists default to empty, as the page's defaults do.
    requires: [],
    summary: "the class statistics of the Statistics tab: usage per day, totals, top contributors, the participation reports",
  }),
  // Statistics, Export, Export Class Content: Piazza emails the account a link to the export (CSV and JSON files).
  "instr-stats-export-class": piazzaRpc("network.export_class", { write: true, summary: "start the export of all class content; Piazza emails the account a link to the file" }),
  // Every other exporter: the page posts {api, name, nid, params} as JSON text (XHR, no Content-Type of its own) and saves the answer as a file.
  "instr-stats-export": rest("POST", "/class_statistics_zip", {
    write: false,
    response: "text",
    fixed: { headers: { "content-type": "text/plain;charset=UTF-8" } },
    summary: "one export of the Statistics tab (activity, post views, folders, threads, Live Q&A, poll timestamps) as a file",
  }),
  // Export Poll Participation: a plain link, `?day=<MMM-DD>` of the day it is opened.
  "instr-stats-poll-participation": rest("GET", "/bulk_poll_statistics/{nid}", { response: "text", summary: "the poll participation export of a class as a file (the page's link)" }),
  // View Class Report (Statistics, Class At A Glance): a page of the site itself; no client code draws it.
  "instr-stats-report": page("/stats/report/{nid}", { summary: "the class report page of the Statistics tab (View Class Report)" }),
};

export const api = defineApi(site, operations);
