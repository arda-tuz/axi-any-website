import { rmSync } from "node:fs";
import { extname, join } from "node:path";
import { cachePath, dict, downloadAll, formatBytes, head, moves, str, view, type Action, type Dict, type DownloadItem, type Output, type Parsed } from "axi-site-kit";
import { api } from "./api.ts";
import { placeIn } from "./around.ts";
import { inClass } from "./class-page.ts";
import { heldFilesOf, keepFilesOf, postFileId, postItems } from "./class-posts.ts";
import { courseItems, syllabusItem } from "./course-files.ts";
import { header, kindOf, resourceAddress, sectionRef, sectionsOf, type CoursePage, type Section } from "./course-page.ts";
import { wantsFresh } from "./known.ts";
import { BIN, htmlText, postUrl, when } from "./piazza.ts";
import { openPost } from "./post.ts";
import { postFiles } from "./post-view.ts";
import { site } from "./site.ts";

/**
 * What a click on one file or link of a class does. A browser shows the file; here it is saved into the
 * tool's own folder and its path printed, so that the reader opens it from there; a link has its address,
 * and one that leads to a post or a file of Piazza the command that opens it. For `resources view` and `files view`.
 */

/** Save one file into the tool's folder: where it is, or why it is not there (the command then exits 1). */
async function saved(item: DownloadItem, folder: string): Promise<Output> {
  const [row] = (await downloadAll(api.client(), [item], folder)).rows;
  if (!row || row.status === "failed") {
    process.exitCode = 1;
    return { file: `not opened: ${row?.detail ?? "the download failed"}` };
  }
  return { file: join(folder, row.path), type: extname(row.path).slice(1).toLowerCase() || "unknown: the name has no extension", size: formatBytes(row.bytes) };
}

/** The tool's folder for opened files, apart by what they are and when they last changed, so that a replaced file is fetched again. */
const folderFor = (nid: string, ...parts: string[]): string => cachePath(site, join("opened", nid, ...parts));

/** The command that opens a link inside Piazza: a post, or a file of a course page. */
function insidePiazza(address: string): Action[] {
  const post = /piazza\.com\/class\/([a-z0-9]+)(?:\/post\/|\/?\?cid=)([a-z0-9]+)/i.exec(address);
  if (post) return [{ action: "open the post it leads to", command: `${BIN} post-read view ${post[2]} --class ${post[1]}` }];
  const file = /piazza\.com\/class_profile\/get_resource\/([a-z0-9]+)\/([a-z0-9]+)/i.exec(address);
  return file ? [{ action: "open the file it leads to", command: `${BIN} resources view ${file[2]} --class ${file[1]}` }] : [];
}

/** How a command names the section: by its place on the page, so that two of one title stay apart. */
function refIn(page: CoursePage, section: Section): string {
  const all = sectionsOf(page);
  return sectionRef(all, all.find((one) => one.name === section.name) ?? section);
}

/** One resource of the Resources tab, opened. */
export async function openResource(parsed: Parsed, page: CoursePage, section: Section, resource: Dict): Promise<Output> {
  const { nid } = page;
  const id = str(resource.id);
  const c = inClass(parsed);
  const link = kindOf(resource) === "link";
  const address = resourceAddress(page, resource);
  const visibility = str(dict(resource.config).visibility);
  const date = str(dict(resource.config).date);
  const folder = folderFor(nid, `${id}-${Date.parse(str(resource.updated)) || 0}`);
  const opened: Output = link ? { address } : await saved((await courseItems(nid, [{ section, resource }], folder))[0] as DownloadItem, folder);
  const edits: Action[] = page.instructor
    ? [
        { action: "Edit (rename it)", command: `${BIN} instr-resources rename ${id} --title "<title>"${c}` },
        { action: link ? "Update link" : "Update file", command: `${BIN} instr-resources update ${id} ${link ? "--url <url>" : "--file <file>"}${c}` },
        { action: visibility === "instructors" ? "Visibility: show it to everyone" : "Visibility: instructors only", command: `${BIN} instr-resources visibility ${id} ${visibility === "instructors" ? "all" : "instructors"}${c}` },
        ...(section.hasDate ? [{ action: date ? "change its date" : "Add date", command: `${BIN} instr-resources date ${id} --on <date>${c}` }] : []),
        { action: "Post a note about it", command: `${BIN} instr-resources post-note ${id}${c}` },
        { action: "Delete it", command: `${BIN} instr-resources delete ${id}${c}` },
      ]
    : [];
  return {
    ...head(view(`${link ? "link" : "file"} "${htmlText(resource.subject)}" of the Resources tab of class ${nid}`), { page: `${page.url}resources` }),
    class: header(page),
    id,
    in: `Resources: ${section.title}`,
    ...(date ? { [section.dateTitle || "date"]: date } : {}),
    added: when(resource.created),
    ...(str(resource.updated) && str(resource.updated) !== str(resource.created) ? { modified: when(resource.updated) } : {}),
    ...(page.instructor ? { visibility: visibility === "all" ? "All" : visibility === "instructors" ? "Instructors" : visibility } : {}),
    ...opened,
    ...placeIn(nid, id),
    ...moves([...(link ? insidePiazza(address) : [{ action: "save it into a folder of yours", command: `${BIN} resources download ${id} --out <folder>${c}` }]), ...edits, { action: "see the section it is in", command: `${BIN} resources list --section ${JSON.stringify(refIn(page, section))}${c}` }]),
  };
}

/** The class's syllabus, opened. The page does not say when it was replaced, so it is fetched each time. */
export async function openSyllabus(parsed: Parsed, page: CoursePage): Promise<Output> {
  const { nid } = page;
  const c = inClass(parsed);
  const name = str(page.network.syllabus);
  const base: Output = { ...head(view(`syllabus of class ${nid}`), { page: `${page.url}resources` }), class: header(page) };
  if (!name) return { ...base, file: `none: class ${nid} has no syllabus (the course page shows no Syllabus)`, ...moves(page.instructor ? [{ action: "Add Syllabus", command: `${BIN} instr-resources syllabus-upload <file>${c}` }] : []) };
  const folder = folderFor(nid, "syllabus");
  rmSync(folder, { recursive: true, force: true });
  return {
    ...base,
    name,
    in: "Syllabus",
    ...(await saved(syllabusItem(nid, name), folder)),
    ...placeIn(nid, "syllabus"),
    ...moves([
      { action: "save it into a folder of yours", command: `${BIN} resources syllabus --out <folder>${c}` },
      ...(page.instructor
        ? [
            { action: "replace it", command: `${BIN} instr-resources syllabus-upload <file>${c}` },
            { action: "Delete Syllabus", command: `${BIN} instr-resources syllabus-delete${c}` },
          ]
        : []),
    ]),
  };
}

/**
 * A file linked in a post, an answer or a followup, opened. Which files the post links is known from the
 * list that printed the id; only when nothing has read the post yet is it opened, keeping its marks.
 */
export async function openPostFile(parsed: Parsed, nid: string, nr: string, n: number, missing: (count: number) => never): Promise<Output> {
  const c = inClass(parsed);
  let files = wantsFresh() ? undefined : heldFilesOf(nid, Number(nr));
  if (!files?.[n - 1]) {
    const { post } = await openPost(nid, nr);
    files = postFiles(post);
    keepFilesOf(nid, post, files);
  }
  const file = files[n - 1];
  if (!file) return missing(files.length);
  const folder = folderFor(nid, "posts");
  const id = postFileId(Number(nr), n - 1);
  const item = postItems([{ nr: Number(nr), files: [file] }], folder)[0]?.item as DownloadItem;
  const followup = /^@\d+_(\w+)/.exec(file.in)?.[1];
  return {
    ...head(view(`file "${file.name}" of post @${nr} in class ${nid}`), { page: followup ? `${postUrl(nid, Number(nr))}_${followup}` : postUrl(nid, Number(nr)) }),
    id,
    in: file.in,
    ...(await saved(item, folder)),
    ...placeIn(nid, id),
    ...moves([
      { action: "open the post it hangs on", command: `${BIN} post-read view ${nr}${c}` },
      { action: "save it into a folder of yours", command: `${BIN} post-read download ${nr} ${JSON.stringify(file.name)} --out <folder>${c}` },
      ...(files.length > 1 ? [{ action: `open another of the ${files.length} files of the post`, command: `${BIN} files view @${nr}:<n>${c}` }] : []),
    ]),
  };
}
