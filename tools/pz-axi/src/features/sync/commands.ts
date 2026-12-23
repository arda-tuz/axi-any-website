import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { asOf, dict, fail, flagBool, flagString, plural, readJson, str, usage, view, writeJsonAtomic, type Command, type Dict, type Group } from "axi-site-kit";
import { classPosts, leftWords, openPosts, postItems, resourceItems, savedFiles, type ClassFile, type HeldFiles, type PostRow } from "../../class-posts.ts";
import { header, readCoursePage, resourceAddress, sectionsOf, type CoursePage } from "../../course-page.ts";
import { wantsFresh } from "../../known.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, people, when } from "../../piazza.ts";
import { linkTo, postMarkdown } from "../../post-markdown.ts";
import { classArg } from "../../post.ts";
import { postFiles, userIds } from "../../post-view.ts";

/**
 * A mirror of a class on disk:
 *
 *   index.md          every post with its title, folders and last change
 *   posts/@12.md      a post with its answers, followups and replies
 *   posts/@12/...     its files, those of a followup in posts/@12/@12_f1/
 *   resources.md      the sections of the Resources tab with their files and links
 *   resources/...     their files, a folder per section
 *   sync.json         what the next run compares with; manifest.json: the files
 *
 * A second run asks for the feed and the course page, opens the posts whose row in the feed changed,
 * and fetches the files that are not there. Nothing on disk is ever deleted: a post that is gone from
 * the site stays, and the index says so. No mark of the account changes (src/class-posts.ts).
 */

/** Moves when the documents are written differently: every post is then written again. */
const FORM = 2;
const STATE = "sync.json";

interface Held extends HeldFiles, Pick<PostRow, "title" | "type" | "folders" | "modified" | "archived"> {
  /** Not on the site any more, seen at this time. */
  gone?: string;
}

interface State {
  form: number;
  class: string;
  synced_at: string;
  /** The files are in the mirror, and the texts link them there (not with --no-files). */
  files: boolean;
  posts: Record<string, Held>;
}

function stateIn(outDir: string, nid: string): State {
  const file = join(outDir, STATE);
  const kept = dict(readJson<Dict>(file));
  if (existsSync(file) && str(kept.class) !== nid) {
    fail("VALIDATION_ERROR", `${outDir} holds the mirror of ${str(kept.class) ? `class ${str(kept.class)}` : "something else"} (${STATE}), not of class ${nid}`, ["Give each class a folder of its own with --out <folder>"]);
  }
  return { form: FORM, class: nid, synced_at: str(kept.synced_at), files: kept.files === true, posts: dict(kept.posts) as unknown as Record<string, Held> };
}

/** Write a document when its text is another one (an unchanged file keeps its time), and say whether it was. */
function put(outDir: string, path: string, text: string): boolean {
  const file = join(outDir, path);
  if (existsSync(file) && readFileSync(file, "utf8") === text) return false;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return true;
}

const docOf = (nr: number): string => `posts/@${nr}.md`;
const cell = (text: string): string => text.replace(/\s+/g, " ").replace(/\|/g, "\\|").replace(/<(?=[a-z/!?])/gi, "\\<").trim();

function indexText(page: CoursePage, state: State, rows: PostRow[], left: ReadonlySet<string>): string {
  const line = (id: string, one: Pick<PostRow, "nr" | "title" | "type" | "folders" | "modified" | "archived">): string => {
    const held = state.posts[id];
    const notes = [one.archived ? "archived" : "", held?.gone ? `no longer on the site (${held.gone})` : "", left.has(id) ? (held ? "changed since this copy; not read again" : "not read") : ""].filter(Boolean).join("; ");
    return `| ${held ? `[@${one.nr}](${linkTo(docOf(one.nr))})` : `@${one.nr}`} | ${cell(one.title)} | ${one.type} | ${cell(one.folders.join(", "))} | ${when(one.modified)} | ${notes} |`;
  };
  const gone = Object.entries(state.posts).filter(([, held]) => held.gone);
  return [
    `# ${header(page)}`,
    `The posts of https://piazza.com/class/${page.nid} in the feed's order. [Resources](resources.md)`,
    ["| post | title | type | folders | last change | |", "|---|---|---|---|---|---|", ...rows.map((row) => line(row.id, row)), ...gone.map(([id, held]) => line(id, held))].join("\n"),
  ].join("\n\n") + "\n";
}

function resourcesText(page: CoursePage, files: ClassFile[]): string {
  const paths = new Map(files.map((file) => [file.item.id, file.item.path]));
  const syllabus = files.find((file) => file.in === "Syllabus");
  const title = (text: string): string => cell(text).replace(/([[\]])/g, "\\$1");
  return [
    `# Resources of ${header(page)}`,
    ...(syllabus ? [`Syllabus: [${title(syllabus.name)}](${linkTo(syllabus.item.path)})`] : []),
    ...sectionsOf(page).map((section) =>
      [`## ${section.title}`, section.resources.map((one) => `- [${title(htmlText(one.subject))}](${paths.has(str(one.id)) ? linkTo(paths.get(str(one.id)) as string) : resourceAddress(page, one)})`).join("\n") || "(empty)"].join("\n\n"),
    ),
  ].join("\n\n") + "\n";
}

const run: Command = {
  spec: {
    path: "sync run",
    needs: ["out"],
    screen: { none: "a mirror written into a folder: its index.md is what one reads" },
    summary: "Mirror a class into a folder: every post as Markdown with its answers, followups and files, and the Resources tab; the next run fetches only what changed",
    flags: [
      CLASS_FLAG,
      { name: "out", type: "string", value: "<folder>", desc: "The folder of the mirror, one for each class (required)" },
      { name: "no-files", type: "boolean", desc: "Only the texts: files are linked at their address on the site and not downloaded" },
      { name: "mark-read", type: "boolean", desc: "Open the posts that would lose a mark too, as the page does: they become read" },
    ],
    notes: [
      "In the folder: index.md, posts/@12.md, posts/@12/ (its files; a followup's in posts/@12/@12_f1/), resources.md, resources/<section>/; sync.json and manifest.json are what the next run compares with",
      "The first run opens every post (one request each, a few at a time) and can be stopped and run again; a later run sends 3 requests or 4 (class page, feed, archived posts) and one for each post that changed",
      "Nothing is marked read. A post whose unread or updated mark could not be put back is left out and named, in the output and in index.md",
      "Nothing on disk is deleted: a post that is gone from the site stays, and index.md says so. Your own changes to a file of the mirror are overwritten when its post changes",
      "The feed does not tell that a followup alone was edited, or marked helpful: --fresh opens every post again",
    ],
    examples: [`${BIN} sync --class <id> --out ./my-course`, `${BIN} sync --class <id> --out ./my-course --no-files`, `${BIN} sync --class <id> --out ./my-course --fresh`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const out = flagString(parsed, "out");
    if (!out) usage("sync needs --out <folder>, the folder of the mirror", [`Run \`${BIN} sync ${classArg(nid)} --out <folder>\``]);
    const outDir = resolve(out);
    const withFiles = !flagBool(parsed, "no-files");
    const kept = dict(readJson<Dict>(join(outDir, STATE)));
    const state = stateIn(outDir, nid);
    const first = state.synced_at === "";
    state.files = withFiles;
    // The course page first: it says whether the class is inactive.
    const page = await readCoursePage(nid);
    const rows = await classPosts(nid);
    mkdirSync(outDir, { recursive: true });
    const save = (): void => writeJsonAtomic(join(outDir, STATE), state, 0o644);

    const all = wantsFresh() || kept.form !== FORM || kept.files !== withFiles;
    const wanted = rows.filter((row) => all || state.posts[row.id]?.stamp !== row.stamp || !existsSync(join(outDir, docOf(row.nr))));
    const known = new Set(Object.keys(state.posts));
    const done: PostRow[] = [];
    const written: PostRow[] = [];
    let batch: Array<{ row: PostRow; post: Dict }> = [];
    const itemsNow = (): ClassFile[] => postItems(rows.flatMap((row) => state.posts[row.id] ?? []), outDir);
    const left = await openPosts(nid, wanted, flagBool(parsed, "mark-read"), (row, post) => batch.push({ row, post }), async () => {
      const names = await people(nid, batch.flatMap(({ post }) => userIds(post)));
      for (const { row, post } of batch) {
        const { nr, stamp, title, type, folders, modified, archived } = row;
        state.posts[row.id] = { nr, stamp, title, type, folders, modified, archived, files: postFiles(post) };
      }
      const paths = new Map(withFiles ? itemsNow().map((file) => [file.item.id, file.item.path]) : []);
      for (const { row, post } of batch) {
        // Links are relative to posts/, where the document is.
        const text = postMarkdown(post, { nid, postId: row.id, names }, (address) => paths.get(address)?.replace(/^posts\//, ""));
        if (put(outDir, docOf(row.nr), text)) written.push(row);
        done.push(row);
      }
      batch = [];
      save();
    });

    const here = new Set(rows.map((row) => row.id));
    const now = new Date();
    for (const [id, held] of Object.entries(state.posts)) {
      if (here.has(id)) {
        delete held.gone;
        held.archived = rows.find((row) => row.id === id)?.archived === true;
      } else held.gone ??= `seen ${when(now.toISOString())}`;
    }
    const resources = withFiles ? await resourceItems(page, outDir) : [];
    const saved = withFiles ? await savedFiles([...itemsNow(), ...resources], outDir) : undefined;
    const missing = left.filter(({ row }) => !done.includes(row));
    put(outDir, "index.md", indexText(page, state, rows, new Set(missing.map(({ row }) => row.id))));
    put(outDir, "resources.md", resourcesText(page, resources));
    state.synced_at = now.toISOString();
    save();

    const fresh = written.filter((row) => !known.has(row.id)).length;
    const gone = Object.values(state.posts).filter((held) => held.gone);
    const again = `${BIN} sync ${classArg(nid)} --out ${JSON.stringify(outDir)}${withFiles ? "" : " --no-files"}`;
    const nothing = written.length === 0 && (saved === undefined || /no-op|^no files/.test(String(saved.result)));
    return {
      view: view(`mirror of class ${nid} on disk`),
      as_of: asOf(now),
      class: header(page),
      result: nothing && !first ? "nothing changed since the last run (no-op)" : `${plural(fresh, "new post")}, ${plural(written.length - fresh, "changed post")} written; ${rows.length - written.length - missing.length} unchanged`,
      folder: outDir,
      posts: `${rows.filter((row) => state.posts[row.id]).length} of ${plural(rows.length, "post")} in the mirror`,
      ...(written.length && !first ? { written: written.map((row) => ({ post: `@${row.nr}`, title: row.title, was: known.has(row.id) ? "changed" : "new" })) } : {}),
      ...(left.length ? { left_out: leftWords(left) } : {}),
      ...(gone.length ? { gone_from_site: `${gone.map((held) => `@${held.nr}`).join(", ")}: the copies stay` } : {}),
      files: saved ? { result: saved.result, ...(saved.count ? { count: saved.count } : {}), ...(saved.files ? { fetched: saved.files } : {}) } : "not downloaded (--no-files): the texts link their addresses on the site",
      start: "index.md",
      help: [
        ...(process.exitCode === 1 ? ["Run the same command again: files that are complete are kept, a file that was cut off continues where it stopped"] : []),
        ...(missing.length ? [`Run \`${again} --mark-read\` to add the posts left out (they become read)`] : []),
        `Run \`${again}\` again to fetch what changed`,
      ],
    };
  },
};

const group: Group = {
  name: "sync",
  summary: "A mirror of a class on disk: every post as Markdown with its answers, followups and files, and the Resources tab; the next run fetches only what changed, and nothing is marked read",
  subcommands: { run },
  fallback: "run",
};

export default group;
