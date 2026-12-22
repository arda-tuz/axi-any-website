import { cursorView, dict, dicts, fail, flagString, head, moves, num, place, str, usage, view, type Action, type Command, type Dict, type Output } from "axi-site-kit";
import { site } from "../../site.ts";
import { tabLine } from "../../around.ts";
import { BIN, htmlText, when } from "../../piazza.ts";
import { api } from "./api.ts";
import { careersTabs, DASHBOARD, notPublished, PUBLISH_HELP, readDashboard } from "./network.ts";

/**
 * careers-messages: Messages of the Piazza Employer Network (/careers/dashboard#/messages, messages.js).
 * A student has two mailboxes, Inbox and Outbox (Flagged and Archived are the companies' own). The page asks
 * `memo.get_my_conversations_student {box_type, limit: 20}` and pages with `updated_before` (the last
 * conversation's `last_other` in the Inbox, `last_mine` in the Outbox). Each conversation carries its
 * messages. The page then opens the newest conversation and marks it read
 * (`memo.student_mark_conversation_read`): this command never does, so what is unread stays unread.
 */

const LIMIT = 20;
const BOXES = ["inbox", "outbox"] as const;
const EMPTY_TEXT = "Messages will appear here as companies begin to contact you.";

/** One conversation of the list: who wrote, their company, the date the page shows, unread, the text of its last message. */
function row(c: Dict): Output {
  const messages = dicts(c.messages);
  const last = messages.at(-1);
  const user = dict(c.secondary_user);
  return {
    id: str(c.conversation_key),
    from: str(user.name),
    company: str(user.affiliation),
    date: str(c.date),
    unread: c.unread === true ? "yes" : "no",
    text: htmlText(c.copy),
    ...(messages.length > 1 && last?.mine === true ? { replied: "yes" } : {}),
    messages: messages.length,
  };
}

/** The messages of one conversation, oldest first, as the page's conversation pane shows them. */
function thread(c: Dict): Output {
  const user = dict(c.secondary_user);
  const company = str(user.affiliation);
  const out: Output = { with: `${str(user.name)}${company ? ` - ${company}` : ""}`, id: str(c.conversation_key) };
  out.messages = dicts(c.messages).map((m) => {
    const one: Output = { from: str(m.name), affiliation: str(m.affiliation), date: when(m.date_long), text: htmlText(m.content) };
    if (m.optional_message) one.note = str(m.optional_message);
    if (m.attachment_url) one.attachment = `${str(m.attachment_name) || str(m.attachment_url)} (${str(m.attachment_url).startsWith("/") ? `https://piazza.com${str(m.attachment_url)}` : str(m.attachment_url)})`;
    return one;
  });
  if (c.can_message === "blocked") out.blocked = `You’ve indicated you’re not interested in ${company}. You will not receive any more messages from them.`;
  return out;
}

/** The two mailboxes, and the dashboard's other screens. */
const boxTabs = (box: string): string =>
  `${tabLine(BOXES.map((one) => ({ name: one === "inbox" ? "Inbox" : "Outbox", command: `${BIN} careers messages --box ${one}` })), box === "inbox" ? "Inbox" : "Outbox")}; ${careersTabs("Messages")}`;

export const messages: Command = {
  spec: {
    path: "careers messages",
    screen: "list",
    summary: "Messages from and to employers in the Piazza Employer Network: the Inbox (or Outbox) conversations, 20 at a time, newest first, each with who wrote, their company, the date, whether it is unread and its last message; one conversation's messages with --show",
    flags: [
      { name: "box", type: "string", value: "<inbox|outbox>", choices: BOXES, desc: "The mailbox (default: inbox)" },
      { name: "after", type: "string", value: "<cursor>", desc: "The conversations below this cursor (printed by the previous page)" },
      { name: "show", type: "string", value: "<id>", desc: "The messages of one conversation of this page, by its id" },
    ],
    examples: [`${BIN} careers messages`, `${BIN} careers messages --box outbox`, `${BIN} careers messages --show <id>`],
    notes: [
      "Two requests at the same time: memo.get_my_conversations_student (20 conversations with their messages, as the page asks them) and the network's page (whether the profile is published, as its bar says)",
      "It marks nothing read: the page marks a conversation read when it opens it; this command does not, so the Employers menu's count stays",
      `Unread conversations are counted by \`${BIN} account messages\` too`,
    ],
  },
  run: async (parsed) => {
    const box = flagString(parsed, "box") || "inbox";
    if (!(BOXES as readonly string[]).includes(box)) usage(`the mailbox is inbox or outbox, not '${box}'`);
    const after = flagString(parsed, "after");
    if (after !== undefined && !/^\d+$/.test(after)) usage(`--after takes the cursor a previous page printed (a number), not '${after}'`);
    const body: Dict = { box_type: box, limit: LIMIT };
    if (after) body.updated_before = Number(after);
    const [answer, dashboard] = await Promise.all([api.call("careers-conversations", { body }).then(dict), readDashboard()]);
    const notice = notPublished(dashboard.profile, "messages");
    const total = num(answer.total);
    const conversations = dicts(answer.conversations).filter((c) => c.deleted !== true);
    const name = box === "inbox" ? "Inbox" : "Outbox";
    const key = flagString(parsed, "show");
    if (key !== undefined) {
      const found = conversations.find((c) => str(c.conversation_key) === key);
      if (!found) fail("NOT_FOUND", `no conversation with key '${key}' in this page of the ${name}`, [`Run \`${BIN} careers messages${box === "outbox" ? " --box outbox" : ""}${after ? ` --after ${after}` : ""}\` for the keys of this page`]);
      const company = str(dict(found.secondary_user).affiliation);
      const does = (action: string, command: string): Action => ({ action, command: `${BIN} careers ${command}` });
      return {
        ...head(view(`A conversation of the ${name}`, "oldest message first"), { page: `${DASHBOARD}#/messages/`, tabs: boxTabs(box) }),
        ...thread(found),
        ...place(site, key),
        ...moves([
          ...(found.can_message === "blocked" ? [] : [does("reply", `message-reply ${key} --text "<text>"`)]),
          ...(found.unread === true ? [does("mark it read", `message-read ${key}`)] : []),
          does("report it as spam", `message-spam ${key}`),
          found.can_message === "blocked" ? does(`allow ${company} to write again`, `message-block ${key} --undo`) : does(`not interested in ${company}: block the company`, `message-block ${key}`),
        ]),
      };
    }
    const extra: Output = { ...(notice ? { notice } : {}), heading: `${total} conversation${total === 1 ? "" : "s"}`, ...(box === "inbox" ? { unread: num(answer.unread) } : {}) };
    const cursorKey = box === "inbox" ? "last_other" : "last_mine";
    const raw = dicts(answer.conversations);
    const lastRow = raw.at(-1);
    // The page loads more while it holds fewer than the total; below a cursor, a full page may have more under it.
    const more = raw.length === LIMIT && (after !== undefined || total > raw.length) && lastRow !== undefined && lastRow[cursorKey] !== undefined;
    const again = `${BIN} careers messages${box === "outbox" ? " --box outbox" : ""}`;
    const out = cursorView({
      name: "conversations",
      noun: "conversation",
      view: view(`Messages of the Piazza Employer Network: ${name}`, "newest first"),
      page: `${DASHBOARD}#/messages/`,
      tabs: boxTabs(box),
      open: `${again}${after ? ` --after ${after}` : ""} --show <id>`,
      rows: conversations.map(row),
      after,
      ...(more ? { next: String(num(lastRow?.[cursorKey])) } : {}),
      moreCommand: again,
      extra,
      ...(!conversations.length && notice ? { help: [PUBLISH_HELP] } : {}),
    });
    if (!conversations.length) out.conversations = after ? "none below this cursor" : `none: "${EMPTY_TEXT}"`;
    return out;
  },
};
