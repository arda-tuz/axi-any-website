import { closeSync, fstatSync, openSync, readFileSync, readSync } from "node:fs";
import { basename, resolve } from "node:path";
import { formatBytes, usage } from "axi-site-kit";

/** A picture or video from disk, with what Threads wants to know about it before it takes the bytes. */
export interface Given {
  path: string;
  kind: "picture" | "video";
  type: string;
  width: number;
  height: number;
  seconds: number;
  /** `cat.jpg, 640x480, 81 KB` */
  says: string;
  data: () => Uint8Array;
}
/** The composer of the page takes this many in one post. */
export const MOST_FILES = 20;

type Read = (at: number, count: number) => Buffer;
type Size = Pick<Given, "width" | "height" | "seconds">;

/** Width and height from the frame header of a JPEG. */
function jpeg(read: Read, end: number): Size | undefined {
  for (let at = 2; at + 9 < end; ) {
    const head = read(at, 9);
    if (head[0] !== 0xff) return undefined;
    const mark = head[1] as number;
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { height: head.readUInt16BE(5), width: head.readUInt16BE(7), seconds: 0 };
    at += mark === 0xff ? 1 : 2 + head.readUInt16BE(2);
  }
  return undefined;
}
function webp(head: Buffer): Size | undefined {
  const kind = head.toString("latin1", 12, 16);
  if (kind === "VP8X") return { width: head.readUIntLE(24, 3) + 1, height: head.readUIntLE(27, 3) + 1, seconds: 0 };
  if (kind === "VP8 ") return { width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff, seconds: 0 };
  if (kind === "VP8L") return { width: (head.readUInt32LE(21) & 0x3fff) + 1, height: ((head.readUInt32LE(21) >> 14) & 0x3fff) + 1, seconds: 0 };
  return undefined;
}
/** Size and length of an MP4 or MOV: `moov/mvhd` and the first `moov/trak/tkhd` that has a size. */
function film(read: Read, end: number, from = 0, found: Size = { width: 0, height: 0, seconds: 0 }): Size {
  for (let at = from; at + 8 <= end; ) {
    const head = read(at, 16);
    const name = head.toString("latin1", 4, 8);
    const long = head.readUInt32BE(0) === 1 && head.length === 16;
    const length = long ? Number(head.readBigUInt64BE(8)) : head.readUInt32BE(0) || end - at;
    if (length < 8) break;
    const start = at + (long ? 16 : 8);
    if (name === "moov" || name === "trak") film(read, Math.min(end, at + length), start, found);
    const box = name === "mvhd" || name === "tkhd" ? read(start, 96) : undefined;
    if (box && name === "mvhd") {
      const [scale, units] = box[0] === 1 ? [box.readUInt32BE(20), Number(box.readBigUInt64BE(24))] : [box.readUInt32BE(12), box.readUInt32BE(16)];
      found.seconds = scale ? units / scale : 0;
    } else if (box && !found.width) {
      const last = box[0] === 1 ? 88 : 76;
      found.width = box.readUInt32BE(last) >> 16;
      found.height = box.readUInt32BE(last + 4) >> 16;
    }
    at += length;
  }
  return found;
}

export function givenFile(name: string): Given {
  const path = resolve(name);
  let file: number;
  try {
    file = openSync(path, "r");
  } catch {
    return usage(`there is no file ${path} that can be read`);
  }
  try {
    const { size } = fstatSync(file);
    const read: Read = (at, count) => {
      const out = Buffer.alloc(Math.max(0, Math.min(count, size - at)));
      readSync(file, out, 0, out.length, at);
      return out;
    };
    // By its first bytes: a wrong ending in the name would only show up at the site.
    const head = read(0, 40);
    const latin = head.toString("latin1");
    const made = (kind: Given["kind"], type: string, of: Size | undefined): Given => {
      if (!of?.width || !of.height) return usage(`${path} says nothing about its size, so Threads would not take it`);
      return { path, kind, type, ...of, says: `${basename(path)}, ${of.width}x${of.height}${kind === "video" ? `, ${Math.round(of.seconds)} s` : ""}, ${formatBytes(size)}`, data: () => readFileSync(path) };
    };
    if (head[0] === 0xff && head[1] === 0xd8) return made("picture", "image/jpeg", jpeg(read, size));
    if (latin.startsWith("\x89PNG")) return made("picture", "image/png", { width: head.readUInt32BE(16), height: head.readUInt32BE(20), seconds: 0 });
    if (latin.startsWith("RIFF") && latin.slice(8, 12) === "WEBP") return made("picture", "image/webp", webp(head));
    if (latin.slice(4, 8) === "ftyp" && !/^(?:avif|avis|heic|heix|mif1|msf1)/.test(latin.slice(8, 12))) return made("video", "video/mp4", film(read, size));
    return usage(`${path} is no kind of file that Threads takes`, ["It takes JPG, PNG and WEBP pictures, and MP4 and MOV videos"]);
  } finally {
    closeSync(file);
  }
}
