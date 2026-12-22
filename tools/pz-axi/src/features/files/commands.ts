import { resolve } from "node:path";
import { asOf, fail, flagBool, flagString, listView, paging, pagingFlags, plural, str, view, type Command, type Group, type Output, type Parsed } from "axi-site-kit";
import { filesOfPosts, leftWords, postItems, resourceItems, savedFiles, type ClassFile, type ClassFiles } from "../../class-posts.ts";
import { marked } from "../../around.ts";
import { inClass } from "../../class-page.ts";
import { header, readCoursePage, sectionsOf } from "../../course-page.ts";
import { openPostFile, openResource, openSyllabus } from "../../open-file.ts";
import { BIN, CLASS_FLAG, classOf } from "../../piazza.ts";
import { classArg } from "../../post.ts";

/**
 * Every file of a class in one place, wherever it hangs: posts, answers, followups and replies, the
 * Resources tab and the syllabus. The site has no such list; it is made from the posts themselves
 * (src/class-posts.ts opens each once, then only what changed) and the course page.
 */

const WHERE = ["all", "posts", "resources"] as const;
const WHERE_FLAG = { name: "in", type: "string" as const, value: "<where>", choices: [...WHERE], desc: "Only the files of the posts (with answers, followups and replies), or only those of the course page (Resources, syllabus); default: all" };
const NAME_FLAG = { name: "name", type: "string" as const, value: "<text>", desc: "Only files whose name or place holds this text (\"pdf\", \"Homework\", \"@12\")" };
const MARK_FLAG = { name: "mark-read", type: "boolean" as const, desc: "Open the posts that would lose a mark too, as the page does: they become read" };
const NOTES = [
  "The first run opens every post once (one request each, a few at a time), later runs only the posts that changed since; --fresh opens all of them again (the feed does not tell that a followup was edited)",
  "Nothing is marked read: a post whose unread or updated mark could not be put back is not opened, and the output names it",
  "Opening the course page makes the class the account's last class, as opening it in a browser does",
];

async function chosen(parsed: Parsed, nid: string, outDir: string): Promise<{ all: ClassFiles; files: ClassFile[] }> {
  const all = await filesOfPosts(nid, flagBool(parsed, "mark-read"));
  const where = flagString(parsed, "in") ?? "all";
  const found = [...(where === "resources" ? [] : postItems(all.posts, outDir)), ...(where === "posts" ? [] : await resourceItems(all.page, outDir))];
  const text = flagString(parsed, "name")?.toLowerCase();
  return { all, files: text === undefined ? found : found.filter((file) => `${file.name}\n${file.in}`.toLowerCase().includes(text)) };
}

const scopeWords = (parsed: Parsed): string => {
  const where = flagString(parsed, "in") ?? "all";
  const name = flagString(parsed, "name");
  return `${where === "posts" ? "in the posts" : where === "resources" ? "on the course page" : "in the posts and on the course page"}${name === undefined ? "" : ` with "${name}" in name or place`}`;
};

/** What was looked through, and the posts that were not. */
function looked(all: ClassFiles): Output {
  return {
    posts_read: `${plural(all.total - all.left.length, "post")} of ${all.total} looked through, ${all.opened} opened in this run`,
    ...(all.left.length ? { left_out: leftWords(all.left) } : {}),
  };
}

const leftHelp = (all: ClassFiles, command: string): string[] => (all.left.length ? [`Run \`${command} --mark-read\` to open the posts left out too (they become read)`] : []);

const flagsAgain = (parsed: Parsed): string => ["in", "name"].map((name) => (flagString(parsed, name) === undefined ? "" : ` --${name} ${JSON.stringify(flagString(parsed, name))}`)).join("");

/** The two places the files hang in, beside each other. */
const whereTabs = (parsed: Parsed): string => {
  const here = flagString(parsed, "in") ?? "all";
  return `files of ${marked(WHERE, here)}: \`${BIN} files list --in <where>${inClass(parsed)}\`; the Resources tab by sections: \`${BIN} resources list${inClass(parsed)}\``;
};

const list: Command = {
  spec: {
    path: "files list",
    screen: "list",
    summary: "Every file of a class in one list, wherever it hangs: posts, answers, followups, replies, the Resources sections, the syllabus",
    flags: [CLASS_FLAG, WHERE_FLAG, NAME_FLAG, MARK_FLAG, ...pagingFlags(100)],
    notes: NOTES,
    examples: [`${BIN} files list --class <id>`, `${BIN} files list --in posts`, `${BIN} files list --name pdf`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const { limit, offset } = paging(parsed);
    // The names on disk are not printed here, so no folder matters.
    const { all, files } = await chosen(parsed, nid, "");
    const again = `${BIN} files list ${classArg(nid)}${flagsAgain(parsed)}`;
    return listView({
      name: "files",
      noun: "file",
      view: view(`files of class ${nid}`, "the posts' in the feed's order, then the Resources sections' in the page's"),
      rows: files.slice(offset, offset + limit).map(({ id, name, in: where }) => ({ id, name, in: where })),
      total: files.length,
      offset,
      emptyScope: scopeWords(parsed),
      page: all.page.url + "resources",
      tabs: whereTabs(parsed),
      open: `${BIN} files view <id>${inClass(parsed)}`,
      moreCommand: again,
      extra: { class: header(all.page), ...looked(all) },
      help: [...(files.length ? [`Run \`${BIN} files download ${classArg(nid)}${flagsAgain(parsed)} --out <folder>\` to save them`] : []), ...leftHelp(all, again)],
    });
  },
};

const show: Command = {
  spec: {
    path: "files view",
    screen: "item",
    summary: "Open one file of a class, wherever it hangs, as a click on it does: it is saved into the tool's own folder and its path printed, to be read from there; with the post, answer, followup or Resources section it hangs on",
    positionals: [{ name: "file", desc: "The file's id as `files list` and `post-read view` print it: @59:1 (the first file of post 59), the id of a resource, or `syllabus`", required: true }],
    flags: [CLASS_FLAG],
    notes: ["Requests: the file alone for a file of a post that `files list` or `post-read view` has read; for a post not read yet the post first (its unread mark stays); for a resource or the syllabus the course page and the file", "A file opened before and not replaced since is not fetched again"],
    examples: [`${BIN} files view @59:1 --class <id>`, `${BIN} files view syllabus --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const id = String(parsed.positionals[0] ?? "").trim();
    const lists = `Run \`${BIN} files list ${classArg(nid)}\` for the files of the class with their ids`;
    const ofPost = /^@?(\d+):(\d+)$/.exec(id);
    if (ofPost) {
      const [, nr = "", n = ""] = ofPost;
      return openPostFile(parsed, nid, nr, Number(n), (files) => fail("NOT_FOUND", `post @${nr} of class ${nid} has ${files ? `${plural(files, "file")}: no number ${n}` : "no files"}`, [lists]));
    }
    const page = await readCoursePage(nid);
    if (id === "syllabus") return openSyllabus(parsed, page);
    for (const section of sectionsOf(page)) {
      const resource = section.resources.find((one) => str(one.id) === id);
      if (resource) return openResource(parsed, page, section, resource);
    }
    return fail("NOT_FOUND", `class ${nid} has no file '${id}'`, [lists]);
  },
};

const download: Command = {
  spec: {
    path: "files download",
    screen: { none: "files saved into a folder: `files list` is the screen they come from" },
    summary: "Download every file of a class into a folder, nested as on the site: posts/@12/, posts/@12/@12_f1/, resources/<section>/",
    flags: [CLASS_FLAG, WHERE_FLAG, NAME_FLAG, MARK_FLAG, { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }],
    notes: [...NOTES, "A file that is there already is kept, and one that was cut off continues where it stopped: run the same command again to finish or to add what is new. manifest.json in the folder records every file with its size and SHA-256"],
    examples: [`${BIN} files download --class <id> --out ./course`, `${BIN} files download --in posts --out ./course`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const outDir = resolve(flagString(parsed, "out") ?? ".");
    const { all, files } = await chosen(parsed, nid, outDir);
    const base: Output = { view: view(`files of class ${nid}`, "nested as on the site"), as_of: asOf(new Date()), class: header(all.page), ...looked(all) };
    const again = `${BIN} files download ${classArg(nid)}${flagsAgain(parsed)} --out ${JSON.stringify(outDir)}`;
    if (!files.length) return { ...base, files: `0 files ${scopeWords(parsed)}`, ...(all.left.length ? { help: leftHelp(all, again) } : {}) };
    return { ...base, ...(await savedFiles(files, outDir)), ...helpOf([...failedHelp(), ...leftHelp(all, again)]) };
  },
};

const helpOf = (help: string[]): Output => (help.length ? { help } : {});
const failedHelp = (): string[] => (process.exitCode === 1 ? ["Run the same command again: files that are complete are kept, a file that was cut off continues where it stopped"] : []);

const group: Group = {
  name: "files",
  summary: "Every file of a class in one list, wherever it hangs (posts, answers, followups, replies, Resources, syllabus), and a resumable download of all of them",
  subcommands: { list, view: show, download },
  fallback: "list",
};

export default group;
