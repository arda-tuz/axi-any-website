import { dict, dicts, fail, num, str, type Dict, type State, type WritePlan } from "axi-site-kit";
import { learn } from "./known.ts";
import { api } from "./api.ts";
import { BIN } from "./piazza.ts";

/**
 * The class as Manage Class holds it, and the save every class setting goes through (the instructor
 * groups: settings, Q&A settings, folders, roster, groups, course page).
 *
 * READ: `GET /configure-classes/<nid>` carries `window.USER`; the class is the `networks[]` entry
 * whose `id` is the class id, and `can_admin[<nid>]` is the account's role there (absent or 0: student,
 * 5: TA, above 5: professor; the write class reads 15). One request; never kept, so a view is the site's now.
 *
 * WRITE: `network.update {id, <only the keys that change>}`. The site merges what it gets: a key not
 * sent keeps its value, and inside `config` it merges key by key (`config: {must_read: true}` sets
 * only that one; a whole `config.timer` object replaces the old one). The answer is the class's
 * roster (a list of users), never the class: the state after a save is read again (one more
 * request), which is also what the page does (it reloads its document after each save).
 *
 * The page's own save of a whole section sends every key of it and is refused when one of them is
 * bad: General Settings sends `start_date: "Invalid date"` for a class without a start date, and
 * the site answers `error: "Start date is not in format MM/DD/YYYY"`. A partial save never meets that.
 *
 * Where a key sent at the top level is read back (from the ledger: every captured `network.update`
 * compared with the class entry of the next document; "unverified" = no reload followed it):
 *
 * | sent as                                                   | read back at                         |
 * |-----------------------------------------------------------|--------------------------------------|
 * | name, course_number, anonymity, private_posts, enrollment | the same key, top level              |
 * | auto_join (comma list: all, code, no-profs, free-email)   | top level                            |
 * | join_code                                                 | top level (kept when the code is off)|
 * | folders (the whole list, in order: it replaces the old)   | top level                            |
 * | status                                                    | top level (never sent live)          |
 * | licensing: {type}                                         | licensing.type (never sent live)     |
 * | disable_top, disable_syntax, disable_mentions,            | config.<the same key>                |
 * | enable_mentions_students, enable_context_paste,           |                                      |
 * | default_posts_to_private, disable_folders                 |                                      |
 * | config: {<key>: ...}                                      | config.<key>                         |
 * | visibility_settings                                       | config.public_visibility_settings    |
 * | course_description, general_information, office_hours     | top level, as the course page shows  |
 * | add_students, add_inst, add_ta, remove_users, add_drop,   | not in the class: the roster (the    |
 * | no_downgrade, cb                                          | answer), see the instr-roster group  |
 */

export interface ClassView {
  /** `window.USER`: the account, its classes, its role in each. */
  user: Dict;
  /** The class's entry of `USER.networks`. */
  network: Dict;
  /** The class's `config`. */
  config: Dict;
  /** The account's role in the class (`can_admin`): 0 student, 5 TA, above 5 professor. */
  role: number;
}

/**
 * The class as Manage Class shows it: one request. A class that is not the account's, or not taught by
 * it, is an error; `section` names the part of Manage Class the command is about, `student` the
 * command with which a student sees the same thing.
 */
export async function readClass(nid: string, section?: string, student?: string): Promise<ClassView> {
  const user = dict(dict(await api.call("class-manage", { path: { nid } })).user);
  learn(user);
  const network = dicts(user.networks).find((one) => str(one.id) === nid);
  if (!network) fail("NOT_FOUND", `class ${nid} is not one of this account's classes`, [`Run \`${BIN} account classes --inactive\` to see the account's classes with their ids`]);
  const role = num(dict(user.can_admin)[nid], 0);
  if (role <= 0) {
    fail("FORBIDDEN", `the account is a student of class ${nid}: Manage Class${section ? ` (${section})` : ""} is shown only to its instructors`, [
      student ?? `Run \`${BIN} account classes\` to see the classes of the account and its role in each`,
    ]);
  }
  return { user, network, config: dict(network.config), role };
}

export interface SettingSave {
  nid: string;
  /** The class read by the plan: the state before (no second read for it); undefined on a dry run that read nothing. */
  view: ClassView | undefined;
  /** The keys sent next to `id` (on a dry run, a value computed from the class is a <placeholder>). */
  params: Dict;
  target: string;
  effect: string;
  done: string;
  /** What the save is about, in the words of the view: compared before and after. */
  state: (view: ClassView) => State;
  /** What the class should read afterwards, in the words of `state`: a field that reads otherwise is reported. */
  sets?: State;
  /** A sentence when the class already reads as wanted: then nothing is sent. */
  noop?: (before: State) => string | undefined;
  check: string;
  help?: string[];
}

/**
 * The write plan of one partial save. The plan's own read is the state before; after the save the
 * class is read again, so the output prints before and after from the site. Three requests: the
 * class, the save, the class again; a no-op stops after the first.
 */
export function settingSave(save: SettingSave): WritePlan {
  let first = save.view;
  return {
    target: save.target,
    effect: save.effect,
    operation: "class-update",
    input: { body: { id: save.nid, ...save.params } },
    done: save.done,
    read: async () => {
      if (first) {
        const before = save.state(first);
        first = undefined;
        return before;
      }
      return save.state(await readClass(save.nid));
    },
    ...(save.sets ? { sets: save.sets } : {}),
    noop: (before) => save.noop?.(before),
    check: save.check,
    ...(save.help ? { help: save.help } : {}),
  };
}
