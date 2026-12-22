import { asOf, cursorView, dict, downloadAll, expectRequires, flagBool, flagString, formatBytes, isDict, mapLimit, num, pageFlags, pagePaging, plural, str, usage, view, type Command, type Dict, type FlagSpec, type Output, type Parsed, type Surroundings } from "axi-site-kit";
import { OPEN_POST, profileTabs, profileUrl } from "../../around.ts";
import { resolve } from "node:path";
import { answersTo, articleIn, authorOf, flat, handle, repostedIn, writtenAt } from "../../format.ts";
import { variables, type OperationName } from "../../graphql.ts";
import { LOOK, looked } from "../../look.ts";
import { findPost } from "../../one-post.ts";
import { limitAgain } from "../../place.ts";
import { handleOf, PERSON, readUser, whyNothing } from "../../person.ts";
import { ALL, chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { brief, filesOf, shortRow, type File } from "../../post.ts";
import { DAYS as SPAN, searchInput, spanOf, spanWords } from "../../search.ts";
import { site } from "../../site.ts";
import { postsIn, type Place, type Timeline } from "../../timeline.ts";
import { OPEN, reading as readingOf, walk, type Walked } from "../../walk.ts";
import { api } from "./api.ts";

/** The tabs of a profile: posts, replies, reposts, media, articles, highlights. */
const BIN = "x-axi";
/** X gives 20 per request whatever is asked. */
const PAGE = 20;
const POSTS = "20 posts";
const MAX = 1000;

const DAYS: FlagSpec[] = SPAN.map((flag) => (flag.name === "until" ? { ...flag, desc: `${flag.desc}. Reaches older posts than the tab does` } : flag));
const POPULAR: FlagSpec = { name: "popular", type: "boolean", desc: "Most liked first, as the page's own order menu does" };

type Tab = "people-posts" | "people-replies" | "people-reposts" | "people-photos" | "people-videos" | "people-articles" | "people-highlights";
const QUERY: Record<Tab, OperationName> = { "people-posts": "UserOriginalsTimeline", "people-replies": "UserRepliesTimeline", "people-reposts": "UserRepostsTimeline", "people-photos": "UserPhotoTimeline", "people-videos": "UserVideoTimeline", "people-articles": "UserArticlesTweets", "people-highlights": "UserHighlightsTweets" };

const LISTS: Record<Tab, string> = { "people-posts": "profile_user_originals_timeline", "people-replies": "profile_user_replies_timeline", "people-reposts": "profile_user_reposts_timeline", "people-photos": "profile_user_photo_timeline", "people-videos": "profile_user_video_timeline", "people-articles": "profile_articles_timeline", "people-highlights": "profile_highlights_timeline" };

/** One page of a tab. An account that does not exist answers with nothing at all: say so instead of "0 posts". */
async function tabPage(tab: Tab, name: string, cursor: string | null, popular?: boolean): Promise<unknown> {
  const sorted = tab === "people-posts" || tab === "people-highlights";
  const answer = dict(await api.call(tab, { body: variables(QUERY[tab], { screenName: name, count: PAGE, cursor, ...(sorted ? { sortByMostLiked: popular ? true : null } : {}) }) }));
  const result = dict(dict(answer.user_result_by_screen_name).result);
  // The profile knows why X shows nothing; when it does show the account, the answer has changed its form.
  if (!isDict(dict(result[LISTS[tab]]).timeline)) {
    await readUser(name);
    expectRequires(site, tab, answer, [`user_result_by_screen_name.result.${LISTS[tab]}.timeline.instructions:array`]);
  }
  return answer;
}

/** Below a cursor the pinned post is no news: the first page had it on top. */
const places = (page: Timeline, cursor: string | null): Place[] => postsIn(page).filter(({ entry }) => !entry.pinned || cursor === null);
/** `which`: the tab and every choice that makes another list of it. */
const readTab = (at: Reading, which: string, ask: (cursor: string | null) => Promise<unknown>, keep?: (place: Place) => boolean): Promise<Walked<Place>> => walk({ list: listOf(at, which), limit: at.limit, after: at.after, all: at.all, ask, items: places, ...(keep ? { keep } : {}) });
const listOf = (at: Reading, which: string): string => `people ${at.name.toLowerCase()} ${which}`;

/** An answer to somebody else: a post that goes on below the person's own belongs to Posts, as on the page. */
const answersOther = (post: Dict, name: string): boolean => {
  const answers = answersTo(post);
  return answers !== undefined && answers.name.toLowerCase() !== name.toLowerCase();
};
const isBy = (post: Dict, name: string): boolean => handle(authorOf(post)).toLowerCase() === `@${name.toLowerCase()}`;

const GONE = "(X does not show this post: deleted, protected or withheld)";

/** A repost has a time of its own; the page prints the original's only. */
const sharedAt = (post: Dict | undefined): string => (post && repostedIn(post) ? writtenAt(post) : "-");

function row(place: Place, line: Output, tab: Tab): Output {
  const { id, context, ...rest } = line as Record<string, unknown>;
  return { id, ...(tab === "people-reposts" ? { reposted_at: sharedAt(place.post) } : {}), ...rest, context: [place.entry.pinned ? "pinned" : "", context === "-" ? "" : context].filter(Boolean).join(", ") || "-" } as Output;
}

/** The day a post was written; a repost counts with the day it was shared. */
const dayOf = (place: Place): string => (place.post ? writtenAt(place.post) : "-").slice(0, 10);
const oldest = (rows: Place[]): string => rows.filter((r) => !r.entry.pinned).map(dayOf).filter((day) => day !== "-").sort()[0] ?? "";

interface Reading extends ReturnType<typeof pagePaging> {
  name: string;
  all: boolean;
  /** The flags that make the same list again. */
  again: string;
}
async function reading(parsed: Parsed, path: string, flags: string[] = []): Promise<Reading> {
  const { limit, after } = pagePaging(parsed, MAX);
  const all = flagBool(parsed, "all");
  const name = await handleOf(parsed.positionals[0] ?? "");
  const given = flags.flatMap((flag) => {
    const value = parsed.flags[flag];
    if (value === true) return [` --${flag}`];
    return typeof value === "string" ? [` --${flag} ${value}`] : Array.isArray(value) && value.length ? [` --${flag} ${value.join(",")}`] : [];
  });
  return { name, limit, after, all, again: `${BIN} ${path} @${name}${given.join("")}${limitAgain(limit, all)}` };
}

/** What every list says about how far it went. */
async function reach(read: Walked<{ id: string; place?: Place }>, rows: Place[], at: Reading, tab: Tab, searched: boolean): Promise<{ extra: Output; older?: string }> {
  const extra: Output = readingOf(read, at.all);
  if (!read.rows.length && at.after === undefined) {
    const why = whyNothing(await readUser(at.name));
    return { extra: { ...extra, ...(why.length ? { why_nothing: why.join("; ") } : {}) } };
  }
  if (read.next !== undefined || read.open || !read.rows.length) return { extra };
  const first = oldest(rows);
  if (searched || !["people-posts", "people-replies", "people-reposts"].includes(tab)) return { extra: { ...extra, end: "reached: X shows nothing below these" } };
  // The tabs stop at some depth without a word. The account's own count is the only measure of what is missing.
  const counted = num(dict((await readUser(at.name)).tweet_counts).tweets);
  return { extra: { ...extra, end: `reached: X gives no more here${first ? `; the oldest is from ${first}` : ""}. It counts ${plural(counted, "post")} for @${at.name}, replies and reposts included` }, ...(first && tab !== "people-reposts" && counted > read.rows.length ? { older: first } : {}) };
}

/** The tab in the page's words, and its address below the profile's. */
const PLACE: Record<Tab, { name: string; path: string }> = {
  "people-posts": { name: "Posts", path: "" },
  "people-replies": { name: "Replies", path: "with_replies" },
  "people-reposts": { name: "Reposts", path: "reposts" },
  "people-photos": { name: "Photos", path: "media" },
  "people-videos": { name: "Videos", path: "media" },
  "people-articles": { name: "Articles", path: "articles" },
  "people-highlights": { name: "Highlights", path: "highlights" },
};
const around = (tab: Tab, name: string): Surroundings => ({ page: profileUrl(name, PLACE[tab].path), tabs: profileTabs(name, PLACE[tab].name), open: tab === "people-articles" ? `${BIN} article <id>` : OPEN_POST });

interface TabSpec {
  path: string;
  tab: Tab;
  summary: string;
  order: string;
  notes: string[];
  popular?: boolean;
  days?: boolean;
  /** The list in the page's words, when it is not "posts". */
  what?: string;
  /** What each printed post is, for the count. */
  others?: (rows: Place[], name: string) => Output;
}

function tabCommand(spec: TabSpec): Command {
  const flags = [...(spec.popular ? [POPULAR] : []), ...(spec.days ? DAYS : []), ALL, ...shapeFlags(spec.tab === "people-reposts" ? ["reposted_at"] : []), ...pageFlags(POSTS)];
  return {
    spec: {
      path: spec.path,
      screen: "list",
      summary: spec.summary,
      positionals: [PERSON],
      flags,
      notes: [...spec.notes, LINK_NOTE, "X gives 20 posts per request. Times are UTC. --all prints much: name the columns with --fields, or send the output to a file"],
      examples: [`${BIN} ${spec.path} @sample_agency`, `${BIN} ${spec.path} @sample_agency --limit 100 --fields at,text,likes`, `${BIN} ${spec.path} @sample_agency --all${spec.days ? " --full" : ""}`, ...(spec.days ? [`${BIN} ${spec.path} @sample_agency --since 2015-01-01 --until 2015-12-31`] : [])],
    },
    run: async (parsed) => {
      const popular = spec.popular === true && flagBool(parsed, "popular");
      const { full, fields } = shapeOf(parsed);
      const span = spec.days ? spanOf(parsed) : { since: undefined, until: undefined };
      const { since, until } = span;
      const searched = since !== undefined || until !== undefined;
      if (searched && popular) usage("--popular orders the whole tab: it does not go with --since or --until");
      const at = await reading(parsed, spec.path, ["popular", "since", "until", "full", "fields", "look"]);
      const mine = `@${at.name}`;
      const replies = spec.tab === "people-replies";
      const read = searched
        ? await readTab(at, `${spec.tab} from ${since ?? "-"} to ${until ?? "-"}`, (cursor) => api.call("people-search", searchInput([`from:${at.name}`, ...spanWords(span), replies ? "filter:replies" : "-filter:nativeretweets"].join(" "), "Latest", cursor)),
            // The search knows no tabs: an answer to somebody else belongs to Replies, everything else to Posts.
            ({ post }) => post === undefined || answersOther(post, at.name) === replies)
        : await readTab(at, `${spec.tab}${popular ? " popular" : ""}`, (cursor) => tabPage(spec.tab, at.name, cursor, popular));
      const { extra, older } = await reach(read, read.rows, at, spec.tab, searched);
      const lines = await postLines(read.rows, full);
      const rows = read.rows.map((place, i) => row(place, lines[i] as Output, spec.tab));
      const out = (list: Output): Output => {
        // The tab stops at some depth; what it gives is not everything there is.
        if (older && at.after === undefined) list.showing = `all ${plural(rows.length, "row")} that X gives on this tab`;
        return list;
      };
      const days = `${flagString(parsed, "since") ? ` from ${flagString(parsed, "since")}` : ""}${flagString(parsed, "until") ? ` up to ${flagString(parsed, "until")}` : ""}`;
      return out(postsView({
        name: "posts",
        noun: "post",
        view: view(`${spec.what ?? "posts"} of ${mine}${days}`, popular ? "X's order, most liked first" : searched ? "newest first" : spec.order),
        rows: chosen(rows, fields),
        after: at.after,
        next: read.next,
        emptyScope: `of ${mine}${days}`,
        moreCommand: at.again,
        ...around(spec.tab, at.name),
        extra: { ...(spec.others && !searched ? spec.others(read.rows, at.name) : {}), ...(searched && read.leftOut ? { left_out: replies ? `${plural(read.leftOut, "post")} that answer nobody else: \`people posts\` prints them` : `${plural(read.leftOut, "reply", "replies")} to other people: \`people replies\` prints them` } : {}), ...extra, ...(await looked(parsed, read.rows)) },
        help: rows.length
          ? [
              ...(older ? [`Run \`${BIN} ${spec.path} ${mine} --until ${older} --all\` for what is older than X gives here (the posts of ${older} come again)`] : []),
              `Run \`${BIN} people download ${mine}\` to save pictures, with --videos the videos`,
            ]
          : [`Run \`${BIN} people ${mine}\` for the profile and its numbers`],
      }));
    },
  };
}

export const posts = tabCommand({
  path: "people posts",
  tab: "people-posts",
  summary: "Go through a person's posts, newest first; --all reads down to where X stops, --until goes on below that",
  order: "newest first, the pinned post on top",
  popular: true,
  days: true,
  notes: ["The person's own threads and quotes are here; replies to others and reposts have commands of their own", "In a long thread X shows the first and the last part: `x-axi post thread <id>` prints all of it"],
});

export const replies = tabCommand({
  path: "people replies",
  tab: "people-replies",
  what: "replies",
  summary: "Go through a person's replies, each below the post it answers",
  order: "newest reply first, each below the post it answers",
  days: true,
  notes: ["The posts that are answered are other people's: `by` says whose. With --since or --until only the replies come, `context` names whom they answer"],
  others: (rows, name) => {
    const own = rows.filter((r) => r.post && isBy(r.post, name)).length;
    return { of_these: `${own} by @${name}, ${rows.length - own} that they answer` };
  },
});

export const reposts = tabCommand({
  path: "people reposts",
  tab: "people-reposts",
  what: "reposts",
  summary: "Go through what a person reposted",
  order: "the one reposted last on top",
  notes: ["`by` and `at` belong to the original post, `reposted_at` is when this person shared it. Reposts with words of their own are quotes: they are in `people posts`"],
});

export const highlights = tabCommand({
  path: "people highlights",
  tab: "people-highlights",
  what: "highlights",
  summary: "Read the posts a person put on the tab Highlights",
  order: "in the order of the page",
  popular: true,
  notes: ["Only some accounts have this tab; `x-axi people <person>` says how many posts are on it"],
});

export const articles: Command = {
  spec: {
    path: "people articles",
    screen: "list",
    summary: "List a person's articles",
    positionals: [PERSON],
    flags: [ALL, ...pageFlags(POSTS)],
    notes: ["An article is long text with headings and pictures. `id` is the post that carries it"],
    examples: [`${BIN} people articles @sample_agency`],
  },
  run: async (parsed) => {
    const at = await reading(parsed, "people articles");
    const read = await readTab(at, "people-articles", (cursor) => tabPage("people-articles", at.name, cursor));
    const { extra } = await reach(read, read.rows, at, "people-articles", false);
    return cursorView({
      name: "articles",
      noun: "article",
      view: view(`articles of @${at.name}`, "newest first"),
      rows: read.rows.map(({ id, post }) => {
        const article = post ? articleIn(post) : undefined;
        if (!post) return { id, at: "-", title: GONE, preview: "-", replies: "-", reposts: "-", quotes: "-", likes: "-", views: "-", you: "-" };
        const { replies: answered, reposts: shared, quotes, likes, views, you } = shortRow(post) as Record<string, unknown>;
        return { id, at: writtenAt(post), title: str(article?.title) || brief(post, 100), preview: flat(str(article?.preview_text), 200) || "-", replies: answered, reposts: shared, quotes, likes, views, you };
      }),
      after: at.after,
      next: read.next,
      emptyScope: `of @${at.name}`,
      moreCommand: at.again,
      ...around("people-articles", at.name),
      extra,
      help: read.rows.length ? [] : [`Run \`${BIN} people posts @${at.name}\` for the posts`],
    });
  },
};

const VIDEOS: FlagSpec = { name: "videos", type: "boolean", desc: "The videos and GIFs instead of the photos: the page keeps them in two lists" };

interface Shot {
  id: string;
  place: Place;
  /** Absent: a post without a file here (a live video, a withheld post) keeps its place. */
  file?: File;
}
/** The media tab file by file, so that `--limit` counts files, as every list counts its rows. */
const readMedia = (at: Reading, videos: boolean): Promise<Walked<Shot>> => {
  const tab = videos ? "people-videos" : "people-photos";
  return walk({
    list: listOf(at, tab),
    limit: at.limit,
    after: at.after,
    all: at.all,
    ask: (cursor) => tabPage(tab, at.name, cursor),
    items: (page, cursor) => places(page, cursor).flatMap((place): Shot[] => {
      const files = media(place, videos);
      return files.length ? files.map((file) => ({ id: `${place.id}-${file.n}`, place, file })) : [{ id: place.id, place }];
    }),
  });
};
const postsOf = (shots: Shot[]): number => new Set(shots.map(({ place }) => place.id)).size;

/** The files a post of the media tab stands for: the tab Videos leaves out the photos beside a video. */
const media = (place: Place, videos: boolean): File[] => (place.post ? filesOf(repostedIn(place.post) ?? place.post).filter((file) => !videos || file.kind !== "photo") : []);

export const mediaList: Command = {
  spec: {
    path: "people media",
    screen: "list",
    summary: "List a person's pictures, or with --videos the videos, with the address of each file",
    positionals: [PERSON],
    flags: [VIDEOS, LOOK, ALL, ...pageFlags("the files of 20 posts")],
    notes: ["One row is one file, and a post can have several. Pictures in original size, videos in the best quality", "`url` is `-` where X leaves the file of a video out of the list: `x-axi people download` and `x-axi post <id>` find it"],
    examples: [`${BIN} people media @sample_agency`, `${BIN} people media @sample_agency --videos --limit 40`],
  },
  run: async (parsed) => {
    const videos = flagBool(parsed, "videos");
    const at = await reading(parsed, "people media", ["videos", "look"]);
    const tab = videos ? "people-videos" : "people-photos";
    const read = await readMedia(at, videos);
    const { extra } = await reach(read, [], at, tab, false);
    const rows = read.rows.map(({ place, file }): Output => {
      const common = { at: place.post ? writtenAt(place.post) : "-", text: place.post ? brief(place.post, 100) : GONE };
      if (!file) return { id: place.id, n: "-", kind: "-", size: "-", seconds: "-", url: "-", alt: "-", ...common };
      const { n, kind, size, seconds, url, alt } = file;
      return { id: place.id, n, kind, size, seconds, url, alt: alt === "-" ? "-" : flat(alt, 200), ...common };
    });
    const kind = videos ? "videos" : "photos";
    return cursorView({
      name: "files",
      noun: "file",
      view: view(`${kind} of @${at.name}`, "newest post first"),
      rows,
      after: at.after,
      next: read.next,
      emptyScope: `on the tab Media, ${kind}, of @${at.name}`,
      moreCommand: at.again,
      ...around(tab, at.name),
      extra: { ...(rows.length ? { from: plural(postsOf(read.rows), "post") } : {}), ...extra, ...(await looked(parsed, read.rows.map(({ place }) => place))) },
      help: [...(rows.length ? [`Run \`${at.again.replace("people media", "people download").replace(" --look", "")}${at.after ? ` --after ${JSON.stringify(at.after)}` : ""} --out <folder>\` to save these files`] : [])],
    });
  },
};

export const download: Command = {
  spec: {
    path: "people download",
    screen: { none: "it saves files; the list they come from is `people media`" },
    summary: "Save a person's pictures, or with --videos the videos: original size, best quality",
    positionals: [PERSON],
    flags: [VIDEOS, ALL, ...pageFlags("the files of 20 posts"), { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }],
    notes: ["Takes the same files as `people media` with the same flags. Files are named <post id>-<n>", "A file that is there is kept; an interrupted download goes on where it stopped. manifest.json in the folder records what is what"],
    examples: [`${BIN} people download @sample_agency --out ./media`, `${BIN} people download @sample_agency --videos --limit 5 --out ./media`],
  },
  run: async (parsed) => {
    const videos = flagBool(parsed, "videos");
    const out = resolve(flagString(parsed, "out") ?? ".");
    const at = await reading(parsed, "people download", ["videos"]);
    const read = await readMedia(at, videos);
    const listed = read.rows.flatMap(({ file }) => file ?? []);
    const looked = plural(postsOf(read.rows), "post");
    // Lists leave the files of some videos out; the post itself has them.
    const files = await mapLimit(listed, 4, async (file) => {
      if (file.url !== "-") return file;
      const { post } = await findPost((input) => api.call("people-post", input), file.post);
      return (post && filesOf(post).find((f) => f.n === file.n)) ?? file;
    });
    const ready = files.filter((file) => file.url !== "-");
    const top = { view: view(`${videos ? "videos" : "photos"} of @${at.name}`, "newest post first"), as_of: asOf(), ...(read.open ? { showing: OPEN } : {}), ...(read.stopped ? { stopped_early: read.stopped } : {}) };
    const more = read.next ? [`Run \`${at.again} --out ${JSON.stringify(out)} --after ${read.next}\` for the files below`] : [];
    if (!ready.length) return { ...top, files: `0 files in ${looked}`, help: more.length ? more : [`Run \`${BIN} people media @${at.name}${videos ? "" : " --videos"}\` for the ${videos ? "photos" : "videos"}`] };
    const { rows, manifest } = await downloadAll(api.client(), ready.map((file) => ({ id: `${file.post}-${file.n}`, source: file.url, path: `${file.post}-${file.n}.${file.ext}` })), out);
    const missing = files.length - ready.length;
    const failed = rows.filter((r) => r.status === "failed").length;
    if (failed || missing) process.exitCode = 1;
    return {
      ...top,
      result: `${rows.length - failed} of ${plural(files.length, "file")} on disk, ${formatBytes(rows.reduce((sum, r) => sum + r.bytes, 0))}${failed + missing ? `; ${failed + missing} failed` : ""} (${looked} read)`,
      folder: out,
      files: rows.map((r, i) => ({ path: resolve(out, r.path), status: r.status, bytes: r.bytes, post: ready[i]?.post, kind: ready[i]?.kind, size: ready[i]?.size, ...(failed ? { detail: r.detail ?? "-" } : {}) })) as Output[],
      ...(missing ? { without_a_file: files.filter((file) => file.url === "-").map((file) => `video ${file.n} of post ${file.post}: X gives no file for it, watch it in the page`) } : {}),
      manifest,
      help: [...(failed ? ["Run the same command again: it keeps what is there"] : []), ...more],
    };
  },
};
