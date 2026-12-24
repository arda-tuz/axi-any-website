import { mkdtemp, open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { dict, download, fail, formatBytes, safeFilename, str, usage, type Dict, type WriteStep } from "axi-site-kit";
import { api } from "./api.ts";

/** Files of this computer or of the web on their way into Notion. */

const TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", heic: "image/heic", ico: "image/vnd.microsoft.icon", tif: "image/tiff", tiff: "image/tiff", bmp: "image/bmp", apng: "image/apng", avif: "image/avif",
  pdf: "application/pdf", json: "application/json", txt: "text/plain", md: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values", html: "text/html", htm: "text/html", xml: "text/xml", css: "text/css", yaml: "application/x-yaml", yml: "application/x-yaml", ics: "text/calendar", gpx: "application/gpx+xml",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", epub: "application/epub+zip", zip: "application/zip",
  mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", aac: "audio/aac", mid: "audio/midi", midi: "audio/midi", wma: "audio/x-ms-wma",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo", mpeg: "video/mpeg", m4v: "video/x-m4v", wmv: "video/x-ms-wmv", flv: "video/x-flv",
};

export interface LocalFile {
  path: string;
  name: string;
  bytes: number;
  type: string | undefined;
  /** What it becomes on a page. */
  kind: "image" | "video" | "audio" | "pdf" | "file";
}

export const typeOfName = (name: string): string | undefined => TYPES[extname(name).slice(1).toLowerCase()];

export const kindOfType = (type: string | undefined): LocalFile["kind"] => (type === "application/pdf" ? "pdf" : (/^(image|video|audio)\//.exec(type ?? "")?.[1] as LocalFile["kind"] | undefined) ?? "file");

/** The files that were named: a path as it is; an address of the web is fetched first, so that it may redirect and need no public direct link. */
export async function localFiles(given: string[], name?: string): Promise<{ files: LocalFile[]; done: () => Promise<void> }> {
  if (name && given.length > 1) usage("--name is for one file");
  let folder: string | undefined;
  const files: LocalFile[] = [];
  for (const [i, one] of given.entries()) {
    let path = one;
    let called = name ?? basename(one);
    let said: string | undefined;
    if (/^https?:\/\//i.test(one)) {
      folder ??= await mkdtemp(join(tmpdir(), "notion-axi-"));
      const last = decodeURIComponent(new URL(one).pathname.split("/").filter(Boolean).pop() ?? "file");
      path = join(folder, `${i}-${safeFilename(last, "file")}`);
      const got = await download(api.client(), one, path);
      said = got.contentType?.split(";")[0];
      called = name ?? last;
      const ending = Object.entries(TYPES).find(([, type]) => type === said)?.[0];
      if (!extname(called) && ending) called += `.${ending}`;
    }
    const about = await stat(path).catch(() => fail("IO_ERROR", `there is no file ${path}`));
    if (!about.isFile()) fail("IO_ERROR", `${path} is not a file`);
    if (!about.size) fail("IO_ERROR", `${path} is empty: Notion takes no empty file`);
    const type = typeOfName(called) ?? said;
    files.push({ path, name: called, bytes: about.size, type, kind: kindOfType(type) });
  }
  return { files, done: async () => void (folder && (await rm(folder, { recursive: true, force: true }))) };
}

const PART = 10 * 1024 * 1024;
/** Above this size Notion wants a file in parts. */
const WHOLE = 20 * 1024 * 1024;

async function piece(path: string, start: number, bytes: number): Promise<Uint8Array> {
  const file = await open(path);
  try {
    const data = new Uint8Array(bytes);
    await file.read(data, 0, bytes, start);
    return data;
  } finally {
    await file.close();
  }
}

export interface Uploads {
  steps: WriteStep[];
  /** The ids of the uploads, from the answers of the steps. */
  ids: (answers: unknown[]) => string[];
}

/** The requests that bring files into Notion: two for a small one, and one more for each part of a big one. */
export async function uploadSteps(files: LocalFile[]): Promise<Uploads> {
  const steps: WriteStep[] = [];
  const at: number[] = [];
  for (const file of files) {
    const mine = steps.length;
    at.push(mine);
    const id = (answers: unknown[]): string => str(dict(answers[mine]).id);
    const parts = file.bytes > WHOLE ? Math.ceil(file.bytes / PART) : 1;
    const about = { filename: file.name, ...(file.type ? { content_type: file.type } : {}) };
    steps.push({ says: `announce ${file.name} (${formatBytes(file.bytes)})`, operation: "rest-upload-create", input: { body: parts > 1 ? { mode: "multi_part", number_of_parts: parts, ...about } : { mode: "single_part", ...about } } });
    for (let part = 0; part < parts; part++) {
      const data = await piece(file.path, part * PART, parts > 1 ? Math.min(PART, file.bytes - part * PART) : file.bytes);
      const input = { files: { file: { name: file.name, data, ...(file.type ? { type: file.type } : {}) } }, ...(parts > 1 ? { body: { part_number: String(part + 1) } } : {}) };
      steps.push({ says: `send ${file.name}${parts > 1 ? `, part ${part + 1} of ${parts}` : ""}`, operation: "rest-upload-send", input: { path: { id: "(the id of the upload)" }, ...input }, from: (answers) => ({ path: { id: id(answers) }, ...input }) });
    }
    if (parts > 1) steps.push({ says: `finish ${file.name}`, operation: "rest-upload-complete", input: { path: { id: "(the id of the upload)" }, body: {} }, from: (answers) => ({ path: { id: id(answers) }, body: {} }) });
  }
  return { steps, ids: (answers) => at.map((index) => str(dict(answers[index]).id)) };
}

/** An uploaded file as the official API wants it named inside a block, a property, an icon, a comment. */
export const uploaded = (id: string): Dict => ({ type: "file_upload", file_upload: { id } });
