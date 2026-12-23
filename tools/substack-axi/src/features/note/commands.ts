import { defineHandOver, dict, dicts, fail, flagBool, flagInt, flagList, flagString, head, isAxiError, moves, num, place, str, usage, view, type Action, type Command, type Dict, type Group, type KitError, type Output, type Parsed } from "axi-site-kit";
import { BY_PAGE, forFlag, muteEnd, publishing, WINDOW } from "../../by-page.ts";
import { defineChange, defineSwitch, type Subject } from "../../change.ts";
import { attachFlags, draftSteps, pictureFile, roleOf, whoCan, whoFlag } from "../../compose.ts";
import { attachment, BIN, handleOf, authorOf, HOME, languageOf, mine, noteRow, when, who, type Row } from "../../format.ts";
import { defineList, tabRow } from "../../listing.ts";
import { answerCommand, loadNote, NOTE, noteName, notePage } from "../../refs.ts";
import { reactorRow, restackerRow } from "../../reactors.ts";
import { bodyText, treeOf } from "../../rich.ts";
import { myId, site } from "../../site.ts";
import { needText, textFlags, textOf } from "../../text.ts";
import { api } from "./api.ts";

/** Notes, and the comments under posts: read them with what is above and below, write, change and delete own ones. */
const around = (id: string, current: string): string => tabRow(current, [["Note", `note view c-${id}`], ["Replies", `note replies c-${id}`], ["Likes", `note likers c-${id}`], ["Restacks", `note restacks c-${id}`]]);
const own = async (comment: Dict): Promise<boolean> => str(comment.user_id) === (await myId(api.client()));
const replyRow = (comment: Dict, root: string, full: boolean): Row => {
  const { id, ...rest } = noteRow(comment, full);
  // `ancestor_path` names everything above it, the note first.
  const above = str(comment.ancestor_path).split(".").filter(Boolean);
  const from = above.indexOf(root);
  return { id, level: from < 0 ? 1 : above.length - from, answers: !above.length || above.at(-1) === root ? "it" : `c-${above.at(-1)}`, ...rest };
};
/** A page of replies: each with the replies Substack shows below it. */
const replyRows = (answer: Dict, root: string, full: boolean): Row[] => dicts(answer.commentBranches).flatMap((branch) => [dict(branch.comment), ...dicts(branch.descendantComments).map((below) => dict(below.comment))]).map((comment) => replyRow(comment, root, full));
const askReplies = (id: string, cursor?: string | null): Promise<unknown> => api.call("note-replies", { path: { id }, query: { comment_id: id, ...(cursor ? { cursor } : {}) } });

/** The text in the reader's language; undefined: Substack answers 422, as for a text that is in it already. */
const translationOf = async (id: string): Promise<[language: string, text: unknown] | undefined> => {
  try {
    return Object.entries(dict(dict(dict(dict(await api.call("note-translation", { path: { id } })).item).comment).translation))[0];
  } catch (error) {
    if (isAxiError(error) && (error as KitError).meta?.status === 422) return undefined;
    throw error;
  }
};

const read: Command = {
  spec: {
    path: "note view",
    screen: "item",
    summary: "Read a note or a comment: all of it, what it answers, its numbers and the first replies",
    positionals: [NOTE],
    flags: [{ name: "replies", type: "int", value: "<n>", desc: "How many replies to print (default 10, 0 for none)" }, { name: "translate", type: "boolean", desc: "Its text in your language, as the button Translate gives it" }],
    notes: ["A comment under a post is read the same way", "Reading marks nothing as seen"],
    examples: [`${BIN} note c-419520417`, `${BIN} note view https://substack.com/@hnasr/note/c-419520417 --replies 30`],
  },
  run: async (parsed) => {
    const wanted = flagInt(parsed, "replies") ?? 10;
    if (wanted < 0) usage("--replies is 0 or more");
    const { id, item, comment } = await loadNote(parsed.positionals[0]);
    const asked = flagBool(parsed, "translate");
    const [replies, translated] = await Promise.all([
      num(comment.children_count) && wanted ? askReplies(id).then(dict) : {},
      asked ? translationOf(id) : undefined,
    ]);
    const rows = replyRows(replies, id, false).slice(0, wanted);
    const post = dict(item.post);
    const own_ = await own(comment);
    const row = noteRow(comment, true);
    const polls = dicts(comment.attachments).filter((a) => a.type === "poll");
    const actions: Action[] = [
      ...(item.canReply === false ? [] : [{ action: "answer it", command: answerCommand(comment) }]),
      comment.reaction ? { action: "take your like back", command: `${BIN} note unlike c-${id}` } : { action: "like it", command: `${BIN} note like c-${id}` },
      comment.restacked ? { action: "undo your restack", command: `${BIN} note unrestack c-${id}` } : { action: "restack it", command: `${BIN} note restack c-${id}` },
      { action: "restack it with words of your own", command: `${BIN} note post --text "<text>" --link ${notePage(comment)}` },
      { action: "save it", command: `${BIN} note save c-${id}` },
      ...polls.map((poll) => ({ action: "vote in its poll", command: `${BIN} note vote c-${id} "<${dicts(poll.options).map((option) => str(option.label)).join("|")}>"` })),
      ...(own_ ? [{ action: "change it", command: `${BIN} note edit c-${id} --text "<text>"` }, { action: "delete it", command: `${BIN} note delete c-${id}` }] : []),
      ...(post.id || comment.post_id ? [{ action: "open the post it stands under", command: `${BIN} post view p-${str(post.id ?? comment.post_id)}` }] : []),
      { action: "see the writer", command: `${BIN} people view ${handleOf(authorOf(comment)) || "<handle>"}` },
    ];
    const above = dicts(item.parentComments);
    return {
      ...head(view(`${comment.post_id ? "comment" : "note"} c-${id}`), { page: notePage(comment), tabs: around(id, "Note") }),
      ...(above.length ? { above: above.map((parent) => ({ id: `c-${str(parent.id)}`, by: who(authorOf(parent)), text: bodyText(parent) })) } : {}),
      [comment.post_id ? "comment" : "note"]: {
        id: row.id,
        by: row.by,
        at: row.at,
        ...(comment.edited_at ? { edited: true } : {}),
        ...(comment.post_id ? { under: `post p-${str(comment.post_id)}${str(post.title) ? ` "${str(post.title)}"` : ""}` } : {}),
        ...languageOf(comment, asked, translated?.[0]),
        text: comment.deleted ? "(deleted)" : bodyText(translated ? dict(translated[1]) : comment) || "-",
        ...(dicts(comment.attachments).length ? { has: dicts(comment.attachments).map(attachment) } : {}),
        likes: row.likes,
        replies: row.replies,
        restacks: row.restacks,
        you: mine(comment),
        ...(str(comment.reply_minimum_role) && comment.reply_minimum_role !== "everyone" ? { who_can_reply: whoCan(str(comment.reply_minimum_role)) } : {}),
        ...(comment.is_ai_generated_text ? { label: "Substack takes the text for machine-written" } : {}),
      },
      replies: rows.length ? rows : num(comment.children_count) ? `not printed: ${num(comment.children_count)}` : "0 replies",
      ...(rows.length < num(comment.descendants_count ?? comment.children_count) && rows.length ? { replies_shown: `${rows.length} of ${num(comment.descendants_count ?? comment.children_count)}: \`${BIN} note replies c-${id} --all\`` } : {}),
      ...place(site, `c-${id}`),
      ...moves(actions, item.canReply === false ? ["reply: the writer lets only some people answer"] : []),
    } as Output;
  },
};

const replies = defineList(
  {
    path: "note replies",
    summary: "The replies below a note or comment, each with those below it",
    name: "replies",
    noun: "reply",
    nouns: "replies",
    per: "8 replies with what is below them",
    columns: ["level", "answers", "by", "at", "text", "has", "likes", "replies", "you"],
    positionals: [NOTE],
    notes: ["`level` 1 answers the note, 2 answers a reply; `answers` names it"],
    examples: [`${BIN} note replies c-408513037`, `${BIN} note replies c-408513037 --all --full`],
  },
  async (parsed, full) => {
    const { id, comment } = await loadNote(parsed.positionals[0]);
    return {
      list: `replies c-${id}`,
      view: view(`replies to ${noteName(comment)}`, "as the page orders them"),
      ask: (cursor) => askReplies(id, cursor),
      rows: (answer) => replyRows(answer, id, full),
      next: (answer) => str(answer.nextCursor),
      page: notePage(comment),
      tabs: around(id, "Replies"),
      open: `${BIN} note view <id>`,
      command: `${BIN} note replies c-${id}`,
      extra: (answer) => ({ substack_counts: num(comment.descendants_count ?? comment.children_count), ...(dicts(answer.automodHiddenBranches).length ? { hidden_by_the_moderation: dicts(answer.automodHiddenBranches).length } : {}) }),
      help: [`Run \`${answerCommand(comment, "<id>")}\` to answer one`],
    };
  },
);

const likers = defineList(
  { path: "note likers", summary: "Who liked a note or comment", name: "people", noun: "person", nouns: "people", per: "everybody Substack names", columns: ["name", "writes", "you"], positionals: [NOTE], examples: [`${BIN} note likers c-419520417`] },
  async (parsed) => {
    const { id, comment } = await loadNote(parsed.positionals[0]);
    return { list: `likers c-${id}`, view: view(`people who liked ${noteName(comment)}`, "as Substack orders them"), ask: async () => ({ people: await api.call("note-likers", { path: { id } }) }), rows: (answer) => dicts(answer.people).map(reactorRow), total: () => num(noteRow(comment).likes), page: notePage(comment), tabs: around(id, "Likes"), open: `${BIN} people view <id>`, command: `${BIN} note likers c-${id}` };
  },
);

const restacks = defineList(
  { path: "note restacks", summary: "Who restacked a note, and the words they put to it", name: "restacks", noun: "restack", per: "about 10 restacks with words; the last part also has everybody who restacked without", columns: ["by", "at", "text", "likes", "replies"], positionals: [NOTE], examples: [`${BIN} note restacks c-419520417`] },
  async (parsed, full) => {
    const { id, comment } = await loadNote(parsed.positionals[0]);
    const withWords = async (cursor?: string | null): Promise<Dict> => dict(await api.call("note-restacks", { path: { id }, ...(cursor ? { query: { cursor } } : {}) }));
    // As the page does it: one request for the notes with words, one for everybody who restacked, those with words among them.
    const everybody = api.call("note-restackers", { path: { id } });
    everybody.catch(() => undefined);
    const writers = new Set<string>();
    const keep = (answer: Dict): Dict => {
      for (const item of dicts(answer.items)) writers.add(str(dict(item.comment).user_id));
      return answer;
    };
    return {
      list: `restacks c-${id}`,
      view: view(`restacks of ${noteName(comment)}`, "those with words first, the newest on top; then the people who restacked without words, as Substack orders them"),
      ask: async (cursor) => {
        const answer = keep(await withWords(cursor));
        if (str(answer.nextCursor)) return answer;
        // A run that began further down (`--after`) has not seen who wrote the words above.
        if (parsed.flags.after) for (let at: string | null = null; at !== cursor; ) at = str(keep(await withWords(at)).nextCursor) || cursor;
        return { ...answer, silent: dicts(await everybody).filter((person) => !writers.has(str(person.id))) };
      },
      rows: (answer) => [...dicts(answer.items).map((item) => noteRow(dict(item.comment), full)), ...dicts(answer.silent).map(restackerRow)],
      next: (answer) => str(answer.nextCursor),
      page: `${HOME}/note/c-${id}/restacks`,
      tabs: around(id, "Restacks"),
      open: `\`${BIN} note view <id>\` for c-..., \`${BIN} people view <id>\` for a person`,
      command: `${BIN} note restacks c-${id}`,
      extra: () => ({ substack_counts: num(comment.restacks) }),
    };
  },
);

const post = defineHandOver({
  spec: {
    path: "note post",
    summary: "Publish a note: text, pictures, a link, a poll. Keeps it as a draft and prints the one step for a browser, because Substack takes a note from its own page only",
    flags: [...textFlags("The note"), ...attachFlags, whoFlag],
    needs: ["text"],
    notes: ["`--link` with the address of a post or a note is the page's 'Restack with a note'", `At a time, without a browser: \`${BIN} drafts save\`, then \`${BIN} drafts schedule\``],
    examples: [`${BIN} note post --text "Hello"`, `${BIN} note post --text "Look at this" --image photo.png`, `${BIN} note post --text "Which one?" --poll "Tea" --poll "Coffee" --poll-hours 72`],
  },
  prepares: {
    says: "keeps the note as a draft",
    api,
    plan: async (parsed) => {
      const { steps, text, says } = draftSteps(parsed);
      return { target: `a draft of a note: ${[text, ...says].filter(Boolean).join("; with ")}`, steps };
    },
  },
  plan: async (parsed, prepared) => {
    const draft = dict(prepared.at(-1));
    return publishing(str(draft.id), { ...draft, body_json: draft.body_json ?? treeOf(textOf(parsed) ?? "") }, api.client().user?.name ?? "this account");
  },
});

const REPLY = "Leave a reply...";
/** The bar below a note has the same name as the page's button for a new note: only the words in it tell them apart. */
const BAR = "div:has(>button[aria-label='New post'])";
const reply = defineHandOver({
  spec: {
    path: "note reply",
    summary: "Answer a note: checks it and prints the steps for a browser, because Substack takes an answer to a note from its own page only",
    positionals: [NOTE],
    flags: [...textFlags("The answer").map((flag) => ({ ...flag, desc: flag.desc.replace(/\. An empty line.*$/, ", as plain text") })), { name: "image", type: "repeat", value: "<path>", desc: "A picture (png, jpg, gif, webp); repeat the flag for more" }],
    needs: ["text"],
    notes: [`A comment under a post is answered over HTTP: \`${BIN} post comment <post> --to <comment>\``],
    examples: [`${BIN} note reply c-419520417 --text "I agree"`],
  },
  plan: async (parsed) => {
    const files = flagList(parsed, "image").map(pictureFile);
    const text = files.length ? (textOf(parsed) ?? "") : needText(parsed);
    const { id, item, comment } = await loadNote(parsed.positionals[0]);
    if (item.canReply === false) fail("FORBIDDEN", "the writer lets only some people answer this note");
    if (comment.post_id) usage(`c-${id} is a comment under a post`, [`Run \`${BIN} post comment p-${str(comment.post_id)} --to c-${id} --text "<text>"\``]);
    const page = notePage(comment);
    return {
      because: `not answered: ${BY_PAGE}`,
      target: noteName(comment),
      about: { ...(text ? { text } : {}), ...(files.length ? { files } : {}) },
      page,
      steps: [
        `Open ${page} in a browser that is signed in to Substack`,
        "Press 'Leave a reply...' below the note. A window opens",
        ...(text ? ["Put `text` above into it, unchanged"] : []),
        ...(files.length ? ["Attach `files` above with the picture button, and wait until they stand in the window"] : []),
        "Press 'Post' once. 'Reply sent' appears",
      ],
      recipe: [{ open: page }, { press: "New post", within: BAR, has: REPLY, why: "Opens the window for an answer" }, ...(text ? [{ fill: REPLY, text, within: WINDOW }] : [{ there: REPLY, within: WINDOW }]), ...(files.length ? [] : [{ press: "Post", within: WINDOW, why: "Publishes the answer" }, { shows: "Reply sent" }])],
      ...(files.length ? { recipeLeaves: "attach `files` with the picture button of the window, then press 'Post' once" } : {}),
      readBack: `${BIN} note replies c-${id}`,
      help: [`Not wanted after all: \`${BIN} note delete <the answer's id>\``],
    };
  },
});

const mineOnly = async (given: string, what: string): Promise<Awaited<ReturnType<typeof loadNote>>> => {
  const found = await loadNote(given);
  if (!(await own(found.comment))) fail("FORBIDDEN", `${noteName(found.comment)} is not yours, so you cannot ${what} it`);
  return found;
};

const edit = defineChange(api, {
  spec: {
    path: "note edit",
    summary: "Change the text of your own note or comment",
    positionals: [NOTE],
    flags: [...textFlags("The new text, whole"), whoFlag],
    needs: ["text"],
    notes: ["Pictures, links and polls of the note stay", "The page marks it as edited"],
    examples: [`${BIN} note edit c-419520417 --text "Corrected"`],
  },
  plan: async (parsed) => {
    const text = needText(parsed);
    const { id, comment } = await mineOnly(parsed.positionals[0] ?? "", "change");
    const role = flagString(parsed, "who") ? roleOf(parsed) : str(comment.reply_minimum_role, "everyone");
    const state = (one: Dict): Record<string, string> => ({ text: bodyText(one) });
    return {
      target: noteName(comment),
      effect: `change its text to: ${text}`,
      operation: comment.post_id ? "comment-edit" : "note-edit",
      input: { path: { id }, body: comment.post_id ? { bodyJson: treeOf(text), publication_id: num(comment.publication_id) } : { bodyJson: treeOf(text), attachmentIds: dicts(comment.attachments).map((a) => str(a.id)), tabId: "for-you", replyMinimumRole: role } },
      done: "changed the text",
      sets: state({ body_json: treeOf(text) }),
      first: state(comment),
      read: async () => state((await loadNote(id)).comment),
      settle: true,
      noop: (before) => (before.text === bodyText({ body_json: treeOf(text) }) && !flagString(parsed, "who") ? "the text is already so" : undefined),
      check: `${BIN} note view c-${id}`,
      help: ["Undo: change it back to the text under `before`"],
    };
  },
});

const remove = defineChange(api, {
  noDiff: `what is deleted has no state after it: the answer prints its text, and \`${BIN} note view <note>\` then finds nothing`,
  spec: { path: "note delete", summary: "Delete your own note or comment", positionals: [NOTE], notes: ["It cannot be brought back"], examples: [`${BIN} note delete c-419520417`] },
  plan: async (parsed) => {
    const { id, comment } = await mineOnly(parsed.positionals[0] ?? "", "delete");
    return { target: noteName(comment), effect: "delete it for good", operation: "note-delete", input: { path: { id } }, done: "deleted it", sets: { deleted: "yes" }, check: `${BIN} people notes me`, help: [`Its text was: ${bodyText(comment)}`] };
  },
});

const voteOf = (comment: Dict): Record<string, string> => {
  const poll = dicts(comment.attachments).find((a) => a.type === "poll") ?? {};
  return { your_vote: str(dicts(poll.options).find((option) => option.id === poll.myVoteOptionId)?.label, "none") };
};
const vote = defineChange(api, {
  spec: {
    path: "note vote",
    summary: "Vote in the poll of a note",
    positionals: [NOTE, { name: "answer", desc: "The answer, in its words or by its number (1 is the first)", required: true }],
    notes: ["A vote is final: Substack takes neither a change nor a second one"],
    examples: [`${BIN} note vote c-419520417 "Tea"`, `${BIN} note vote c-419520417 2`],
  },
  plan: async (parsed) => {
    const { id, comment } = await loadNote(parsed.positionals[0]);
    const poll = dicts(comment.attachments).find((a) => a.type === "poll") ?? fail("NOT_FOUND", `${noteName(comment)} has no poll`);
    const options = dicts(poll.options);
    const given = (parsed.positionals[1] ?? "").trim();
    const chosen = options.find((option) => str(option.label).toLowerCase() === given.toLowerCase()) ?? (/^\d+$/.test(given) ? options[Number(given) - 1] : undefined) ?? usage(`the poll has no answer '${given}'`, [`Answers: ${options.map((option, i) => `${i + 1} ${str(option.label)}`).join(", ")}`]);
    return {
      target: `the poll of ${noteName(comment)}`,
      effect: `vote for ${str(chosen.label)}`,
      operation: "note-vote",
      input: { path: { id: str(poll.id) }, body: { optionId: chosen.id } },
      done: `voted for ${str(chosen.label)}`,
      sets: { your_vote: str(chosen.label) },
      first: voteOf(comment),
      noop: (before) => (before.your_vote === str(chosen.label) ? `your vote is already ${str(chosen.label)}` : undefined),
      after: (answer) => {
        const voted = dicts(dict(answer).options).find((option) => option.id === dict(answer).myVoteOptionId);
        return voted ? { your_vote: str(voted.label), poll: attachment({ type: "poll", ...dict(answer) }) } : undefined;
      },
      read: async () => voteOf((await loadNote(id)).comment),
      check: `${BIN} note view c-${id}`,
    };
  },
});

const stats: Command = {
  spec: { path: "note stats", screen: "item", kind: "read", summary: "The numbers of your own note: who saw it, what came of it", positionals: [NOTE], notes: ["Substack gives them for own notes only", "A new note has none for a while"], examples: [`${BIN} note stats c-419520417`] },
  run: async (parsed) => {
    const { id, comment } = await mineOnly(parsed.positionals[0] ?? "", "read the numbers of");
    const answer = dict(await api.call("note-stats", { path: { id } }));
    // The first card is the note itself: `note view` prints it.
    const cards = dicts(answer.cards).filter((card) => card.type !== "note").map(({ cardId: _id, ...card }) => card);
    return { ...head(view(`numbers of ${noteName(comment)}`), { page: notePage(comment), tabs: around(id, "Stats") }), ...(answer.lastUpdatedAt ? { counted: when(answer.lastUpdatedAt) } : {}), stats: cards.length ? (cards as unknown as Output[]) : "none yet: Substack has not counted anything", ...moves([{ action: "read the note", command: `${BIN} note view c-${id}` }]) };
  },
};

const subject = (key: "reaction" | "restacked", input: (id: string, comment: Dict) => Dict, path = false) => async (given: string): Promise<Subject> => {
  const { id, comment } = await loadNote(given);
  return { target: noteName(comment), now: Boolean(comment[key]), ref: `c-${id}`, check: `${BIN} note view c-${id}`, input: { ...(path ? { path: { id } } : {}), body: input(id, comment) }, again: async () => Boolean((await loadNote(id)).comment[key]) };
};
const blind = (body?: Dict, check = "note view") => async (given: string, _on: boolean, _parsed: Parsed): Promise<Subject> => {
  const { id, comment } = await loadNote(given);
  return { target: noteName(comment), now: undefined, ref: `c-${id}`, check: check === "note view" ? `${BIN} note view c-${id}` : `${BIN} ${check}`, input: { path: { id }, ...(body ? { body } : {}) } };
};
const example = "c-419520417";
const [like, unlike] = defineSwitch(api, { on: "note like", off: "note unlike", state: "liked", summaries: ["Like a note or comment", "Take a like back"], positional: NOTE, example, notes: ["The writer is told of a like"], operations: ["note-like", "note-unlike"], read: subject("reaction", (_id, comment) => ({ publication_id: comment.publication_id ?? null, reaction: "❤", tabId: "for-you" }), true) });
const [restack, unrestack] = defineSwitch(api, { on: "note restack", off: "note unrestack", state: "restacked", summaries: ["Restack a note: show it to your followers", "Undo a restack"], positional: NOTE, example, operations: ["note-restack", "note-unrestack"], read: subject("restacked", (id) => ({ postId: null, commentId: Number(id), tabId: "for-you", surface: "feed" })) });
const [save, unsave] = defineSwitch(api, { on: "note save", off: "note unsave", state: "saved", summaries: ["Save a note for later", "Take a note out of your saved ones"], positional: NOTE, example, notes: ["Substack does not say on a note whether it is saved: the list of the saved ones does"], operations: ["note-save", "note-unsave"], noDiff: `Substack does not say on a note whether it is saved: run \`${BIN} inbox saved --only notes\` before and after instead`, read: blind(undefined, "inbox saved --only notes") });
const [mute, unmute] = defineSwitch(api, { on: "note mute", off: "note unmute", state: "notifications_off", summaries: ["No more notifications about what happens under a note", "Notifications about a note again"], positional: NOTE, example, notes: ["Substack shows nowhere whether they are off, so its answer is all there is to go by"], operations: ["note-mute", "note-unmute"], noDiff: "Substack shows nowhere whether the notifications of a note are off, so there is nothing to compare", onFlags: [forFlag], read: async (given, on, parsed) => blind(on ? muteEnd(parsed) : undefined)(given, on, parsed) });

const note: Group = {
  name: "note",
  summary: "Notes and comments: read, publish, answer, change, delete, like, restack, save, vote",
  subcommands: { view: read, replies, likers, restacks, post, reply, edit, delete: remove, vote, stats, like, unlike, restack, unrestack, save, unsave, mute, unmute },
  fallback: "view",
};
export default note;
