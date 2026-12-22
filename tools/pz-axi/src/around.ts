import { dict, place, type Output, type Parsed } from "axi-site-kit";
import { inClass } from "./class-page.ts";
import { factsOf } from "./known.ts";
import { BIN } from "./piazza.ts";
import { site } from "./site.ts";

/**
 * What a browser shows around a Piazza screen: the address of the page, and the tabs beside it with
 * the command that opens each. Everything here comes from what a command knows already: none of it
 * asks the site. A view that has no address of its own (a filter of the feed, the Statistics tab, a
 * section of Manage Class) gives the address of the page it stands on.
 */

const SITE = "https://piazza.com";

/** The class page: Q&A with its feed, the landing, Statistics. */
export const classUrl = (nid: string): string => `${SITE}/class/${nid}`;
/** The last class the account opened; its top bar holds the class menu. */
export const classMenuUrl = `${SITE}/class`;
export const accountUrl = `${SITE}/account_settings`;
/** A school's join page (Join Another Class). */
export const joinUrl = (school: string): string => `${SITE}/signup/${school}`;
/** Manage Class, one page with all its sections. */
export const manageUrl = (nid: string): string => `${SITE}/configure-classes/${nid}`;

/** A tab of the class's course page, when a page of the last day said where the course page is; else the class page, whose top bar leads there. */
export function courseUrl(nid: string, tab: "resources" | "info" | "staff" | "groups"): string {
  const at = factsOf(nid)?.address;
  return at?.school && at.term && at.course ? `${SITE}/${at.school}/${at.term}/${at.course}/${tab}` : classUrl(nid);
}

/** One view beside another: its name on the page and the command that opens it. */
interface Tab {
  name: string;
  command: string;
}

/** `Resources (this one), Staff: \`pz-axi resources staff\``: the views beside this one, in the page's order. */
export const tabLine = (tabs: Tab[], here?: string): string => tabs.map(({ name, command }) => (name === here ? `${name} (this one)` : `${name}: \`${command}\``)).join(", ");

/** The names of a choice, the current one marked: `unread, updated (this one), following`. */
export const marked = (names: readonly string[], here?: string): string => names.map((name) => (name === here ? `${name} (this one)` : name)).join(", ");

/** What opens a row that is a post. */
export const opensPost = (parsed: Parsed): string => `${BIN} post-read view <id>${inClass(parsed)}`;

/** The top bar of a class page. */
export function classTabs(parsed: Parsed, here: string, instructor: boolean): string {
  const c = inClass(parsed);
  return tabLine(
    [
      { name: "Class at a Glance", command: `${BIN} feed glance${c}` },
      { name: "Q&A", command: `${BIN} feed${c}` },
      { name: "Resources", command: `${BIN} resources${c}` },
      { name: "Statistics", command: `${BIN} ${instructor ? "instr-stats" : "class-extra"} stats${c}` },
      ...(instructor ? [{ name: "Manage Class", command: `${BIN} instr-class manage${c}` }] : []),
    ],
    here,
  );
}

/** The views of one post, beside each other. */
export function postTabs(nr: number, at: string, here: string): string {
  return tabLine(
    [
      { name: "the post", command: `${BIN} post-read view ${nr}${at}` },
      { name: "Question History", command: `${BIN} post-read history ${nr}${at}` },
      { name: "timeline", command: `${BIN} post-read timeline ${nr}${at}` },
    ],
    here,
  );
}

/** The tabs of the course page. */
export function courseTabs(parsed: Parsed, here: string): string {
  const c = inClass(parsed);
  return tabLine(
    [
      { name: "Course Information", command: `${BIN} resources info${c}` },
      { name: "Staff", command: `${BIN} resources staff${c}` },
      { name: "Resources", command: `${BIN} resources${c}` },
      { name: "Groups", command: `${BIN} class-extra groups${c}` },
    ],
    here,
  );
}

/** The sections of Manage Class that have a view of their own, in the page's order. */
export function manageTabs(parsed: Parsed, here: string): string {
  const c = inClass(parsed);
  return tabLine(
    [
      { name: "all sections", command: `${BIN} instr-class manage${c}` },
      { name: "General Settings", command: `${BIN} instr-class settings${c}` },
      { name: "Customize Q&A", command: `${BIN} instr-qa-settings show${c}` },
      { name: "Manage Folders", command: `${BIN} instr-folders show${c}` },
      { name: "Enroll Students", command: `${BIN} instr-roster students${c}` },
      { name: "Enroll Instructors", command: `${BIN} instr-roster instructors${c}` },
      { name: "Create Groups", command: `${BIN} instr-groups list${c}` },
      { name: "Customize Course Page", command: `${BIN} instr-resources page${c}` },
      { name: "Piazza Network Settings", command: `${BIN} instr-class network${c}` },
    ],
    here,
  );
}

/**
 * `place` of an item in the list it was opened from. Post numbers repeat from class to class, so a list
 * of another class does not count: every view names its class.
 */
export function placeIn(nid: string, id: string): Output {
  const found = place(site, id);
  return String(dict(found.place).in ?? "").includes(nid) ? found : {};
}
