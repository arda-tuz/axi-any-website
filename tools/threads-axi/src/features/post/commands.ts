import { cursorView, dict, dicts, downloadAll, flagBool, flagInt, flagList, flagString, formatBytes, head, mapLimit, num, place, plural, str, usage, view, type Command, type Dict, type Group, type Output, moves } from "axi-site-kit";
import { resolve } from "node:path";
import { postMoves, postTabs } from "../../around.ts";
import { api as shared } from "../../api.ts";
import { whoWords } from "../../compose.ts";
import { attached, between, BIN, codeOf, communityOf, idOf, info, mine, nodes, OPEN_PERSON, OPEN_POST, pollOf, pollWords, postPage, postRow, quoted, reposted, short, textOf, when, who, type Row } from "../../format.ts";
import { defineList } from "../../listing.ts";
import { filesOf, look, type File } from "../../look.ts";
import { definePosts } from "../../posts.ts";
import { isMine, loadAny, POST } from "../../refs.ts";
import { site } from "../../site.ts";
import { below, ORDER, orderOf, REPLY_COLUMNS, replyRows } from "../../talk.ts";
import { ask } from "./api.ts";

/** One post, completely, with the page around it; who did something with it; its files. */
const REPLIES = 10;
const several = { ...POST, variadic: true };

const about = (post: Dict): Dict => info(post);
/** Everything the page shows of a post, nothing cut. */
export function whole(given: Dict, views?: number): Output {
  const post = reposted(given) ?? given;
  const share = dict(about(post).share_info);
  const poll = pollOf(post);
  const parts = num(dict(about(post).self_thread_info).self_thread_length);
  const row = postRow(given, true);
  return {
    id: idOf(post),
    by: `${who(dict(post.user))}${dict(post.user).is_verified ? ", verified" : ""}`,
    ...(between(dict(post.user)) === "-" ? {} : { you_and_the_author: between(dict(post.user)) }),
    at: when(post.taken_at),
    text: textOf(post) || "(no words)",
    ...(attached(post, true).length ? { has: attached(post, true) } : {}),
    ...(poll ? { poll: pollWords(poll) } : {}),
    ...(communityOf(post) ? { community: communityOf(post) } : {}),
    ...(parts > 1 ? { thread: `${parts} posts: \`${BIN} post thread ${idOf(post)}\`` } : {}),
    replies: row.replies,
    reposts: row.reposts,
    quotes: row.quotes,
    likes: row.likes,
    sent_on: typeof about(post).reshare_count === "number" ? about(post).reshare_count : "-",
    ...(views === undefined ? {} : { views }),
    who_can_reply: whoWords(about(post).reply_control).replace(/^following$/, "following (whom the author follows)"),
    ...(about(post).is_reply_approval_enabled ? { replies_wait_for_a_yes: "yes: others see a reply only after the author let it through" } : {}),
    you: mine(post),
    note: row.note,
    link: postPage(post),
    ...(share.reposted_post ? { reposted_by: who(dict(given.user)) } : {}),
  };
}

async function above(id: string): Promise<Dict[]> {
  const posts = nodes(dict(about(dict((await ask("post-above", { postID: id })).media)).containing_thread).posts);
  const at = posts.findIndex((post) => str(post.pk) === id);
  return at < 0 ? posts : posts.slice(0, at);
}

const read: Command = {
  spec: {
    path: "post view",
    screen: "item",
    summary: "Read a post completely: every word, all that hangs on it, the posts above it, the author's thread and the first replies",
    positionals: [several],
    flags: [ORDER, { name: "replies", type: "int", value: "<n>", desc: `How many replies to print, each with what Threads shows below it (default ${REPLIES}, 0 for none)` }],
    notes: ["Several posts at once are read alone, without what stands around them", "Reading a post here does not count as a view"],
    examples: [`${BIN} post DhOS5QrG8t5`, `${BIN} post view https://www.threads.com/@openai/post/DhOS5QrG8t5 --replies 30`],
  },
  run: async (parsed) => {
    const given = [...new Set(parsed.positionals)];
    if (given.length > 1) {
      if (given.length > 50) usage("at most 50 posts at a time");
      const posts = await mapLimit(given, 6, async (one) => whole((await loadAny(one)).post));
      return { ...head(view(plural(posts.length, "post"), "in the order you gave"), { page: `${site.origin}/@<name>/post/<id>` }), open: OPEN_POST, posts, ...moves([{ action: "open one of them with its thread and replies", command: OPEN_POST }]) };
    }
    const wanted = flagInt(parsed, "replies") ?? REPLIES;
    if (wanted < 0) usage("--replies is 0 or more");
    const { post, id, code, archived } = await loadAny(given[0]);
    const isReply = Boolean(about(post).is_reply);
    const [before, after, views, own] = await Promise.all([isReply || num(dict(about(post).self_thread_info).self_thread_length) > 1 ? above(id) : [], below(id, orderOf(parsed), Math.max(10, wanted)), ask("post-views", { postID: id }).then((answer) => num(about(dict(answer.media)).impression_count) || undefined), isMine(post)]);
    const rows = [...replyRows(after.pinned, true, "pinned by the author"), ...replyRows(after.replies, true)];
    const heads = rows.filter((row) => row.level === 1).slice(0, wanted);
    const next = rows.findIndex((row, i) => i > rows.indexOf(heads.at(-1) as Row) && row.level === 1);
    const shown = heads.length ? rows.slice(0, next < 0 ? undefined : next) : [];
    const more = shown.length < rows.length || Boolean(dict(after.replies.page_info).has_next_page);
    return {
      ...head(view(`post ${code} with what stands around it`, "in the order of the page"), { page: postPage(post), tabs: postTabs(code, "Post") }),
      ...(before.length ? { above: before.map((one) => postRow(one, true)) } : {}),
      ...(archived ? { archived: "it stands in your archive: only you see it, and Threads shows nothing around it" } : {}),
      post: whole(post, views),
      ...(after.own.length ? { author_goes_on: after.own.map((one) => postRow(one, true)) } : {}),
      ...(shown.length
        ? { replies_shown: `${plural(heads.length, "reply", "replies")}${shown.length > heads.length ? ` and ${shown.length - heads.length} below them` : ""}; Threads counts ${num(about(post).direct_reply_count)}${more ? `; more: \`${BIN} comments list ${code}\`` : ""}`, open: OPEN_POST, replies: shown }
        : { replies: more ? `not printed; Threads counts ${num(about(post).direct_reply_count)}: \`${BIN} comments list ${code}\`` : "0 replies" }),
      ...(after.unavailable ? { not_shown: "Threads says that some replies are not available" } : {}),
      ...place(site, code),
      ...postMoves(post, own, archived),
    };
  },
};

/** The author's thread around a post, from its first post to its last. */
async function thread(given = ""): Promise<{ code: string; posts: Dict[]; focal: Dict }> {
  const { post, id, code } = await loadAny(given);
  const author = str(dict(post.user).pk);
  const [before, after] = await Promise.all([above(id), below(id, "TOP", 1)]);
  const start = before.findLastIndex((one) => str(dict(one.user).pk) !== author) + 1;
  return { code, focal: post, posts: [...before.slice(start), post, ...after.own] };
}
const readThread: Command = {
  spec: { path: "post thread", screen: "list", summary: "The whole thread of a post's author, from its first post to its last", positionals: [POST], notes: ["Any post of the thread will do. Nothing is cut"], examples: [`${BIN} post thread DhOS5QrG8t5`] },
  run: async (parsed) => {
    const { code, posts, focal } = await thread(parsed.positionals[0]);
    const files = posts.flatMap(filesOf).length;
    return cursorView({
      name: "posts",
      noun: "post",
      view: view(`the thread of ${who(dict(focal.user))} around post ${code}`, "first to last"),
      rows: posts.map((post, i) => ({ n: i + 1, ...postRow(post, true) })),
      total: posts.length,
      page: postPage(posts[0] as Dict),
      tabs: postTabs(code, "Thread"),
      open: OPEN_POST,
      moreCommand: `${BIN} post thread ${code}`,
      ...(files ? { help: [`Look at ${plural(files, "file")} at once: \`${BIN} post look ${code} --thread\``] } : {}),
    });
  },
};

const THREAD = { name: "thread", type: "boolean" as const, desc: "The files of the author's whole thread" };
const postsOf = async (given: string[], all: boolean): Promise<Dict[]> => (await mapLimit([...new Set(given)], 6, async (one) => (all ? (await thread(one)).posts : [(await loadAny(one)).post]))).flat();

const lookAt: Command = {
  spec: {
    path: "post look",
    screen: { none: "it makes pictures of the files; the post they belong to is `post view`" },
    summary: "See the pictures and videos of posts on labelled sheets, and read what is said in the videos",
    positionals: [several],
    flags: [THREAD, { name: "frames", type: "int", value: "<n>", desc: "Frames of each video (default: by its length)" }, { name: "no-speech", type: "boolean", desc: "Leave out what is said in the videos: only the sheets, which is faster" }],
    notes: ["What is said is written down on this computer: that takes from a third of the videos' length to all of it, and the first run fetches the model. With `--no-speech` it is a matter of seconds"],
    examples: [`${BIN} post look DhOS5QrG8t5`],
  },
  run: async (parsed) => {
    const frames = flagInt(parsed, "frames");
    if (frames !== undefined && (frames < 1 || frames > 60)) usage("--frames is 1 to 60");
    return look(await postsOf(parsed.positionals, flagBool(parsed, "thread")), { speech: !flagBool(parsed, "no-speech"), ...(frames ? { frames } : {}) });
  },
};
const download: Command = {
  spec: {
    path: "post download",
    screen: { none: "it saves files; the post they belong to is `post view`" },
    summary: "Save every picture and video of posts, in the best quality Threads gives",
    positionals: [several],
    flags: [THREAD, { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }],
    notes: ["Files are named `<post id>-<n>`; those of a quoted post are saved too. A file that is there is kept", "manifest.json in the folder says what is what"],
    examples: [`${BIN} post download DhOS5QrG8t5 --out ./media`],
  },
  run: async (parsed) => save(await postsOf(parsed.positionals, flagBool(parsed, "thread")), flagString(parsed, "out")),
};
/** Also for `people download`. */
export async function save(posts: Dict[], folder = "."): Promise<Output> {
  const out = resolve(folder);
  const files = [...new Map(posts.flatMap(filesOf).map((file) => [file.file, file])).values()];
  if (!files.length) return { files: "0 files: there is no picture or video on these posts", folder: out };
  const { rows, manifest } = await downloadAll(shared.client(), files.map((file: File) => ({ id: file.file, source: file.url, path: file.file })), out);
  return {
    folder: out,
    count: plural(rows.length, "file"),
    files: rows.map((row) => {
      const file = files.find((one) => one.file === row.id) as File;
      return { file: row.path, post: file.post, by: file.by, kind: file.kind, size: formatBytes(row.bytes), shows: file.alt || "-", state: row.detail ? `${row.status}: ${row.detail}` : row.status };
    }),
    manifest,
  };
}

/** Threads' panel "Post activity" gives one part of each list, and counts more than it names. */
const activity = (path: "likers" | "reposters", tab: string, name: "Likes" | "Reposts", summary: string, count: (post: Dict) => unknown): Command =>
  defineList(
    { path: `post ${path}`, summary, name: "people", noun: "person", nouns: "people", per: "all that Threads names", columns: ["name", "at", "private", "you"], positionals: [POST], examples: [`${BIN} post ${path} DhOS5QrG8t5`] },
    async (parsed) => {
      const { id, code, post } = await loadAny(parsed.positionals[0]);
      return {
        list: `post ${path} ${id}`,
        view: view(`${name.toLowerCase()} of post ${code}`, "newest first"),
        ask: () => ask("post-activity", { post_id: id, sort_type: "default", tab_type: tab }),
        rows: (answer) => nodes(answer.feedback_hub_tab_items).map((row) => {
          const person = dict(row.actor);
          return { id: `@${str(person.username)}`, name: str(dict(row.extra).context, "-"), at: when(row.timestamp), private: person.text_post_app_is_private ? "yes" : "no", you: between(person) };
        }),
        total: () => num(count(post)),
        page: postPage(post),
        tabs: postTabs(code, name),
        open: OPEN_PERSON,
        command: `${BIN} post ${path} ${code}`,
      };
    },
  );
const quotes = defineList(
  { path: "post quotes", summary: "The posts that quote a post", name: "posts", noun: "post", per: "all that Threads names", columns: ["by", "name", "at", "text", "you"], positionals: [POST], examples: [`${BIN} post quotes DhOS5QrG8t5`] },
  async (parsed, full) => {
    const { id, code, post } = await loadAny(parsed.positionals[0]);
    return {
      list: `post quotes ${id}`,
      view: view(`quotes of post ${code}`, "newest first"),
      ask: () => ask("post-activity", { post_id: id, sort_type: "default", tab_type: "quote" }),
      rows: (answer) => nodes(answer.feedback_hub_tab_items).map((row) => ({ id: codeOf(str(row.pk)), by: `@${str(dict(row.actor).username)}`, name: str(dict(row.extra).context, "-"), at: when(row.timestamp), text: short(dict(row.extra).content, full), you: between(dict(row.actor)) })),
      total: () => num(info(post).quote_count),
      page: postPage(post),
      tabs: postTabs(code, "Quotes"),
      open: OPEN_POST,
      command: `${BIN} post quotes ${code}`,
    };
  },
);

const post: Group = {
  name: "post",
  summary: "One post completely, its thread, its files, and who liked, reposted or quoted it",
  subcommands: {
    view: read,
    thread: readThread,
    look: lookAt,
    download,
    likers: activity("likers", "like", "Likes", "Who liked a post", (one) => one.like_count),
    reposters: activity("reposters", "repost", "Reposts", "Who reposted a post", (one) => info(one).repost_count),
    quotes,
  },
  fallback: "view",
};
export default post;
