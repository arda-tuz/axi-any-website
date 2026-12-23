import { defineHandOver, fail, flagBool, flagInt, flagString, handOver, head, moves, noteRows, pageFlags, pagePaging, place, plural, sealCursor, unsealCursor, usage, view, type Command, type Group, type Output, type Surroundings } from "axi-site-kit";
import { tabRow, X } from "../../around.ts";
import { start } from "../../composer.ts";
import { flat, when } from "../../format.ts";
import { person } from "../../names.ts";
import { readFileSync } from "node:fs";
import { limitAgain } from "../../place.ts";
import { site } from "../../site.ts";
import { INBOX } from "./api.ts";
import { readDown, readInbox, type Conversation, type Inbox, type Message } from "./events.ts";

/** Direct messages: what can be read without the owner's Chat key, and a clear way to the browser for the rest. */
const BIN = "x-axi";
const CONVERSATION = { name: "conversation", desc: "Its id from `messages`, its link, or the @name of the person", required: true };
const QUIET = "Reading here marks nothing as read and tells nobody: X's page sends that mark as a request of its own, this tool has none";
const LOCKED = "Newer messages are end-to-end encrypted: their key opens in X's page only, after the owner's Chat passcode. This tool shows who wrote and when, never the text, and never asks for the passcode";
const around = (here: string): Surroundings => ({ page: `${X}/i/chat${here === "Requests" ? "/requests" : ""}`, tabs: tabRow(here, [["Conversations", `${BIN} messages`], ["Unread", `${BIN} messages --unread`], ["Requests", `${BIN} messages requests`]]) });
const OPEN = `${BIN} messages read <id>`;
const pageOf = (conversation: Conversation): string => `https://x.com/i/chat/${conversation.id}`;

const nameOf = (inbox: Inbox, id: string): string => (id === inbox.me ? "you" : (inbox.names.get(id) ?? `id:${id}`));
const withWhom = (inbox: Inbox, conversation: Conversation): string => {
  const names = conversation.people.map((id) => nameOf(inbox, id));
  return conversation.group ? `group: ${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}` : (names[0] ?? "yourself");
};
const yes = (value: boolean): string => (value ? "yes" : "no");
const wording = (message: Message | undefined): string => (!message ? "-" : message.text === undefined ? "(encrypted)" : flat(message.text, 160) || "(no text)");
const locks = (conversation: Conversation): string => {
  const locked = conversation.messages.filter((message) => message.text === undefined).length;
  return locked === 0 ? (conversation.messages.length ? "no" : "-") : locked === conversation.messages.length ? "yes" : "partly";
};

function row(inbox: Inbox, conversation: Conversation): Output {
  const last = conversation.messages.at(-1);
  return {
    id: conversation.id,
    with: withWhom(inbox, conversation),
    at: last ? when(last.at) : "-",
    unread: yes(conversation.unread),
    muted: yes(conversation.muted),
    encrypted: locks(conversation),
    last_by: last ? nameOf(inbox, last.from) : "-",
    last: wording(last),
  };
}

const list: Command = {
  spec: {
    path: "messages list",
    screen: "list",
    summary: "List the conversations, newest first: with whom, when, unread, muted, encrypted or not",
    flags: [
      { name: "unread", type: "boolean", desc: "Only those with a message that is not read yet" },
      { name: "limit", type: "int", desc: `Look at so many of the newest conversations (without it: what X gives at once, up to ${INBOX} of Chat and the old ones)` },
    ],
    notes: [QUIET, LOCKED, "`unread` compares the last message with the owner's last read mark; X counts the number on the Chat button in its own way, so that can be lower"],
    examples: [`${BIN} messages`, `${BIN} messages --unread`, `${BIN} messages list --limit 60`],
  },
  run: async (parsed) => {
    const limit = flagInt(parsed, "limit");
    if (limit !== undefined && (limit < 1 || limit > 1000)) usage("--limit must be between 1 and 1000");
    const inbox = await readInbox(({ found }) => limit === undefined || found.length >= limit);
    const only = flagBool(parsed, "unread");
    const every = inbox.conversations.filter((conversation) => conversation.accepted);
    const accepted = limit === undefined ? every : every.slice(0, limit);
    const rows = accepted.filter((conversation) => !only || conversation.unread);
    const seen = view(`conversations${only ? " with unread messages" : ""}`, "newest first");
    const lines = rows.map((conversation) => row(inbox, conversation));
    noteRows(seen, lines, undefined);
    const readable = rows.find((conversation) => locks(conversation) !== "yes" && conversation.messages.length);
    return {
      ...head(seen, around(only ? "Unread" : "Conversations")),
      count: `${plural(rows.length, "conversation")}, ${accepted.filter((conversation) => conversation.unread).length} of ${accepted.length} unread${inbox.requests.count ? `; ${plural(inbox.requests.count, "message request")} besides` : ""}`,
      ...(rows.some((conversation) => conversation.unread) ? { unread_means: `a message below the place up to which you read. The number on the Chat button (\`${BIN} notifications count\`) is X's own and can be lower` } : {}),
      ...(inbox.more || accepted.length < every.length ? { not_all: `there are older conversations: \`${BIN} messages list${only ? " --unread" : ""} --limit ${Math.min(1000, accepted.length + 2 * INBOX)}\` looks further down` } : {}),
      ...(rows.length ? { open: `\`${OPEN}\`` } : {}),
      conversations: rows.length ? lines : `0 ${only ? "unread " : ""}conversations`,
      help: [
        ...(readable ? [`Run \`${BIN} messages read ${readable.id}\` for the messages of one that is not (fully) encrypted`] : []),
        ...(rows.some((conversation) => locks(conversation) !== "no") ? [`\`${BIN} messages read <id>\` of an encrypted one prints who wrote when, and the steps to read it in a browser`] : []),
      ],
    };
  },
};

const requests: Command = {
  spec: { path: "messages requests", screen: "list", summary: "List the message requests: people who wrote and are not accepted yet", notes: [QUIET, `To accept or delete one: \`${BIN} messages accept|refuse <conversation>\` prints the steps`], examples: [`${BIN} messages requests`] },
  run: async () => {
    const inbox = await readInbox();
    const rows = inbox.conversations.filter((conversation) => !conversation.accepted);
    const total = Math.max(inbox.requests.count, rows.length);
    return {
      ...head(view("message requests", "newest first"), around("Requests")),
      count: `${plural(total, "request")}, ${inbox.requests.unseen} not seen yet`,
      ...(total > rows.length ? { not_shown: `${total - rows.length} of them: X gives their number only; the page shows them at https://x.com/i/chat/requests` } : {}),
      ...(rows.length ? { open: `\`${OPEN}\`` } : {}),
      requests: rows.length ? rows.map((conversation) => row(inbox, conversation)) : total ? "none that can be read without the page" : "0 message requests",
      help: [...(rows[0] ? [`\`${BIN} messages accept ${rows[0].id}\` or \`refuse\` prints the steps to accept or delete one`] : [])],
    };
  },
};

const idIn = (text: string): string => (/\/i\/chat\/([\w:-]+)/.exec(text)?.[1] ?? text).replaceAll(":", "-");
/** The conversations that a command can mean: the one with this id, or those with this person alone. */
function meant(given: string, names: Map<string, string>, among: Conversation[]): Conversation[] {
  const text = given.trim();
  const id = idIn(text);
  const known = among.find((conversation) => conversation.id === id);
  if (known) return [known];
  if (/^\d+(-\d+)?$/.test(id) || /\/i\/chat\//.test(text)) return [];
  const who = person(text);
  return among.filter((conversation) => !conversation.group && conversation.people.some((one) => ("userId" in who ? one === who.userId : names.get(one)?.toLowerCase() === `@${who.screenName.toLowerCase()}`)));
}
/** Finds it, further down the list too. */
async function open(given: string): Promise<{ inbox: Inbox; conversation: Conversation }> {
  const inbox = await readInbox(({ names, found }) => meant(given, names, found).length > 0);
  const [first, ...rest] = meant(given, inbox.names, inbox.conversations);
  const help = [`Run \`${BIN} messages\` and \`${BIN} messages requests\` to see them all`];
  if (first && rest.length) usage(`there are ${rest.length + 1} conversations with ${given}: give the id of one (${[first, ...rest].map((conversation) => conversation.id).join(", ")})`, help);
  return first ? { inbox, conversation: first } : fail("NOT_FOUND", `there is no conversation ${/^[\d-]+$/.test(idIn(given.trim())) ? idIn(given.trim()) : `with ${given}`} among those X gives here`, help);
}

const openSteps = (conversation: Conversation, whom: string): string[] => [
  `Open ${pageOf(conversation)} in a browser that is signed in to X as the owner`,
  "If the page asks for the Chat passcode, stop: only the owner enters it",
  `Wait until the conversation is drawn (it can take ten seconds). Its header must show ${conversation.group || conversation.people.length ? whom : "the owner's own name: it is the conversation with yourself"}`,
];
const markWarning = (conversation: Conversation): string[] => (conversation.unread ? ["This conversation has unread messages: opening it in the page marks them as read, and the other side can see that"] : []);

const cells = (inbox: Inbox, message: Message): Output => ({ at: when(message.at), by: nameOf(inbox, message.from), text: message.text === undefined ? "(encrypted)" : message.text || "(no text)", has: message.has.join(", ") || "-" });

/** Every message that is not encrypted, whatever conversation it is in. */
function readable(inbox: Inbox): Output {
  const rows = inbox.conversations.filter((conversation) => conversation.accepted).flatMap((conversation) => conversation.messages.filter((message) => message.text !== undefined).map((message) => ({ message, conversation })));
  rows.sort((a, b) => a.message.at - b.message.at);
  return {
    ...head(view("messages that are not encrypted, of all conversations", "oldest first"), around("")),
    count: plural(rows.length, "message"),
    messages: rows.length ? rows.map(({ message, conversation }) => ({ conversation: conversation.id, with: withWhom(inbox, conversation), ...cells(inbox, message) })) : "0 messages that are not encrypted",
    ...moves([{ action: "open the conversation of one of them", command: `${BIN} messages read <conversation>` }]),
    help: [QUIET],
  };
}

const read: Command = {
  spec: {
    path: "messages read",
    screen: "item",
    summary: "Read a conversation: the text of messages that are not encrypted; for encrypted ones who wrote and when, and the steps for a browser",
    positionals: [{ ...CONVERSATION, desc: `${CONVERSATION.desc}. Without it: every message that is not encrypted, of all conversations`, required: false }],
    flags: pageFlags("the last few messages, as they come with the list of conversations"),
    notes: [QUIET, LOCKED, "Exit code 1 with `code: NEEDS_BROWSER` when every message is encrypted"],
    examples: [`${BIN} messages read`, `${BIN} messages read 1000000000000000001-1000000000000000002`, `${BIN} messages read @sample_writer --limit 50`],
  },
  run: async (parsed) => {
    const given = parsed.positionals[0];
    const { limit, after } = pagePaging(parsed, 1000);
    if (given === undefined) return limit !== undefined || after !== undefined ? usage("--limit and --after need a conversation") : readable(await readInbox());
    const { inbox, conversation } = await open(given);
    const whom = withWhom(inbox, conversation);
    const list = `messages read ${conversation.id}`;
    const down = limit === undefined && after === undefined ? undefined : await readDown(conversation, limit, after === undefined ? undefined : BigInt(unsealCursor(site, list, after)));
    const messages = (down?.messages ?? conversation.messages).map((message) => cells(inbox, message));
    const goOn = down ? down.below !== undefined && `${BIN} ${list}${limitAgain(limit)} --after ${sealCursor(site, list, String(down.below))}` : conversation.chat?.more && `${BIN} ${list} --limit 50`;
    const older = goOn ? { older: "X holds older messages or events of this conversation: `help` says how to go on" } : conversation.oldMore ? { older: "X holds older messages that are not encrypted; it gives them in the page only" } : {};
    const further = goOn ? [`Run \`${goOn}\` for ${down ? "the messages before these" : "the newest 50 messages, read further down"}`] : [];
    const locked = messages.filter((message) => message.text === "(encrypted)").length;
    const steps = [...markWarning(conversation), ...openSteps(conversation, whom), "Read the messages; scroll up for older ones"];
    if (locked && locked === messages.length) {
      return handOver({
        because: `the messages with ${whom} are encrypted: X opens them in its own page only`,
        about: { conversation: conversation.id, unread: yes(conversation.unread), ...older, messages },
        page: pageOf(conversation),
        steps,
        help: [...further, `Run \`${BIN} messages\` for the other conversations`],
      });
    }
    return {
      ...head(view(`conversation with ${whom}`, "oldest first"), { ...around(""), page: pageOf(conversation) }),
      conversation: { id: conversation.id, unread: yes(conversation.unread), muted: yes(conversation.muted) },
      count: `${plural(messages.length, "message")}${locked ? `, ${locked} of them encrypted` : ""}`,
      ...older,
      messages: messages.length ? messages : `0 ${after ? "older " : ""}messages that X gives here`,
      ...(locked || (conversation.oldMore && !goOn) ? { steps_for_the_rest: steps } : {}),
      ...place(site, conversation.id),
      ...moves([
        { action: "answer", command: `${BIN} messages reply ${conversation.id} --text '<text>'` },
        ...conversation.people.slice(0, 1).flatMap((id) => (inbox.names.get(id)?.startsWith("@") ? [{ action: `open the profile of ${inbox.names.get(id)}`, command: `${BIN} people ${inbox.names.get(id)}` }] : [])),
        ...(conversation.accepted ? [] : [{ action: "accept the request", command: `${BIN} messages accept ${conversation.id}` }, { action: "delete the request", command: `${BIN} messages refuse ${conversation.id}` }]),
      ]),
      help: [...further, QUIET],
    };
  },
};

/** What the page allows at most, in bytes of UTF-8: the default in the client code of Chat. */
const LONGEST = 4096;

const reply = defineHandOver({
  spec: {
    path: "messages reply",
    needs: ["text"],
    summary: "Reply in a conversation: X takes a message from its own page only, so this checks the text and the conversation and prints the steps for a browser",
    positionals: [CONVERSATION],
    flags: [
      { name: "text", type: "string", value: "<text>", desc: "The message, sent exactly as given" },
      { name: "text-file", type: "string", value: "<path>", desc: "The message from a file, for line breaks and quotes" },
    ],
    notes: [`A message holds ${LONGEST} bytes at most`],
    examples: [`${BIN} messages reply @sample_writer --text 'See you at nine'`],
  },
  plan: async (parsed) => {
    const [given, path] = [flagString(parsed, "text"), flagString(parsed, "text-file")];
    if ((given === undefined) === (path === undefined)) usage("give the message with --text or with --text-file");
    let text = given ?? "";
    if (path !== undefined) {
      try {
        text = readFileSync(path, "utf8").replace(/\r?\n$/, "");
      } catch {
        usage(`the file ${path} cannot be read`);
      }
    }
    if (!text.trim()) usage("the message is empty");
    const bytes = Buffer.byteLength(text, "utf8");
    if (bytes > LONGEST) usage(`the message has ${bytes} bytes; X takes ${LONGEST} at most`);
    const { inbox, conversation } = await open(parsed.positionals[0] ?? "");
    const whom = withWhom(inbox, conversation);
    if (conversation.open === false) return fail("FORBIDDEN", `X says that ${whom} takes no messages from this account`, [`Run \`${BIN} messages read ${conversation.id}\` for what is there`]);
    const readBack = `${BIN} messages read ${conversation.id}`;
    return {
      because: `not sent: X takes a message to ${whom} from its own page only`,
      about: { conversation: conversation.id, to: whom, text },
      page: pageOf(conversation),
      steps: [...markWarning(conversation), ...openSteps(conversation, whom), "Put the text above into the message box at the bottom, unchanged. Paste it whole: a typed Enter sends at once", "Read it once more, then press 'Send' (the arrow in the box)", "It stands as the last message, on the own side; below it 'Sending' goes away and no error mark comes"],
      // Chat draws itself in shadow roots. Its button Send is there once the box holds a text; the box is empty when it is sent.
      recipe: [{ open: pageOf(conversation), deep: true }, { fill: "Message", text }, { press: "Send", has: text, why: `Sends the message to ${whom}` }, { emptied: "Message" }, ...(start(text) ? [{ shows: start(text) }] : []), { ends: "Sending" }],
      readBack,
      help: ["`read_back` shows a newer message by you; its text stays encrypted there"],
    };
  },
});

// What X signs with the account's Chat key, which this tool does not have

const SIGNED = "X signs this with the account's Chat key, which its own page holds";
interface Doing {
  does: string;
  item: string;
  /** Whether it is so already, as far as X says. */
  already?: (conversation: Conversation) => boolean;
  sign: string;
}
const ORGANISE: Record<string, Doing> = {
  mute: { does: "mute", item: "Mute conversation", already: (one) => one.muted, sign: "the same menu offers 'Unmute conversation'" },
  unmute: { does: "unmute", item: "Unmute conversation", already: (one) => !one.muted, sign: "the same menu offers 'Mute conversation' again" },
  archive: { does: "archive", item: "Archive conversation", already: (one) => one.archived, sign: "the row is gone from the list; it stands under 'Archived chats'" },
  unarchive: { does: "take out of the archive", item: "Unarchive conversation", already: (one) => !one.archived, sign: "the row stands in the list again" },
  pin: { does: "pin", item: "Pin conversation", sign: "the row stands at the top of the list" },
  unpin: { does: "unpin", item: "Unpin conversation", sign: "the row stands at its place by time again" },
};
const organise = defineHandOver({
  spec: {
    path: "messages organise",
    summary: "Mute, archive or pin a conversation, or undo it: X takes this from its own page only, so this finds the conversation and prints the steps for a browser",
    positionals: [CONVERSATION, { name: "what", desc: Object.keys(ORGANISE).join(" | "), required: true }],
    notes: ["The steps do not open the conversation, so nothing in it is marked as read", "`outcome: no-op` when it is muted or archived already; X's list does not say what is pinned"],
    examples: [`${BIN} messages organise @sample_writer mute`],
  },
  plan: async (parsed) => {
    const word = parsed.positionals[1] ?? "";
    const doing = ORGANISE[word] ?? usage(`'${word}' is not one of ${Object.keys(ORGANISE).join(", ")}`);
    const { inbox, conversation } = await open(parsed.positionals[0] ?? "");
    const whom = withWhom(inbox, conversation);
    const about = { conversation: conversation.id, with: whom };
    const seen = doing.already !== undefined && word.endsWith("mute");
    if (!conversation.accepted) usage(`${whom} is a message request: accept or delete it first`, [`\`${BIN} messages accept ${conversation.id}\` prints the steps`]);
    if (doing.already?.(conversation)) return { already: "it is so already", target: `conversation ${conversation.id} with ${whom}`, help: [`Run \`${BIN} messages\` for the conversations`] };
    return {
      because: `not done (${doing.does}): ${SIGNED}`,
      about,
      page: "https://x.com/i/chat",
      steps: [
        "Open https://x.com/i/chat in a browser that is signed in to X as the owner. If it asks for the Chat passcode, stop: only the owner enters it",
        ...(word === "unarchive" ? ["Open Chat's settings there, then 'Archived chats'"] : []),
        `Find the row of ${whom} in the list (scroll down for older ones). Do not click it: that opens the conversation and marks it as read`,
        `Click the row with the right button and choose '${doing.item}'`,
        `It is done when ${doing.sign}`,
      ],
      ...(seen ? { readBack: `${BIN} messages`, help: ["`read_back` says it in `muted`"] } : { help: ["This tool cannot see it afterwards: look at the list in the page"] }),
    };
  },
});

function answering(name: "accept" | "refuse", summary: string, button: string, note: string, done: string): Command {
  return defineHandOver({
    spec: { path: `messages ${name}`, summary, positionals: [CONVERSATION], notes: [note], examples: [`${BIN} messages ${name} @sample_writer`] },
    plan: async (parsed) => {
      const { inbox, conversation } = await open(parsed.positionals[0] ?? "");
      const whom = withWhom(inbox, conversation);
      if (conversation.accepted) usage(`the conversation with ${whom} is no message request: it was accepted already`, [`Run \`${BIN} messages requests\` for the requests`]);
      return {
        because: `not done: ${SIGNED}`,
        about: { conversation: conversation.id, from: whom, messages: conversation.messages.map((message) => cells(inbox, message)) },
        page: "https://x.com/i/chat/requests",
        steps: [
          "Open https://x.com/i/chat/requests in a browser that is signed in to X as the owner. If it asks for the Chat passcode, stop: only the owner enters it",
          `Click the request of ${whom}: its messages open. X sends no read receipt for a request`,
          `Below them stand 'Delete' and 'Accept': compare the name once more, then press '${button}'${name === "refuse" ? " and confirm it if the page asks" : ""}`,
          done,
        ],
        readBack: `${BIN} messages requests`,
        help: [`The person is then gone from \`read_back\`${name === "accept" ? ` and stands in \`${BIN} messages\`` : ""}`],
      };
    },
  });
}
const accept = answering("accept", "Accept a message request: X takes this from its own page only, so this finds the request and prints the steps for a browser", "Accept", "The person can then write to you, and sees when you read their messages", "The conversation stands in the list of https://x.com/i/chat");
const refuse = answering("refuse", "Delete a message request: X takes this from its own page only, so this finds the request and prints the steps for a browser", "Delete", "The person is not told. To keep them from writing again: `people block`", "The request is gone from the list");

const messages: Group = { name: "messages", summary: "List the conversations and message requests, read the unencrypted ones; steps for a browser for the encrypted ones, for replies, and to mute, archive, pin or accept", subcommands: { list, requests, read, reply, organise, accept, refuse }, fallback: "list" };
export default messages;
