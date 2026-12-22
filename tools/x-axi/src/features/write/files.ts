import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { resolve } from "node:path";
import { usage, type Output } from "axi-site-kit";

/** The files of a post, checked by the rules of X's composer before anybody opens a browser. */
export interface MediaFile {
  path: string;
  kind: "photo" | "gif" | "video";
  bytes: number;
  seconds?: number;
}
const MB = 1024 * 1024;
export const MOST_FILES = 4;
const GIF_MAX = 15 * MB;
/** The composer's own limits when X sets none for the account. */
const SHORT_VIDEO = { bytes: 512 * MB, seconds: 140 };
const LONG_VIDEO = { bytes: 1024 * MB, seconds: 600 };

const size = (bytes: number): string => (bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);

function inspect(given: string): MediaFile {
  const path = resolve(given);
  let file: number;
  try {
    file = openSync(path, "r");
  } catch {
    return usage(`there is no file ${path} that can be read`);
  }
  try {
    const stat = fstatSync(file);
    if (!stat.isFile()) usage(`${path} is not a file`);
    if (stat.size === 0) usage(`${path} is empty`);
    const read = (at: number, count: number): Buffer => {
      const out = Buffer.alloc(Math.max(0, Math.min(count, stat.size - at)));
      readSync(file, out, 0, out.length, at);
      return out;
    };
    // By its first bytes: a wrong ending in the name would only show up in the page.
    const head = read(0, 16);
    const latin = head.toString("latin1");
    if (head[0] === 0xff && head[1] === 0xd8) return { path, kind: "photo", bytes: stat.size };
    if (latin.startsWith("\x89PNG") || (latin.startsWith("RIFF") && latin.slice(8, 12) === "WEBP")) return { path, kind: "photo", bytes: stat.size };
    if (/^GIF8[79]a/.test(latin)) return { path, kind: "gif", bytes: stat.size };
    if (latin.slice(4, 8) === "ftyp" && !/^(?:avif|avis|heic|heix|mif1|msf1)/.test(latin.slice(8, 12))) {
      const seconds = duration(read, stat.size);
      return { path, kind: "video", bytes: stat.size, ...(seconds === undefined ? {} : { seconds }) };
    }
    return usage(`${path} is no kind of file that X takes: it wants JPG, PNG, WEBP, GIF, MP4 or MOV`);
  } finally {
    closeSync(file);
  }
}

/** The length of an MP4 or MOV, from its box `moov/mvhd`. */
function duration(read: (at: number, count: number) => Buffer, end: number, inside = 0): number | undefined {
  for (let at = inside; at + 8 <= end; ) {
    const head = read(at, 16);
    const name = head.toString("latin1", 4, 8);
    const long = head.readUInt32BE(0) === 1 && head.length === 16;
    const length = long ? Number(head.readBigUInt64BE(8)) : head.readUInt32BE(0) || end - at;
    const start = at + (long ? 16 : 8);
    if (length < 8) return undefined;
    if (name === "moov") return duration(read, Math.min(end, at + length), start);
    if (name === "mvhd") {
      const box = read(start, 32);
      if (box.length < 32) return undefined;
      const [scale, units] = box[0] === 1 ? [box.readUInt32BE(20), Number(box.readBigUInt64BE(24))] : [box.readUInt32BE(12), box.readUInt32BE(16)];
      return scale ? Math.round(units / scale) : undefined;
    }
    at += length;
  }
  return undefined;
}

/** Refuses what X would refuse; `notes` is what the user should know before posting. */
export function checkFiles(given: string[], longVideo: boolean): { files: MediaFile[]; notes: string[] } {
  if (given.length > MOST_FILES) usage(`${given.length} files; a post takes ${MOST_FILES} at most`);
  const files = given.map(inspect);
  const twice = files.find((file, at) => files.findIndex((other) => other.path === file.path) !== at);
  if (twice) usage(`${twice.path} is named twice`);
  const notes: string[] = [];
  const limit = longVideo ? LONG_VIDEO : SHORT_VIDEO;
  for (const file of files) {
    if (file.kind === "gif" && file.bytes > GIF_MAX) usage(`${file.path} has ${size(file.bytes)}; X takes a GIF up to ${size(GIF_MAX)}`);
    if (file.kind === "photo" && file.bytes > 5 * MB) notes.push(`${file.path} has ${size(file.bytes)}: X's page makes it smaller than 5 MB before the upload, with some loss`);
    if (file.kind !== "video") continue;
    const over = [file.bytes > limit.bytes ? `${size(file.bytes)} (limit ${size(limit.bytes)})` : "", (file.seconds ?? 0) > limit.seconds ? `${file.seconds} s (limit ${limit.seconds} s)` : ""].filter(Boolean).join(" and ");
    if (over && !longVideo) usage(`${file.path} has ${over}: this account cannot post it`);
    if (over) notes.push(`${file.path} has ${over}. X can allow this account more than that; the page says so when the file is added`);
    if (file.seconds === undefined) notes.push(`the length of ${file.path} could not be read; ${limit.seconds} s are allowed at least`);
  }
  return { files, notes };
}

export const fileRow = (file: MediaFile): Output => ({ kind: file.kind, size: size(file.bytes), seconds: file.seconds ?? "-", path: file.path });
