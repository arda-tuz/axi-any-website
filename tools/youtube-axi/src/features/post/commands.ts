import { dict, dicts, fail, head, moves, place, str, view, type Command, type Dict, type Group, type Output, type PositionalSpec } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { BIN, short, watchPage } from "../../format.ts";
import { all, first, postItem, said } from "../../items.ts";
import { tabRow, word } from "../../listing.ts";
import { postPage, postScreen } from "../../post.ts";
import { postRef } from "../../refs.ts";
import { site } from "../../site.ts";
import { api } from "../comments/api.ts";

const POST: PositionalSpec = { name: "post", desc: "A post of a channel: the `id` that `channel posts` prints, or its address", required: true };
const VOTES: Record<string, string> = { LIKE: "liked", DISLIKE: "disliked", INDIFFERENT: "neither" };
interface Post {
  id: string;
  node: Dict;
}
async function postOf(given: string | undefined): Promise<Post> {
  const id = postRef(given);
  const node = first((await postScreen(id)).contents, "backstagePostRenderer");
  return node ? { id, node } : fail("NOT_FOUND", `YouTube shows no post ${id}`, [`The posts of a channel: \`${BIN} channel posts <channel>\``]);
}
const voteOf = (node: Dict): string => VOTES[str(node.voteStatus)] ?? "neither";
/** What the page's thumbs send: each has one act for pressing it and one for taking it back. */
const act = (node: Dict, thumb: "likeButton" | "dislikeButton", back: boolean): string =>
  str(first(dict(first(first(node.actionButtons, "commentActionButtonsRenderer")?.[thumb], "toggleButtonRenderer"))[back ? "toggledServiceEndpoint" : "defaultServiceEndpoint"], "performCommentActionEndpoint")?.action);

const read: Command = {
  spec: { path: "post view", screen: "item", summary: "One post of a channel completely: its words, pictures, video or poll, and your like", positionals: [POST], examples: [`${BIN} post view UgkxExamplePost000000000000000000000`, `${BIN} post view https://www.youtube.com/post/UgkxExamplePost000000000000000000000`] },
  run: async (parsed) => {
    const { id, node } = await postOf(parsed.positionals[0]);
    const item = postItem(node);
    const held = dict(node.backstageAttachment);
    const film = first(held, "videoRenderer");
    const poll = dict(held.pollRenderer);
    const pictures = [...all(held, "backstageImageRenderer")].map((one) => str(dicts(dict(one.image).thumbnails).at(-1)?.url)).filter(Boolean);
    const vote = voteOf(node);
    const by = item?.by_id || "-";
    // The list of posts holds this number, the page of a post does not: there it stands above the comments.
    const talk = said(first(first(node.actionButtons, "commentActionButtonsRenderer")?.replyButton, "buttonRenderer")?.text);
    const post: Output = {
      id,
      by: item?.by || "-",
      channel: by,
      when: item?.when || "-",
      likes: said(node.voteCount) || "0",
      ...(talk ? { comments: talk } : {}),
      you: vote === "neither" ? "neither liked nor disliked" : vote,
      text: said(node.contentText) || "(none)",
      ...(film ? { video: `${str(film.videoId)} "${said(film.title)}"`, plays_at: watchPage(str(film.videoId)) } : {}),
      ...(pictures.length ? { pictures } : {}),
      ...(poll.choices ? { poll: dicts(poll.choices).map((one) => ({ choice: said(one.text), share: said(one.votePercentage) || "-" })), votes: said(poll.totalVotes) } : {}),
    };
    return {
      ...head(view(`post ${id} of ${by}`), { page: postPage(id), tabs: tabRow("Post", [["Post", `post view ${id}`], ["Comments", `comments list ${id}`], ["All posts of the channel", `channel posts ${word(by)}`]]) }),
      post,
      ...place(site, id),
      ...moves([
        { action: "read its comments", command: `${BIN} comments list ${id}` },
        { action: "comment on it", command: `${BIN} comments add ${id} --text "<words>"` },
        vote === "neither" ? { action: "like it", command: `${BIN} post like ${id}` } : { action: `take your ${vote.slice(0, -1)} back`, command: `${BIN} post unlike ${id}` },
        ...(film ? [{ action: "open its video", command: `${BIN} video view ${str(film.videoId)}` }] : []),
      ]),
    };
  },
};
const vote = (path: "like" | "dislike" | "unlike", summary: string, state: string): Command =>
  defineChange(api, {
    spec: { path: `post ${path}`, summary, positionals: [POST], examples: [`${BIN} post ${path} UgkxExamplePost000000000000000000000`] },
    noDiff: "YouTube's answer says whether it took it, and its page shows the new state some seconds later",
    plan: async (parsed) => {
      const { id, node } = await postOf(parsed.positionals[0]);
      const now = voteOf(node);
      const action = act(node, path === "dislike" || (path === "unlike" && now === "disliked") ? "dislikeButton" : "likeButton", path === "unlike");
      return {
        target: `post ${id} by ${said(node.authorText)}: ${short(said(node.contentText), false, 80)}`,
        effect: `you: ${state}`,
        operation: "comment-act",
        input: { body: { actions: [action || fail("FORBIDDEN", `YouTube offers no '${path}' on post ${id}`)] } },
        sets: { you: state },
        first: { you: now },
        noop: () => (now === state ? `you: ${state} already` : undefined),
        after: (answer) => {
          const results = dicts(dict(answer).actionResults).map((one) => str(one.status));
          return { you: results.length && results.every((one) => one === "STATUS_SUCCEEDED") ? state : `YouTube says ${results.join(", ") || "nothing"}` };
        },
        done: state === "neither" ? "neither liked nor disliked now" : state,
        check: `${BIN} post view ${id}`,
        help: [`Undo: \`${BIN} post ${{ liked: "like", disliked: "dislike" }[now] ?? "unlike"} ${id}\``],
      };
    },
  });

const post: Group = {
  name: "post",
  summary: "One post of a channel: its words, pictures, poll, your like",
  subcommands: { view: read, like: vote("like", "Like a post", "liked"), dislike: vote("dislike", "Dislike a post", "disliked"), unlike: vote("unlike", "Take a like or a dislike of a post back", "neither") },
  fallback: "view",
};
export default post;
