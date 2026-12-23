import { dict, dicts, flagBool, flagString, fullHint, head, moves, num, place, str, usage, view, type Action, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { defineChange, defineSwitch, type Subject } from "../../change.ts";
import { access, BIN, bylines, cutTo, HOME, languageOf, mine, noteRow, postRow, postText, pubKey, pubUrl, when, type Row } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { loadPost, noteRef, POST, postName, postRef } from "../../refs.ts";
import { reactorRow } from "../../reactors.ts";
import { bodyText, treeOf } from "../../rich.ts";
import { site } from "../../site.ts";
import { needText, textFlags } from "../../text.ts";
import { api } from "./api.ts";

/** A post of a publication, read whole, and everything a reader does with it. */
const LONG = 6000;
const around = (id: string, current: string): string => tabRow(current, [["Post", `post view p-${id}`], ["Comments", `post comments p-${id}`], ["Likes", `post likers p-${id}`], ["Restacks", `post restackers p-${id}`]]);

const read: Command = {
  spec: {
    path: "post view",
    screen: "item",
    summary: "Read a post: its text, its numbers, what you did with it, and the posts before and after it",
    positionals: [POST],
    flags: [{ name: "full", type: "boolean", desc: `The whole text, however long (without it: the first ${LONG} characters)` }, { name: "translate", type: "boolean", desc: "Its title and text in your language, as the button Translate gives them" }],
    notes: ["A post for paying subscribers shows only its free beginning; `for` says who can read it", "Reading a post here marks nothing as read"],
    examples: [`${BIN} post p-218875501`, `${BIN} post view https://importai.substack.com/p/import-ai-475-swarm-scaling-google --full`],
  },
  run: async (parsed) => {
    const { id, post, publication } = await loadPost(parsed.positionals[0]);
    // Substack answers `{}` for a text it has no translation of, most often because it is in the reader's language already.
    const asked = flagBool(parsed, "translate");
    const translated = asked ? Object.entries(dict(dict(await api.call("post-translation", { path: { id } })).translation))[0] : undefined;
    const full = flagBool(parsed, "full");
    const said = translated ? dict(translated[1]) : post;
    const { text, cut, size } = cutTo(postText(said, full), full, LONG);
    const row = postRow(post, publication, true);
    const pub = pubKey(publication);
    // Substack says how long the whole post is, also when it sends only the free part.
    const free = access(post) !== "everyone" && num(post.wordcount) > 0 && size / 9 < num(post.wordcount) * 0.6;
    const podcast = str(post.podcast_url) || str(dict(post.podcastUpload).url);
    const beside = (slug: unknown): string => (str(slug) ? `${BIN} post view ${pubUrl(publication)}/p/${str(slug)}` : "none");
    const closed = str(post.write_comment_permissions) === "none";
    const actions: Action[] = [
      { action: "read the comments", command: `${BIN} post comments p-${id}` },
      ...(closed ? [] : [{ action: "write a comment", command: `${BIN} post comment p-${id} --text "<text>"` }]),
      post.reaction ? { action: "take your like back", command: `${BIN} post unlike p-${id}` } : { action: "like it", command: `${BIN} post like p-${id}` },
      post.is_saved ? { action: "take it out of your saved posts", command: `${BIN} post unsave p-${id}` } : { action: "save it", command: `${BIN} post save p-${id}` },
      post.restacked ? { action: "undo your restack", command: `${BIN} post unrestack p-${id}` } : { action: "restack it", command: `${BIN} post restack p-${id}` },
      { action: "restack it with words of your own", command: `${BIN} note post --text "<text>" --link ${str(post.canonical_url)}` },
      { action: "see the publication", command: `${BIN} pub view ${pub}` },
    ];
    return {
      ...head(view(`post p-${id}`), { page: str(post.canonical_url), tabs: around(id, "Post") }),
      post: {
        id: row.id,
        title: str(said.title ?? post.title),
        subtitle: str(said.subtitle) || "-",
        ...languageOf(post, asked, translated?.[0]),
        by: dicts(post.publishedBylines).map((person) => `@${str(person.handle)} (${str(person.name)})`).join(", ") || bylines(post),
        in: `${pub} "${str(publication.name)}"`,
        at: row.at,
        ...(post.updated_at && when(post.updated_at) !== row.at ? { updated: when(post.updated_at) } : {}),
        kind: row.kind,
        for: row.for,
        words: row.words,
        likes: row.likes,
        comments: num(post.comment_count),
        restacks: row.restacks,
        you: mine(post),
        ...(dicts(post.postTags).length ? { topics: dicts(post.postTags).map((tag) => str(tag.name)).join(", ") } : {}),
        ...(str(post.cover_image) ? { cover: str(post.cover_image) } : {}),
        ...(podcast ? { audio: podcast, seconds: num(post.podcast_duration) } : {}),
        ...(free ? { shown: "only the free beginning: the rest is for subscribers who may read it" } : {}),
        text,
        ...(cut ? { text_cut: `the first ${text.length} of ${size} characters` } : {}),
      },
      post_before: beside(post.previous_post_slug),
      post_after: beside(post.next_post_slug),
      ...place(site, `p-${id}`),
      ...moves(actions, closed ? ["comment: the author closed the comments"] : []),
      ...(cut ? { help: [fullHint(`${BIN} post view p-${id} --full`, "text", size)] } : {}),
    } as Output;
  },
};

/** The page's orders as its own request names them. Substack answers a name it does not know with the best first, without a word. */
const SORTS: Record<string, string> = { best: "best_first", newest: "most_recent_first", oldest: "oldest_first" };
/** The tree of comments as rows: `level` 1 answers the post. */
function flatten(comments: Dict[], full: boolean, level = 1, answers = "post"): Row[] {
  return comments.flatMap((comment) => {
    const { id, ...rest } = noteRow(comment, full);
    return [{ id, level, answers, ...rest, replies: num(comment.children_count) || dicts(comment.children).length }, ...flatten(dicts(comment.children), full, level + 1, String(id))];
  });
}
const comments = defineList(
  {
    path: "post comments",
    summary: "All comments of a post, each with the replies below it",
    name: "comments",
    noun: "comment",
    per: "every comment",
    columns: ["level", "answers", "by", "at", "text", "likes", "replies", "you"],
    positionals: [POST],
    flags: [{ name: "sort", type: "string", value: "<order>", desc: "best (default), newest or oldest", choices: Object.keys(SORTS) }],
    notes: ["`level` 1 answers the post, 2 answers a comment, and so on; `answers` names it"],
    examples: [`${BIN} post comments p-218875501`, `${BIN} post comments p-218875501 --sort newest --limit 20 --full`],
  },
  async (parsed, full) => {
    const sort = flagString(parsed, "sort") ?? "best";
    const given = parsed.positionals[0];
    const { id, post, publication } = await loadPost(given);
    const pub = pubKey(publication);
    return {
      list: `comments p-${id} ${sort}`,
      view: view(`comments on ${postName(post, publication)}`, `${sort} first, replies below the comment they answer`),
      ask: () => api.call("post-comments", { path: { id }, space: pub, query: { sort: SORTS[sort] ?? usage(`no order '${sort}'`, [`Orders: ${Object.keys(SORTS).join(", ")}`]) } }),
      rows: (answer) => flatten(dicts(answer.comments), full),
      page: `${str(post.canonical_url)}/comments`,
      tabs: around(id, "Comments"),
      open: `${BIN} note view <id>`,
      command: `${BIN} post comments p-${id}${repeat(parsed, ["sort"])}`,
      extra: (answer) => ({ substack_counts: num(post.comment_count), ...(dicts(answer.automod_hidden_comments).length ? { hidden_by_the_moderation: dicts(answer.automod_hidden_comments).length } : {}) }),
      help: [`Run \`${BIN} post comment p-${id} --to <id> --text "<text>"\` to answer one`],
    };
  },
);

const reactors = (path: string, summary: string, operation: "post-likers" | "post-restackers", what: string, tab: string) =>
  defineList(
    { path, summary, name: "people", noun: "person", nouns: "people", per: "everybody Substack names", columns: ["name", "writes", "you"], positionals: [POST], examples: [`${BIN} ${path} p-218875501`], notes: ["Substack names at most 100 people"] },
    async (parsed) => {
      const ref = postRef(parsed.positionals[0]);
      const list = (id: string): Promise<unknown> => api.call(operation, { path: { id } });
      const [{ id, post }, known] = await Promise.all([loadPost(parsed.positionals[0]), "id" in ref ? list(ref.id) : undefined]);
      const people = known ?? (await list(id));
      const counted = operation === "post-likers" ? num(postRow(post).likes) : num(post.restacks);
      return { list: `${operation} ${id}`, view: view(`people who ${what} post p-${id}`, "as Substack orders them"), ask: async () => ({ people }), rows: (answer) => dicts(answer.people).map(reactorRow), total: () => counted, page: `${HOME}/home/post/p-${id}`, tabs: around(id, tab), open: `${BIN} people view <id>`, command: `${BIN} ${path} p-${id}` };
    },
  );

const comment = defineChange(api, {
  noDiff: `a new comment has no state before it: \`${BIN} post comments <post> --sort newest\` shows it on top`,
  spec: {
    path: "post comment",
    summary: "Write a comment on a post, or answer a comment",
    positionals: [POST],
    flags: [...textFlags("The comment"), { name: "to", type: "string", value: "<comment>", desc: "Answer this comment (`c-<id>`) instead of the post" }],
    needs: ["text"],
    notes: ["Everybody who can read the post sees it; the author is told"],
    examples: [`${BIN} post comment p-218875501 --text "Thank you"`, `${BIN} post comment p-218875501 --to c-353411978 --text "I agree"`],
  },
  plan: async (parsed) => {
    const text = needText(parsed);
    const to = flagString(parsed, "to");
    const { id, post, publication } = await loadPost(parsed.positionals[0]);
    const parent = to === undefined ? undefined : noteRef(to);
    return {
      target: `${parent ? `comment c-${parent} on ` : ""}${postName(post, publication)}`,
      effect: `${parent ? "answer" : "comment"}: ${text}`,
      operation: "post-comment",
      input: { path: { id }, body: { bodyJson: treeOf(text), publication_id: num(publication.id), ...(parent ? { parent_id: Number(parent) } : {}) } },
      done: parent ? "answered the comment" : "commented",
      whole: true,
      sets: { text: bodyText({ body_json: treeOf(text) }) },
      after: (answer) => ({ comment: `c-${str(dict(answer).id)}`, text: bodyText(dict(answer)) }),
      check: `${BIN} post comments p-${id} --sort newest`,
      help: [`Delete it: \`${BIN} note delete <the comment's id>\``],
    };
  },
});

const subject = (key: "reaction" | "is_saved" | "restacked", input: (id: string) => Dict, path = false) => async (given: string): Promise<Subject> => {
  const { id, post, publication } = await loadPost(given);
  return { target: postName(post, publication), now: Boolean(post[key]), ref: `p-${id}`, check: `${BIN} post view p-${id}`, input: { ...(path ? { path: { id } } : {}), body: input(id) }, again: async () => Boolean((await loadPost(id)).post[key]) };
};
const example = "p-218875501";
const [like, unlike] = defineSwitch(api, { on: "post like", off: "post unlike", state: "liked", summaries: ["Like a post", "Take a like back"], positional: POST, example, notes: ["The author is told of a like"], operations: ["post-like", "post-unlike"], read: subject("reaction", () => ({ reaction: "❤", surface: "reader" }), true) });
const [save, unsave] = defineSwitch(api, { on: "post save", off: "post unsave", state: "saved", summaries: ["Save a post for later", "Take a post out of your saved ones"], positional: POST, example, operations: ["post-save", "post-unsave"], read: subject("is_saved", (id) => ({ post_id: Number(id) })) });
const [restack, unrestack] = defineSwitch(api, { on: "post restack", off: "post unrestack", state: "restacked", summaries: ["Restack a post: show it to your followers", "Undo a restack"], positional: POST, example, notes: [`With words of your own: \`${BIN} note post --text "<text>" --link <the post's address>\``], operations: ["post-restack", "post-unrestack"], read: subject("restacked", (id) => ({ postId: Number(id), commentId: null, tabId: "for-you", surface: "feed" })) });

const post: Group = {
  name: "post",
  summary: "One post of a publication: read it and its comments, like, save, restack, comment",
  subcommands: { view: read, comments, likers: reactors("post likers", "Who liked a post", "post-likers", "liked", "Likes"), restackers: reactors("post restackers", "Who restacked a post", "post-restackers", "restacked", "Restacks"), comment, like, unlike, save, unsave, restack, unrestack },
  fallback: "view",
};
export default post;
