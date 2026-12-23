import { dict, dicts, fail, flagInt, flagString, guessing, head, isDict, moves, num, place, str, usage, view, type Action, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { defineChange, defineSwitch } from "../../change.ts";
import { BIN, handleOf, HOME, short, when, who, type Row } from "../../format.ts";
import { defineList, tabRow, repeat } from "../../listing.ts";
import { bodyText } from "../../rich.ts";
import { myId, site } from "../../site.ts";
import { needText, textFlags } from "../../text.ts";
import { api as shared } from "../../api.ts";
import { ofPub, signOf } from "../../refs.ts";
import { api } from "./api.ts";

/** The chat of a publication (`/chat/<channel>`): threads, each with replies. */
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const uuid = (given: string | undefined, what: string): string => UUID.exec(given ?? "")?.[0]?.toLowerCase() ?? usage(`'${given ?? ""}' names no ${what}`, [`Run \`${BIN} messages\` for the channels (ch-...), \`${BIN} chat list <channel>\` for the threads (cp-...)`]);
const CHANNEL = { name: "channel", desc: "A channel: `ch-<id>` as `messages` prints it, or the publication whose chat it is (`sebastianraschka`)", required: true };
const THREAD = { name: "thread", desc: "A thread: `cp-<id>` as `chat list` prints it", required: true };
const example = "cp-11111111-2222-4333-8444-555555555555";
const channelExample = "ch-66666666-7777-4888-8999-aaaaaaaaaaaa";
const pageOf = (thread: Dict): string => `${HOME}/chat/${str(thread.publication_id)}/post/${str(thread.id)}`;
const AUDIENCE: Record<string, string> = { all_subscribers: "all subscribers", only_paid: "paid subscribers", only_paid_replies: "everybody reads, paid subscribers answer", only_founding: "founding members" };

/** Who may write in a channel. */
const MAY: Record<string, string> = { paid: "paid subscribers", free: "all subscribers", everyone: "everyone", only_owner: "the publication", contributors: "the publication", founding: "founding members" };
const files = (thing: Dict): string[] => dicts(thing.mediaAttachments ?? thing.media_assets).map((asset) => str(asset.url)).filter(Boolean);
const hearts = (thing: Dict): string => (isDict(thing.reactions) ? Object.entries(thing.reactions).filter(([, n]) => num(n) > 0).map(([name, n]) => `${name} ${num(n)}`).join(", ") : "") || (typeof thing.reaction_count === "number" ? String(thing.reaction_count) : "-");
const mine = (thing: Dict): string => {
  const own = thing.reactions_mine ?? thing.my_reactions ?? thing.reaction;
  return Array.isArray(own) ? own.join(", ") || "-" : typeof own === "string" && own ? own : "-";
};
const text = (thing: Dict): string => (thing.status === "deleted" || thing.is_deleted ? "(deleted)" : [bodyText(thing), str(thing.link_url), ...files(thing)].filter(Boolean).join(" ") || "-");
const threadRow = (item: Dict, full: boolean): Row => {
  const thread = dict(item.communityPost ?? item);
  return { id: `cp-${str(thread.id)}`, by: who(dict(item.user ?? thread.user)), at: when(thread.created_at), text: short(text(thread), full), replies: num(thread.comment_count), last_reply: when(thread.most_recent_comment_created_at ?? thread.max_comment_created_at), reactions: hearts(thread), for: AUDIENCE[str(thread.audience)] ?? str(thread.audience, "-"), you: mine(thread) };
};
/** The channel of a publication's chat: the page `/chat/<number of the publication>` leads to it. */
const channelOf = async (pub: string): Promise<string> => UUID.exec(/\/chat\/group\/[0-9a-f-]{36}/i.exec(String(await api.call("chat-page", { path: { id: pub } })))?.[0] ?? "")?.[0] ?? fail("NOT_FOUND", "this publication has no chat that this account can open");
const loadChannel = async (given = ""): Promise<Dict> => {
  const read = (id: string): Promise<unknown> => api.call("chat-channel", { path: { id } });
  const id = UUID.exec(given)?.[0]?.toLowerCase();
  const answer = id ? await read(id) : (await guessing(site, `chat of ${given.toLowerCase()}`, async () => (await ofPub(given, channelOf)).answer, read)).answer;
  return dict(dict(answer).channel);
};
const loadThread = async (given: string | undefined): Promise<{ id: string; answer: Dict; thread: Dict; name: string }> => {
  const id = uuid(given, "thread");
  const answer = dict(await api.call("chat-thread", { path: { id } }));
  const thread = dict(answer.communityPost);
  return { id, answer, thread, name: `the thread cp-${id} "${short(bodyText(thread), false, 80)}" in the chat of ${str(dict(answer.publication).name) || str(thread.publication_id)}` };
};

const list = defineList(
  { path: "chat list", summary: "The threads of a publication's chat", name: "threads", noun: "thread", per: "about 25 threads", columns: ["by", "at", "text", "replies", "last_reply", "reactions", "for"], positionals: [CHANNEL], notes: [`The chats you are in: \`${BIN} messages\``, "Reading marks nothing as read"], examples: [`${BIN} chat list ${channelExample}`] },
  async (parsed, full) => {
    const channel = await loadChannel(parsed.positionals[0]);
    const id = str(channel.id);
    return {
      list: `chat ${id}`,
      view: view(`the chat "${str(channel.name)}"`, "newest first"),
      ask: (cursor) => api.call("chat-threads", { path: { id }, ...(cursor ? { query: { before: cursor } } : {}) }),
      rows: (page) => dicts(page.threads).map((item) => threadRow(item, full)),
      next: (page) => (page.moreBefore || page.more ? str(dict(dicts(page.threads).at(-1)?.communityPost).created_at) : undefined),
      page: `${HOME}/chat/${str(channel.publication_id)}`,
      tabs: tabRow("Threads", [["Threads", `chat list ch-${id}`], ["Search", `chat search ch-${id} "<words>"`]]),
      open: `${BIN} chat view <id>`,
      command: `${BIN} chat list ch-${id}`,
      extra: () => ({
        channel: { id: `ch-${id}`, members: str(channel.member_count_string, "-"), who_writes_threads: MAY[str(channel.post_permission)] ?? str(channel.post_permission, "-"), who_answers: MAY[str(channel.reply_permission)] ?? str(channel.reply_permission, "-"), you: channel.is_member ? "a member" : "not a member" },
        ...place(site, `ch-${id}`),
        ...moves([{ action: "keep it on top of your messages", command: `${BIN} chat pin ch-${id}` }, { action: "no notifications", command: `${BIN} chat mute ch-${id}` }]),
      }),
    };
  },
);

const replyRow = (item: Dict, full = false): Row => {
  const reply = dict(item.comment ?? item);
  return { id: `cr-${str(reply.id)}`, by: who(dict(item.user ?? reply.user)), at: when(reply.created_at), text: short(text(reply), full, 400), answers: str(reply.quote_id) ? `cr-${str(reply.quote_id)}` : "-", reactions: hearts(reply) };
};
const read: Command = {
  spec: { path: "chat view", screen: "item", summary: "Read a thread of a chat with its replies", positionals: [THREAD], flags: [{ name: "replies", type: "int", value: "<n>", desc: "How many replies to print (default 30, 0 for none)" }], examples: [`${BIN} chat ${example}`] },
  run: async (parsed) => {
    const wanted = flagInt(parsed, "replies") ?? 30;
    if (wanted < 0) usage("--replies is 0 or more");
    const { id, answer, thread, name } = await loadThread(parsed.positionals[0]);
    let closed = "";
    const replies: Dict = num(thread.comment_count) && wanted ? await api.call("chat-replies", { path: { id } }).then(dict, (error: unknown) => ((closed = (error as Error).message), {})) : {};
    const rows = dicts(replies.replies).map((item) => replyRow(item, true));
    const row = threadRow({ ...answer, communityPost: thread }, true);
    const total = num(thread.comment_count);
    const actions: Action[] = [
      ...(closed ? [] : [{ action: "answer", command: `${BIN} chat reply cp-${id} --text "<text>"` }]),
      { action: "react", command: `${BIN} chat react cp-${id}` },
      { action: "see who reacted", command: `${BIN} chat reactors cp-${id}` },
      ...(str(thread.channel_id) ? [{ action: "go back to the chat", command: `${BIN} chat list ch-${str(thread.channel_id)}` }] : []),
      { action: "see the writer", command: `${BIN} people view ${handleOf(dict(answer.user ?? thread.user)) || "<handle>"}` },
    ];
    return {
      ...head(view(name), { page: pageOf(thread) }),
      thread: { ...row, text: text(thread) },
      replies: closed ? `not shown (${total}): ${closed}` : !wanted && total ? `${total}, not printed: --replies 0` : rows.length ? rows.slice(-wanted) : "0 replies",
      ...(!closed && rows.length && total > Math.min(rows.length, wanted) ? { replies_shown: `the last ${Math.min(rows.length, wanted)} of ${total}` } : {}),
      ...place(site, `cp-${id}`),
      ...moves(actions, closed ? [`answer: ${closed}`] : []),
    } as Output;
  },
};

const reactors = defineList(
  { path: "chat reactors", summary: "Who reacted to a thread, and how", name: "reactions", noun: "reaction", per: "all of them", columns: ["name", "reaction", "at"], positionals: [THREAD], examples: [`${BIN} chat reactors ${example}`] },
  async (parsed) => {
    const { id, thread, name } = await loadThread(parsed.positionals[0]);
    return { list: `chat reactors ${id}`, view: view(`reactions to ${name}`, "as Substack orders them"), ask: () => api.call("chat-reactions", { path: { id } }), total: () => Object.values(dict(thread.reactions)).reduce<number>((sum, n) => sum + num(n), 0), rows: (page) => dicts(page.reactions).map((one) => ({ id: handleOf(dict(one.user)) || str(dict(one.user).id), name: str(dict(one.user).name), reaction: str(one.reaction), at: when(one.created_at) })), page: pageOf(thread), open: `${BIN} people view <id>`, command: `${BIN} chat reactors cp-${id}` };
  },
);

const NAMES = 40;
const names = defineList(
  { path: "chat reactions", summary: "The names of the reactions, for `--with`", name: "reactions", noun: "reaction", per: `the ${NAMES} the page offers first`, columns: ["sign"], flags: [{ name: "search", type: "string", value: "<word>", desc: "Only names with this word: heart" }], examples: [`${BIN} chat reactions`, `${BIN} chat reactions --search heart`] },
  async (parsed) => {
    const word = flagString(parsed, "search")?.toLowerCase().replaceAll(" ", "_");
    // Substack gives all of them at once, about 1900: a cursor is the number of rows already shown.
    const rowsFrom = (page: Dict): Array<{ id: string; sign: string }> => {
      const all = dict(page.reactionTypes);
      const first = Array.isArray(page.suggestedReactionTypes) ? page.suggestedReactionTypes.map(String) : [];
      return [...first, ...Object.keys(all).filter((name) => !first.includes(name))].filter((name) => !word || name.includes(word)).map((name) => ({ id: name, sign: str(all[name], "-") }));
    };
    const loaded = dict(await shared.call("reaction-names"));
    const rows = rowsFrom(loaded);
    return {
      list: `reaction names ${word ?? ""}`,
      view: view(`reactions Substack knows${word ? ` with "${word}" in their name` : ""}`, "the ones the page offers first come first"),
      ask: async (cursor) => ({ from: Number(cursor ?? 0) }),
      rows: (page) => rows.slice(num(page.from), num(page.from) + NAMES),
      next: (page) => (num(page.from) + NAMES < rows.length ? String(num(page.from) + NAMES) : undefined),
      total: () => rows.length,
      page: `${HOME}/chat`,
      open: `${BIN} chat react <thread> --with <id>`,
      command: `${BIN} chat reactions${repeat(parsed, ["search"])}`,
      ...(word ? { emptyScope: `with "${word}" in their name` } : {}),
    };
  },
);

const search = defineList(
  { path: "chat search", summary: "Search in the chat of a publication", name: "hits", noun: "hit", per: "all Substack finds", columns: ["kind", "by", "at", "text", "thread"], positionals: [CHANNEL, { name: "words", desc: "What to look for", required: true, variadic: true }], examples: [`${BIN} chat search ${channelExample} "book"`] },
  async (parsed, full) => {
    const words = parsed.positionals.slice(1).join(" ").trim();
    const channel = await loadChannel(parsed.positionals[0]);
    const id = str(channel.id);
    return { list: `chat search ${id} ${words}`, view: view(`"${words}" in the chat "${str(channel.name)}"`, "as Substack ranks them"), ask: () => api.call("chat-search", { query: { publication_id: str(channel.publication_id), channel_id: id, query: words } }), rows: (page) => dicts(page.results).map((hit) => ({ id: `${hit.type === "community_comment" ? "cr" : "cp"}-${str(hit.id)}`, kind: hit.type === "community_comment" ? "reply" : "thread", by: str(hit.user_name, "-"), at: when(hit.created_at), text: short(hit.body_text, full), thread: `cp-${str(hit.post_id) || str(hit.id)}` })), page: `${HOME}/chat/${str(channel.publication_id)}`, open: `${BIN} chat view <thread>`, command: `${BIN} chat search ch-${id} ${JSON.stringify(words)}`, emptyScope: `for "${words}"` };
  },
);

const reply = defineChange(api, {
  noDiff: `a new reply has no state before it: \`${BIN} chat view <thread>\` shows it at the end`,
  spec: { path: "chat reply", summary: "Answer a thread of a chat", positionals: [THREAD], flags: [...textFlags("The answer").map((flag) => ({ ...flag, desc: flag.desc.replace(/\. An empty line.*$/, ", as plain text") })), { name: "to", type: "string", value: "<reply>", desc: "Quote this reply (`cr-<id>`)" }], needs: ["text"], notes: ["Every member of the chat sees it"], examples: [`${BIN} chat reply ${example} --text "Thank you"`] },
  plan: async (parsed) => {
    const words = needText(parsed);
    const to = flagString(parsed, "to");
    const { id, name } = await loadThread(parsed.positionals[0]);
    return {
      target: name,
      effect: `answer: ${words}`,
      operation: "chat-reply",
      input: { path: { id }, body: { id: process.getBuiltinModule("node:crypto").randomUUID(), body: words, ...(to ? { quote_id: uuid(to, "reply") } : {}) } },
      done: "answered the thread",
      whole: true,
      after: (answer) => ({ reply: `cr-${str(dict(dict(answer).comment ?? answer).id)}`, text: str(dict(dict(answer).comment ?? answer).body, words) }),
      check: `${BIN} chat view cp-${id}`,
      help: [`Delete it: \`${BIN} chat delete cp-${id} <the reply's id>\``],
    };
  },
});
const remove = defineChange(api, {
  noDiff: `what is deleted has no state after it: \`${BIN} chat view <thread>\` no longer shows it`,
  spec: { path: "chat delete", summary: "Delete your own reply in a chat", positionals: [THREAD, { name: "reply", desc: "The reply: `cr-<id>` as `chat view` prints it", required: true }], notes: ["It cannot be brought back"], examples: [`${BIN} chat delete ${example} cr-888c3f17-1da8-4197-855b-dd82e8283a11`] },
  plan: async (parsed) => {
    const { id, name } = await loadThread(parsed.positionals[0]);
    const wanted = uuid(parsed.positionals[1], "reply");
    const found = dicts(dict(await api.call("chat-replies", { path: { id } })).replies).map((item) => dict(item.comment ?? item)).find((one) => str(one.id) === wanted) ?? fail("NOT_FOUND", `${name} has no reply cr-${wanted}`);
    if (str(found.user_id) !== (await myId(api.client()))) fail("FORBIDDEN", "that reply is not yours");
    return { target: `the reply "${short(bodyText(found), false, 100)}" in ${name}`, effect: "delete it for good", operation: "chat-delete", input: { path: { id: wanted } }, done: "deleted the reply", sets: { deleted: "yes" }, check: `${BIN} chat view cp-${id}` };
  },
});

const reactedNow = async (id: string, reaction: string): Promise<boolean> => {
  const me = await myId(api.client());
  return dicts(dict(await api.call("chat-reactions", { path: { id } })).reactions).some((one) => str(dict(one.user).id) === me && one.reaction === reaction);
};
const WITH = [{ name: "with", type: "string" as const, value: "<name>", desc: "thumbs_up (default) or another name of `chat reactions`" }];
const [react, unreact] = defineSwitch(api, {
  on: "chat react",
  off: "chat unreact",
  state: "reacted",
  summaries: ["React to a thread", "Take a reaction back"],
  positional: THREAD,
  example,
  flags: WITH,
  operations: ["chat-react", "chat-unreact"],
  read: async (given, on, parsed) => {
    const reaction = flagString(parsed, "with") ?? "thumbs_up";
    const [{ id, name }] = await Promise.all([loadThread(given), signOf(reaction)]);
    return { target: `${name}, reaction ${reaction}`, now: await reactedNow(id, reaction), ref: `cp-${id} --with ${reaction}`, check: `${BIN} chat reactors cp-${id}`, input: { path: { id }, ...(on ? { body: { reaction } } : { query: { reaction } }) }, again: () => reactedNow(id, reaction) };
  },
});
const channelSubject = (body: (on: boolean) => Dict | undefined) => async (given: string, on: boolean) => {
  const channel = await loadChannel(given);
  const sent = body(on);
  return { target: `the chat "${str(channel.name)}"`, now: undefined, ref: `ch-${str(channel.id)}`, check: `${BIN} messages`, input: { path: { id: str(channel.id) }, ...(sent ? { body: sent } : {}) } };
};
/** The list of the messages says of a chat whether it is pinned or muted; the chat itself does not. */
const MUTED = `run \`${BIN} messages list\` before and after instead: its column \`state\` says what is pinned and muted`;
const [mute, unmute] = defineSwitch(api, { on: "chat mute", off: "chat unmute", state: "muted", summaries: ["No notifications of a chat", "Notifications of a chat again"], positional: CHANNEL, example: channelExample, operations: ["chat-mute", "chat-mute"], noDiff: MUTED, read: channelSubject((on) => ({ is_muted: on, type: "mute" })) });
const [pin, unpin] = defineSwitch(api, { on: "chat pin", off: "chat unpin", state: "pinned", summaries: ["Keep a chat on top of your messages", "Take a chat from the top"], positional: CHANNEL, example: channelExample, operations: ["chat-pin", "chat-unpin"], noDiff: MUTED, read: channelSubject((on) => (on ? {} : undefined)) });

const chat: Group = { name: "chat", summary: "The chats of publications: threads, replies, reactions, search", subcommands: { view: read, list, reactors, search, reactions: names, reply, delete: remove, react, unreact, mute, unmute, pin, unpin }, fallback: "view" };
export default chat;
