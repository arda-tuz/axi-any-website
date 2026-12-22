import { asOf, dict, downloadAll, fail, flagString, formatBytes, head, mapLimit, moves, num, place, plural, str, usage, view, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { postTabs } from "../../around.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { called, postUrl, when } from "../../format.ts";
import { site } from "../../site.ts";
import { postId } from "../../names.ts";
import { noPost } from "../../one-post.ts";
import { api, embedded, readArticle } from "./api.ts";
import { markdown, mediaIn, postsInside, type Embedded } from "./markdown.ts";

/** Articles: long texts with headings, pictures, tables and posts inside. */
const BIN = "x-axi";
const POST = { name: "post", desc: "The id of the article's post or a link to it", required: true };
/** Above this, a file that can be read in parts serves better than one answer. */
const LONG = 30_000;

interface Whole {
  id: string;
  article: Dict;
  posts: Embedded;
  /** Its title, author and times. */
  about: Dict;
}
/** An article has two links: `/<name>/article/<post id>`, and `/i/article/<another id>`, which names no post. */
function articleId(given: string): string {
  if (/\/i\/article\/\d+/.test(given)) return usage("this link carries the article's inner id, not the id of its post", ["Open the post that shows the article and give its id or link"]);
  return postId(given.replace(/(\/\w+)\/article\/(?=\d)/, "$1/status/"));
}

async function whole(given: string): Promise<Whole> {
  const id = articleId(given);
  const { found, author, title, article } = await readArticle(id);
  if (!found) return noPost(id);
  if (!article && title) return fail("FORBIDDEN", `post ${id} carries the article '${title}', but X does not give its text to this account`, [`Run \`${BIN} post ${id}\` for the post`]);
  if (!article) return fail("NOT_FOUND", `post ${id} is not an article`, [`Run \`${BIN} post ${id}\` to read it`]);
  const ids = postsInside(article);
  const posts: Embedded = new Map((await mapLimit(ids, 3, embedded)).map((read, i) => [ids[i] as string, read]));
  const times = dict(article.metadata);
  const [published, changed] = [num(times.first_published_at_secs), num(times.modified_at_secs)];
  const files = mediaIn(article);
  const about = {
    id,
    url: postUrl(id, str(dict(author.core).screen_name) || "i"),
    title: str(article.title),
    by: called(author),
    published: published ? when(published * 1000) : "-",
    ...(changed > published ? { changed: when(changed * 1000) } : {}),
    holds: `${files.length ? plural(files.length, "picture or video", "pictures and videos") : "no pictures"}, ${plural(ids.length, "embedded post")}`,
  };
  return { id, article, posts, about };
}

const read: Command = {
  spec: {
    path: "article view",
    screen: "item",
    summary: "Read an article in full, as Markdown: headings, lists, quotes, tables, code, links, pictures, embedded posts",
    positionals: [POST],
    notes: ["Nothing is cut. An embedded post is printed as a quote with its whole text and attachments: one more request for each", "The post itself with its counts and comments: `post view`, `comments list`"],
    examples: [`${BIN} article 1000000000000000001`],
  },
  run: async (parsed) => {
    const { id, article, posts, about } = await whole(parsed.positionals[0] ?? "");
    const files = mediaIn(article);
    const text = markdown(article, posts);
    return {
      ...head(view(`article of post ${id}`, "the whole text as Markdown"), { page: about.url as string, tabs: postTabs(id, "Article") }),
      article: { ...about, characters: [...text].length, ...(files[0]?.kind === "cover" ? { cover: files[0].url } : {}) },
      text: text || "(the article has no text)",
      ...place(site, id),
      ...moves([
        { action: files.length ? `save the text and ${plural(files.length, "picture or video", "pictures and videos")}` : "save the text", command: `${BIN} article download ${id} --out <folder>` },
        { action: "like, bookmark, comment: open its post", command: `${BIN} post ${id}` },
      ]),
      ...(text.length > LONG ? { help: [`Run \`${BIN} article download ${id} --out <folder>\` to get this text as a file that can be read in parts`] } : {}),
    };
  },
};

const download: Command = {
  spec: {
    path: "article download",
    screen: { none: "it saves files; the article itself is `article view`" },
    summary: "Save an article: the text as a Markdown file, and its cover, pictures and videos beside it",
    positionals: [POST],
    flags: [{ name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }],
    notes: ["The text is <post id>.md and shows the saved pictures, <post id>-<n>; 0 is the cover", "A file that is there is kept; an interrupted download goes on where it stopped. manifest.json records the pictures"],
    examples: [`${BIN} article download 1000000000000000001 --out ./article`],
  },
  run: async (parsed) => {
    const out = resolve(flagString(parsed, "out") ?? ".");
    const { id, article, posts, about } = await whole(parsed.positionals[0] ?? "");
    const files = mediaIn(article);
    const named = (n: number, ext: string): string => `${id}-${n}.${ext}`;
    const ready = files.filter((file) => file.url !== "-");
    const { rows, manifest } = ready.length ? await downloadAll(api.client(), ready.map((file) => ({ id: `${id}-${file.n}`, source: file.url, path: named(file.n, file.ext) })), out) : { rows: [], manifest: "" };
    const lost = rows.filter((row) => row.status === "failed").length;
    const cover = files[0]?.kind === "cover" && files[0].url !== "-" ? `![cover](${named(0, files[0].ext)})\n\n` : "";
    const text = `# ${about.title}\n\n${about.by}, ${about.published} UTC\n${about.url}\n\n${cover}${markdown(article, posts, (file) => (file.url === "-" ? "-" : named(file.n, file.ext)))}\n`;
    const path = join(out, `${id}.md`);
    mkdirSync(out, { recursive: true });
    const there = existsSync(path) ? readFileSync(path, "utf8") : undefined;
    if (there === undefined) writeFileSync(path, text);
    const status = there === undefined ? "downloaded" : there === text ? "exists" : "exists, with another text: kept; delete it to save the article as it is now";
    const failed = lost + files.length - ready.length;
    if (failed) process.exitCode = 1;
    return {
      view: view(`files of the article of post ${id}`, "the text, then its pictures in the order of the text"),
      as_of: asOf(),
      article: about as Output,
      result: `the text and ${files.length - failed} of ${plural(files.length, "picture or video", "pictures and videos")} on disk, ${formatBytes(Buffer.byteLength(there ?? text) + rows.reduce((sum, row) => sum + row.bytes, 0))}${failed ? `; ${failed} failed` : ""}`,
      folder: out,
      text: { path, status, characters: [...(there ?? text)].length, lines: (there ?? text).split("\n").length - 1 },
      files: rows.length
        ? rows.map((row, i) => ({ path: resolve(out, row.path), status: row.status, bytes: row.bytes, n: ready[i]?.n, kind: ready[i]?.kind, size: ready[i]?.size, caption: ready[i]?.caption || "-", ...(lost ? { detail: row.detail ?? "-" } : {}) }))
        : "0 pictures and videos",
      ...(ready.length < files.length ? { without_a_file: `${files.length - ready.length}: X gives no file for them` } : {}),
      ...(manifest ? { manifest } : {}),
      ...(lost ? { help: ["Run the same command again: it goes on where it stopped and keeps what is there."] } : {}),
    };
  },
};

const article: Group = {
  name: "article",
  summary: "Read an article in full as Markdown, save it with its pictures",
  subcommands: { view: read, download },
  fallback: "view",
};
export default article;
