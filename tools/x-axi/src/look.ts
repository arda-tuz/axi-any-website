import { dict, dicts, download, flagBool, framesFor, isAxiError, lookDir, mapLimit, num, plural, sheets, spoken, str, subtitles, words, type Dict, type FlagSpec, type Output, type Parsed, type Shot, type Words } from "axi-site-kit";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { api } from "./api.ts";
import { authorOf, handle, repostedIn } from "./format.ts";
import { quoteOf } from "./post.ts";
import { site } from "./site.ts";

/**
 * Looking at what hangs on posts: all pictures and the frames of all videos on one labelled sheet, and the words that are
 * said in the videos. X's own subtitles come first; without them this computer writes the sound down.
 */
const BIN = "x-axi";

interface Media {
  post: string;
  n: number;
  by: string;
  kind: "photo" | "video" | "gif";
  seconds: number;
  /** What is fetched to look at: small, because a sheet is small. */
  source: string;
  file: string;
  /** A video whose files X left out of this answer: its still picture stands for it. */
  still: boolean;
  width: number;
  height: number;
  /** The playlist, which names X's own subtitles. */
  playlist: string;
}

/** Above this length the smallest file is fetched: the frames get coarser, the wait stays short. */
const LONG = 600;
const mediaOf = (post: Dict, sharp = false): Media[] =>
  dicts(post.media_entities2).map((media, i): Media => {
    const video = dict(media.video_info);
    const size = dict(media.original_info);
    const seconds = Math.round(num(video.duration_millis) / 1000);
    const photo = media.type === "photo";
    const files = dicts(video.variants).filter((one) => one.content_type === "video/mp4").sort((a, b) => num(a.bitrate) - num(b.bitrate));
    const wide = (one: Dict): number => Math.min(...(/\/(\d+)x(\d+)\//.exec(str(one.url))?.slice(1).map(Number) ?? [0]));
    const chosen = seconds > LONG ? files[0] : (files.find((one) => wide(one) >= 320) ?? files.at(-1));
    const base = str(media.media_url_https);
    const id = str(post.rest_id);
    const still = !photo && !chosen;
    return {
      post: id,
      n: i + 1,
      by: handle(authorOf(post)),
      kind: photo ? "photo" : media.type === "animated_gif" ? "gif" : "video",
      seconds,
      source: chosen ? str(chosen.url) : `${base.replace(/\.\w+$/, "")}?format=jpg&name=${sharp ? "large" : "medium"}`,
      file: `${id}-${i + 1}${chosen ? `-${wide(chosen)}.mp4` : sharp ? "-large.jpg" : ".jpg"}`,
      still,
      width: num(size.width),
      height: num(size.height),
      playlist: str(dicts(video.variants).find((one) => str(one.content_type).toLowerCase().includes("mpegurl"))?.url),
    };
  });
/** Of a post and of everything it quotes; a repost stands for the post it shares. */
function allOf(given: Dict, sharp: boolean): Media[] {
  const out: Media[] = [];
  for (let at: Dict | undefined = repostedIn(given) ?? given; at; at = quoteOf(at)?.post) out.push(...mediaOf(at, sharp));
  return out;
}

export const hasMedia = (post: Dict): boolean => allOf(post, false).length > 0;

const text = async (url: string, dir: string, name: string): Promise<string> => {
  const path = join(dir, name);
  await download(api.client(), url, path);
  return readFileSync(path, "utf8");
};
/** X's own subtitles of a video: the playlist names them, a second one names their parts. */
async function ownSubtitles({ playlist, post, n }: Media, dir: string): Promise<Words | undefined> {
  if (!playlist) return undefined;
  const name = `${post}-${n}`;
  try {
    const line = (await text(playlist, dir, `${name}.m3u8`)).split("\n").find((row) => row.includes("TYPE=SUBTITLES"));
    const uri = /URI="([^"]+)"/.exec(line ?? "")?.[1];
    if (!line || !uri) return undefined;
    const list = new URL(uri, playlist).href;
    const parts = (await text(list, dir, `${name}-subs.m3u8`)).split("\n").filter((row) => row && !row.startsWith("#"));
    const read = await mapLimit(parts, 6, (part) => text(new URL(part, list).href, dir, `${name}-subs-${parts.indexOf(part)}.vtt`));
    const lines = subtitles(read.join("\n\n"));
    return lines.length ? { from: "X's own subtitles", language: (/LANGUAGE="([^"]+)"/.exec(line)?.[1] ?? "").toLowerCase(), lines } : undefined;
  } catch (error) {
    // Without subtitles there is still the sound.
    if (isAxiError(error)) return undefined;
    throw error;
  }
}

export interface Looking {
  /** Frames per video; without it by the length of each. */
  frames?: number;
  /** No more frames than this of one video, for the overview of many posts. */
  atMost?: number;
  /** Also write down what is said in the videos. */
  speech?: boolean;
  /** Reads one post alone: inside a list or a quote X can leave the files of a video out, the post itself has them. */
  itself?: (id: string) => Promise<Dict | undefined>;
}
/** What the listener on this computer makes out of music or silence. */
const NOBODY = /^(you|bye|thank you|thanks for watching|thank you for watching)[.!]*$/i;
function heardIn(line: string, seconds: number, from: string): string {
  const said = line.replace(/\b\d+:\d\d\b/g, " ").trim();
  if (!said) return "(nobody speaks)";
  return from !== "X's own subtitles" && NOBODY.test(said) ? `(probably nobody speaks: in ${seconds} s only "${said}" was heard)` : line;
}
/** `sheets` to open as pictures, and `said` with the words of each video. */
export async function look(posts: Dict[], { frames, atMost = Number.POSITIVE_INFINITY, speech, itself }: Looking = {}): Promise<Output> {
  const all = (sharp: boolean): Media[] => [...new Map(posts.flatMap((post) => allOf(post, sharp)).map((one) => [`${one.post}-${one.n}`, one])).values()];
  // One or two pictures fill the sheet: then small print in them can be read, and they are fetched large.
  const small = all(false);
  const sharp = small.length <= 2;
  const found = await mapLimit(sharp ? all(true) : small, 4, async (one) => {
    const post = one.still && itself ? await itself(one.post) : undefined;
    return (post && mediaOf(post, sharp)[one.n - 1]) ?? one;
  });
  if (!found.length) return { sheets: "0 pictures and videos on these posts" };
  const dir = lookDir(site);
  const missing: string[] = [];
  const there = (
    await mapLimit(found, 8, async (one): Promise<Media[]> => {
      try {
        await download(api.client(), one.source, join(dir, one.file));
        return [one];
      } catch (error) {
        if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
        missing.push(`${one.kind} ${one.n} of post ${one.post}: ${error.message}`);
        return [];
      }
    })
  ).flat();
  const films = speech ? there.filter((one) => one.kind === "video" && !one.still) : [];
  const shots = there.map((one): Shot => ({ label: `${one.post} ${one.by} ${one.kind}${one.n > 1 ? ` ${one.n}` : ""}${one.still ? " (still)" : ""}`, file: join(dir, one.file), width: one.width, height: one.height, ...(one.kind === "photo" || one.still ? {} : { seconds: one.seconds || 3, frames: frames ?? Math.min(atMost, framesFor(one.seconds || 3)) }) }));
  const name = `sheet-${new Date().toISOString().slice(0, 19).replace(/\D/g, "")}-${process.pid}`;
  const [drawn, said] = await Promise.all([
    sheets(shots, dir, name),
    (async (): Promise<Array<Words | string>> => {
      const own = await mapLimit(films, 4, (one) => ownSubtitles(one, dir));
      const heard = await words(site, films.flatMap((one, i) => (own[i] ? [] : [join(dir, one.file)])));
      return films.map((one, i) => own[i] ?? heard.get(join(dir, one.file)) ?? "nothing came back");
    })(),
  ]);
  missing.push(...drawn.failed);
  const tiles = drawn.sheets.reduce((sum, one) => sum + one.tiles, 0);
  return {
    ...(drawn.sheets.length ? { on_the_sheets: `${plural(there.length, "file")} as ${plural(tiles, "picture")}, each with the id of its post above it; a video as frames with their time` } : {}),
    sheets: drawn.sheets.length ? drawn.sheets.map((one) => one.path) : "none could be made",
    ...(missing.length ? { not_shown: missing } : {}),
    ...(films.length ? { said: films.map((one, i) => {
      const words = said[i] as Words | string;
      return { id: one.post, n: one.n, seconds: one.seconds, ...(typeof words === "string" ? { from: "-", language: "-", words: `(${words})` } : { from: words.from, language: words.language, words: heardIn(spoken(words.lines), one.seconds, words.from) }) };
    }) } : {}),
  };
}

export const LOOK: FlagSpec = { name: "look", type: "boolean", desc: "Also put the pictures and video frames of all these posts on sheets, to be opened as pictures (about 1 to 3 s more)" };
/** The sheets of a list, when `--look` asks for them; goes into the `extra` of the list. */
export const looked = async (parsed: Parsed, rows: Array<{ post?: Dict | undefined }>): Promise<Output> => {
  if (!flagBool(parsed, "look")) return {};
  const posts = rows.map(({ post }) => post).filter((post) => post !== undefined);
  return { ...(await look(posts, { atMost: 4 })), open_the_sheets: `Read each path in \`sheets\` as a picture. More frames of a video, and what is said in it: \`${BIN} post look <id>\`` };
};
