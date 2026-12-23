import { defineHandOver, dict, fail, flagList, plural, str, usage, type Dict, type FlagSpec, type Group, type Output, type State, type HandOver } from "axi-site-kit";
import { defineChange, noWayBack } from "../../change.ts";
import { compare, composer, COSTS, fillIn, open, send, type Composing } from "../../composer.ts";
import { authorOf, handle, postUrl, repostedIn } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { postId } from "../../names.ts";
import { findPost, readPost, type Found } from "../../one-post.ts";
import { COUNTING, counted, readRights, TEXT, textOf, THREAD, threadFrom } from "../../post-text.ts";
import { brief, naming } from "../../post.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import { EXTRAS, EXTRAS_NOTE, extrasOf } from "./extras.ts";
import { checkFiles, fileRow, MOST_FILES, type MediaFile } from "./files.ts";

/**
 * Writing. X takes a new post from its own page only, so `post`, `thread`, `quote` and `comment` check
 * everything that can be checked here, then hand over to a browser: they send nothing and never say
 * that something was posted. `delete` works over HTTP.
 */
const BIN = "x-axi";

const MEDIA: FlagSpec = { name: "media", type: "repeat", value: "<path>", desc: `A picture, GIF or video to attach, up to ${MOST_FILES}; repeat the flag, in the order of the post` };

interface Draft {
  text: string;
  length: number;
  limit: number;
  files: MediaFile[];
}
const draftFields = (draft: Draft): Output => ({ text: draft.text || "(no text)", length: `${draft.length} of ${draft.limit}`, ...(draft.files.length ? { files: draft.files.map(fileRow) } : {}) });
type Target = Found & { post: Dict };
const look = (id: string): Promise<Target> => readPost((input) => api.call("write-post", input), id);

const account = async (): Promise<string> => `@${(api.client().user ?? (await site.hooks.whoami(api.client()))).name}`;

/** The new post is the proof: the message of the page is there for a moment only. */
const SENT = "The window closes when it is sent; if it stays open, read what it says";
const SEND = `Press 'Post' in the window once (Home behind it has a grey 'Post' of its own). ${SENT}`;
const attach = (files: MediaFile[]): string[] => (files.length ? [`Press 'Add media' and choose the ${plural(files.length, "file")} of \`files\` above, in that order (with an automated browser: give the paths to the file input of the window, not to the one of Home behind it; if that call hangs or fails, ask the user to choose the file)`, `Wait until ${files.length === 1 ? "the preview is" : `all ${files.length} previews are`} drawn and no progress bar is left${files.some((file) => file.kind !== "photo") ? "; a video takes a while" : ""}`] : []);

interface Draw {
  what: string;
  me: string;
  about?: Output;
  body: Output;
  notes?: string[];
  page: string;
  steps: string[];
  /** The composer as a recipe; `leaves` says what has to be done by hand before the last button. */
  recipe: Omit<Composing, "page"> & { button: "Post" | "Post all" | "Reply"; leaves?: string };
  readBack: string;
}
const handBack = ({ what, me, about, body, notes, page, steps, recipe, readBack }: Draw): HandOver => ({
  because: `not posted: X takes ${what} from its own page only`,
  about: { as: me, ...about, ...body, ...(notes?.length ? { notes } : {}) },
  page,
  steps: [...steps, COSTS],
  recipe: [...fillIn({ page, ...recipe }), ...(recipe.leaves ? [] : send(recipe.button, recipe.drafts, me, `Sends ${what} as ${me}`))],
  ...(recipe.leaves ? { recipeLeaves: `${recipe.leaves}, then press '${recipe.button}' once` } : {}),
  readBack,
  help: [`For up to 15 seconds \`read_back\` still shows older posts only: go by the text, the time and ${me}, never by the place`, "Post it once: when it does not stand there, look at the page before you try again"],
});

const post = defineHandOver({
  spec: {
    path: "write post",
    needs: ["text"],
    summary: "Post a text, with pictures, a video or a poll, for everybody or into a community: checks it and prints the exact steps for a browser, because X takes a post from its own page only",
    flags: [...TEXT, MEDIA, ...EXTRAS],
    notes: [COUNTING, EXTRAS_NOTE],
    examples: [`${BIN} write post --text 'Good morning'`, `${BIN} write post --text-file ./post.txt --media ./one.png --media ./two.png`, `${BIN} write post --text 'Tea or coffee?' --poll Tea --poll Coffee --poll-for 3d --who-can-reply following`],
  },
  plan: async (parsed) => {
    const given = flagList(parsed, "media");
    const text = textOf(parsed, given.length === 0);
    if (!text && flagList(parsed, "poll").length) usage("a poll needs a question: give it with --text");
    const [rights, me, extras] = await Promise.all([readRights(), account(), extrasOf(parsed, given.length)]);
    const media = checkFiles(given, rights.longVideo);
    const draft = { text, ...counted(text, rights), files: media.files };
    const { page, filled } = composer(text);
    return handBack({ what: "a post", me, body: { ...draftFields(draft), ...extras.fields }, notes: media.notes, page, steps: [...open(page, me), ...extras.first, compare(draft.text, filled), ...attach(draft.files), ...extras.then, SEND], recipe: { filled, drafts: [draft], button: "Post", ...extras.acts }, readBack: `${BIN} people posts me --limit 3 --full --fresh` });
  },
});

const thread = defineHandOver({
  spec: {
    path: "write thread",
    needs: ["post"],
    summary: "Post a thread: checks every post of it and prints the exact steps for a browser, because X takes posts from its own page only",
    flags: [
      ...THREAD,
      { name: "media", type: "repeat", value: "<n>:<path>", desc: `A file for post number n, up to ${MOST_FILES} for each; repeat the flag` },
    ],
    notes: [COUNTING],
    examples: [`${BIN} write thread --post 'First' --post 'Second'`, `${BIN} write thread --text-file ./thread.txt --media 1:./cover.png`],
  },
  plan: async (parsed) => {
    const texts = threadFrom(parsed);
    if (texts.length < 2) usage("a thread has two posts at least; for a single one there is `write post`");
    const media = flagList(parsed, "media").map((value) => {
      const [, n, file] = /^(\d+):(.+)$/.exec(value) ?? usage(`'${value}' does not say to which post it belongs: write 1:${value}`);
      if (Number(n) < 1 || Number(n) > texts.length) usage(`there is no post ${n}: the thread has ${texts.length}`);
      return { n: Number(n), file: file as string };
    });
    const empty = texts.findIndex((text, at) => !text && !media.some(({ n }) => n === at + 1));
    if (empty >= 0) usage(`post ${empty + 1} of the thread is empty`);
    const [rights, me] = await Promise.all([readRights(), account()]);
    const notes: string[] = [];
    const drafts = texts.map((text, at): Draft => {
      const checked = checkFiles(media.filter(({ n }) => n === at + 1).map(({ file }) => file), rights.longVideo);
      notes.push(...checked.notes);
      return { text, ...counted(text, rights, `post ${at + 1}`), files: checked.files };
    });
    const [first, ...rest] = drafts as [Draft, ...Draft[]];
    const { page, filled } = composer(first.text);
    const steps = [
      ...open(page, me),
      `Post 1: ${compare(first.text, filled).replace("`text` above", "`text` of post 1")}`,
      ...attach(first.files).map((step) => step.replace("`files` above", "`files` of post 1")),
      ...rest.flatMap((draft, at) => [`Press 'Add another post' (the plus). In the new empty box ${draft.text ? `paste \`text\` of post ${at + 2}, unchanged` : "write nothing"}`, ...attach(draft.files).map((step) => step.replace("`files` above", `\`files\` of post ${at + 2}`))]),
      `Count the boxes: there must be ${drafts.length}, in this order. Then press 'Post all' once. ${SENT}`,
    ];
    return handBack({ what: "a thread", me, body: { posts: drafts.map((draft, at) => ({ n: at + 1, ...draftFields(draft) })) }, notes, page, steps, recipe: { filled, drafts: drafts as [Draft, ...Draft[]], button: "Post all" }, readBack: `${BIN} people posts me --limit ${drafts.length + 2} --full --fresh` });
  },
});

const who = (target: Target): string => handle(authorOf(target.post));
const aboutPost = (id: string, target: Target): Output => ({ id, by: who(target), text: brief(target.post, 200), url: postUrl(id, who(target).startsWith("@") ? who(target).slice(1) : "i") });
/** The id under which X keeps a post: a repost in a list stands for the post it shares. */
const original = (given: string, target: Target): string => {
  const shared = repostedIn(target.post);
  return shared ? usage(`${given} is a repost: use the id of the post itself, ${str(shared.rest_id)}`) : given;
};
const POST = { name: "post", desc: "The post's id or link", required: true };

const quote = defineHandOver({
  spec: {
    path: "write quote",
    needs: ["text"],
    summary: "Quote a post with an own text: checks the post, the text and the files and prints the exact steps for a browser",
    positionals: [POST],
    flags: [...TEXT, MEDIA],
    notes: [COUNTING, "Without a text of its own it is a repost: `react repost`"],
    examples: [`${BIN} write quote 1000000000000000001 --text 'Worth reading'`],
  },
  plan: async (parsed) => {
    const given = postId(parsed.positionals[0] ?? "");
    const text = textOf(parsed, true);
    const [target, rights, me] = await Promise.all([look(given), readRights(), account()]);
    const id = original(given, target);
    const media = checkFiles(flagList(parsed, "media"), rights.longVideo);
    if (target.limited.includes("QuoteTweet") || (dict(authorOf(target.post).privacy).protected === true && who(target) !== me)) fail("FORBIDDEN", `X does not let ${me} quote post ${id} by ${who(target)}`, ["A link to it can stand in a post of its own"]);
    const draft = { text, ...counted(text, rights), files: media.files };
    const { page, filled } = composer(text, { quote_tweet_id: id });
    return handBack({
      what: "a quote",
      me,
      about: { quotes: aboutPost(id, target) },
      body: draftFields(draft),
      notes: media.notes,
      page,
      steps: [...open(page, me), `Below the text box a frame shows the post of ${who(target)}; it is empty at first, wait until its text is there. If there is no frame: open ${postUrl(id)}, press the button with the two arrows under the post and choose 'Quote'`, compare(draft.text, filled), ...attach(draft.files), SEND],
      recipe: { filled, drafts: [draft], shows: who(target), button: "Post" },
      readBack: `${BIN} people posts me --limit 3 --full --fresh`,
    });
  },
});

const comment = defineHandOver({
  spec: {
    path: "write comment",
    needs: ["text"],
    summary: "Comment on a post or answer a comment: checks the post, the text and the files and prints the exact steps for a browser",
    positionals: [{ ...POST, desc: "The id or link of the post or comment to answer" }],
    flags: [...TEXT, MEDIA],
    notes: [COUNTING, "The author of the post is told of a comment"],
    examples: [`${BIN} write comment 1000000000000000001 --text 'Thank you'`],
  },
  plan: async (parsed) => {
    const given = postId(parsed.positionals[0] ?? "");
    const files = flagList(parsed, "media");
    const text = textOf(parsed, files.length === 0);
    const [target, rights, me] = await Promise.all([look(given), readRights(), account()]);
    const id = original(given, target);
    const media = checkFiles(files, rights.longVideo);
    if (target.limited.includes("Reply")) fail("FORBIDDEN", `X does not let ${me} answer post ${id}: ${who(target)} limited who can reply`, [`\`${BIN} write quote ${id} --text '<text>'\` may be possible`]);
    const draft = { text, ...counted(text, rights), files: media.files };
    const { page, filled } = composer(text, { in_reply_to: id });
    return handBack({
      what: "a comment",
      me,
      about: { answers: aboutPost(id, target) },
      body: draftFields(draft),
      notes: media.notes,
      page,
      steps: [...open(page, me), `The window shows the post of ${who(target)} and below it 'Replying to ${who(target)}'; both come a few seconds after the window, wait for them. If they do not come: open ${postUrl(id)} and click the box 'Post your reply' under the large post`, compare(draft.text, filled), ...attach(draft.files), `Press 'Reply' in the window once. ${SENT}`],
      recipe: { filled, drafts: [draft], shows: who(target), button: "Reply" },
      readBack: `${BIN} people replies me --limit 3 --full --fresh`,
    });
  },
});

const remove = defineChange(api, {
  spec: {
    path: "write delete",
    summary: "Delete an own post or comment, for good",
    positionals: [{ ...POST, desc: "The id or link of the own post or comment" }],
    notes: ["There is no undo. To keep a copy first: `post <id>` and `post download <id>`", "Only a post of the signed-in account; the answers of other people to it stay", "A repost is not deleted but undone: `react unrepost`"],
    examples: [`${BIN} write delete 1000000000000000001 --dry-run`, `${BIN} write delete 1000000000000000001`],
  },
  plan: async (parsed) => {
    const id = postId(parsed.positionals[0] ?? "");
    const [target, me] = await Promise.all([look(id), account()]);
    original(id, target);
    if (who(target).toLowerCase() !== me.toLowerCase()) fail("FORBIDDEN", `post ${id} is by ${who(target)}, not by ${me}: only an own post can be deleted`);
    const named = naming(id, target.post, 200);
    return {
      target: named,
      effect: "delete it",
      undo: noWayBack("X has no way to bring a deleted post back"),
      operation: "write-delete",
      input: { body: variables("deleteTweetMutation", { tweetId: id }) },
      done: `deleted post ${id}`,
      first: { post: "there" },
      read: async (): Promise<State> => ({ post: (await findPost((input) => api.call("write-post", input), id)).post ? "there" : "gone" }),
      settle: true,
      check: `${BIN} people posts me --limit 5 --fresh`,
      help: [],
    };
  },
});

const write: Group = { name: "write", summary: "Check a post (also with a poll, for a community, or with a limit on who can reply), a thread, a quote or a comment and get the exact steps to post it in a browser; delete own posts", kind: "write", subcommands: { post, thread, quote, comment, delete: remove } };
export default write;
