import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dict, isAxiError, safeDirname, safeFilename, splitExt, str, uniqueNames, type Dict, type DownloadItem } from "axi-site-kit";
import { api } from "./api.ts";
import { type Section } from "./course-page.ts";
import { htmlText } from "./render.ts";

/**
 * The files of a class's Resources tab on disk: a folder per section, each file under the title the
 * page shows. For the commands that save them (resources download, files download, sync).
 */

export interface CourseFile {
  section: Section;
  resource: Dict;
}

export const sectionFolder = (section: Section): string => safeDirname(section.title, `section-${section.name}`);

/**
 * The name a file is saved under: its title on the page, with the stored file's extension when the
 * title has none (`stored`: the name the site sends the file under, from a HEAD request).
 */
function fileName(resource: Dict, stored = ""): string {
  const title = htmlText(resource.subject);
  const [, ext] = splitExt(title);
  const [, storedExt] = splitExt(stored);
  return safeFilename(ext || !storedExt ? title : `${title}${storedExt}`, `resource-${str(resource.id)}`);
}

/** The file name of a Content-Disposition header: `filename*` (RFC 5987) first, then `filename`. */
export function dispositionName(header: string | undefined): string {
  if (!header) return "";
  const star = /filename\*\s*=\s*[\w-]*'[^']*'([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // A malformed encoding: the plain parameter below.
    }
  }
  const quoted = /filename\s*=\s*"([^"]*)"/i.exec(header);
  if (quoted?.[1] !== undefined) return quoted[1];
  return /filename\s*=\s*([^;]+)/i.exec(header)?.[1]?.trim() ?? "";
}

/** The ids and paths a manifest.json in the folder already records (a second run keeps their names). */
export function manifestPaths(outDir: string): Map<string, string> {
  const file = join(outDir, "manifest.json");
  if (!existsSync(file)) return new Map();
  try {
    const files = dict(dict(JSON.parse(readFileSync(file, "utf8"))).files);
    const paths = new Map<string, string>();
    for (const [id, entry] of Object.entries(files)) {
      const path = str(dict(entry).path);
      if (path) paths.set(id, path);
    }
    return paths;
  } catch {
    return new Map();
  }
}

/**
 * What `downloadAll` needs for these files, under `inside` of the output folder. A title without an
 * extension (the site stores an upload's title with "_" for spaces and no extension) takes the stored
 * file's: one HEAD request each, unless an earlier run of this folder named the file.
 */
export async function courseItems(nid: string, files: CourseFile[], outDir: string, inside = ""): Promise<DownloadItem[]> {
  const kept = manifestPaths(outDir);
  const stored = new Map<string, string>();
  const bare = files.filter((entry) => !splitExt(htmlText(entry.resource.subject))[1] && !kept.has(str(entry.resource.id)));
  await api.map(bare, async (entry) => {
    const id = str(entry.resource.id);
    try {
      const { response } = await api.client().exchange("resources-file-head", { path: { nid, id } });
      stored.set(id, dispositionName(response.headers["content-disposition"]));
    } catch (error) {
      // Signed out stops the run; any other failure leaves the title as it is (the GET reports the file's own error).
      if (isAxiError(error) && error.code === "AUTH_REQUIRED") throw error;
    }
  });
  const names = uniqueNames(files.map((entry) => ({ id: str(entry.resource.id), group: sectionFolder(entry.section), name: fileName(entry.resource, stored.get(str(entry.resource.id))), created: str(entry.resource.created) })));
  return files.map((entry) => {
    const id = str(entry.resource.id);
    return { id, source: `/class_profile/get_resource/${nid}/${id}`, path: kept.get(id) ?? join(inside, sectionFolder(entry.section), names.get(id) ?? fileName(entry.resource)) };
  });
}

/** The class's syllabus, when it has one. */
export const syllabusItem = (nid: string, name: string, inside = ""): DownloadItem => ({ id: `syllabus-${nid}`, source: `/class_profile/syllabus/${nid}`, path: join(inside, safeFilename(name, "syllabus")) });
