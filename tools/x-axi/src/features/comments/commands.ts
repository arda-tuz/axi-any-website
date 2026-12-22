import { asOf, downloadAll, flagBool, flagList, flagString, formatBytes, head, noteRows, pageFlags, pagePaging, pickFields, plural, usage, view, type Command, type FlagSpec, type Group, type Output, type Parsed } from "axi-site-kit";
import { OPEN_POST, postPage, postTabs } from "../../around.ts";
import { resolve } from "node:path";
import { postId } from "../../names.ts";
import { keptNote, limitAgain } from "../../place.ts";
import { brief, filesOf, naming, quoteOf, translationOf, wholeRow, type File } from "../../post.ts";
import { OPEN } from "../../walk.ts";
import { whole } from "../../whole.ts";
import { api, SORTS, type Sort } from "./api.ts";
import { hiddenByAuthor, missingReplies, readComments, type Read, type Row } from "./read.ts";

/** The comments of a post, one by one, with their nested replies and everything that hangs on them. */
const BIN = "x-axi";
const POST = { name: "post", desc: "The post's id or a link to it; a comment is a post too", required: true };
const ORDER: Record<Sort, string> = { relevant: "X's order (most relevant first)", recent: "newest first", liked: "most liked first" };
const COLUMNS = ["level", "answers", "by", "at", "text", "attached", "replies", "reposts", "quotes", "likes", "views", "you", "shown_as", "translation"];

const READING: FlagSpec[] = [
  { name: "all", type: "boolean", desc: "Every comment and every nested reply to the last one, with what X hides as probable spam and what the author hid" },
  { name: "sort", type: "string", value: "<order>", desc: "relevant (default), recent, or liked", choices: Object.keys(SORTS) },
  { name: "hidden-by-author", type: "boolean", desc: "Only the comments that the author of the post hid" },
];

const row = (at: Row, root: string, extra: { label: boolean; translate: boolean }): Output => {
  const { id, ...whole } = at.post ? (wholeRow(at.post) as Record<string, unknown>) : { id: at.id, by: "-", at: "-", text: `(${at.why || "X does not show this post"})`, attached: "-", replies: "-", reposts: "-", quotes: "-", likes: "-", views: "-", you: "-" };
  return { id, level: at.level, answers: at.answers === root ? "post" : at.answers, ...whole, ...(extra.label ? { shown_as: at.section || "-" } : {}), ...(extra.translate ? { translation: (at.post && translationOf(at.post)?.text) || "-" } : {}) } as Output;
};

async function reading(parsed: Parsed): Promise<{ id: string; read: Read; sort: Sort; limit: number | undefined; all: boolean; hidden: boolean }> {
  const id = postId(parsed.positionals[0] ?? "");
  const { limit, after } = pagePaging(parsed, 1000);
  const [all, hidden, sort] = [flagBool(parsed, "all"), flagBool(parsed, "hidden-by-author"), (flagString(parsed, "sort") ?? "relevant") as Sort];
  if (hidden && (all || after || flagString(parsed, "sort"))) usage("--hidden-by-author is a list of its own: it goes with no other choice; --all has these comments too");
  if (!hidden) return { id, read: await readComments(id, { sort, after, limit, all }), sort, limit, all, hidden };
  const { rows, requests } = await hiddenByAuthor(id);
  return { id, read: { rows, requests, counted: 0, seen: rows.length, own: 0, unread: [] }, sort, limit, all, hidden };
}

/** How much of what X counts is printed, in plain words. */
function coverage(id: string, read: Read): Output {
  const { counted, seen, own } = read;
  const left = counted - own - seen;
  const by = (section: Row["section"]): number => read.rows.filter((r) => r.section === section).length;
  const parts = [["probable spam", "behind \"Show probable spam\""], ["hidden by the author", "hidden by the author of the post"]].flatMap(([section, said]) => (by(section as Row["section"]) ? [`${by(section as Row["section"])} ${said}`] : []));
  return {
    x_counts: `${plural(counted, "reply", "replies")} to post ${id}${own ? `, ${own} of them the author's own next post (\`${BIN} post thread ${id}\`)` : ""}`,
    printed: `${seen} of these ${counted - own} so far${parts.length ? `; in this output ${parts.join(", ")}` : ""}`,
    ...(read.next ? {} : read.open ? { end: OPEN } : { end: left > 0 ? `reached; X shows no more: ${left} that it counts ${left === 1 ? "is" : "are"} deleted, protected or withheld` : "reached" }),
  };
}

const list: Command = {
  spec: {
    path: "comments list",
    screen: "list",
    summary: "Read the comments of a post one by one, with their nested replies and attachments; --all reads to the end",
    positionals: [POST],
    flags: [
      ...READING,
      { name: "translations", type: "boolean", desc: "Add a column with X's own translation of comments in other languages" },
      { name: "fields", type: "list", value: "<a,b>", desc: "Only these columns (id and level are always there)", choices: COLUMNS, always: ["id", "level"] },
      ...pageFlags("about 20 comments with their replies"),
    ],
    notes: [
      "--limit counts rows, nested replies among them; when it ends inside a conversation, --after goes on there. No text is cut",
      "`level` 1 answers the post, 2 answers a comment, and so on; `answers` is the id of the comment it answers. Rows stand below what they answer",
      "`replies` is what X counts. Without --all a comment can have more replies than are printed: give its id to this command, or use --all",
      "X keeps probable spam apart in its own order only: with --sort recent or liked some of it is missing",
      "--all waits between its requests and opens every comment that has more replies: about 1 request per 10 comments and 1 per such comment, at most 150",
    ],
    examples: [`${BIN} comments 1000000000000000001`, `${BIN} comments 1000000000000000001 --all`, `${BIN} comments 1000000000000000001 --sort liked --limit 50 --fields by,text,likes`],
  },
  run: async (parsed) => {
    const { id, read, sort, limit, all, hidden } = await reading(parsed);
    const translate = flagBool(parsed, "translations");
    const fields = flagList(parsed, "fields");
    const label = read.rows.some((r) => r.section !== "") && !hidden;
    read.rows = await whole(read.rows);
    const rows = read.rows.map((r) => row(r, id, { label, translate }));
    const again = `${BIN} comments ${id}${all ? " --all" : ""}${sort === "relevant" ? "" : ` --sort ${sort}`}${all ? "" : limitAgain(limit)}${translate ? " --translations" : ""}${fields.length ? ` --fields ${fields.join(",")}` : ""}`;
    const open = all ? read.unread : missingReplies(read.rows).map((r) => r.id);
    const nested = read.rows.filter((r) => r.level > 1).length;
    const files = read.rows.reduce((sum, r) => sum + (r.post ? filesOf(r.post).length : 0), 0);
    const help = [
      ...(read.next ? [`Run \`${again} --after ${read.next}\` for the comments below`] : []),
      ...(read.next && !all ? [`Run \`${BIN} comments ${id} --all\` for every comment and reply, to the end`] : []),
      ...(open.length ? [`Run \`${BIN} comments <id> --all\` for the replies to one comment`] : []),
      ...(files ? [`Run \`${BIN} post download <id> --out <folder>\` for the ${files === 1 ? "attachment" : "attachments"} of one comment, \`${BIN} comments download ${id} --out <folder>\` for those of all`] : []),
      ...(rows.length ? [] : [`Run \`${BIN} post ${id}\` for the post itself`]),
    ];
    const quote = read.post && quoteOf(read.post);
    const what = hidden ? "comments hidden by the author" : "comments";
    const seen = view(`${what} of post ${id}`, hidden ? undefined : ORDER[sort]);
    const after = flagString(parsed, "after");
    noteRows(seen, rows, read.next ? `${again} --after ${read.next}` : undefined, { above: after ? again : undefined, after, next: read.next });
    return {
      ...head(seen, { page: postPage(id, hidden ? "hidden" : ""), tabs: postTabs(id, "Comments") }),
      ...(read.post ? { post: `${(wholeRow(read.post) as { by: string }).by}: ${brief(read.post, 160)}`, ...(quote ? { post_quotes: quote.post ? naming(quote.id, quote.post, 160) : `post ${quote.id} by ${quote.by}${quote.why ? ` (${quote.why})` : ""}` } : {}) } : {}),
      count: rows.length ? `${plural(rows.length - nested, "comment")} and ${plural(nested, "nested reply", "nested replies")} in this output` : `0 ${what}${flagString(parsed, "after") ? " below this place" : ""}`,
      ...(hidden ? {} : coverage(id, read)),
      ...(read.keptFrom ? { from_a_kept_page: keptNote(read.keptFrom) } : {}),
      ...(read.stopped ? { stopped_early: read.stopped } : {}),
      ...(open.length ? { replies_not_printed: `${plural(open.length, "comment")} ${open.length === 1 ? "has" : "have"} more replies: ${open.slice(0, 20).join(", ")}${open.length > 20 ? ", ..." : ""}` } : {}),
      ...(rows.length ? { open: OPEN_POST } : {}),
      comments: rows.length ? (fields.length ? pickFields(rows, fields, ["id", "level"]) : rows) : `0 ${what} of post ${id}`,
      ...(help.length ? { help } : {}),
    };
  },
};

const download: Command = {
  spec: {
    path: "comments download",
    screen: { none: "it saves files; the list they come from is `comments list`" },
    summary: "Save the attachments of the comments of a post: pictures in original size, videos in the best quality",
    positionals: [POST],
    flags: [...READING, ...pageFlags("about 20 comments with their replies"), { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }],
    notes: ["Reads the same comments as `comments list` with the same flags. Files are named <comment id>-<n>; files of quoted posts are not taken", "A file that is there is kept; an interrupted download goes on where it stopped. manifest.json in the folder records what is what"],
    examples: [`${BIN} comments download 1000000000000000001 --out ./media`, `${BIN} comments download 1000000000000000001 --all --out ./media`],
  },
  run: async (parsed) => {
    const out = resolve(flagString(parsed, "out") ?? ".");
    const { id, read, sort, all, limit } = await reading(parsed);
    const from = new Map(read.rows.map((r) => [r.id, r]));
    const found = read.rows.flatMap((r) => (r.post ? filesOf(r.post) : []));
    const files = found.filter((file) => file.url !== "-");
    const again = `${BIN} comments download ${id}${all ? " --all" : ""}${sort === "relevant" ? "" : ` --sort ${sort}`}${all ? "" : limitAgain(limit)} --out ${JSON.stringify(out)}`;
    const more = read.next ? [`Run \`${again} --after ${read.next}\` for the comments below`] : [];
    const looked = `${plural(read.rows.length, "comment")} and replies read`;
    const top = { view: view(`attachments of the comments of post ${id}`, ORDER[sort]), as_of: asOf(), ...(read.stopped ? { stopped_early: read.stopped } : {}) };
    if (!files.length) return { ...top, files: `0 attachments (${looked})`, help: more.length ? more : [`Run \`${BIN} post download ${id} --out <folder>\` for those of the post itself`] };
    const { rows, manifest } = await downloadAll(api.client(), files.map((file) => ({ id: `${file.post}-${file.n}`, source: file.url, path: `${file.post}-${file.n}.${file.ext}` })), out);
    const failed = rows.filter((r) => r.status === "failed").length;
    if (failed) process.exitCode = 1;
    return {
      ...top,
      result: `${rows.length - failed} of ${plural(rows.length, "attachment")} on disk, ${formatBytes(rows.reduce((sum, r) => sum + r.bytes, 0))}${failed ? `; ${failed} failed` : ""} (${looked})`,
      folder: out,
      files: rows.map((r, i) => {
        const file = files[i] as File;
        const post = from.get(file.post)?.post;
        return { path: resolve(out, r.path), status: r.status, bytes: r.bytes, comment: file.post, by: post ? (wholeRow(post) as { by: string }).by : "-", kind: file.kind, size: file.size, ...(failed ? { detail: r.detail ?? "-" } : {}) };
      }),
      ...(found.length > files.length ? { without_a_file: `${found.length - files.length}: X gives no file for them here, run \`${BIN} post download <comment id>\`` } : {}),
      manifest,
      help: [...(failed ? ["Run the same command again: it keeps what is there"] : []), ...more],
    };
  },
};

const comments: Group = {
  name: "comments",
  summary: "Read the comments of a post, nested replies included, to the last one; save their attachments",
  subcommands: { list, download },
  fallback: "list",
};
export default comments;
