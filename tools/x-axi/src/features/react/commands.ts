import { defineHandOver, dict, fail, flagBool, pageFlags, pagePaging, view, type Command, type Dict, type Group } from "axi-site-kit";
import { OPEN_POST, tabRow, X } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { COSTS } from "../../composer.ts";
import { authorOf, handle, postUrl } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { postId } from "../../names.ts";
import { readPost } from "../../one-post.ts";
import { myself } from "../../person.ts";
import { limitAgain } from "../../place.ts";
import { ALL, chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { naming } from "../../post.ts";
import { postsIn } from "../../timeline.ts";
import { reading, walk } from "../../walk.ts";
import { api } from "./api.ts";

/** The account's own mark on a post: like, repost, the undo of each, and the list of the likes. */
const BIN = "x-axi";
const POST = { name: "post", desc: "The post's id or link", required: true };

const look = async (id: string): Promise<Dict> => (await readPost((input) => api.call("react-post", input), id)).post;
type Mark = "liked" | "reposted";
const has = (post: Dict, mark: Mark): boolean => dict(post.perspective)[mark === "liked" ? "favorited" : "retweeted"] === true;
/** Read the mark, change it only when it differs, and read it back until X shows it. */
function reaction(name: string, summary: string, mark: Mark, on: boolean, write: { operation: "react-like" | "react-unlike" | "react-unrepost"; input: (tweetId: string) => Dict }, done: string, undo: (id: string) => string, notes: string[] = []): Command {
  return defineChange(api, {
    spec: { path: `react ${name}`, summary, positionals: [POST], notes, examples: [`${BIN} react ${name} 1000000000000000001`, `${BIN} react ${name} https://x.com/sample_writer/status/1000000000000000001`] },
    plan: async (parsed) => {
      const id = postId(parsed.positionals[0] ?? "");
      const before = await look(id);
      const state = (post: Dict): Record<string, string> => ({ [mark]: has(post, mark) ? "yes" : "no" });
      return {
        target: naming(id, before),
        effect: `${mark}: ${on ? "yes" : "no"}`,
        operation: write.operation,
        input: { body: write.input(id) },
        done,
        first: state(before),
        read: async () => state(await look(id)),
        settle: true,
        noop: () => (has(before, mark) === on ? `it is ${on ? "" : "not "}${mark}${on ? " already" : ""}` : undefined),
        check: `${BIN} post ${id}`,
        help: [undo(id)],
      };
    },
  });
}

const like = reaction("like", "Like a post", "liked", true, { operation: "react-like", input: (tweetId) => variables("FavoriteTweet", { tweetId, engagementRequest: null }) }, "liked", (id) => `Undo: \`${BIN} react unlike ${id}\``, ["The author is told of a like"]);
const unlike = reaction("unlike", "Take a like back", "liked", false, { operation: "react-unlike", input: (tweetId) => variables("likeButtonControlUnfavoriteMutation", { tweetId, engagementRequest: null }) }, "took the like back", (id) => `Undo: \`${BIN} react like ${id}\``, ["X allows 50 of these in 15 minutes"]);
const unrepost = reaction("unrepost", "Undo a repost", "reposted", false, { operation: "react-unrepost", input: (tweetId) => variables("retweetButtonUnretweetMutation", { tweetId }) }, "undid the repost", (id) => `To repost it again: \`${BIN} react repost ${id}\` says how`, ["Give the id of the post that was reposted, as the lists print it", "A quote is a post of its own: delete it instead"]);

/** The frame of one post in the page: no other one has a link to its id. */
const postIn = (id: string): string => `article:has(a[href*="/status/${id}"])`;

/** X refuses a repost that does not come from its page. The command says so, with everything a browser needs, and fails: nothing was reposted. */
const repost = defineHandOver({
  spec: {
    path: "react repost",
    summary: "Repost a post: X takes this from its own page only, so this reads the post and prints the steps for a browser",
    positionals: [POST],
    notes: ["Run it again afterwards to check: `outcome: no-op` means that the post is reposted"],
    examples: [`${BIN} react repost 1000000000000000001`],
  },
  plan: async (parsed) => {
    const id = postId(parsed.positionals[0] ?? "");
    const post = await look(id);
    const target = naming(id, post);
    if (has(post, "reposted")) return { already: "it is reposted already", target, help: [`Undo: \`${BIN} react unrepost ${id}\``] };
    const page = postUrl(id, handle(authorOf(post)).replace(/^@|^\(.*$/g, "") || "i");
    return {
      because: "not reposted: X takes a repost from its own page only",
      target,
      page,
      steps: [`Open ${page}`, "Under that post (not under a reply) press the button with the two arrows; its label ends in 'Repost', after the number of reposts ('0 reposts. Repost')", "In the small menu choose 'Repost' (not 'Quote')", "The arrows turn green, the label ends in 'Reposted' and the number is one higher", COSTS],
      recipe: [{ open: page }, { press: /\. Repost$/, within: postIn(id), why: "Opens the repost menu of the post" }, { press: "Repost", within: "[role=menu]", why: "Reposts the post" }, { there: /\. Reposted$/, within: postIn(id) }],
      readBack: `${BIN} react repost ${id}`,
    };
  },
});

const LIKES_PAGE = 20;
const likes: Command = {
  spec: {
    path: "react likes",
    screen: "list",
    kind: "read",
    summary: "List the posts you like, the newest like first",
    flags: [ALL, ...shapeFlags(), ...pageFlags(`${LIKES_PAGE} posts`)],
    notes: ["Likes are private: X shows nobody else's, so this takes no person", "X does not say when you liked a post: `at` is when it was written. Times are UTC", LINK_NOTE, `X gives ${LIKES_PAGE} per request and allows 50 requests in 15 minutes: --all of more than 1000 likes meets that limit, and prints where to go on`],
    examples: [`${BIN} react likes`, `${BIN} react likes --limit 50 --fields by,text`],
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, 1000);
    const all = flagBool(parsed, "all");
    const { full, fields, again } = shapeOf(parsed);
    const userId = (await myself()).id ?? fail("AUTH_REQUIRED", "X's start page gives no id of the signed-in account", [`Run \`${BIN} auth status\``]);
    const read = await walk({ list: "react likes", limit, after, all, items: postsIn, ask: (cursor) => api.call("react-likes", { body: variables("likesQuery", { userId, count: LIKES_PAGE, cursor }) }) });
    return postsView({
      name: "likes",
      noun: "liked post",
      view: view("posts you like", "the newest like first (not the order of the posts' own dates)"),
      rows: chosen(await postLines(read.rows, full), fields),
      ...(read.next === undefined && !read.open && !after ? { total: read.rows.length } : {}),
      after,
      next: read.next,
      page: `${X}/i/history/likes`,
      tabs: tabRow("Likes", [["Bookmarks", `${BIN} bookmarks`], ["Likes", `${BIN} react likes`]]),
      open: OPEN_POST,
      moreCommand: `${BIN} react likes${limitAgain(limit, all)}${again}`,
      extra: { ...reading(read, all), ...(await looked(parsed, read.rows)) },
      help: read.rows.length ? [`Run \`${BIN} react unlike <id>\` to take a like back`] : [],
    });
  },
};

const react: Group = { name: "react", summary: "Like and repost posts, undo both, and list the own likes", kind: "write", subcommands: { likes, like, unlike, repost, unrepost } };
export default react;
