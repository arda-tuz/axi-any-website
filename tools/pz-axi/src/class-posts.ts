import { join } from "node:path";
import { cachePath, count, dict, dicts, downloadAll, formatBytes, isAxiError, num, readJson, readSession, safeFilename, splitExt, str, strings, writeJsonAtomic, type Dict, type DownloadItem, type Output } from "axi-site-kit";
import { api } from "./api.ts";
import { courseItems, manifestPaths, syllabusItem, type CourseFile } from "./course-files.ts";
import { kindOf, readCoursePage, sectionsOf, type CoursePage } from "./course-page.ts";
import { keptSort, knownInactive, wantsFresh } from "./known.ts";
import { wholeFeed } from "./feed.ts";
import { htmlText } from "./render.ts";
import { openPost, type Mark } from "./post.ts";
import { postFiles, type FileLink } from "./post-view.ts";
import { site } from "./site.ts";

/**
 * Every post of a class, and every file, for the commands that take a class as a whole (`files`,
 * `sync`). The feed names each post, its marks and what a change to it moves, so only a post that
 * changed since it was last read is opened. No mark is lost: a post whose unread or updated mark
 * could not be put back is left out, and the command says so.
 */

export interface PostRow {
  id: string;
  nr: number;
  title: string;
  type: string;
  folders: string[];
  /** When it last changed, as the feed says (ISO). */
  modified: string;
  archived: boolean;
  mark?: Mark;
  /** Differs once the post, an answer, a followup or a mark on them changed. */
  stamp: string;
}

/**
 * What the feed says of a post that moves with a change to it (tried live, 2026-12-22: an edit, an
 * answer, a followup, a reply, an edited reply, the Resolved switch, good marks). Two changes move
 * nothing there: the edit of a followup alone, and a "helpful" mark on one; `--fresh` opens every post again.
 */
const stampOf = (item: Dict): string =>
  JSON.stringify([item.main_version, item.m, item.status, item.no_answer_followup, item.no_answer, item.gd, item.gd_a, item.gd_f, item.num_favorites, strings(item.tags).sort(), strings(item.folders), item.feed_groups].map((one) => one ?? 0));

/** Every post the account can see, in the feed's order: the feed, then the posts it archived. */
export async function classPosts(nid: string): Promise<PostRow[]> {
  const [feed, archived] = await Promise.all([wholeFeed(nid, keptSort() ?? "date_desc"), api.call("posts-filter", { body: { nid, sort: "date_desc", hidden: 1 } })]);
  const row = (item: Dict, hidden: boolean): PostRow => {
    const mark: Mark | undefined = item.is_new === true ? "unread" : num(item.main_version) > num(item.version) ? "updated" : undefined;
    return { id: str(item.id), nr: num(item.nr), title: htmlText(item.subject), type: str(item.type), folders: strings(item.folders), modified: str(item.modified), archived: hidden, ...(mark ? { mark } : {}), stamp: stampOf(item) };
  };
  const rows = feed.rows.map((item) => row(item, false));
  for (const item of dicts(dict(archived).feed)) if (!rows.some((one) => one.id === str(item.id))) rows.push(row(item, true));
  return rows;
}

export interface LeftOut {
  row: PostRow;
  why: string;
}

/** How many posts are opened before `each` has kept them all: what an interrupted run does again. */
const BATCH = 20;

/** Open these posts keeping their marks (src/post.ts), and hand each to `each`; those that were not opened come back with the reason. */
export async function openPosts(nid: string, rows: PostRow[], markRead: boolean, each: (row: PostRow, post: Dict) => void, kept: () => void | Promise<void> = () => undefined): Promise<LeftOut[]> {
  const left: LeftOut[] = [];
  const open: PostRow[] = [];
  for (const row of rows) {
    if (markRead || !row.mark) open.push(row);
    else if (row.mark === "updated") left.push({ row, why: "updated since this account read it: reading it would clear that mark for good" });
    else if (knownInactive(nid)) left.push({ row, why: "unread: reading it would mark it read, and an inactive class refuses to mark it unread again" });
    else open.push(row);
  }
  for (let i = 0; i < open.length; i += BATCH) {
    await api.map(open.slice(i, i + BATCH), async (row) => {
      try {
        const { post, readState } = await openPost(nid, row.id, { markRead, marks: { posts: row.mark ? [{ id: row.id, nr: row.nr, mark: row.mark }] : [], more: false } });
        each(row, post);
        if (readState.startsWith("READ NOW")) left.push({ row, why: `kept, but ${readState}` });
      } catch (error) {
        // A post that went away in the meantime, or that keeps its mark only unread; anything else ends the run.
        if (!isAxiError(error) || (error.code !== site.errorCode && error.code !== "NOT_FOUND")) throw error;
        left.push({ row, why: error.message });
      }
    });
    await kept();
  }
  return left;
}

// ---------------------------------------------------------------------------------------------
// Files

/** One file of the class: where it hangs, and where it goes on disk. */
export interface ClassFile {
  /** What `files view` takes: `@12:1` (a post's first file), a resource's id, or `syllabus`. */
  id: string;
  name: string;
  /** `@12`, `@12 students' answer`, `@12_f1 reply 2`, `Resources: Homework`, `Syllabus`. */
  in: string;
  item: DownloadItem;
}

/** The id of a file of a post, as the lists print it: the post, and the file's number in it. */
export const postFileId = (nr: number, index: number): string => `@${nr}:${index + 1}`;

/** The folder of a post's files: `posts/@12`, and `posts/@12/@12_f1` for those of a followup and its replies. */
const folderOf = (nr: number, where: string): string => {
  const followup = /^@\d+_\w+/.exec(where)?.[0];
  return followup ? join("posts", `@${nr}`, followup) : join("posts", `@${nr}`);
};

/** The files of these posts with their places on disk; a file of an earlier run keeps its place, and no two share one. */
export function postItems(posts: ReadonlyArray<{ nr: number; files: FileLink[] }>, outDir: string): ClassFile[] {
  const kept = manifestPaths(outDir);
  const taken = new Set([...kept.values()].map((path) => path.toLowerCase()));
  const seen = new Set<string>();
  const out: ClassFile[] = [];
  for (const { nr, files } of posts) {
    for (const [index, file] of files.entries()) {
      if (seen.has(file.url)) continue;
      seen.add(file.url);
      const place = (name: string): string => join(folderOf(nr, file.in), name);
      let path = kept.get(file.url);
      if (!path) {
        const name = safeFilename(file.name, "file");
        const [stem, ext] = splitExt(name);
        path = place(name);
        for (let n = 2; taken.has(path.toLowerCase()); n++) path = place(`${stem} (${n})${ext}`);
        taken.add(path.toLowerCase());
      }
      out.push({ id: postFileId(nr, index), name: file.name, in: file.in, item: { id: file.url, source: file.url, path } });
    }
  }
  return out;
}

/** The files of the course page: every section of the Resources tab, and the syllabus. */
export async function resourceItems(page: CoursePage, outDir: string): Promise<ClassFile[]> {
  const entries: CourseFile[] = sectionsOf(page).flatMap((section) => section.resources.filter((one) => kindOf(one) === "file").map((resource) => ({ section, resource })));
  const items = await courseItems(page.nid, entries, outDir, "resources");
  const files = items.map((item, i): ClassFile => ({ id: item.id, name: htmlText(entries[i]?.resource.subject), in: `Resources: ${entries[i]?.section.title ?? ""}`, item }));
  const syllabus = str(page.network.syllabus);
  return syllabus ? [...files, { id: "syllabus", name: syllabus, in: "Syllabus", item: syllabusItem(page.nid, syllabus, "resources") }] : files;
}

export interface HeldFiles {
  nr: number;
  stamp: string;
  files: FileLink[];
}

export interface ClassFiles {
  page: CoursePage;
  posts: HeldFiles[];
  left: LeftOut[];
  /** How many posts the class has, and how many of them this run opened. */
  total: number;
  opened: number;
}

const heldFile = (nid: string): string => cachePath(site, `files-${nid}.json`);
const myself = (): string => str(readSession(site)?.user?.id);
/** The files of the posts read so far, by post id; of this account only. */
function heldPosts(nid: string): Record<string, HeldFiles> {
  const kept = dict(readJson<Dict>(heldFile(nid)));
  return kept.me === myself() ? (dict(kept.posts) as unknown as Record<string, HeldFiles>) : {};
}

/** The files of a post as it was last read, or undefined when it was not. */
export const heldFilesOf = (nid: string, nr: number): FileLink[] | undefined => Object.values(heldPosts(nid)).find((one) => one.nr === nr)?.files;

/** Keep which files a post that was just read links, so that one of them opens without reading the post again. Its stamp stays what the list of files made it. */
export function keepFilesOf(nid: string, post: Dict, files: FileLink[]): void {
  const posts = heldPosts(nid);
  const id = str(post.id);
  if (!files.length && !posts[id]) return;
  try {
    writeJsonAtomic(heldFile(nid), { me: myself(), posts: { ...posts, [id]: { nr: num(post.nr), stamp: posts[id]?.stamp ?? "", files } } }, 0o600);
  } catch {
    // Keeping them is an optimisation: the post is read again.
  }
}

/** The files linked in every post of the class. Which files a post links is kept by its stamp, so the next run opens only what changed. */
export async function filesOfPosts(nid: string, markRead: boolean): Promise<ClassFiles> {
  // The course page first: it says whether the class is inactive.
  const page = await readCoursePage(nid);
  const rows = await classPosts(nid);
  const held = new Map<string, HeldFiles>(Object.entries(heldPosts(nid)));
  const changed = rows.filter((row) => wantsFresh() || held.get(row.id)?.stamp !== row.stamp);
  const keep = (): void => writeJsonAtomic(heldFile(nid), { me: myself(), posts: Object.fromEntries(rows.flatMap((row) => (held.has(row.id) ? [[row.id, held.get(row.id)]] : []))) }, 0o600);
  let opened = 0;
  const left = await openPosts(nid, changed, markRead, (row, post) => {
    opened++;
    held.set(row.id, { nr: row.nr, stamp: row.stamp, files: postFiles(post) });
  }, keep);
  return { page, posts: rows.flatMap((row) => held.get(row.id) ?? []), left, total: rows.length, opened };
}

/** Download them and say what happened to each that is new or failed. */
export async function savedFiles(files: ClassFile[], outDir: string): Promise<Output> {
  if (!files.length) return { result: "no files in the class" };
  const { rows, manifest } = await downloadAll(api.client(), files.map((file) => file.item), outDir);
  const failed = rows.filter((row) => row.status === "failed");
  if (failed.length) process.exitCode = 1;
  const there = rows.filter((row) => row.status === "exists").length;
  const fresh = rows.length - failed.length - there;
  const bytes = rows.reduce((sum, row) => sum + row.bytes, 0);
  return {
    result: failed.length ? `${rows.length - failed.length} of ${rows.length} saved, ${failed.length} failed` : fresh === 0 ? `all ${rows.length} already downloaded (no-op)` : `${fresh} saved${there ? `, ${there} there already` : ""}`,
    folder: outDir,
    count: `${count(rows.length, rows.length, "file")}, ${formatBytes(bytes)}`,
    // A file that was there already needs no line of its own.
    ...(fresh + failed.length ? { files: rows.flatMap((row, i) => (row.status === "exists" ? [] : [{ file: row.path, in: files[i]?.in ?? "", status: row.status, size: row.status === "failed" ? (row.detail ?? "") : formatBytes(row.bytes) }])) } : {}),
    manifest: join(outDir, "manifest.json") === manifest ? "manifest.json" : manifest,
  };
}

/** "4 posts not read: @56, @29 (unread: ...)", a line per reason. */
export function leftWords(left: LeftOut[]): string[] {
  const reasons = new Map<string, number[]>();
  for (const { row, why } of left) reasons.set(why, [...(reasons.get(why) ?? []), row.nr]);
  return [...reasons].map(([why, numbers]) => `${numbers.map((nr) => `@${nr}`).join(", ")}: ${why}`);
}

