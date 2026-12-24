import { dict, fail, flagBool, flagString, isDict, mapLimit, moves, num, plural, str, usage, view, type Command, type Dict, type FlagSpec, type Group, type Output, type Parsed, type PositionalSpec } from "axi-site-kit";
import { ask, browse } from "../../api.ts";
import { defineChange, type ChangePlan } from "../../change.ts";
import { BIN, short, watchPage, type Row } from "../../format.ts";
import { all, first, said } from "../../items.ts";
import { did, lately, undid } from "../../kept.ts";
import { postScreen } from "../../post.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { commentsOf, newComment, newReply, repliesOf } from "../../packed.ts";
import { commentIn, isPost, postRef, videoRef } from "../../refs.ts";
import { site } from "../../site.ts";
import { facts, named } from "../../video.ts";
import { actsOf, authorOf, commentRow, isMine, talkIn, textOf, voteOf, type Comment } from "../../talk.ts";
import { api } from "./api.ts";

const BELOW: PositionalSpec = { name: "video", desc: "A video or a post of a channel, by id or address", required: true };
const COMMENT: PositionalSpec = { name: "comment", desc: "The `id` of the comment, as the lists print it; an address with `lc=` names it already" };
const ORDER: FlagSpec = { name: "order", type: "string", value: "top|newest", desc: "YouTube's own order, or by time (default: top)" };
const TEXT: FlagSpec = { name: "text", type: "string", value: "<words>", desc: "What it says", required: true };

/** What one talks about: the comments below a video or below a post are the same thing at two addresses. */
interface Topic {
  id: string;
  what: string;
  page: string;
  first: (newest: boolean, focus?: string) => Promise<Dict>;
  more: (cursor: string) => Promise<Dict>;
}
async function topicOf(given = ""): Promise<Topic> {
  if (!isPost(given)) {
    const id = videoRef(given);
    const more = (continuation: string): Promise<Dict> => ask("next", { continuation });
    // The page asks for the video first and gets this cursor from it. Made here, it saves that request.
    return { id, what: `video ${id}`, page: watchPage(id), first: (newest, focus) => more(commentsOf(id, newest, focus)), more };
  }
  const id = postRef(given);
  const page = `${site.origin}/post/${id}`;
  const more = (continuation: string): Promise<Dict> => browse({ continuation });
  return {
    id,
    what: `post ${id}`,
    page,
    more,
    first: async (newest) => {
      const token = str(first(first((await postScreen(id)).contents, "continuationItemRenderer"), "continuationCommand")?.token);
      if (!token) return {};
      const answer = await more(token);
      const other = newest && [...all(answer, "sortFilterSubMenuRenderer")].flatMap((one) => (one.subMenuItems as Dict[] | undefined) ?? []).at(-1);
      return isDict(other) ? more(str(first(other, "continuationCommand")?.token)) : answer;
    },
  };
}
const orderOf = (parsed: Parsed): boolean => {
  const order = flagString(parsed, "order") ?? "top";
  return order === "newest" || (order === "top" ? false : usage(`--order is top or newest, not '${order}'`));
};
const linkOf = (topic: Topic, id: string): string => `${topic.page}${topic.page.includes("?") ? "&" : "?"}lc=${id}`;
const tabsOf = (topic: Topic, order: string): string =>
  `${tabRow(order, [
    ["Top", `comments list ${topic.id}`],
    ["Newest", `comments list ${topic.id} --order newest`],
  ])}${topic.what.startsWith("video") ? `; the video: \`${BIN} video view ${topic.id}\`` : ""}`;

/** What this tool wrote in the last two minutes, by the id of the comment; YouTube lists it some seconds later. */
const WRITTEN = "written";
const isFresh = (id: string): boolean => id in lately(WRITTEN);
/** Says of an own fresh comment that is missing from a list that it exists: the list alone would deny it. */
const notYet = (rows: Row[], belongs: (id: string, topic: string) => boolean): Output => {
  const missing = Object.entries(lately(WRITTEN)).filter(([id, topic]) => belongs(id, topic) && !rows.some((row) => row.id === id)).map(([id]) => id);
  return missing.length ? { not_in_it_yet: `${missing.join(", ")}: written by this tool a moment ago; YouTube lists it some seconds later` } : {};
};
const AT_ONCE = 6;
const columns = ["level", "by", "text", "when", "likes", "replies", "you", "note"];
const list = defineList(
  {
    path: "comments list",
    summary: "The comments below a video or a post",
    name: "comments",
    noun: "comment",
    per: "20 comments",
    positionals: [BELOW],
    flags: [ORDER, { name: "replies", type: "boolean", desc: "Also the first replies of every comment, right below it (`level` 2): one request more for each comment that has some" }],
    columns,
    notes: ["YouTube counts the replies too, so its number is higher than the comments listed"],
    examples: [`${BIN} comments dQw4w9WgXcQ`, `${BIN} comments list dQw4w9WgXcQ --order newest --limit 100 --replies`],
  },
  async (parsed, full) => {
    const topic = await topicOf(parsed.positionals[0]);
    const newest = orderOf(parsed);
    const below = flagBool(parsed, "replies");
    return {
      list: `comments ${topic.id} ${newest} ${below}`,
      view: view(`comments below ${topic.what}`, newest ? "newest first" : "as YouTube ranks them"),
      ask: async (cursor) => {
        const answer = cursor ? await topic.more(cursor) : await topic.first(newest);
        const talk = talkIn(answer);
        // Without a header there is nothing to comment on. "0 comments" is only an answer for a video that exists.
        if (!cursor && !talk.comments.length && talk.count === undefined && !talk.says && topic.what.startsWith("video")) await facts(topic.id);
        const replies = below ? await mapLimit(talk.comments, AT_ONCE, async (one) => (one.more && one.replies ? talkIn(await topic.more(one.more)).comments : [])) : [];
        return { talk, replies };
      },
      rows: (answer) => {
        const { talk, replies } = answer as unknown as { talk: ReturnType<typeof talkIn>; replies: Comment[][] };
        return talk.comments.flatMap((one, i) => [commentRow(one, full), ...(replies[i] ?? []).map((reply) => commentRow(reply, full, 2))]);
      },
      next: (answer) => (answer as unknown as { talk: ReturnType<typeof talkIn> }).talk.next,
      page: topic.page,
      tabs: tabsOf(topic, newest ? "Newest" : "Top"),
      open: `replies: \`${BIN} comments replies ${topic.id} <id>\``,
      command: `${BIN} comments list ${topic.id}${repeat(parsed, ["order", "replies"])}`,
      emptyScope: `below ${topic.what}`,
      extra: (answer, rows): Output => {
        const { talk } = answer as unknown as { talk: ReturnType<typeof talkIn> };
        return { ...(talk.count === undefined ? {} : { youtube_counts: `${plural(talk.count, "comment")}, replies among them` }), ...(talk.says ? { youtube_says: talk.says } : {}), ...notYet(rows, (id, of) => of === topic.id && !id.includes(".") && (newest || talk.next === undefined)) };
      },
      help: [`Answer one: \`${BIN} comments reply ${topic.id} <id> --text "<words>"\``, `Write one: \`${BIN} comments add ${topic.id} --text "<words>"\``],
    };
  },
);

/** The comment that a command is about: `<video> <comment>`, or one address with `lc=`. */
async function target(parsed: Parsed): Promise<{ topic: Topic; id: string }> {
  const [given, comment] = parsed.positionals;
  const id = comment ?? commentIn(given);
  if (!/^Ug[\w-]{20,}(\.[\w-]+)?$/.test(id)) usage(id ? `'${id}' is no id of a comment` : "which comment?", [`Take its \`id\` from \`${BIN} comments list <video>\``]);
  return { topic: await topicOf(given), id };
}
const DEEP = 10;
/** How long to wait for a comment that this tool wrote a moment ago and YouTube does not show yet. */
const LATE = [700, 1000, 1500, 2000, 3000, 4000, 5000];
/** One comment as it stands now. */
async function find(topic: Topic, id: string): Promise<Comment> {
  let one = await look(topic, id);
  for (const pause of one || !isFresh(id) ? [] : LATE) {
    await new Promise((go) => setTimeout(go, pause));
    one = await look(topic, id);
    if (one) break;
  }
  return one ?? fail("NOT_FOUND", `there is no comment ${id} below ${topic.what}`, [...(isFresh(id) ? ["It was written a moment ago and YouTube does not show it yet: run this again in a minute"] : []), `Run \`${BIN} comments list ${topic.id}\``]);
}
/** YouTube puts the comment that an address names on top; a reply comes with its comment. */
async function look(topic: Topic, id: string): Promise<Comment | undefined> {
  const [head, reply] = id.split(".");
  if (reply && topic.what.startsWith("video")) {
    for (let cursor: string | undefined = repliesOf(topic.id, head as string), part = 0; cursor && part < DEEP; part++) {
      const talk = talkIn(await topic.more(cursor));
      const one = talk.comments.find((each) => each.id === id);
      if (one) return one;
      cursor = talk.next;
    }
    return undefined;
  }
  let talk = talkIn(await topic.first(false, head));
  for (let part = 0; part < DEEP; part++) {
    const one = talk.comments.find((each) => each.id === head);
    if (one && !reply) return one;
    if (one?.more) return talkIn(await topic.more(one.more)).comments.find((each) => each.id === id);
    // Below a video the wanted one is the first, or it is gone.
    if (topic.what.startsWith("video") || !talk.next) break;
    talk = talkIn(await topic.more(talk.next));
  }
  return undefined;
}
const replies = defineList(
  { path: "comments replies", summary: "All replies below one comment", name: "replies", noun: "reply", nouns: "replies", per: "10 replies", positionals: [BELOW, COMMENT], columns: ["by", "text", "when", "likes", "you", "note"], examples: [`${BIN} comments replies kqtD5dpn9C8 UgxExampleComment00AaABAg`] },
  async (parsed, full) => {
    const { topic, id } = await target(parsed);
    const head = id.split(".")[0] as string;
    const isVideo = topic.what.startsWith("video");
    const one = isVideo ? undefined : await find(topic, head);
    return {
      list: `replies ${topic.id} ${head}`,
      view: view(`replies below comment ${head} of ${topic.what}`, "oldest first"),
      ask: async (cursor) => (cursor ? topic.more(cursor) : isVideo ? topic.more(repliesOf(topic.id, head)) : one?.more ? topic.more(one.more) : {}),
      rows: (answer): Row[] => talkIn(answer).comments.map((each) => commentRow(each, full, 2)),
      next: (answer) => talkIn(answer).next,
      page: linkOf(topic, head),
      tabs: `the comment itself: \`${BIN} comments view ${topic.id} ${head}\`, all comments: \`${BIN} comments list ${topic.id}\``,
      open: "the rows are whole with `--full`",
      command: `${BIN} comments replies ${topic.id} ${head}`,
      emptyScope: `below comment ${head}`,
      extra: (_answer, rows): Output => notYet(rows, (each) => each.startsWith(`${head}.`)),
      help: [`Answer: \`${BIN} comments reply ${topic.id} <id> --text "<words>"\``],
    };
  },
);
const read: Command = {
  spec: { path: "comments view", screen: "item", summary: "One comment completely, with what you can do with it", positionals: [BELOW, COMMENT], examples: [`${BIN} comments view kqtD5dpn9C8 UgxExampleComment00AaABAg`] },
  run: async (parsed) => {
    const { topic, id } = await target(parsed);
    const one = await find(topic, id);
    const { level, ...row } = commentRow(one, true, id.includes(".") ? 2 : 1);
    const vote = voteOf(one);
    const at = `${topic.id} ${id}`;
    return {
      view: view(`comment ${id} below ${topic.what}`),
      page: linkOf(topic, id),
      tabs: tabsOf(topic, ""),
      comment: { ...row, ...(level === 2 ? { answers_to: id.split(".")[0] } : {}) },
      ...moves([
        ...(num(row.replies) ? [{ action: "read its replies", command: `${BIN} comments replies ${at}` }] : []),
        { action: "answer", command: `${BIN} comments reply ${at} --text "<words>"` },
        vote === "neither" ? { action: "like it", command: `${BIN} comments like ${at}` } : { action: `take your ${vote.slice(0, -1)} back`, command: `${BIN} comments unlike ${at}` },
        ...(isMine(one) ? [{ action: "change it", command: `${BIN} comments edit ${at} --text "<words>"` }, { action: "delete it", command: `${BIN} comments delete ${at}` }] : []),
      ]),
    };
  },
};

const wordsOf = (parsed: Parsed): string => {
  const text = flagString(parsed, "text") ?? "";
  return text.trim() ? (text.length > 10_000 ? usage(`YouTube takes at most 10,000 characters, this has ${text.length}`) : text) : usage("--text is empty");
};
/** What a new comment is, from YouTube's answer to it. */
const made = (topic: string, asked: string) => (answer: unknown): Record<string, string> => {
  const result = dict(answer);
  const status = str(dict(result.actionResult).status);
  if (status && status !== "STATUS_SUCCEEDED") fail("YOUTUBE_ERROR", `YouTube did not take the comment: ${said([...all(result.actions, "notificationTextRenderer")].map((one) => one.successResponseText).find(Boolean)) || said(first(result.actions, "notificationActionRenderer")?.responseText) || status}`);
  const view = first(result.actions, "commentViewModel");
  const inner = view && isDict(view.commentViewModel) ? view.commentViewModel : view;
  const entity = first(result.frameworkUpdates, "commentEntityPayload");
  const id = str(dict(inner).commentId) || str(dict(entity?.properties).commentId);
  if (id) did(WRITTEN, id, topic);
  const shown = said(dict(entity?.properties).content);
  return { id, text: sameWords(shown, asked) ? asked : shown, ...(shown !== asked && sameWords(shown, asked) ? { formatted: "YouTube shows the words between *, _ or - bold, italic or struck through, without these signs" } : {}) };
};
/** YouTube takes the signs of its formatting out of a text: `*bold*` is shown and answered as `bold`. */
const plainOf = (text: string): string => {
  let out = text;
  for (const sign of ["\\*", "_", "-"]) out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${sign}(\\S(?:[^\\n]*?\\S)?)${sign}(?![\\p{L}\\p{N}])`, "gu"), "$1$2");
  return out;
};
const sameWords = (shown: string, asked: string): boolean => shown === asked || shown === plainOf(asked);
const NOTE = "YouTube shows a new comment at once and may still take it away later, when its filter does not like it: look again after a while";
const after = (topic: Topic) => (state: Record<string, unknown>): string[] => [`See it as others do: ${linkOf(topic, String(state.id))}`, `Undo: \`${BIN} comments delete ${topic.id} ${String(state.id)}\``];
const FORMAT = "`*bold*`, `_italic_` and `-struck through-` are formatting, as on the page";
const add = defineChange(api, {
  spec: { path: "comments add", summary: "Write a comment below a video or a post", positionals: [BELOW], flags: [TEXT], notes: [NOTE, FORMAT], examples: [`${BIN} comments add dQw4w9WgXcQ --text "Nice"`] },
  noDiff: "it is new: YouTube's answer holds it as it stands there",
  plan: async (parsed): Promise<ChangePlan> => {
    const text = wordsOf(parsed);
    const topic = await topicOf(parsed.positionals[0]);
    const createCommentParams = topic.what.startsWith("video") ? newComment(topic.id) : str(first(await topic.first(false), "createCommentEndpoint")?.createCommentParams) || fail("FORBIDDEN", `nobody can comment below ${topic.what}`);
    const [name] = topic.what.startsWith("video") ? await named([topic.id]) : [topic.id];
    return { target: `${topic.what.split(" ")[0]} ${name}`, effect: `a comment of yours stands below it: ${short(text, false)}`, operation: "comment-write", input: { body: { createCommentParams, commentText: text } }, sets: { text }, whole: true, after: made(topic.id, text), done: "the comment is written", next: after(topic), check: `${BIN} comments list ${topic.id} --order newest` };
  },
});
const reply = defineChange(api, {
  spec: { path: "comments reply", summary: "Answer a comment", positionals: [BELOW, COMMENT], flags: [TEXT], notes: [NOTE, FORMAT, "An answer to a reply stands in the same list below the comment; the page puts the name in front (`@name`), here you write it yourself when you want it"], examples: [`${BIN} comments reply kqtD5dpn9C8 UgxExampleComment00AaABAg --text "Thank you"`] },
  noDiff: "it is new: YouTube's answer holds it as it stands there",
  plan: async (parsed): Promise<ChangePlan> => {
    const text = wordsOf(parsed);
    const { topic, id } = await target(parsed);
    const one = await find(topic, id);
    const createReplyParams = actsOf(one).reply || (topic.what.startsWith("video") ? newReply(topic.id, id) : fail("FORBIDDEN", `nobody can answer comment ${id}`));
    return { target: `comment ${id} by ${authorOf(one)}: ${short(textOf(one), false, 80)}`, effect: `an answer of yours stands below it: ${short(text, false)}`, operation: "comment-reply", input: { body: { createReplyParams, commentText: text } }, sets: { text }, whole: true, after: made(topic.id, text), done: "the reply is written", next: after(topic), check: `${BIN} comments replies ${topic.id} ${id.split(".")[0]}` };
  },
});
const mine = async (parsed: Parsed): Promise<{ topic: Topic; id: string; one: Comment }> => {
  const { topic, id } = await target(parsed);
  const one = await find(topic, id);
  return isMine(one) ? { topic, id, one } : fail("FORBIDDEN", `comment ${id} is by ${authorOf(one)}, not by you`);
};
const edit = defineChange(api, {
  spec: { path: "comments edit", summary: "Change the words of a comment or reply of yours", positionals: [BELOW, COMMENT], flags: [TEXT], notes: ["YouTube writes `(edited)` beside it", FORMAT], examples: [`${BIN} comments edit dQw4w9WgXcQ UgxExampleComment00AaABAg --text "Better words"`] },
  plan: async (parsed) => {
    const text = wordsOf(parsed);
    const { topic, id, one } = await mine(parsed);
    const params = actsOf(one).edit || fail("FORBIDDEN", `YouTube offers no change of comment ${id}`);
    const reply_ = id.includes(".");
    return { target: `your comment ${id} below ${topic.what}`, effect: `it says: ${short(text, false)}`, operation: reply_ ? "reply-edit" : "comment-edit", input: { body: reply_ ? { updateReplyParams: params, replyText: text } : { updateCommentParams: params, commentText: text } }, sets: { text }, first: { text: textOf(one) }, noop: (now) => (now.text === text ? "it says so already" : undefined), read: async () => { const now = textOf(await find(topic, id)); return { text: sameWords(now, text) ? text : now }; }, settle: true, done: "changed the comment", check: `${BIN} comments view ${topic.id} ${id}` };
  },
});
/** What the answer of an action says about it. */
const taken = (sets: Record<string, string>) => (answer: unknown): Record<string, string> => {
  // A vote is answered with a list of results, a deletion with the action that takes the comment off the page.
  const results = [...((dict(answer).actionResults as Dict[] | undefined) ?? []), ...all(dict(answer).actions, "actionResult")].map((one) => str(dict(one).status));
  return results.length && results.every((status) => status === "STATUS_SUCCEEDED") ? sets : Object.fromEntries(Object.keys(sets).map((key) => [key, `YouTube says ${results.join(", ") || "nothing"}`]));
};
const drop = defineChange(api, {
  spec: { path: "comments delete", summary: "Delete a comment or reply of yours", positionals: [BELOW, COMMENT], notes: ["There is no way back; the replies below it go too"], examples: [`${BIN} comments delete dQw4w9WgXcQ UgxExampleComment00AaABAg`] },
  noDiff: "it is gone then: YouTube's answer says so",
  plan: async (parsed) => {
    const { topic, id, one } = await mine(parsed);
    const action = actsOf(one).remove || fail("FORBIDDEN", `YouTube offers no way to delete comment ${id}`);
    return { target: `your comment ${id} below ${topic.what}: ${short(textOf(one), false, 80)}`, effect: "it is deleted", operation: "comment-act", input: { body: { actions: [action] } }, sets: { exists: "no" }, after: (answer) => { const state = taken({ exists: "no" })(answer); if (state.exists === "no") undid(WRITTEN, (each) => each === id || each.startsWith(`${id}.`)); return state; }, done: "deleted the comment", check: `${BIN} comments list ${topic.id} --order newest` };
  },
});
const vote = (path: "like" | "dislike" | "unlike", summary: string, state: string, done = state): Command =>
  defineChange(api, {
    spec: { path: `comments ${path}`, summary, positionals: [BELOW, COMMENT], examples: [`${BIN} comments ${path} kqtD5dpn9C8 UgxExampleComment00AaABAg`] },
    noDiff: "YouTube's answer says whether it took it, and shows the new state some seconds later",
    plan: async (parsed) => {
      const { topic, id } = await target(parsed);
      const one = await find(topic, id);
      const now = voteOf(one);
      const acts = actsOf(one);
      const action = path === "like" ? acts.like : path === "dislike" ? acts.dislike : now === "disliked" ? acts.undislike : acts.unlike;
      return {
        target: `comment ${id} by ${authorOf(one)}: ${short(textOf(one), false, 80)}`,
        effect: `you: ${state}`,
        operation: "comment-act",
        input: { body: { actions: [action || fail("FORBIDDEN", `YouTube offers no '${path}' on comment ${id}`)] } },
        sets: { you: state },
        first: { you: now },
        noop: () => (now === state ? `you: ${state} already` : undefined),
        after: taken({ you: state }),
        done,
        check: `${BIN} comments view ${topic.id} ${id}`,
        help: [`Undo: \`${BIN} comments ${{ liked: "like", disliked: "dislike" }[now] ?? "unlike"} ${topic.id} ${id}\``],
      };
    },
  });

const comments: Group = {
  name: "comments",
  summary: "Comments and replies below videos and posts: read, write, change, like",
  subcommands: { list, replies, view: read, add, reply, edit, delete: drop, like: vote("like", "Like a comment", "liked"), dislike: vote("dislike", "Dislike a comment", "disliked"), unlike: vote("unlike", "Take a like or a dislike of a comment back", "neither", "neither liked nor disliked now") },
  fallback: "list",
};
export default comments;
