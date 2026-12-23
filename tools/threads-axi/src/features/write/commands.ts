import { existsSync, readFileSync } from "node:fs";
import { defineHandOver, dict, flagList, flagString, num, str, usage, type Command, type Dict, type FlagSpec, type Group, type Parsed, type State, type WriteStep } from "axi-site-kit";
import { api, ask, input } from "../../api.ts";
import { defineChange, type ChangePlan } from "../../change.ts";
import { attachFlags, checkText, madeId, madeNumber, madePost, partOf, partWords, postSteps, topicFlag, topicOf, whoFlag, whoOf, whoWords, type Part } from "../../compose.ts";
import { givenFile, MOST_FILES } from "../../files.ts";
import { BIN, communityOf, idOf, info, nodes, postName, postPage, some, textOf, threadPosts } from "../../format.ts";
import { anywhere, isMine, loadAny, loadPost, POST } from "../../refs.ts";
import { myId } from "../../site.ts";
import { needText, textFlags } from "../../text.ts";

/** Posts, threads, quotes, replies: made, edited, deleted. */
const NEW = `it is new, so nothing stood there before: \`${BIN} post view <id>\` shows it`;
/** What was made, from Threads' own answer. Of a reply it says `everyone` whatever holds, so there the word is left out. */
const madeNow = (post: Dict, reply = false): State => {
  const id = madeId({ media: post });
  const topic = communityOf(post);
  return { id, page: str(post.permalink) || postPage(post.code ? post : { ...post, code: id }), text: textOf(post) || "-", ...(reply ? {} : { who_can_reply: whoWords(info(post).reply_control) }), ...(topic ? { topic } : {}) };
};
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The own posts with these texts that came since: for a request that Threads answered with an error. */
async function madeSince(tab: "people-posts" | "people-replies", texts: string[], since: number): Promise<Dict[]> {
  const userID = await myId(api.client());
  const { mediaData } = await ask(tab, { after: null, allow_page_info_for_lox_user: false, before: null, first: 10, last: null, userID });
  const found = nodes(mediaData).flatMap(threadPosts).filter((one) => str(dict(one.user).pk) === userID && num(one.taken_at) >= since);
  return texts.map((text) => found.find((one) => flat(textOf(one)) === flat(text))).filter((one) => one !== undefined);
}
/** What every new post shares. The clock of this computer may be some seconds before that of Threads. */
const wasMade = (kind: "post" | "quote" | "comment", text: string): Pick<ChangePlan, "after" | "whole" | "check" | "next" | "find"> => {
  const reply = kind === "comment";
  const since = Date.now() / 1000 - 10;
  return {
    after: (answer) => madeNow(madePost(answer), reply),
    whole: true,
    check: `${BIN} people ${reply ? "replies" : "posts"} me`,
    next: ({ id }) => [`Undo: \`${BIN} write delete ${id}\``, ...(reply ? [] : [`Add to it: \`${BIN} write comment ${id} --text "<text>"\``, `Who can reply, and whether replies wait for your yes: \`${BIN} manage options ${id} --who <who> --approval on\``])],
    find: async () => {
      const [one] = await madeSince(reply ? "people-replies" : "people-posts", [text], since);
      return one && { now: madeNow(one, reply), done: true };
    },
  };
};

const post = defineChange(api, {
  spec: {
    path: "write post",
    summary: "Publish a post: words, pictures, videos or a poll",
    flags: [...textFlags("The post, up to 500 characters"), ...attachFlags, topicFlag, whoFlag],
    needs: ["text"],
    notes: ["It is public at once, or for your followers when the account is private. For later: `drafts schedule`"],
    examples: [`${BIN} write post --text "Good morning"`, `${BIN} write post --text "Two pictures" --file ./a.jpg --alt "a cat" --file ./b.png`, `${BIN} write post --text "Tea or coffee?" --poll Tea --poll Coffee --who following`],
  },
  noDiff: NEW,
  plan: async (parsed) => {
    const part = partOf(parsed);
    const [who] = whoOf(parsed);
    const topic = topicOf(parsed);
    return { target: "a new post on your profile", effect: `publish ${partWords(part)}${topic ? ` under ${topic}` : ""}; who can reply: ${flagString(parsed, "who") ?? "everyone"}`, steps: postSteps(part, { who, topic }), done: "published", sets: { who_can_reply: flagString(parsed, "who") ?? "everyone" }, ...wasMade("post", part.text) };
  },
});
const quote = defineChange(api, {
  spec: { path: "write quote", summary: "Quote a post with words of your own above it", positionals: [POST], flags: [...textFlags("Your words"), ...attachFlags, topicFlag, whoFlag], needs: ["text"], notes: ["The author is told"], examples: [`${BIN} write quote DhOS5QrG8t5 --text "Worth reading"`] },
  noDiff: NEW,
  plan: async (parsed) => {
    const part = partOf(parsed);
    const { id, post: other } = await loadPost(parsed.positionals[0]);
    if (dict(info(other).share_info).can_quote_post === false) usage(`Threads does not let you quote ${postName(other)}`);
    return { target: postName(other), effect: `quote it with ${partWords(part)}`, steps: postSteps(part, { who: whoOf(parsed)[0], quotes: id, topic: topicOf(parsed) }, "publish the quote"), done: "quote published", sets: { who_can_reply: flagString(parsed, "who") ?? "everyone" }, ...wasMade("quote", part.text) };
  },
});
const comment = defineChange(api, {
  spec: { path: "write comment", summary: "Reply to a post or to a reply", positionals: [POST], flags: [...textFlags("The reply"), ...attachFlags], needs: ["text"], notes: ["The author is told"], examples: [`${BIN} write comment DhOS5QrG8t5 --text "Thank you"`] },
  noDiff: NEW,
  plan: async (parsed) => {
    const part = partOf(parsed);
    const { id, post: other } = await loadPost(parsed.positionals[0]);
    if (info(other).can_reply === false) usage(`the author of ${postName(other)} lets only some people reply, and not you`);
    return { target: postName(other), effect: `reply with ${partWords(part)}`, steps: postSteps(part, { answers: id }, "publish the reply"), done: "reply published", sets: {}, ...wasMade("comment", part.text) };
  },
});

const PARTS: FlagSpec[] = [
  { name: "post", type: "repeat", value: "<text>", desc: "The text of one post of the thread; repeat the flag, in order" },
  { name: "text-file", type: "string", value: "<path>", desc: "All texts in one file, with a line of three dashes (---) between two posts" },
  { name: "file", type: "repeat", value: "<n>:<path>", desc: `A picture or video for post number n, up to ${MOST_FILES} for each; repeat the flag` },
];
/** The posts of a thread as given; also for a thread kept as a draft. */
function threadOf(parsed: Parsed): Part[] {
  const [given, file] = [flagList(parsed, "post"), flagString(parsed, "text-file")];
  if (given.length && file) usage("--post or --text-file, not both");
  if (file && !existsSync(file)) usage(`no such file: ${file}`);
  const texts = file ? readFileSync(file, "utf8").split(/^---[ \t]*$/m).map((text) => text.trim()) : given;
  if (texts.length < 2) usage("a thread has two posts at least; a single one is `write post`", ['Give --post "..." once for each post']);
  const files = flagList(parsed, "file").map((one) => {
    const [, n, path] = /^(\d+):(.+)$/.exec(one) ?? usage(`'${one}' does not say to which post it belongs: write 1:${one}`);
    if (Number(n) < 1 || Number(n) > texts.length) usage(`there is no post ${n}: the thread has ${texts.length}`);
    return { n: Number(n), file: givenFile(path as string) };
  });
  return texts.map((text, i) => {
    const own = files.filter(({ n }) => n === i + 1).map((one) => one.file);
    if (!text.trim() && !own.length) usage(`post ${i + 1} of the thread is empty`);
    if (own.length > MOST_FILES) usage(`post ${i + 1} has ${own.length} files; a post takes ${MOST_FILES} at most`);
    checkText(text, `post ${i + 1}`);
    return { text, files: own, alts: [], poll: [] };
  });
}
const thread = defineChange(api, {
  spec: { path: "write thread", summary: "Publish a thread: several posts, each below the one before", flags: [...PARTS, topicFlag, whoFlag], needs: ["post"], notes: ["The posts go out one after another. When one fails, the output says which stand already"], examples: [`${BIN} write thread --post "First" --post "Second"`, `${BIN} write thread --text-file ./thread.txt --file 1:./cover.png`] },
  noDiff: NEW,
  plan: async (parsed) => {
    const parts = threadOf(parsed);
    const who = whoOf(parsed)[0];
    const steps: WriteStep[] = [];
    const made: Dict[] = [];
    parts.forEach((part, i) => {
      const before = steps.length - 1;
      steps.push(...postSteps(part, i ? { who, answers: (answers) => ((made[i - 1] = madePost(answers[before])), madeNumber(answers[before])) } : { who, topic: topicOf(parsed) }, `publish post ${i + 1} of ${parts.length}`));
    });
    // Who can reply holds for the whole thread, and only the answer about its first post says it right.
    const state = (posts: Dict[]): State => {
      const { page = "", who_can_reply = "", topic } = madeNow(posts[0] ?? {});
      return { ids: posts.map((one) => madeId({ media: one })).join(", "), page, who_can_reply, ...(topic ? { topic } : {}) };
    };
    const texts = parts.map((part) => part.text);
    const since = Date.now() / 1000 - 10;
    return {
      target: "a new thread on your profile",
      effect: `publish ${parts.length} posts: ${parts.map((part, i) => `${i + 1} ${partWords(part)}`).join("; ")}; who can reply: ${flagString(parsed, "who") ?? "everyone"}`,
      steps,
      done: `thread of ${parts.length} published`,
      sets: { who_can_reply: flagString(parsed, "who") ?? "everyone" },
      whole: true,
      check: `${BIN} people posts me`,
      after: (answer) => state([...made, madePost(answer)]),
      next: ({ ids = "" }) => {
        const all = ids.split(", ");
        return [`Read it: \`${BIN} post thread ${all[0]}\``, `Undo, each post by itself: ${all.toReversed().map((id) => `\`${BIN} write delete ${id}\``).join(", ")}`];
      },
      find: async () => {
        const posts = await madeSince("people-posts", texts, since);
        return posts.length ? { now: state(posts), done: posts.length === parts.length } : undefined;
      },
    };
  },
});

const remove = defineChange(api, {
  spec: { path: "write delete", summary: "Delete a post or a reply of yours, for good", positionals: [POST], notes: ["To take it away and keep it: `manage archive`"], examples: [`${BIN} write delete DhOS5QrG8t5`] },
  plan: async (parsed) => {
    const { id, post: mine } = await loadAny(parsed.positionals[0]);
    if (!(await isMine(mine))) usage(`${postName(mine)} is not yours`);
    const replies = num(info(mine).direct_reply_count);
    const state = (there: boolean): State => ({ post: there ? "there" : "gone" });
    return { target: postName(mine), effect: `deleted for good${replies ? `; it has ${some(replies, "reply", "replies")}` : ""}`, operation: "post-delete", input: input("post-delete", { mediaID: id }), done: "deleted", sets: state(false), first: state(true), after: (answer) => state(!dict(dict(answer).data).did_delete), read: async () => state(Boolean(await anywhere(id))), check: `${BIN} people posts me` };
  },
});
/** The container of one post on its page: not that of a post which quotes it, and not the card of it inside that one. */
const boxOf = (id: string): string => {
  const box = "[data-pressable-container]";
  const link = `a[href*="/post/${id}"]`;
  return `${box}:has(${link} time):not(${box} *):not(:has(${box} ${link}))`;
};
/**
 * The runs of words that the page shows as they were written, longest first: it shortens a link, takes the sign from the
 * topic, and breaks lines its own way.
 */
const plainRuns = (text: string): string[] =>
  text
    .split("\n")
    .flatMap((line) => line.split(/\s+/).reduce<string[][]>((runs, word) => (/#|[^\s.]\.[^\s.]/.test(word) ? [...runs, []] : [...runs.slice(0, -1), [...(runs.at(-1) ?? []), word]]), [[]]))
    .map((run) => run.join(" ").trim())
    .filter((run) => run.length > 2)
    .sort((a, b) => b.length - a.length);
/** Words that only the first text has. */
const onlyIn = (text: string, other: string): string | undefined => {
  const flat = other.replace(/\s+/g, " ");
  const run = plainRuns(text).find((one) => !flat.includes(one));
  return run && !flat.includes(run.slice(0, 60)) ? run.slice(0, 60) : run;
};
const edit = defineHandOver({
  spec: { path: "write edit", summary: "Give a post of yours another text, in its first 15 minutes: checks it and prints the steps for a browser", positionals: [POST], flags: textFlags("The new text"), needs: ["text"], notes: ["Threads answers this request to a program with success and changes nothing, so the page has to do it"], examples: [`${BIN} write edit DhOS5QrG8t5 --text "Good evening"`] },
  plan: async (parsed) => {
    const text = needText(parsed);
    checkText(text);
    const { code, post: mine } = await loadPost(parsed.positionals[0]);
    if (!(await isMine(mine))) usage(`${postName(mine)} is not yours`);
    if (textOf(mine) === text) return { already: "the post has this text already", target: postName(mine) };
    const minutes = Math.floor((Date.now() / 1000 - num(mine.taken_at)) / 60);
    if (minutes >= 15) usage(`the post is ${minutes} minutes old, and Threads lets nobody edit after 15`, [`Delete it and write it anew: \`${BIN} write delete ${code}\``]);
    const page = postPage(mine);
    const within = boxOf(idOf(mine));
    const [added, removed] = [onlyIn(text, textOf(mine)), onlyIn(textOf(mine), text)];
    const written = plainRuns(text)[0]?.slice(0, 60);
    return {
      because: "not edited: Threads takes an edit from its own page only",
      target: postName(mine),
      about: { text, minutes_left: 15 - minutes },
      page,
      steps: ["Press the three dots of the post, then Edit (the time left stands behind it)", "Replace the text with `text`, press Done"],
      recipe: [
        { open: page },
        { press: "More", within, why: "Opens the menu of the post" },
        // The time left stands behind the word. The part of the menu around the item reads the same and does nothing: `near` finds the item itself.
        { press: /^Edit ?[\d:]*$/, near: "Edit", within: "[role=menu]", why: "Opens the editor" },
        // A paste, which waits between marking the old text and putting the new one: typed at once, the new text lands behind the old when that ends in a link.
        { paste: text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>"), into: "[role=dialog] [contenteditable=true]" },
        { press: "Done", within: "[role=dialog]", ...(written ? { has: written } : {}), why: "Saves the new text" },
        // The window itself closes with the next frame, which a pane in the background does not draw. The post behind it changes at once.
        // Texts that differ in a link or a sign only look the same there: `read_back` tells them apart.
        ...(added ? [{ shows: added, within }] : removed ? [{ ends: removed, within }] : []),
      ],
      readBack: `${BIN} post view ${idOf(mine)} --fresh`,
    };
  },
});

const write: Group = { name: "write", summary: "Publish posts, threads, quotes and replies; delete and edit own ones", subcommands: { post, thread, quote, comment, delete: remove, edit } satisfies Record<string, Command> };
export default write;
