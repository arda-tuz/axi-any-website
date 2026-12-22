import { defineWrite, dict, fail, flagBool, listView, num, view, type Command, type State } from "axi-site-kit";
import { courseTabs, courseUrl } from "../../around.ts";
import { classGroup } from "../../audience.ts";
import { inClass, readClassPage, type ClassGroup, type ClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { firstThen } from "../../post.ts";
import { api } from "./api.ts";

/**
 * groups: the class's groups (class profile, Groups tab), joining and dropping one, and posting to
 * one (New Post, Post To: Class Group). From the class_profile and qa bundles, checked live:
 *
 * - The groups are the class's `config.class_sections.section_list` ({id, name}); the account is in
 *   a group when its `config.feed_groups` holds the group's id. The tab is there only when the class
 *   has a group.
 * - Join and Drop Group send `network.manage_users_to_sections {join: 1 | leave: 1, section, nid}`
 *   (answer {}). The page shows them to instructors always, to students only when the class lets
 *   students join groups (`allow_enroll` 1); otherwise a notice says to ask the instructor.
 * - A post to a group is `content.create` with `config.feed_groups` = the group's id; the site files
 *   it under a folder named after the group too, which `feed list --folder <group>` lists. The page
 *   offers groups the account is in; "All my groups" (more than one) creates one post per group of
 *   the class: `post-write create --to group:<name>`. "Hide Group Posts" is `feed list --filter hide-group-posts`.
 */

const GROUP_ARG = { name: "group", desc: "The group: its name, as `class-extra groups` lists it, or its id", required: true };

const HELPER = "Groups allow instructors and students to post to a subset of students in the class, suitable for when your class consists of multiple sections or project groups. Join a group to read and ask questions for that particular group.";
const NO_ENROLL_STUDENT = "Instructor has not allowed students to join groups themselves. Please contact your instructor to join a group.";
const NO_ENROLL_INSTRUCTOR = "Instructor has not allowed students to join groups themselves. You can edit this option in the Class Settings page.";

/** Whether students may join and drop groups themselves. */
const allowsEnroll = (page: ClassPage): boolean => num(dict(page.config.class_sections).allow_enroll) === 1;
const isMine = (page: ClassPage, group: ClassGroup): boolean => page.mine.some((one) => one.id === group.id);

export const groups: Command = {
  spec: {
    path: "class-extra groups",
    screen: "list",
    summary: "The class's groups (class profile, Groups tab): each group, whether the account is in it, and whether students may join and drop groups themselves",
    flags: [CLASS_FLAG],
    examples: [`${BIN} class-extra groups`, `${BIN} class-extra groups --class <id>`],
    notes: ["One request: the class page (kept 10 minutes; `--fresh` asks the site)"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const info = await readClassPage(nid);
    const canChange = info.instructor || allowsEnroll(info);
    const c = inClass(parsed);
    return listView({
      name: "groups",
      noun: "group",
      view: view(`Groups of class ${nid}`, "in the Groups tab's order"),
      page: courseUrl(nid, "groups"),
      tabs: courseTabs(parsed, "Groups"),
      open: `${BIN} feed list --folder "<group>"${c}`,
      rows: info.groups.map((one) => ({
        id: one.id,
        group: one.name,
        member: isMine(info, one) ? "( you are in this group )" : "no",
        ...(canChange ? { button: isMine(info, one) ? "Drop Group" : "Join" } : {}),
      })),
      total: info.groups.length,
      offset: 0,
      emptyScope: `in class ${nid}: the class profile has no Groups tab`,
      extra: info.groups.length ? { about: HELPER, joining: allowsEnroll(info) ? "students may join and drop groups themselves" : info.instructor ? NO_ENROLL_INSTRUCTOR : NO_ENROLL_STUDENT } : {},
      help: info.groups.length
        ? [
            `Run \`${BIN} feed list --filter hide-group-posts${c}\` for the feed without group posts (Hide Group Posts)`,
            ...(info.mine.length ? [`Run \`${BIN} post-write create --to "group:${info.mine[0]?.name}" --summary <text> --body <text> --folders <a,b>${c}\` to post to a group of yours`] : []),
            ...(canChange ? [`Run \`${BIN} class-extra group-join <group>${c}\` or \`class-extra group-leave <group>\` to join or drop one`] : []),
          ]
        : [],
    });
  },
};

// ---------------------------------------------------------------------------------------------

function membership(join: boolean) {
  const name = join ? "group-join" : "group-leave";
  return defineWrite(api, {
    spec: {
      path: `class-extra ${name}`,
      summary: join ? "Join a class group (Groups tab, Join): its posts then show in the account's feed" : "Drop a class group (Groups tab, Drop Group): its posts no longer show in the account's feed",
      positionals: [GROUP_ARG],
      flags: [CLASS_FLAG],
      examples: [`${BIN} class-extra ${name} "project-1"`, `${BIN} class-extra ${name} "project-1" --class <id> --dry-run`],
      notes: [
        "Requests: the class page (fresh: the membership and whether students may join), the change, then the class page again to show the membership the site keeps",
        "The page offers it to instructors always, and to students only when the class lets them join groups themselves",
      ],
    },
    plan: async (parsed) => {
      const nid = classOf(parsed).value;
      const ref = String(parsed.positionals[0]);
      if (flagBool(parsed, "dry-run")) {
        return {
          target: `group "${ref}" of class ${nid}`,
          effect: join ? `join the group "${ref}"` : `drop the group "${ref}"`,
          operation: "class-extra-sections",
          input: { body: { ...(join ? { join: 1 } : { leave: 1 }), section: `<id of group "${ref}", read when sent>`, nid } },
          done: "",
        };
      }
      const info = await readClassPage(nid, true);
      const group = classGroup(info, ref);
      if (!info.instructor && !allowsEnroll(info)) fail("FORBIDDEN", `class ${nid} does not let students join or drop groups: the page shows no ${join ? "Join" : "Drop Group"} button, only "${NO_ENROLL_STUDENT}"`, [`Run \`${BIN} class-extra groups --class ${nid}\``]);
      const state = (page: ClassPage): State => ({ member: isMine(page, group) ? "yes" : "no" });
      return {
        target: `group "${group.name}" of class ${nid}`,
        effect: join ? `join the group "${group.name}"` : `drop the group "${group.name}"`,
        operation: "class-extra-sections",
        input: { body: { ...(join ? { join: 1 } : { leave: 1 }), section: group.id, nid } },
        read: firstThen(state(info), async () => state(await readClassPage(nid, true))),
        noop: (now) => (join ? (now.member === "yes" ? `the account is already in the group "${group.name}"` : undefined) : now.member === "no" ? `the account is not in the group "${group.name}"` : undefined),
        done: join ? `joined the group "${group.name}"` : `dropped the group "${group.name}"`,
        check: `${BIN} class-extra groups --class ${nid}`,
        help: [`Run \`${BIN} class-extra groups --class ${nid}\` for the groups`, ...(info.instructor && !allowsEnroll(info) ? ["The class does not let students do this: an instructor's own membership changes, as on the page"] : [])],
      };
    },
  });
}

export const groupJoin = membership(true);
export const groupLeave = membership(false);
