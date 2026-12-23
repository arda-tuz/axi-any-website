import { dict, download, flagBool, framesFor, isAxiError, lookDir, mapLimit, plural, sheets, spoken, words, type Dict, type FlagSpec, type Output, type Parsed, type Shot } from "axi-site-kit";
import { join } from "node:path";
import { api } from "./api.ts";
import { at, BIN, idOf, mediaOf, quoted, reposted, type Medium } from "./format.ts";
import { site } from "./site.ts";

/** Looking at what hangs on posts: all pictures and the frames of all videos on one labelled sheet, and the words said in the videos. */

export interface File extends Medium {
  post: string;
  by: string;
  file: string;
}
/** The files of a post and of the post it quotes; a repost stands for the post it shares. */
export function filesOf(given: Dict): File[] {
  const post = reposted(given) ?? given;
  return [post, quoted(post)].flatMap((one) => (one ? mediaOf(one).map((medium) => ({ ...medium, post: idOf(one), by: at(dict(one.user)), file: `${idOf(one)}-${medium.n}.${medium.kind === "video" ? "mp4" : "jpg"}` })) : []));
}

export const LOOK: FlagSpec = { name: "look", type: "boolean", desc: "Also put the pictures and video frames of all these posts on sheets, to be opened as pictures" };
export const wantsLook = (parsed: Parsed): boolean => flagBool(parsed, "look");

/** What the listener on this computer makes out of music or silence. */
const NOBODY = /^(you|bye|thank you|thanks for watching)[.!]*$/i;
/** `sheets` to open as pictures, and `said` with the words of each video. */
export async function look(posts: Dict[], { frames, atMost = Number.POSITIVE_INFINITY, speech = false }: { frames?: number; atMost?: number; speech?: boolean } = {}): Promise<Output> {
  const files = [...new Map(posts.flatMap(filesOf).map((one) => [one.file, one])).values()];
  if (!files.length) return { sheets: "0 pictures and videos on these posts" };
  const dir = lookDir(site);
  const missing: string[] = [];
  const there = (
    await mapLimit(files, 8, async (one): Promise<File[]> => {
      try {
        await download(api.client(), one.url, join(dir, one.file));
        return [one];
      } catch (error) {
        if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
        missing.push(`${one.kind} ${one.n} of post ${one.post}: ${error.message}`);
        return [];
      }
    })
  ).flat();
  const films = speech ? there.filter((one) => one.kind === "video") : [];
  const shots = there.map((one): Shot => ({ label: `${one.post} ${one.by} ${one.kind}${one.n > 1 ? ` ${one.n}` : ""}`, file: join(dir, one.file), width: one.width, height: one.height, ...(one.kind === "video" ? { seconds: one.seconds || 3, frames: frames ?? Math.min(atMost, framesFor(one.seconds || 3)) } : {}) }));
  const [drawn, heard] = await Promise.all([sheets(shots, dir, `sheet-${new Date().toISOString().slice(0, 19).replace(/\D/g, "")}-${process.pid}`), words(site, films.map((one) => join(dir, one.file)))]);
  missing.push(...drawn.failed);
  return {
    ...(drawn.sheets.length ? { on_the_sheets: `${plural(there.length, "file")}, each with the id of its post above it; a video as frames with their time` } : {}),
    sheets: drawn.sheets.length ? drawn.sheets.map((one) => one.path) : "none could be made",
    ...(missing.length ? { not_shown: missing } : {}),
    ...(films.length
      ? {
          said: films.map((one) => {
            const said = heard.get(join(dir, one.file));
            if (typeof said !== "object") return { id: one.post, n: one.n, seconds: one.seconds, language: "-", words: `(${said ?? "nothing came back"})` };
            const line = spoken(said.lines);
            const bare = line.replace(/\b\d+:\d\d\b/g, " ").trim();
            return { id: one.post, n: one.n, seconds: one.seconds, language: said.language, words: !bare || NOBODY.test(bare) ? "(nobody speaks)" : line };
          }),
        }
      : {}),
    open_the_sheets: `Read each path in \`sheets\` as a picture${speech ? "" : `. More frames of a video, and what is said in it: \`${BIN} post look <id>\``}`,
  };
}
