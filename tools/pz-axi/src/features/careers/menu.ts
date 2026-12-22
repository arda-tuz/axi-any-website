import { dict, dicts, fail, head, moves, num, str, view, type Action, type Command, type Dict, type Output } from "axi-site-kit";
import { api as siteApi } from "../../api.ts";
import { classTabs, classUrl } from "../../around.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { api } from "./api.ts";
import { DASHBOARD } from "./network.ts";

/**
 * careers-menu: the Employers menu of a class page's top bar (qa bundle, `CareersBar`). The page draws it
 * when the account is signed in and "opted in" for that class: `!isInst && !isPublic && id &&
 * !config.email_prefs.careers.no_careers`, where `isInst` is a role above student in the class
 * (`can_admin[nid]`). Its badge is `memo.get_unread_message_count`, asked only while the menu is shown.
 */

/** The menu's items, in its order, with their links (each opens a new tab) and this tool's command for the same screen. */
function items(unread: number): Array<Action & { link: string }> {
  return [
    { action: "Piazza Employer Network", link: `${DASHBOARD}#/companies`, command: `${BIN} careers companies` },
    { action: "Edit Employer Network Profile", link: `${DASHBOARD}#/my_profile`, command: `${BIN} careers profile` },
    { action: unread ? `Messages (${unread})` : "Messages", link: `${DASHBOARD}#/messages/reload_${unread || "0"}`, command: `${BIN} careers messages` },
    { action: "Upcoming Events", link: `${DASHBOARD}#/events`, command: `${BIN} careers events` },
  ];
}

/** Why the class page draws no Employers menu, in words; undefined when it draws it. */
function hiddenBecause(user: Dict, nid: string): string | undefined {
  const role = num(dict(user.can_admin)[nid], 0);
  const email = str(user.email);
  const isPublic = email === "public" || email === "tutorial" || str(user.id).startsWith("public_");
  if (role > 0) return `the account is ${role > 5 ? "a professor" : "a TA"} in this class: the page shows the Employers menu to the class's students only`;
  if (isPublic) return "the account is a public (demo) account: the page shows the Employers menu to signed-in students only";
  if (!str(user.id)) return "no account is signed in";
  if (dict(dict(dict(user.config).email_prefs).careers).no_careers) return "the Piazza Network is turned off for this account (Account Settings): the page then shows no Employers menu";
  return undefined;
}

export const menu: Command = {
  spec: {
    path: "careers menu",
    screen: "item",
    summary: "The Employers menu of a class page's top bar: whether the class shows it to this account, its unread messages badge, and its four items (Piazza Employer Network, Edit Employer Network Profile, Messages, Upcoming Events) with their links",
    flags: [CLASS_FLAG],
    examples: [`${BIN} careers`, `${BIN} careers menu --class <id>`],
    notes: [
      "One request, the account page, and a second, memo.get_unread_message_count (the badge), only when the class shows the menu, as the page asks it",
      "The menu is the same in every class where the account is a student; a professor or TA of the class does not get it there",
      "It changes nothing: the account page does not change which class opens next",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const user = dict(dict(await siteApi.call("account-page")).user);
    const network = dicts(user.networks).find((one) => str(one.id) === nid);
    if (!network) fail("NOT_FOUND", `class ${nid} is not one of this account's classes`, [`Run \`${BIN} account classes --inactive\` to see every class of the account with its id`]);
    const cls = `${str(network.course_number)}: ${str(network.name)}${network.term ? `, ${str(network.term)}` : ""}`;
    const out: Output = { ...head(view(`The Employers menu of class ${nid}`, "the top bar of the class page"), { page: classUrl(nid), tabs: classTabs(parsed, "", num(dict(user.can_admin)[nid], 0) > 0) }), class: cls };
    const hidden = hiddenBecause(user, nid);
    if (hidden) {
      out.shown = "no";
      out.why = hidden;
      return {
        ...out,
        ...moves(
          [
            { action: "open the Piazza Employer Network itself (its page opens for any signed-in account)", command: `${BIN} careers companies` },
            { action: "see the account's Piazza Network settings", command: `${BIN} account settings` },
          ],
          [`open the Employers menu here: ${hidden}`],
        ),
      };
    }
    const unread = num(await api.call("careers-unread", { body: {} }), 0);
    out.shown = "yes";
    out.title = unread ? `Employers (${unread})` : "Employers";
    out.unread_messages = unread;
    return { ...out, ...moves(items(unread)) };
  },
};
