import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

/**
 * The requests of the resources group: the class's course page ("Resources" in the top bar) as the
 * account reads it, and its two file routes. The course page is a server-rendered document at
 * `/<school_ext>/<term_key>/<short_number>/<tab>` (tab: info, staff, resources, groups; every tab
 * carries the same data) whose inline variables hold everything it shows: `RESOURCES` (the files and
 * links), `USER` (the account and its classes: the class's sections, description, general
 * information, office hours, staff, syllabus) and `ANNOUNCEMENTS`. The address is made of three
 * fields of the class's `USER.networks[]` entry; the account settings page lists them for every
 * class of the account, so a class id becomes an address with one read of it (kept a day by
 * src/course-page.ts, which looks it up again as soon as it no longer leads to its class).
 *
 * Opening the course page makes that class the account's last class (`USER.last_network`, the class
 * that https://piazza.com/class opens), exactly as opening it in a browser does (seen live
 * 2026-12-21). Ids carry the group's name so that they cannot clash with another group's
 * operation for the same request. What each was seen sending: docs/api-notes.md.
 */

export const operations = {
  // A file of the course page: the file itself (200, its stored name in Content-Disposition). Fetched by the download helper.
  "resources-file": rest("GET", "/class_profile/get_resource/{nid}/{id}", { response: "text", summary: "a file of the course page's Resources tab (the file itself)" }),
  // The syllabus: 302 to a signed address of the file store. Fetched by the download helper.
  "resources-syllabus": rest("GET", "/class_profile/syllabus/{nid}", { response: "text", summary: "the class's syllabus (redirects to the file on the file store)" }),
};

export const api = defineApi(site, operations);
