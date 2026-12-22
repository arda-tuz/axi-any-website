import { asOf, cursorView, dict, downloadAll, flagBool, flagInt, flagString, formatBytes, head, mapLimit, moves, num, pageFlags, pagePaging, place, plural, str, usage, view, type Action, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { OPEN_PERSON, OPEN_POST, postMoves, postPage, postTabs } from "../../around.ts";
import { resolve } from "node:path";
import { authorOf, called } from "../../format.ts";
import { hasMedia, look, looked } from "../../look.ts";
import { isMine } from "../../person.ts";
import { site } from "../../site.ts";
import { variables } from "../../graphql.ts";
import { postId } from "../../names.ts";
import { noPost } from "../../one-post.ts";
import { pause } from "../../pace.ts";
import { limitAgain } from "../../place.ts";
import { peopleIn, personLines } from "../../people-list.ts";
import { ALL, chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { attached, editsOf, filesOf, quoteOf, wholePost, wholeRow, withheld, type File } from "../../post.ts";
import { talk, type Comment, type Place, type Talk } from "../../talk.ts";
import { searchInput } from "../../search.ts";
import { entriesIn, postIn, postsIn } from "../../timeline.ts";
import { reading, walk } from "../../walk.ts";
import { whole } from "../../whole.ts";
import { api, authorId, fillQuotes, onePost, readPage } from "./api.ts";

/** One post, completely: the shared `post.ts` prints it, `talk.ts` takes its page apart. */
const BIN = "x-axi";
const PAGE = 20;
const COMMENTS = 10;
/** Posts above the one asked for, printed in full in `post view`; the first one is always there. */
const ABOVE = 20;

const POST = { name: "post", desc: "The post's id or a link to it", required: true };

const placeRow = (at: Place): Output => (at.post ? wholeRow(at.post) : { id: at.id, by: "-", at: "-", text: `(${at.why || "X does not show this post"})`, attached: "-", replies: "-", reposts: "-", quotes: "-", likes: "-", views: "-", you: "-" });
const commentRow = (at: Comment, root: string): Output => {
  const { id, ...rest } = placeRow(at);
  return { id, level: at.level, answers: at.answers === root ? "post" : at.answers, ...rest };
};

const read: Command = {
  spec: {
    path: "post view",
    screen: "item",
    summary: "Read a post completely: every word, all attachments, what it quotes, its thread and its first comments",
    positionals: [{ ...POST, variadic: true }],
    flags: [{ name: "comments", type: "int", value: "<n>", desc: `How many comments to print below one post, each with the replies X shows below it (default ${COMMENTS}, 0 for none)` }],
    notes: [
      "One post costs one request, comments and thread included. Several posts are read alone, without their threads and comments",
      "Nothing is cut. Times are UTC. `level` 1 answers the post, 2 answers a comment; `answers` is the id of the comment it answers",
      "Reading a post here does not count as a view and marks nothing",
    ],
    examples: [`${BIN} post 1000000000000000001`, `${BIN} post https://x.com/sample_writer/status/1000000000000000001 --comments 30`, `${BIN} post view 1000000000000000001 1000000000000000002`],
  },
  run: async (parsed) => {
    const ids = [...new Set(parsed.positionals.map(postId))];
    const wanted = flagInt(parsed, "comments") ?? COMMENTS;
    if (wanted < 0) usage("--comments is 0 or more");
    if (ids.length > 1) {
      if (ids.length > 50) usage("at most 50 posts at a time");
      const posts = await mapLimit(ids, 4, async (id) => {
        const { post, why } = await onePost(id);
        return { id, why, post: post && (await fillQuotes(post)) };
      });
      return { ...head(view(plural(posts.length, "post"), "in the order you gave"), { page: postPage("<id>") }), open: OPEN_POST, posts: (await whole(posts)).map(({ id, why, post }): Output => (post ? wholePost(post) : { id, text: `(${why || "X does not show this post"})` })), ...moves([{ action: "open one of them with its thread and comments", command: OPEN_POST }]) };
    }
    const id = ids[0] as string;
    const page = talk(await readPage(id), id);
    if (!page.focal?.post) return noPost(id, page.focal?.why);
    // One request for every text on this view that X cut inside another post.
    const [post, above, below, comments] = (await whole([await fillQuotes(page.focal.post), page.above, page.below, page.comments])) as [Dict, Place[], Comment[], Comment[]];
    Object.assign(page, { above, below, comments });
    return { ...head(view(`post ${id} with its thread and first comments`, "in the order of the page"), { page: postPage(id), tabs: postTabs(id, "Post") }), ...aboveIt(page, id), post: wholePost(post), ...belowIt(page, id), ...firstComments(page, post, wanted), ...place(site, id), ...moves([...postMoves(post, { own: await isMine(post) }), ...further(page, post, id)]) };
  },
};

function aboveIt(page: Talk, id: string): Output {
  const { above } = page;
  if (!above.length) return {};
  const left = above.length - ABOVE;
  const rows = left > 0 ? [above[0] as Place, ...above.slice(-(ABOVE - 1))] : above;
  return { above: rows.map(placeRow), ...(left > 0 ? { above_left_out: `${left} posts after the first: \`${BIN} post thread ${id}\` prints the author's whole thread` } : {}) };
}

function belowIt(page: Talk, id: string): Output {
  if (!page.below.length) return {};
  return { thread_goes_on: page.below.map(placeRow), ...(page.belowMore ? { thread_is_longer: `run \`${BIN} post thread ${id}\` for all of it` } : {}) };
}

function firstComments(page: Talk, post: Dict, wanted: number): Output {
  const all = num(dict(post.counts).reply_count);
  // Whole conversations: a comment never loses the replies X printed below it.
  const heads = page.comments.filter((c) => c.level === 1).slice(0, wanted);
  const last = page.comments.indexOf(heads.at(-1) as Comment);
  const next = page.comments.findIndex((c, i) => i > last && c.level === 1);
  const rows = heads.length ? page.comments.slice(0, next === -1 ? undefined : next) : [];
  const more = Boolean(page.page.bottom || page.page.hidden || page.comments.length > rows.length) && !(page.page.ended && page.comments.length === rows.length);
  if (!rows.length) return { comments: wanted && !more ? "0 comments" : `not printed: X counts ${plural(all, "reply", "replies")}` };
  const nested = rows.filter((c) => c.level > 1).length;
  return {
    comments_shown: `${plural(rows.length - nested, "comment")}${nested ? ` and ${plural(nested, "nested reply", "nested replies")}` : ""}; X counts ${plural(all, "reply", "replies")} to this post${page.below.length ? ", the author's own next post among them" : ""}${more ? "; more below" : "; X shows no more"}`,
    comments: rows.map((at) => commentRow(at, str(post.rest_id))),
  };
}

/** What else there is to open from this post. */
function further(page: Talk, post: Dict, id: string): Action[] {
  const out: Action[] = [];
  const comment = page.comments.find((c) => c.level === 1);
  if (comment) out.push({ action: "open a comment as a post of its own", command: OPEN_POST });
  const quote = quoteOf(post)?.post;
  if (quote) out.push({ action: "open the quoted post", command: `${BIN} post ${str(quote.rest_id)}` });
  if (page.above.length || page.below.length) out.push({ action: "read the author's thread alone", command: `${BIN} post thread ${id}` });
  if (dict(dict(post.article).article_results).result) out.push({ action: "read the article", command: `${BIN} article ${id}` });
  if (editsOf(post).length > 1) out.push({ action: "see the earlier versions", command: `${BIN} post history ${id}` });
  if ([post, quote].some((p) => p && filesOf(p).length)) out.push({ action: "save the attachments", command: `${BIN} post download ${id} --out <folder>` });
  return out;
}

/** The thread of the post's author: the posts above it as far as they are the author's, the post, and all that follow. */
async function wholeThread(id: string): Promise<{ posts: Dict[]; before: number }> {
  let page = talk(await readPage(id), id);
  const focal = page.focal?.post;
  if (!focal) return noPost(id, page.focal?.why);
  const author = authorId(focal);
  const start = page.above.findLastIndex((at) => !at.post || authorId(at.post) !== author) + 1;
  const posts = new Map<string, Dict>();
  for (const at of [...page.above.slice(start), page.focal as Place, ...page.below]) if (at.post) posts.set(at.id, at.post);
  let cursor = page.belowMore;
  while (cursor) {
    await pause();
    page = talk(await readPage(id, cursor), id);
    const before = posts.size;
    // The rest of the thread comes as one group that extends the first.
    for (const at of page.comments) if (at.post && authorId(at.post) === author) posts.set(at.id, at.post);
    cursor = posts.size === before ? undefined : page.more[0]?.cursor;
  }
  return { posts: [...posts.values()], before: start };
}

const thread: Command = {
  spec: {
    path: "post thread",
    screen: "list",
    summary: "Read the whole thread of a post's author, from its first post to its last",
    positionals: [POST],
    notes: ["Any post of the thread will do. Posts of other people are left out; `post view` shows them", "Nothing is cut"],
    examples: [`${BIN} post thread 1000000000000000001`],
  },
  run: async (parsed) => {
    const id = postId(parsed.positionals[0] ?? "");
    const found = await wholeThread(id);
    const { before } = found;
    const posts = await whole(found.posts);
    const files = posts.flatMap(filesOf).length;
    return {
      ...head(view(`the thread around post ${id}`, "the author's posts from the first to the last"), { page: postPage(id), tabs: postTabs(id, "Thread") }),
      count: posts.length === 1 ? "1 post: the author wrote no thread here" : `${posts.length} posts: this is the whole thread`,
      ...(before ? { begins_as: `an answer: ${plural(before, "post")} above it, see \`${BIN} post ${str(posts[0]?.rest_id)}\`` } : {}),
      author: called(authorOf(posts[0] as Dict)),
      open: OPEN_POST,
      posts: posts.map((post, i) => {
        const { by, ...row } = wholeRow(post) as Record<string, unknown>;
        return { n: i + 1, ...row } as Output;
      }),
      ...(files ? { help: [`Run \`${BIN} post look ${id} --thread\` to look at ${plural(files, "attachment")}, \`${BIN} post download ${id} --thread --out <folder>\` to save ${files === 1 ? "it" : "them"}`] } : {}),
    };
  },
};

/** The files of a post and of everything it quotes. */
async function allFiles(post: Dict): Promise<File[]> {
  const out: File[] = [];
  for (let at: Dict | undefined = await fillQuotes(post); at; at = quoteOf(at)?.post) out.push(...filesOf(at));
  if (!out.some((file) => file.url === "-")) return out;
  // Inside a list or a quote X can leave the files of a video out; the post itself has them.
  return Promise.all(out.map(async (file) => {
    if (file.url !== "-") return file;
    const { post: itself } = await onePost(file.post);
    return (itself && filesOf(itself).find((f) => f.n === file.n)) ?? file;
  }));
}

const download: Command = {
  spec: {
    path: "post download",
    screen: { none: "it saves files; the post they belong to is `post view`" },
    summary: "Save every attachment of a post: pictures in original size, videos in the best quality",
    positionals: [{ ...POST, variadic: true }],
    flags: [
      { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" },
      { name: "thread", type: "boolean", desc: "The attachments of the author's whole thread" },
    ],
    notes: ["The attachments of a quoted post are saved too. Files are named <post id>-<n>", "A file that is there is kept; an interrupted download goes on where it stopped. manifest.json in the folder records what is what"],
    examples: [`${BIN} post download 1000000000000000001 --out ./media`, `${BIN} post download 1000000000000000001 --thread --out ./media`],
  },
  run: async (parsed) => {
    const ids = [...new Set(parsed.positionals.map(postId))];
    const out = resolve(flagString(parsed, "out") ?? ".");
    const posts = (await mapLimit(ids, 4, async (id) => {
      if (flagBool(parsed, "thread")) return (await wholeThread(id)).posts;
      const { post, why } = await onePost(id);
      return post ? [post] : noPost(id, why);
    })).flat();
    const files = [...new Map((await Promise.all(posts.map(allFiles))).flat().map((file) => [`${file.post}-${file.n}`, file])).values()];
    const name = ids.length === 1 ? `post ${ids[0]}` : plural(ids.length, "post");
    if (!files.length) return { view: view(`attachments of ${name}`), as_of: asOf(), files: `0 attachments: ${name} ${ids.length === 1 ? "has" : "have"} none`, help: [`Run \`${BIN} post ${ids[0]}\` to see what the post holds`] };
    const ready = files.filter((file) => file.url !== "-");
    const { rows, manifest } = ready.length ? await downloadAll(api.client(), ready.map((file) => ({ id: `${file.post}-${file.n}`, source: file.url, path: `${file.post}-${file.n}.${file.ext}` })), out) : { rows: [], manifest: "" };
    const of = (file: File): Output => ({ post: file.post, n: file.n, kind: file.kind, size: file.size, seconds: file.seconds });
    const saved = rows.map((row, i) => ({ path: resolve(out, row.path), status: row.status, bytes: row.bytes, ...of(ready[i] as File), ...(rows.some((r) => r.detail) ? { detail: row.detail ?? "-" } : {}) }));
    const streams = files.filter((file) => file.url === "-");
    const failed = rows.filter((row) => row.status === "failed").length + streams.length;
    if (failed) process.exitCode = 1;
    return {
      view: view(`attachments of ${name}`, "in the order of the post, then those of the quoted post"),
      as_of: asOf(),
      result: `${files.length - failed} of ${plural(files.length, "attachment")} on disk, ${formatBytes(rows.reduce((sum, row) => sum + row.bytes, 0))}${failed ? `; ${failed} failed` : ""}`,
      folder: out,
      files: saved.length ? saved : "none could be saved",
      ...(streams.length ? { without_a_file: streams.map((file) => `video ${file.n} of post ${file.post}: X gives no file for it, watch it in the page`) } : {}),
      ...(manifest ? { manifest } : {}),
      ...(rows.some((row) => row.status === "failed") ? { help: ["Run the same command again: it goes on where it stopped and keeps what is there"] } : {}),
    };
  },
};

const lookAt: Command = {
  spec: {
    path: "post look",
    screen: { none: "it makes pictures to open; the post they belong to is `post view`" },
    summary: "Look at the pictures and videos of posts: labelled sheets with all pictures and video frames, and the words said in the videos",
    positionals: [{ ...POST, variadic: true }],
    flags: [
      { name: "thread", type: "boolean", desc: "The pictures and videos of the author's whole thread" },
      { name: "frames", type: "int", value: "<n>", desc: "Frames per video (default 2 to 12, by its length)" },
      { name: "no-speech", type: "boolean", desc: "Only the pictures: saves about 5 s when a video has no subtitles of its own" },
    ],
    notes: [
      "Open the paths under `sheets` as pictures. Quoted posts are on them too. The files stay for a day",
      "Words come from X's own subtitles, else from the sound: written down on this computer, so names can be wrong",
      "One picture alone: small print is readable. For the original size: `post download`",
    ],
    examples: [`${BIN} post look 1000000000000000001`, `${BIN} post look 1000000000000000001 1000000000000000002 --no-speech`, `${BIN} post look 1000000000000000001 --frames 20`],
  },
  run: async (parsed) => {
    const ids = [...new Set(parsed.positionals.map(postId))];
    const frames = flagInt(parsed, "frames");
    if (frames !== undefined && (frames < 1 || frames > 60)) usage("--frames is 1 to 60");
    const posts = (await mapLimit(ids, 4, async (id) => {
      if (flagBool(parsed, "thread")) return (await wholeThread(id)).posts;
      const { post, why } = await onePost(id);
      return post ? [post] : noPost(id, why);
    })).flat();
    const without = posts.filter((post) => !hasMedia(post)).map((post) => str(post.rest_id));
    const seen = await look(await mapLimit(posts, 4, (post) => fillQuotes(post)), { speech: !flagBool(parsed, "no-speech"), itself: async (id) => (await onePost(id)).post, ...(frames === undefined ? {} : { frames }) });
    return { view: view(`pictures and videos of ${ids.length === 1 ? `post ${ids[0]}` : plural(ids.length, "post")}`, "in the order of the posts, tall ones on sheets of their own"), as_of: asOf(), ...seen, ...(posts.length > 1 && without.length ? { nothing_to_see_on: without.join(", ") } : {}), help: [`Run \`${BIN} post download <id> --out <folder>\` to keep the files in full size`] };
  },
};

const quotes: Command = {
  spec: {
    path: "post quotes",
    screen: "list",
    summary: "List the posts that quote a post",
    positionals: [POST],
    flags: [{ name: "latest", type: "boolean", desc: "Newest first instead of the order of the page" }, ALL, ...shapeFlags(), ...pageFlags("20 posts")],
    notes: [LINK_NOTE, "X lists fewer quotes than it counts: deleted, protected and filtered ones are missing"],
    examples: [`${BIN} post quotes 1000000000000000001`, `${BIN} post quotes 1000000000000000001 --latest --limit 40`],
  },
  run: async (parsed) => {
    const id = postId(parsed.positionals[0] ?? "");
    const { limit, after } = pagePaging(parsed, 200);
    const latest = flagBool(parsed, "latest");
    const rawQuery = `quoted_tweet_id:${id} OR url:"status/${id}/video" OR url:"status/${id}/photo"`;
    const { full, fields, again } = shapeOf(parsed);
    const all = flagBool(parsed, "all");
    const read = await walk({ list: `quotes ${id}${latest ? " latest" : ""}`, limit, after, all, items: postsIn, ask: (cursor) => api.call("post-quotes", searchInput(rawQuery, latest ? "Latest" : "Top", cursor, "tdqt")) });
    // A search finds nothing for a post that does not exist, too: ask X for the post before saying "0 quotes".
    if (!read.rows.length && after === undefined) await exists(id);
    return postsView({
      name: "quotes",
      noun: "quote",
      view: view(`posts that quote ${id}`, latest ? "newest first" : "in the order of the page (X's choice)"),
      rows: chosen(await postLines(read.rows, full), fields),
      after,
      next: read.next,
      emptyScope: `of post ${id}`,
      page: postPage(id, "quotes"),
      tabs: postTabs(id, "Quotes"),
      open: OPEN_POST,
      moreCommand: `${BIN} post quotes ${id}${latest ? " --latest" : ""}${again}${limitAgain(limit, all)}`,
      extra: { ...reading(read, all), ...(await looked(parsed, read.rows)) },
      help: read.rows.length ? [] : [`Run \`${BIN} post ${id}\` to see how many X counts`],
    });
  },
};
const exists = async (id: string): Promise<void> => {
  const { post, why } = await onePost(id);
  if (!post) noPost(id, why);
};

const reposters: Command = {
  spec: {
    path: "post reposters",
    screen: "list",
    summary: "List the people who reposted a post",
    positionals: [POST],
    flags: [ALL, ...pageFlags("20 people")],
    notes: ["X lists fewer people than it counts: protected and suspended accounts are missing. A repost with words is a quote: see `post quotes`"],
    examples: [`${BIN} post reposters 1000000000000000001`, `${BIN} post reposters 1000000000000000001 --limit 100`],
  },
  run: async (parsed) => {
    const id = postId(parsed.positionals[0] ?? "");
    const { limit, after } = pagePaging(parsed, 400);
    const all = flagBool(parsed, "all");
    const read = await walk({ list: `reposters ${id}`, limit, after, all, items: peopleIn, ask: (cursor) => api.call("post-reposters", { body: variables("tweetRetweetersQuery", { tweetId: id, count: PAGE, cursor, enableRanking: true }) }) });
    if (!read.rows.length && after === undefined) await exists(id);
    return cursorView({
      name: "accounts",
      noun: "account",
      view: view(`people who reposted ${id}`, "in the order of the page (X's choice)"),
      rows: personLines(read.rows),
      after,
      next: read.next,
      emptyScope: `reposted ${id}`,
      page: postPage(id, "retweets"),
      tabs: postTabs(id, "Reposts"),
      open: OPEN_PERSON,
      moreCommand: `${BIN} post reposters ${id}${limitAgain(limit, all)}`,
      extra: reading(read, all),
      help: [`Run \`${BIN} post quotes ${id}\` for those who shared it with words of their own`],
    });
  },
};

const history: Command = {
  spec: {
    path: "post history",
    screen: "list",
    summary: "Show the versions of an edited post, the latest first",
    positionals: [POST],
    examples: [`${BIN} post history 1000000000000000001`],
  },
  run: async (parsed) => {
    const id = postId(parsed.positionals[0] ?? "");
    const versions = new Map<string, Dict>();
    let known = false;
    await walk({
      list: `history ${id}`,
      limit: undefined,
      after: undefined,
      all: true,
      toTheEnd: true,
      ask: async (cursor) => {
        const answer = dict(await api.call("post-history", { body: variables("tweetEditHistoryQuery", { tweetId: id, count: PAGE, cursor }) }));
        const result = dict(dict(answer.tweet_result_by_rest_id).result);
        known ||= str(result.__typename) !== "" && !withheld(result).startsWith("X does not show");
        return answer;
      },
      items: (page) =>
        entriesIn(page).flatMap(({ entry }) => {
          const version = postIn(entry);
          if (version) versions.set(str(version.rest_id), version);
          return version ? [{ id: str(version.rest_id) }] : [];
        }),
    });
    if (!versions.size && !known) return noPost(id);
    const rows = await whole([...versions.values()]);
    if (rows.length < 2) return { ...head(view(`versions of post ${id}`), { page: postPage(id, "history") }), versions: "0 earlier versions: this post was not edited", help: [`Run \`${BIN} post ${id}\` to read it`] };
    return {
      ...head(view(`versions of post ${id}`, "the latest first"), { page: postPage(id, "history"), tabs: postTabs(id, "Versions") }),
      count: plural(rows.length, "version"),
      open: OPEN_POST,
      versions: rows.map((post, i) => {
        const { at, text } = wholeRow(post) as { at: string; text: string };
        return { version: i === 0 ? "latest" : String(rows.length - i), id: str(post.rest_id), at, text, attached: attached(post) };
      }),
    };
  },
};

const post: Group = {
  name: "post",
  summary: "Read one post completely: text, attachments, quotes, poll, thread, comments, versions; look at its pictures and videos, save them",
  subcommands: { view: read, look: lookAt, thread, download, quotes, reposters, history },
  fallback: "view",
};
export default post;
