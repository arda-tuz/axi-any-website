import { defineHandOver, dict, dicts, fail, flagString, isDict, moves, num, place, str, usage, view, type Act, type Action, type Command, type Dict, type FlagSpec, type Group, type Output, type Parsed } from "axi-site-kit";
import { BY_PAGE, forFlag, fromMenu, muteEntry, WINDOW } from "../../by-page.ts";
import { defineChange, defineSwitch, type Subject } from "../../change.ts";
import { BIN, handleOf, HOME, short, when, who } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { loadPerson, signOf } from "../../refs.ts";
import { bodyText } from "../../rich.ts";
import { myId, site } from "../../site.ts";
import { needText, textFlags } from "../../text.ts";
import { api } from "./api.ts";

/** The messages page (`/chat`): conversations with people, and beside them the chats of publications (group `chat`). */
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const CONVERSATION = { name: "conversation", desc: "A conversation: `dm-<id>` as `messages` prints it, or the person's `@handle`", required: true };
const MESSAGE = { name: "message", desc: "A message's id, as `messages view` prints it", required: true };
const pageOf = (id: string): string => `${HOME}/chat/${id}`;

/** The conversation somebody means: by its id, or by the person in it. */
async function conversation(given = ""): Promise<string> {
  const id = UUID.exec(given)?.[0];
  if (id) return id;
  const handle = given.replace(/^@/, "").toLowerCase();
  if (!/^[\w.-]+$/.test(handle)) usage(`'${given}' names no conversation`, [`Run \`${BIN} messages\` for their ids`]);
  const answer = dict(await api.call("messages-list", { query: { tab: "all", query: handle } }));
  const person = await loadPerson(handle);
  const found = dicts(answer.threads).find((thread) => thread.type === "direct-message" && str(thread.title) === str(person.name)) ?? dicts(dict(await api.call("messages-list", { query: { tab: "people" } })).threads).find((thread) => str(thread.title) === str(person.name));
  return UUID.exec(str(found?.id))?.[0] ?? fail("NOT_FOUND", `you have no conversation with ${who(person)}`, [`Run \`${BIN} messages send @${str(person.handle)} --text "<text>"\` to begin one`]);
}
interface Talk { id: string; answer: Dict; thread: Dict; others: Dict[]; name: string }
async function load(given: string | undefined, cursor?: string): Promise<Talk> {
  const id = await conversation(given);
  const answer = dict(await api.call("messages-one", { path: { id }, ...(cursor ? { query: { cursor } } : {}) }));
  const thread = dict(answer.thread);
  const me = await myId(api.client());
  const others = dicts(thread.members).filter((member) => str(member.user_id) !== me).map((member) => dict(member.user));
  return { id, answer, thread, others, name: `the conversation with ${others.map(who).join(", ") || str(dict(answer.profile).name) || id}` };
}

/** Muted without an end is written as the year 3000. */
const muted = (status: Dict): string => (status.muted || status.is_muted ? `muted${status.expires_at && !str(status.expires_at).startsWith("3000") ? ` until ${when(status.expires_at)}` : ""}` : "");
const TABS = { all: "All", people: "People", unread: "Unread" } as const;
const list = defineList(
  {
    path: "messages list",
    summary: "Your conversations, and the chats of your publications among them",
    name: "conversations",
    noun: "conversation",
    per: "about 20 conversations",
    columns: ["with", "at", "last", "unread", "state"],
    flags: [
      { name: "tab", type: "string", value: "<name>", desc: "all (default), people: without the chats, unread", choices: Object.keys(TABS) },
      { name: "search", type: "string", value: "<words>", desc: "Only conversations with this name" },
    ],
    notes: ["Reading marks nothing as read"],
    examples: [`${BIN} messages`, `${BIN} messages list --tab unread`],
  },
  async (parsed, full) => {
    const tab = (flagString(parsed, "tab") ?? "all") as keyof typeof TABS;
    const words = flagString(parsed, "search");
    return {
      list: `messages ${tab} ${words ?? ""}`,
      view: view(`your conversations${tab === "all" ? "" : `, ${TABS[tab].toLowerCase()}`}`, "pinned ones first, then the newest"),
      ask: (cursor) => api.call("messages-list", { query: { tab, ...(words ? { query: words } : {}), ...(cursor ? { cursor } : {}) } }),
      rows: (page) =>
        dicts(page.threads).map((thread) => {
          const id = UUID.exec(str(thread.type === "chat" ? thread.channel_id : thread.id))?.[0] ?? str(thread.id);
          return {
            id: thread.type === "chat" ? `ch-${id}` : `dm-${id}`,
            with: str(thread.title, "-"),
            at: when(thread.timestamp),
            last: short([str(thread.subtitleName), str(thread.subtitleBody)].filter(Boolean).join(": "), full, 140),
            unread: num(thread.unreadCount),
            state: [thread.type === "chat" ? "chat of a publication" : "", thread.isPinned ? "pinned" : "", muted(dict(thread.muteStatus)), thread.isRequest ? "request" : ""].filter(Boolean).join(", ") || "-",
          };
        }),
      next: (page) => (page.more ? str(page.nextCursor) : undefined),
      page: `${HOME}/chat`,
      tabs: `${tabRow(TABS[tab], [["All", "messages"], ["People", "messages list --tab people"], ["Unread", "messages list --tab unread"]])}, requests: \`${BIN} messages requests\``,
      open: `\`${BIN} messages view <id>\` for dm-..., \`${BIN} chat list <id>\` for ch-...`,
      command: `${BIN} messages list${repeat(parsed, ["tab", "search"])}`,
    };
  },
);
const requests = defineList(
  { path: "messages requests", summary: "Messages of people you do not know, waiting for your yes", name: "requests", noun: "request", per: "all of them", columns: ["with", "at", "last", "kind"], examples: [`${BIN} messages requests`] },
  async (_parsed, full) => ({
    list: "messages requests",
    view: view("message requests", "newest first, those taken for spam last"),
    ask: () => api.call("messages-invites"),
    rows: (page) => [...dicts(page.threads).map((thread) => ({ thread, kind: "request" })), ...dicts(page.spamThreads).map((thread) => ({ thread, kind: "taken for spam" }))].map(({ thread, kind }) => ({ id: `dm-${UUID.exec(str(thread.id))?.[0] ?? str(thread.id)}`, with: str(thread.title, "-"), at: when(thread.timestamp), last: short(thread.subtitleBody, full, 140), kind })),
    page: `${HOME}/chat`,
    open: `${BIN} messages view <id>`,
    command: `${BIN} messages requests`,
    help: [`Run \`${BIN} messages accept <id>\` or \`${BIN} messages refuse <id>\``],
  }),
);

const reactions = (comment: Dict): string => (isDict(comment.reactions) ? Object.entries(comment.reactions).filter(([, n]) => num(n) > 0).map(([name, n]) => `${name} ${num(n)}`).join(", ") : "") || "-";
const read = defineList(
  { path: "messages view", summary: "Read a conversation, the newest message first", name: "messages", noun: "message", per: "about 50 messages", columns: ["by", "at", "text", "reactions"], positionals: [CONVERSATION], notes: ["Reading does not mark it as read: `messages seen` does", "The rows below are the older ones"], examples: [`${BIN} messages view @importai`, `${BIN} messages view dm-c099d1f3-a3e3-4607-8230-b81aac8ca36d --full`] },
  async (parsed) => {
    const talk = await load(parsed.positionals[0]);
    const { id } = talk;
    return {
      list: `conversation ${id}`,
      view: view(talk.name, "newest first"),
      ask: async (cursor) => (cursor === null ? talk.answer : (await load(id, cursor)).answer),
      rows: (page) =>
        dicts(page.replies)
          .map((row) => {
            const comment = dict(row.comment);
            const file = dicts(comment.mediaAttachments ?? comment.media_assets).map((asset) => str(asset.url)).filter(Boolean);
            return { id: str(comment.id), by: who(dict(row.user)), at: when(comment.created_at), text: row.is_deleted || comment.status === "deleted" ? "(deleted)" : [bodyText(comment), str(comment.link_url), ...file].filter(Boolean).join(" ") || "-", reactions: reactions(comment) };
          })
          .sort((a, b) => (a.id < b.id ? 1 : -1)),
      next: (page) => str(page.pastCursor),
      page: pageOf(id),
      open: `${BIN} people view ${handleOf(talk.others[0] ?? {}) || "<handle>"}`,
      command: `${BIN} messages view dm-${id}`,
      extra: () => ({
        ...place(site, `dm-${id}`),
        ...moves([
          { action: "write", command: `${BIN} messages send dm-${id} --text "<text>"` },
          { action: "react to a message", command: `${BIN} messages react dm-${id} <message id>` },
          talk.thread.is_pinned ? { action: "take it from the top", command: `${BIN} messages unpin dm-${id}` } : { action: "keep it on top", command: `${BIN} messages pin dm-${id}` },
          { action: "mark it as read", command: `${BIN} messages seen dm-${id}` },
        ] satisfies Action[]),
      }),
    };
  },
);

const BOX = "Write a message...";
const AT = (id: string): string => `Open ${pageOf(id)} in a browser that is signed in to Substack`;
const send = defineHandOver({
  spec: { path: "messages send", summary: "Send a message to a person, or into a conversation: checks it and prints the steps for a browser, because Substack takes messages from its own page only", positionals: [CONVERSATION], flags: textFlags("The message").map((flag) => ({ ...flag, desc: flag.desc.replace(/\. An empty line.*$/, ", as plain text") })), needs: ["text"], notes: ["A person who does not follow you gets it as a request"], examples: [`${BIN} messages send @importai --text "Hello"`, `${BIN} messages send dm-c099d1f3-a3e3-4607-8230-b81aac8ca36d --text "Hello"`] },
  plan: async (parsed) => {
    const text = needText(parsed);
    const given = parsed.positionals[0] ?? "";
    const write: Act[] = [{ fill: BOX, text }, { press: "Arrow Up", why: "Sends the message" }, { emptied: BOX }];
    const last = ["Put `text` above into the box 'Write a message...', unchanged", "Press the arrow beside it once: the box is empty again and the message stands above it"];
    const rest = { because: `not sent: ${BY_PAGE}`, about: { text } };
    if (UUID.test(given)) {
      const talk = await load(given);
      return { ...rest, target: talk.name, page: pageOf(talk.id), steps: [AT(talk.id), ...last], recipe: [{ open: pageOf(talk.id) }, ...write], readBack: `${BIN} messages view dm-${talk.id}`, help: [`Not wanted after all: \`${BIN} messages delete dm-${talk.id} <the message's id>\``] };
    }
    const person = await loadPerson(given);
    if (str(person.id) === (await myId(api.client()))) usage("Substack sends no messages to yourself");
    if (person.can_dm === false) fail("FORBIDDEN", `${who(person)} takes no messages from you`);
    const handle = str(person.handle);
    const page = `${HOME}/@${handle}`;
    return {
      ...rest,
      target: who(person),
      page,
      steps: [`Open ${page} in a browser that is signed in to Substack`, "Press 'Message' beside the name. The conversation opens", ...last],
      recipe: [{ open: page }, { press: "Message", why: `Opens the conversation with @${handle}` }, ...write],
      readBack: `${BIN} messages view @${handle}`,
      help: [`Not wanted after all: \`${BIN} messages delete @${handle} <the message's id>\``],
    };
  },
});

const find = async (given: string | undefined, message: string): Promise<{ talk: Talk; comment: Dict; row: Dict }> => {
  const talk = await load(given);
  const row = dicts(talk.answer.replies).find((one) => str(dict(one.comment).id) === message);
  if (!row) fail("NOT_FOUND", `${talk.name} has no message ${message} among its newest ones`, [`Run \`${BIN} messages view dm-${talk.id}\` for the ids`]);
  return { talk, row, comment: dict(row.comment) };
};
const remove = defineChange(api, {
  noDiff: `what is deleted has no state after it: \`${BIN} messages view <conversation>\` then shows it as deleted`,
  spec: { path: "messages delete", summary: "Delete your own message, for both sides", positionals: [CONVERSATION, MESSAGE], notes: ["It cannot be brought back"], examples: [`${BIN} messages delete @importai <message id>`] },
  plan: async (parsed) => {
    const { talk, comment, row } = await find(parsed.positionals[0], parsed.positionals[1] ?? "");
    if (str(comment.user_id) !== (await myId(api.client()))) fail("FORBIDDEN", "that message is not yours");
    return { target: `the message "${short(bodyText(comment), false, 100)}" in ${talk.name}`, effect: "delete it for both sides", operation: "messages-delete", input: { path: { id: str(comment.id) } }, done: "deleted the message", sets: { deleted: "yes" }, first: { deleted: row.is_deleted ? "yes" : "no" }, noop: (before) => (before.deleted === "yes" ? "it is deleted already" : undefined), check: `${BIN} messages view dm-${talk.id}` };
  },
});
const inRow = (id: string): string => `[id="comment-${id}"]`;
const checkTalk = (id: string): string => `${BIN} messages view dm-${id}`;
const edit = defineHandOver({
  spec: { path: "messages edit", summary: "Change your own message: checks it and prints the steps for a browser", positionals: [CONVERSATION, MESSAGE], flags: textFlags("The new text").slice(0, 2), needs: ["text"], notes: ["Substack offers it only once the other side has accepted the conversation"], examples: [`${BIN} messages edit @importai <message id> --text "Corrected"`] },
  plan: async (parsed) => {
    const text = needText(parsed);
    const { talk, comment } = await find(parsed.positionals[0], parsed.positionals[1] ?? "");
    const id = str(comment.id);
    const target = `the message "${short(bodyText(comment), false, 100)}" in ${talk.name}`;
    if (str(comment.user_id) !== (await myId(api.client()))) fail("FORBIDDEN", "that message is not yours");
    if (bodyText(comment) === text) return { already: "it says that already", target };
    return {
      because: `not changed: ${BY_PAGE}`,
      target,
      about: { text },
      page: pageOf(talk.id),
      steps: [AT(talk.id), "Point at the message, press the three dots beside it, then 'Edit'. The window 'Edit message' opens", "Replace its text with `text` above, then press 'Save changes'"],
      recipe: [{ open: pageOf(talk.id) }, { press: "Ellipsis", within: inRow(id), why: "Opens the menu of the message" }, { press: "Edit", within: "[role=menu]", why: "Opens the window to change it" }, { fill: /./, text, within: WINDOW }, { press: "Save changes", within: WINDOW, why: "Saves the new text" }, { gone: WINDOW }],
      readBack: checkTalk(talk.id),
    };
  },
});
const react = defineHandOver({
  spec: { path: "messages react", summary: "React to a message: checks it and prints the steps for a browser", positionals: [CONVERSATION, MESSAGE], flags: [{ name: "with", type: "string", value: "<name>", desc: "thumbs_up (default), or another name of Substack's list: `chat reactions`" }], examples: [`${BIN} messages react @importai <message id> --with upvote`] },
  plan: async (parsed) => {
    const reaction = flagString(parsed, "with") ?? "thumbs_up";
    const [{ talk, comment }, sign] = await Promise.all([find(parsed.positionals[0], parsed.positionals[1] ?? ""), signOf(reaction)]);
    const id = str(comment.id);
    return {
      because: `not reacted: ${BY_PAGE}`,
      target: `the message "${short(bodyText(comment), false, 100)}" in ${talk.name}`,
      about: { reaction, sign },
      page: pageOf(talk.id),
      steps: [AT(talk.id), "Point at the message and press 'Add reaction' beside it", `Press ${sign} in the window; when it is not among the first, search for "${reaction.replaceAll("_", " ")}"`],
      recipe: [{ open: pageOf(talk.id) }, { press: "Add reaction", within: inRow(id), why: "Opens the reactions" }, { fill: "Search...", text: reaction.replaceAll("_", " "), within: WINDOW }],
      recipeLeaves: `press ${sign} in the window that is open`,
      readBack: checkTalk(talk.id),
      help: [`Undo: \`${BIN} messages unreact dm-${talk.id} ${id} --with ${reaction}\``],
    };
  },
});
const unreact = defineChange(api, {
  noDiff: `run \`${BIN} messages view <conversation>\` before and after instead: it prints the reactions`,
  spec: { path: "messages unreact", summary: "Take a reaction back", positionals: [CONVERSATION, MESSAGE], flags: [{ name: "with", type: "string", value: "<name>", desc: "The reaction to take back; thumbs_up (default)" }], examples: [`${BIN} messages unreact @importai <message id> --with upvote`] },
  plan: async (parsed) => {
    const reaction = flagString(parsed, "with") ?? "thumbs_up";
    const { talk, comment } = await find(parsed.positionals[0], parsed.positionals[1] ?? "");
    return { target: `the message "${short(bodyText(comment), false, 100)}" in ${talk.name}`, effect: `take back the reaction ${reaction}`, operation: "messages-unreact", input: { path: { id: str(comment.id) }, body: { reaction } }, done: `took back ${reaction}`, sets: { reaction: "none" }, check: checkTalk(talk.id) };
  },
});

/** An entry of the menu that the three dots above a conversation open. */
const menu = (path: string, entry: string, summary: string, off: string, now?: (talk: Talk) => boolean, below?: { flag: FlagSpec; entry: (parsed: Parsed) => string }): Command =>
  defineHandOver({
    spec: { path, summary: `${summary}: prints the steps for a browser`, positionals: [CONVERSATION], ...(below ? { flags: [below.flag] } : {}), examples: [`${BIN} ${path} @importai`] },
    plan: async (parsed) => {
      const talk = await load(parsed.positionals[0]);
      if (now?.(talk)) return { already: "it is so already", target: talk.name };
      const page = pageOf(talk.id);
      const entries = [entry, ...(below ? [below.entry(parsed)] : [])];
      return { because: `not done: ${BY_PAGE}`, target: talk.name, page, steps: [AT(talk.id), `Press the three dots above the conversation, then ${entries.map((one) => `'${one}'`).join(" and in the menu beside it ")}`], recipe: fromMenu(page, summary, ...entries), readBack: `${BIN} messages`, help: [`Undo: \`${BIN} ${off} dm-${talk.id}\``] };
    },
  });
const pinned = (talk: Talk): boolean => Boolean(talk.thread.is_pinned);
const pin = menu("messages pin", "Pin", "Keep a conversation on top", "messages unpin", pinned);
const mute = menu("messages mute", "Mute", "No notifications of a conversation", "messages unmute", undefined, { flag: forFlag, entry: muteEntry });
const unseen = menu("messages unseen", "Mark as unread", "Mark a conversation as unread", "messages seen");
const seen = defineHandOver({
  spec: { path: "messages seen", summary: "Mark a conversation as read: opening it in a browser does it", positionals: [CONVERSATION], examples: [`${BIN} messages seen @importai`] },
  plan: async (parsed) => {
    const talk = await load(parsed.positionals[0]);
    return { because: `not marked: ${BY_PAGE}`, target: talk.name, page: pageOf(talk.id), steps: [`${AT(talk.id)}: that marks it as read`], recipe: [{ open: pageOf(talk.id) }, { there: BOX }], readBack: `${BIN} messages`, help: [`Undo: \`${BIN} messages unseen dm-${talk.id}\``] };
  },
});
const offSubject = (now: (talk: Talk) => boolean | undefined) => async (given: string): Promise<Subject> => {
  const talk = await load(given);
  const state = now(talk);
  return { target: talk.name, now: state, ref: `dm-${talk.id}`, check: `${BIN} messages`, input: { path: { id: talk.id } }, ...(state === undefined ? {} : { again: async () => Boolean(now(await load(talk.id))) }) };
};
const [, unpin] = defineSwitch(api, { on: "messages pin", off: "messages unpin", state: "pinned", summaries: ["", "Take a conversation from the top"], positional: CONVERSATION, example: "@importai", operations: ["messages-unpin", "messages-unpin"], read: offSubject(pinned) });
const [, unmute] = defineSwitch(api, { on: "messages mute", off: "messages unmute", state: "muted", summaries: ["", "Notifications of a conversation again"], positional: CONVERSATION, example: "@importai", operations: ["messages-unmute", "messages-unmute"], noDiff: `run \`${BIN} messages list\` before and after instead: its column \`state\` says what is muted`, read: offSubject(() => undefined) });
const leave = defineChange(api, {
  noDiff: `a conversation that was left has no state: \`${BIN} messages list\` no longer shows it`,
  spec: { path: "messages leave", summary: "Leave a conversation: it goes from your list", positionals: [CONVERSATION], notes: ["The other side keeps what was written: delete your own messages first when they should go too"], examples: [`${BIN} messages leave @importai`] },
  plan: async (parsed) => {
    const talk = await load(parsed.positionals[0]);
    return { target: talk.name, effect: "leave it", operation: "messages-leave", input: { path: { id: talk.id } }, done: "left the conversation", sets: { left: "yes" }, check: `${BIN} messages` };
  },
});

/** A request of somebody the account does not know: the two buttons in the place of the text box. */
const answerRequest = (path: string, summary: string, button: string, confirm: string, says: string): Command =>
  defineHandOver({
    spec: { path, summary: `${summary}: prints the steps for a browser`, positionals: [CONVERSATION], examples: [`${BIN} ${path} dm-c099d1f3-a3e3-4607-8230-b81aac8ca36d`] },
    plan: async (parsed) => {
      const talk = await load(parsed.positionals[0]);
      const page = pageOf(talk.id);
      return { because: `not answered: ${BY_PAGE}`, target: talk.name, page, steps: [AT(talk.id), `Press '${button}' below the messages. The window '${says}' opens`, `Press '${confirm}'`], recipe: [{ open: page }, { press: button, why: `Opens the window '${says}'` }, { press: confirm, within: WINDOW, has: says, why: summary }, { gone: WINDOW }], readBack: `${BIN} messages requests` };
    },
  });
const accept = answerRequest("messages accept", "Accept the request of somebody you do not know", "Accept", "Accept", "Accept request?");
const refuse = answerRequest("messages refuse", "Refuse the request of somebody you do not know", "Delete", "Delete", "Delete request?");

const messages: Group = { name: "messages", summary: "Direct messages: read, send, react, delete, pin, mute, leave, requests", subcommands: { list, view: read, send, delete: remove, edit, react, unreact, requests, accept, refuse, seen, unseen, pin, unpin, mute, unmute, leave }, fallback: "list" };
export default messages;
