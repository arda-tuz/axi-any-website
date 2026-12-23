import { dict, dicts, fail, flagString, head, moves, num, str, usage, view, type Command, type Dict, type FlagSpec, type Group, type PositionalSpec } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { ask as askShared } from "../../api.ts";
import { BIN, HOME, idOf, nextOf, nodes, short, some, when } from "../../format.ts";
import { defineList, tabRow, word } from "../../listing.ts";
import { ofPerson } from "../../refs.ts";
import { needText, textFlags } from "../../text.ts";
import { api, ask, input } from "./api.ts";

/** Direct messages. Threads knows a conversation by a number, and a person in it by a number that only messages use. */
const THREAD: PositionalSpec = { name: "conversation", desc: "A conversation: its number from `messages list`, or the `@name` of the person", required: true };
const FOLDERS: Record<string, [folder: string, tab: string]> = { inbox: ["INBOX", "Inbox"], requests: ["PENDING", "Requests"], hidden: ["HIDDEN", "Hidden requests"], archived: ["ARCHIVED", "Archived"], spam: ["SPAM", "Spam"], other: ["OTHER", "Other"] };
/** The page counts what one device has not read; any number stands for a device. */
const DEVICE = "00000000-0000-4000-8000-000000000000";
const about = (node: Dict): Dict => dict(node.as_micg_interface);
const membersOf = (thread: Dict): Dict[] => dicts(dict(thread.members).nodes ?? dict(about(thread).members).nodes).map(about);
/** A number of our own for every act: the time, and some chance. */
const ownNumber = (): string => ((BigInt(Date.now()) << 22n) | BigInt(Math.floor(Math.random() * 4194304))).toString();

const folderPart = (folder: string, after: string | null): Promise<Dict> =>
  after ? ask("messages-more", { after, before: null, first: 20, folder, id: mailbox, last: null }) : ask("messages-list", { device_id_for_iris_subscription: DEVICE, folder, is_filtered: false, is_live_chats: false, is_unfiltered: true, live_chat_states: [], tags: [] });
let mailbox = "";
const boxOf = (answer: Dict): Dict => {
  const box = dict(answer.get_slide_mailbox_for_iris_subscription ?? answer.fetch__SlideMailbox ?? answer.node);
  mailbox = str(box.id) || mailbox;
  return dict(box.threads_by_folder);
};
/** What a message holds, in words. */
function said(message: Dict, full = true): string {
  const content = dict(message.content);
  const kind = str(content.__typename).replace(/^(?:TH)?Message|Content$/g, "");
  const xma = dict(content.xma ?? content.xma_layout);
  const shared = dict(dict(content.text_post_app_share_context).post ?? content.post);
  const count = (list: unknown, name: string): string => (dicts(list).length ? some(dicts(list).length, name) : "");
  const things = [count(content.images, "picture"), count(content.videos, "video"), count(content.ordered_images_videos, "picture or video"), content.animated_media ? "a GIF" : "", str(xma.title) || str(xma.title_text) || str(content.title), str(content.target_url) || str(xma.target_url) || str(content.url), shared.pk ? `post ${idOf(shared)}` : ""].filter(Boolean);
  const placeholder = str(dict(content.placeholder).text);
  return [short(str(content.text_body) || str(content.xma_text_body) || placeholder, full), ...things].filter((part) => part && part !== "-").join("; ") || (kind ? `(${kind})` : "-");
}
const others = (thread: Dict, me: string): Dict[] => membersOf(thread).filter((one) => str(one.igid) !== me);
const nameOf = (thread: Dict, me: string): string => {
  const title = str(dict(about(thread).thread_name).name) || str(about(thread).thread_name);
  const people = others(thread, me).map((one) => `@${str(one.username)}`);
  return title && people.length > 1 ? `${title} (${people.join(", ")})` : people.join(", ") || "yourself";
};
const mine = async (): Promise<string> => (await ofPerson("me", async () => undefined)).id;

const list = (path: "list" | "requests", summary: string): Command =>
  defineList(
    { path: `messages ${path}`, summary, name: "conversations", noun: "conversation", per: "20 conversations", columns: ["with", "at", "last", "unread", "muted"], ...(path === "list" ? { flags: [{ name: "folder", type: "string", value: "<folder>", desc: `Another folder: ${Object.keys(FOLDERS).join(", ")}`, choices: Object.keys(FOLDERS) } as FlagSpec] } : {}), notes: ["Marks nothing as read"], examples: [`${BIN} messages ${path}`] },
    async (parsed, full) => {
      const folder = path === "requests" ? "requests" : (flagString(parsed, "folder") ?? "inbox");
      const [name, tab] = FOLDERS[folder] as [string, string];
      const me = await mine();
      return {
        list: `messages ${name}`,
        view: `${folder === "requests" ? "people who wrote and wait for your yes" : `your conversations, folder ${tab}`}, newest first (times in UTC)`,
        ask: (after) => folderPart(name, after),
        rows: (answer) =>
          nodes(boxOf(answer)).map((node) => {
            const thread = about(node);
            const last = dict(nodes(node.messages ?? thread.messages)[0]);
            const message = last.as_micg_interface ? about(last) : dict(thread.latest_snippet_message);
            const context = thread.latest_snippet_activity_context;
            return { id: str(thread.id) || str(node.id), with: nameOf(node, me), at: when(thread.timestamp_ms), last: short(Object.keys(message).length ? said(message, true) : typeof context === "string" ? context : str(dict(context).text), full), unread: thread.is_unread ? "yes" : "no", muted: num(Number(thread.mute_until_ms)) ? "yes" : "no" };
          }),
        next: (answer) => nextOf(boxOf(answer)),
        page: `${HOME}/messages/`,
        tabs: `${tabRow(tab, Object.entries(FOLDERS).map(([key, [, title]]) => [title, key === "inbox" ? "messages list" : key === "requests" ? "messages requests" : `messages list --folder ${key}`]))}; ${homeTabs("Messages")}`,
        open: `${BIN} messages read <id>`,
        command: `${BIN} messages ${path}${path === "list" && folder !== "inbox" ? ` --folder ${folder}` : ""}`,
        ...(folder === "requests" ? { help: [`Take one: \`${BIN} messages accept <id>\`. Refuse one: \`${BIN} messages delete <id>\``] } : {}),
      };
    },
  );

/** The number of a conversation. With somebody's name Threads opens the one with them, which is empty and unseen until somebody writes. */
async function threadOf(given = ""): Promise<string> {
  const text = given.trim();
  const number = /(?:messages\/t\/|^)(\d{10,20})\/?$/.exec(text)?.[1];
  if (number) return number;
  if (!text) usage("the conversation is missing", [`\`${BIN} messages list\` lists them`]);
  const { name, answer } = await ofPerson(text, async (id) => dict((await askShared("person-id", { showLinkedIGStats: false, userID: id })).user));
  const fbid = str(answer.interop_messaging_user_fbid);
  if (!fbid) usage(`@${name} takes no messages from you`);
  const opened = await ask("messages-open", { offline_threading_id: ownNumber(), recipient_fbid: fbid });
  return str(dict(opened.create_slide_1to1_thread).id) || fail("THREADS_ERROR", `Threads opened no conversation with @${name}`);
}
const part = async (id: string, after: string | null, first = 20): Promise<Dict> => {
  const thread = dict((await ask("messages-one", { id, after, before: null, first, last: null, has_live_chats: false })).fetch__SlideThread);
  return thread.id || thread.as_micg_interface ? thread : fail("NOT_FOUND", `there is no conversation ${id}`, [`\`${BIN} messages list\` lists them`]);
};
const threadPage = (id: string): string => `${HOME}/messages/t/${id}/`;
const messageRow = (node: Dict, full: boolean): Record<string, unknown> => {
  const message = about(node);
  const answers = dict(message.replied_to_message);
  const reactions = dicts(message.reactions).map((one) => str(one.reaction));
  return { id: str(message.message_id) || str(node.id), at: when(message.timestamp_ms), by: `@${str(dict(message.sender).username)}`, text: short(said(message, true), full, 400), reactions: reactions.join(" ") || "-", note: [answers.message_id || answers.id ? `answers ${str(answers.message_id) || str(answers.id)}` : "", dicts(message.msg_edit_history).length ? "edited" : "", message.is_forwarded ? "forwarded" : ""].filter(Boolean).join(", ") || "-" };
};
const read = defineList(
  { path: "messages read", summary: "Read a conversation", name: "messages", noun: "message", per: "20 messages", columns: ["at", "by", "text", "reactions", "note"], positionals: [THREAD], notes: ["Marks nothing as read: `messages mark-read` does"], examples: [`${BIN} messages read @sample_reader`, `${BIN} messages read 2700000000000001 --all --full`] },
  async (parsed, full) => {
    const id = await threadOf(parsed.positionals[0]);
    const me = await mine();
    let title = "";
    return {
      list: `messages read ${id}`,
      view: `the conversation ${parsed.positionals[0]}, newest message first (times in UTC)`,
      ask: (after) => part(id, after),
      rows: (thread) => {
        title ||= nameOf(thread, me);
        return nodes(thread.messages).map((node) => messageRow(node, full));
      },
      next: (thread) => nextOf(thread.messages),
      page: threadPage(id),
      tabs: homeTabs(""),
      open: `${BIN} messages react ${id} '<id>' --with "❤"`,
      command: `${BIN} messages read ${id}`,
      extra: () => ({ with: title, conversation: id }),
      emptyScope: "in this conversation",
      help: [`Answer: \`${BIN} messages send ${id} --text "<text>"\``, `Say that it is read: \`${BIN} messages mark-read ${id}\``],
    };
  },
);
const search = defineList({ path: "messages search", summary: "Find a conversation or somebody to write to, by name", name: "people", noun: "person", nouns: "people", per: "all of them", columns: ["name", "verified", "conversation"], positionals: [{ name: "name", desc: "A name or its beginning", required: true, variadic: true }], notes: ["Threads searches names only, not what was written"], examples: [`${BIN} messages search anna`] }, async (parsed) => {
  const words = parsed.positionals.join(" ");
  return {
    list: `messages search ${words}`,
    view: `conversations and people for "${words}"`,
    ask: () => ask("messages-find", { query_string: words }),
    rows: (answer) => [
      ...dicts(dict(answer.existing_chat_results).search_results).map((chat) => ({ id: membersOf(chat).map((one) => `@${str(one.username)}`).join(", ") || str(chat.id), name: str(dict(about(chat).thread_name).name) || membersOf(chat).map((one) => str(one.name)).join(", ") || "-", verified: "-", conversation: str(chat.id) })),
      ...dicts(dict(answer.user_results).search_results).map((node) => ({ id: `@${str(about(node).username)}`, name: str(about(node).name) || "-", verified: about(node).is_verified ? "yes" : "no", conversation: "-" })),
    ],
    page: `${HOME}/messages/`,
    tabs: homeTabs(""),
    open: `${BIN} messages read <id>`,
    command: `${BIN} messages search ${word(words)}`,
  };
});
/** The page counts the unread conversations among the newest hundred of the inbox. */
export const unreadNow = async (): Promise<number> => nodes(boxOf(await ask("messages-count", { device_id_for_iris_subscription: DEVICE, is_logged_in: true }))).filter((node) => about(node).is_unread).length;
const count: Command = {
  spec: { path: "messages count", screen: "item", summary: "How many conversations are unread", examples: [`${BIN} messages count`] },
  run: async () => {
    return { ...head(view("the number beside the sign of Messages"), { page: `${HOME}/messages/`, tabs: homeTabs("") }), unread_conversations: await unreadNow(), ...moves([{ action: "read them", command: `${BIN} messages list` }]) };
  },
};

const TO: FlagSpec = { name: "answers", type: "string", value: "<message>", desc: "The message it answers: its `id` from `messages read`" };
const send = defineChange(api, {
  spec: { path: "messages send", summary: "Send somebody a message", positionals: [THREAD], flags: [...textFlags("The message"), TO], needs: ["text"], notes: ["To somebody who does not follow you it goes out as a request"], examples: [`${BIN} messages send @sample_reader --text "Hello"`] },
  noDiff: `a new message has no state before it: \`${BIN} messages read <conversation>\` shows it`,
  plan: async (parsed) => {
    const text = needText(parsed);
    const id = await threadOf(parsed.positionals[0]);
    const thread = await part(id, null, 1);
    const answers = flagString(parsed, "answers") ?? null;
    const me = await mine();
    const last = str(about(nodes(thread.messages)[0] ?? {}).message_id);
    return {
      target: `the conversation with ${nameOf(thread, me)}`,
      effect: `send "${text}"${answers ? ` as an answer to ${answers}` : ""}`,
      operation: "messages-send",
      input: input("messages-send", { forwarded_message_id: null, logging_data: null, mentioned_users: null, offline_threading_id: ownNumber(), recipient_fbids: null, replied_to_message_id: answers, send_silently: null, text_body: text, thread_fbid: id }),
      done: "sent",
      sets: {},
      whole: true,
      after: (answer) => {
        const sent = dict(dict(answer).send_slide_text_message);
        return { id: str(sent.message_id), conversation: id, text: str(dict(about(sent).content).text_body) || text, at: `${when(sent.timestamp_ms)} UTC` };
      },
      check: `${BIN} messages read ${id}`,
      // The sign $ of a message's number is a sign of the shell too.
      next: (state) => [`Take it back: \`${BIN} messages unsend ${id} ${word(state.id ?? "")}\``],
      find: async () => {
        const newest = nodes((await part(id, null, 5)).messages).map(about);
        const until = newest.findIndex((one) => str(one.message_id) === last);
        const found = (until < 0 ? newest : newest.slice(0, until)).find((one) => !others(thread, me).some((other) => str(other.id) === str(one.sender_fbid)) && str(dict(one.content).text_body) === text);
        return found && { now: { id: str(found.message_id), conversation: id, text, at: `${when(found.timestamp_ms)} UTC` }, done: true };
      },
    };
  },
});

/** One message of a conversation, looked for from the newest on. */
async function findMessage(thread: string, given = ""): Promise<Dict | undefined> {
  for (let after: string | null = null, i = 0; i < 25; i++) {
    const one = await part(thread, after, 40);
    const found = nodes(one.messages).map(about).find((message) => str(message.message_id) === given);
    if (found) return found;
    after = nextOf(one.messages) ?? null;
    if (!after) break;
  }
  return undefined;
}
const MESSAGE: PositionalSpec = { name: "message", desc: "The message: its `id` from `messages read`", required: true };
const needMessage = async (thread: string, given = ""): Promise<Dict> => (await findMessage(thread, given)) ?? fail("NOT_FOUND", `there is no message ${given} in this conversation`, [`\`${BIN} messages read ${thread}\` lists them`]);
const messageName = (message: Dict): string => `message by @${str(dict(message.sender).username)}: "${short(said(message), false, 90)}"`;

/** One emoji as Unicode has it. Threads itself takes any text for a reaction. */
const EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
const reaction = (path: "react" | "unreact", summary: string): Command =>
  defineChange(api, {
    spec: { path: `messages ${path}`, summary, positionals: [THREAD, MESSAGE], ...(path === "react" ? { flags: [{ name: "with", type: "string", value: "<emoji>", desc: "The emoji (default ❤)" }] } : {}), examples: [`${BIN} messages ${path} @sample_reader 'mid.$gAAsample'${path === "react" ? ' --with "👍"' : ""}`] },
    plan: async (parsed) => {
      const thread = await threadOf(parsed.positionals[0]);
      const given = str(parsed.positionals[1]);
      const message = await needMessage(thread, given);
      // A person is known here by the number that only messages use.
      const conversation = await part(thread, null, 1);
      const own = membersOf(conversation);
      const me = await mine();
      const self = str(own.find((one) => str(one.igid) === me)?.id);
      const now = (one?: Dict): string => str(dicts(one?.reactions).find((each) => str(each.sender_fbid) === self)?.reaction, "none").replace(/\ufe0f/g, "");
      const chosen = (flagString(parsed, "with") ?? "❤").trim();
      if (path === "react" && !EMOJI.test(chosen) && !EMOJI.test(`${chosen}\ufe0f`)) usage(`'${chosen}' is no emoji`, ['Give one emoji: --with "👍"']);
      const emoji = path === "react" ? chosen.replace(/\ufe0f/g, "") : "none";
      const first = now(message);
      const operation = path === "react" ? "messages-react" : "messages-unreact";
      return {
        target: `${messageName(message)}, in the conversation with ${nameOf(conversation, me)}`,
        effect: path === "react" ? `react with ${emoji}` : "take your reaction back",
        operation,
        input: input(operation, path === "react" ? { logging_data: null, message_id: given, offline_threading_id: ownNumber(), reaction: emoji } : { message_id: given, offline_threading_id: ownNumber(), reaction: first }),
        done: path === "react" ? `reacted with ${emoji}` : "reaction taken back",
        sets: { "your reaction": emoji },
        first: { "your reaction": first },
        read: async () => ({ "your reaction": now(await findMessage(thread, given)) }),
        settle: true,
        noop: () => (first === emoji ? (emoji === "none" ? "you have no reaction there" : `you reacted with ${emoji} already`) : undefined),
        check: `${BIN} messages read ${thread}`,
      };
    },
  });
const unsend = defineChange(api, {
  spec: { path: "messages unsend", summary: "Take a message of yours back, for everyone", positionals: [THREAD, MESSAGE], examples: [`${BIN} messages unsend @sample_reader 'mid.$gAAsample'`] },
  plan: async (parsed) => {
    const thread = await threadOf(parsed.positionals[0]);
    const given = str(parsed.positionals[1]);
    const [message, conversation, me] = await Promise.all([needMessage(thread, given), part(thread, null, 1), mine()]);
    return { target: `${messageName(message)}, in the conversation with ${nameOf(conversation, me)}`, effect: "gone for everyone", operation: "messages-unsend", input: input("messages-unsend", { message_id: given, offline_threading_id: ownNumber() }), done: "taken back", sets: { message: "gone" }, first: { message: "there" }, read: async () => ({ message: (await findMessage(thread, given)) ? "there" : "gone" }), settle: true, check: `${BIN} messages read ${thread}` };
  },
});

/** A conversation as the folders list it: only there stand mute and unread. */
async function inFolders(id: string, folders = ["INBOX", "PENDING"]): Promise<{ folder: string; thread: Dict } | undefined> {
  for (const folder of folders)
    for (let after: string | null = null; ; ) {
      const box = boxOf(await folderPart(folder, after));
      const found = nodes(box).find((node) => (str(about(node).id) || str(node.id)) === id);
      if (found) return { folder, thread: found };
      after = nextOf(box) ?? null;
      if (!after) break;
    }
  return undefined;
}
interface Act {
  path: "mute" | "unmute" | "mark-read" | "accept" | "delete";
  summary: string;
  operation: "messages-mute" | "messages-read" | "messages-accept" | "messages-delete";
  key: string;
  wanted: string;
  state: (found: { folder: string; thread: Dict } | undefined) => string;
  variables: (id: string) => Dict;
  notes?: string[];
}
const act = ({ path, summary, operation, key, wanted, state, variables, notes }: Act): Command =>
  defineChange(api, {
    spec: { path: `messages ${path}`, summary, positionals: [THREAD], ...(notes ? { notes } : {}), examples: [`${BIN} messages ${path} 2700000000000001`] },
    plan: async (parsed) => {
      const id = await threadOf(parsed.positionals[0]);
      const found = await inFolders(id);
      const thread = found?.thread ?? (await part(id, null, 1));
      const first = { [key]: state(found) };
      return { target: `the conversation with ${nameOf(thread, await mine())}`, effect: `${key}: ${wanted}`, operation, input: input(operation, variables(id)), done: `${key}: ${wanted}`, sets: { [key]: wanted }, first, read: async () => ({ [key]: state(await inFolders(id)) }), settle: true, noop: () => (first[key] === wanted ? `${key} already: ${wanted}` : undefined), check: `${BIN} messages list` };
    },
  });
const muted: Act["state"] = (found) => (num(Number(about(found?.thread ?? {}).mute_until_ms)) ? "yes" : "no");
const mute = act({ path: "mute", summary: "Mute a conversation", operation: "messages-mute", key: "muted", wanted: "yes", state: muted, variables: (thread_id) => ({ mute_duration_seconds: -1, offline_threading_id: ownNumber(), thread_id }) });
const unmute = act({ path: "unmute", summary: "Take the mute from a conversation", operation: "messages-mute", key: "muted", wanted: "no", state: muted, variables: (thread_id) => ({ mute_duration_seconds: 0, offline_threading_id: ownNumber(), thread_id }) });
const markRead = act({ path: "mark-read", summary: "Say that a conversation is read, as opening it on the page does", operation: "messages-read", key: "unread", wanted: "no", state: (found) => (about(found?.thread ?? {}).is_unread ? "yes" : "no"), variables: (thread_fbid) => ({ thread_fbid, timestamp_ms: String(Date.now()) }), notes: ["The other side can see that you read it"] });
const accept = act({ path: "accept", summary: "Accept a message request", operation: "messages-accept", key: "folder", wanted: "inbox", state: (found) => ({ INBOX: "inbox", PENDING: "requests" })[found?.folder ?? ""] ?? "none", variables: (thread_fbid) => ({ thread_fbid }) });
const remove = act({ path: "delete", summary: "Delete a conversation or a request on your side", operation: "messages-delete", key: "conversation", wanted: "gone", state: (found) => (found ? "there" : "gone"), variables: (thread_fbid) => ({ thread_fbid }), notes: ["The other side keeps it"] });

const messages: Group = {
  name: "messages",
  summary: "Direct messages: read, send, react, mute, requests",
  subcommands: { list: list("list", "Your conversations"), requests: list("requests", "Message requests"), read, search, count, send, react: reaction("react", "React to a message with an emoji"), unreact: reaction("unreact", "Take your reaction back"), unsend, mute, unmute, "mark-read": markRead, accept, delete: remove },
  fallback: "read",
};
export default messages;
