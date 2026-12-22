import { dict, dicts, expectRequires, fail, flagString, num, readSpot, str, strings, type Dict, type Parsed } from "axi-site-kit";
import { api } from "./api.ts";
import { BIN, classOf } from "./piazza.ts";
import { groupsOf, learn, ownGroups, type ClassGroup } from "./known.ts";
import { site } from "./site.ts";

/**
 * The class page's `window.USER`, as every group reads it: the class (its settings, groups, licence),
 * the account and its role there, and what the page opens with (the first feed, the Live Q&A
 * sessions). A group that needs more of it reads `network`, `config` or `user` itself.
 */

/** ` --class <id>` when the class was given on the command line, for the next commands to stay in it. */
export const inClass = (parsed: Parsed): string => (flagString(parsed, "class") ? ` --class ${classOf(parsed).value}` : "");

/** Roles as the page numbers them (`can_admin`): student 0, TA 5, professor 10, head professor 15. */
const ROLE_WORD: Record<number, string> = { 0: "student", 5: "TA", 10: "professor", 15: "professor" };
export const roleName = (level: number): string => ROLE_WORD[level] ?? (level > 0 ? "instructor" : "student");

export { groupsOf, type ClassGroup } from "./known.ts";

export interface ClassPage {
  nid: string;
  /** `window.USER`: the account, its classes, its role in each. */
  user: Dict;
  /** The class's entry of `USER.networks`, its `config` and its `licensing`. */
  network: Dict;
  config: Dict;
  licensing: Dict;
  courseNumber: string;
  /** The signed-in account. */
  me: { id: string; name: string; email: string };
  role: number;
  /** "student", "TA" or "professor", as the page decides what it offers. */
  roleWord: string;
  /** Instructors (TA and up) see the instructors' version of a page. */
  instructor: boolean;
  /** Every group of the class, in the page's order. */
  groups: ClassGroup[];
  /** The groups the account is in (its `config.feed_groups` that name a group of this class). */
  mine: ClassGroup[];
  folders: string[];
  /** The class has no folders (`config.disable_folders`). */
  disableFolders: boolean;
  /** The feed order the account saved (`config.feed.sort`), which the page sends with every filter. */
  sort: string;
  /** The feed the page opens with, and the Live Q&A sessions (`live`). */
  prefetch: Dict;
}

/** The class of a `window.USER`; a class the account is not in is NOT_FOUND. */
export function classIn(user: Dict, nid: string): ClassPage {
  learn(user);
  const network = dicts(user.networks).find((one) => str(one.id) === nid);
  if (!network) fail("NOT_FOUND", `class ${nid} is not among the classes of this account`, [`Run \`${BIN} account classes --inactive\` to see the account's classes with their ids`]);
  const config = dict(network.config);
  const role = num(dict(user.can_admin)[nid]);
  const groups = groupsOf(network);
  return {
    nid,
    user,
    network,
    config,
    licensing: dict(network.licensing),
    courseNumber: str(network.course_number),
    me: { id: str(user.id), name: str(user.name), email: str(user.email) },
    role,
    roleWord: roleName(role),
    instructor: role > 0,
    groups,
    mine: ownGroups(user, network),
    folders: strings(network.folders),
    disableFolders: Boolean(config.disable_folders),
    sort: str(dict(dict(user.config).feed).sort) || "date_desc",
    prefetch: dict(user.feed_prefetch),
  };
}

/** The class as its page describes it: the page is kept 10 minutes; `fresh` asks the site for a decision or a count that must be the site's now. */
export async function readClassPage(nid: string, fresh = false): Promise<ClassPage> {
  const op = fresh ? "page-class" : "class-page";
  const user = readSpot(String(await api.call(op, { path: { nid } })), { variable: "USER" });
  expectRequires(site, `${op}: window.USER of /class/<id>`, user, ["id:string", "config", "can_admin", "networks[].id:string"]);
  const page = classIn(dict(user), nid);
  expectRequires(site, `${op}: the class in window.USER.networks`, page.network, ["config"]);
  return page;
}

/** Refuses a class the account does not teach: `what` is an instructor's own form, menu or page. */
export function needInstructor(page: Pick<ClassPage, "nid" | "instructor" | "roleWord">, what: string, help: string): void {
  if (!page.instructor) fail("FORBIDDEN", `${what} is an instructor's: the account is a ${page.roleWord} of class ${page.nid}`, [help]);
}
