import { dict, dicts, flagString, str, usage, type Dict, type Group } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { defineChange, defineSwitch, type Subject } from "../../change.ts";
import { BIN, HOME, info, pollOf, pollWords, postName } from "../../format.ts";
import { definePosts } from "../../posts.ts";
import { loadPost, POST } from "../../refs.ts";
import { api, ask, input } from "./api.ts";

/** Like, repost, vote; and the list of the own likes. */
type Id = Parameters<typeof input>[0];
const reads = (now: (post: Dict) => boolean, make: (id: string, on: boolean) => ReturnType<typeof input>, refuse?: (post: Dict) => string) => async (given: string, on: boolean): Promise<Subject> => {
  const { id, code, post } = await loadPost(given);
  const no = on && !now(post) ? refuse?.(post) : "";
  if (no) usage(`${no}: ${postName(post)}`);
  return { target: postName(post), now: now(post), ref: code, check: `${BIN} post view ${code}`, input: make(id, on), again: async () => now((await loadPost(code)).post) };
};
const pair = <On extends Id, Off extends Id>(operations: [On, Off]): [Id, Id] => operations;

const [like, unlike] = defineSwitch(api, {
  on: "react like",
  off: "react unlike",
  state: "liked",
  summaries: ["Like a post or a reply", "Take a like back"],
  positional: POST,
  example: "DhOS5QrG8t5",
  notes: ["The author is told of a like"],
  operations: pair(["react-like", "react-unlike"]),
  read: reads((post) => Boolean(post.has_liked), (mediaID, on) => input(on ? "react-like" : "react-unlike", { mediaID, requestData: {} })),
});
const [repost, unrepost] = defineSwitch(api, {
  on: "react repost",
  off: "react unrepost",
  state: "reposted",
  summaries: ["Repost a post to your followers", "Undo a repost"],
  positional: POST,
  example: "DhOS5QrG8t5",
  notes: ["With words of your own it is a quote: `write quote`"],
  operations: pair(["react-repost", "react-unrepost"]),
  read: reads((post) => Boolean(dict(info(post).share_info).is_reposted_by_viewer), (mediaID, on) => (on ? input("react-repost", { containerModule: "ig_text_feed_permalink", mediaID }) : input("react-unrepost", { mediaID })), (post) => (dict(info(post).share_info).can_repost === false ? "Threads does not allow a repost of this post (its author's account is private, or the author limits it)" : "")),
});

const vote = defineChange(api, {
  spec: {
    path: "react vote",
    summary: "Vote in the poll of a post",
    positionals: [POST],
    flags: [{ name: "option", type: "string", value: "<n>", desc: "Which answer: its number in `post view`, or its words" }],
    needs: ["option"],
    notes: ["Threads has no way to take a vote back or change it"],
    examples: [`${BIN} react vote DhOS5QrG8t5 --option 2`],
  },
  plan: async (parsed) => {
    const option = flagString(parsed, "option")?.trim();
    const { id, code, post } = await loadPost(parsed.positionals[0]);
    const poll = pollOf(post);
    if (!poll) usage(`post ${code} has no poll`);
    const answers = dicts(poll.tallies).map((one) => str(one.text));
    const listed = answers.map((text, i) => `${i + 1} ${text}`).join(", ");
    const index = answers[Number(option) - 1] === undefined ? answers.findIndex((text) => text.toLowerCase() === option?.toLowerCase()) : Number(option) - 1;
    if (index < 0) usage(option ? `the poll has no answer '${option}'` : "--option is missing", [`Answers: ${listed}`]);
    if (poll.viewer_can_vote === false && typeof poll.viewer_vote !== "number") usage(`Threads does not let you vote in ${postName(post)}: your own poll, or it is closed to you`);
    if (poll.finished) usage(`the poll ended: ${pollWords(poll)}`);
    const state = (one: Dict): Record<string, string> => ({ vote: typeof pollOf(one)?.viewer_vote === "number" ? (answers[pollOf(one)?.viewer_vote as number] ?? "-") : "none" });
    const first = state(post);
    const chosen = answers[index] as string;
    if (first.vote !== "none" && first.vote !== chosen) usage(`you voted "${first.vote}" already, and Threads does not change a vote`);
    return {
      target: postName(post),
      effect: `vote "${chosen}"`,
      operation: "react-vote",
      input: input("react-vote", { containerModule: "ig_text_feed_permalink", postID: id, rankingInfoToken: null, voteIndex: index }),
      done: `voted "${chosen}"`,
      sets: { vote: chosen },
      first,
      read: async () => state((await loadPost(code)).post),
      settle: true,
      noop: () => (first.vote === chosen ? `voted "${chosen}" already` : undefined),
      check: `${BIN} post view ${code}`,
    };
  },
});

const likes = definePosts({ path: "react likes", summary: "The posts you liked", per: "about 10 posts", examples: [`${BIN} react likes --limit 30`] }, async () => ({
  list: "react likes",
  view: "posts you liked, newest like first",
  ask: (after) => ask("react-likes", { after, first: 10 }),
  from: (answer) => dict(answer.xdt_text_app_viewer).liked_media,
  page: `${HOME}/liked/`,
  tabs: homeTabs("Liked"),
  command: `${BIN} react likes`,
}));

const react: Group = { name: "react", summary: "Like, repost, vote, and the posts you liked", subcommands: { likes, like, unlike, repost, unrepost, vote }, fallback: "likes" };
export default react;
