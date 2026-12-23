import { dict, flagBool, num, view, type Command, type Group } from "axi-site-kit";
import { postTabs } from "../../around.ts";
import { ask as askShared } from "../../api.ts";
import { BIN, info, nextOf, nodes, OPEN_POST, postName, postPage, postRow } from "../../format.ts";
import { defineList, repeat } from "../../listing.ts";
import { loadPost, POST } from "../../refs.ts";
import { ORDER, orderOf, REPLY_COLUMNS, replyRows } from "../../talk.ts";
import { ask } from "./api.ts";

/** All replies to a post. Threads gives them in parts, each reply with the first ones below it. */
const list: Command = defineList(
  {
    path: "comments list",
    summary: "The replies to a post, each with the ones Threads shows below it",
    name: "replies",
    noun: "reply",
    nouns: "replies",
    per: "about 20 replies",
    columns: REPLY_COLUMNS,
    more: ["reposts", "quotes"],
    positionals: [POST],
    flags: [ORDER],
    notes: ["`level` 1 answers the post; `answers` names the reply that a deeper one answers. A reply with more replies than are shown is a post: `comments list <its id>`"],
    examples: [`${BIN} comments DhOS5QrG8t5`, `${BIN} comments list DhOS5QrG8t5 --order recent --all --full`],
  },
  async (parsed, full) => {
    const { id, code, post } = await loadPost(parsed.positionals[0]);
    const order = orderOf(parsed);
    return {
      list: `comments ${id} ${order}`,
      view: view(`replies to ${postName(post)}`, order === "TOP" ? "as Threads ranks them" : "newest first"),
      ask: (cursor) => (cursor ? ask("comments-next", { after: cursor, filterType: null, first: 20, postID: id, prioritizedReplyID: null, sortOrder: order }) : askShared("post-below", { postID: id, first: 20, sortOrder: order })),
      rows: (answer) => {
        const below = info(dict(answer.media));
        return [...replyRows(below.pinned_replies, full, "pinned by the author"), ...replyRows(below.direct_replies, full)];
      },
      next: (answer) => nextOf(info(dict(answer.media)).direct_replies),
      page: `${postPage(post)}${order === "RECENT" ? "?sort_order=recent" : ""}`,
      tabs: postTabs(code, "Replies"),
      open: OPEN_POST,
      command: `${BIN} comments list ${code}${repeat(parsed, ["order"])}`,
      emptyScope: num(info(post).direct_reply_count) ? "that Threads shows you here" : "to this post",
      counted: (rows) => ({ got: rows.filter((row) => row.level === 1).length, counts: num(info(post).direct_reply_count), of: "direct replies" }),
      extra: (answer) => {
        // The author's own next posts stand between the post and the replies, and are no replies of somebody.
        const own = nodes(dict(info(dict(answer.media)).self_thread).posts).map((one) => postRow(one, full));
        return { threads_counts: `${num(info(post).direct_reply_count)} direct replies`, ...(own.length ? { author_goes_on: own.map(({ id, at, text, has }) => ({ id, at, text, has })) } : {}) };
      },
      help: [`Answer one: \`${BIN} write comment <id> --text "<text>"\``],
    };
  },
);
const comments: Group = { name: "comments", summary: "The replies to a post, to the last one", subcommands: { list }, fallback: "list" };
export default comments;
