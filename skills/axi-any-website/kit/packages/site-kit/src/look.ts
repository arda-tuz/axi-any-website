import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { mapLimit } from "./json.ts";
import type { Site } from "./site.ts";
import { cachePath } from "./state.ts";

/**
 * Looking at pictures and videos. An agent sees one picture per call, so many pictures cost many calls; here they
 * become one: `sheets` puts pictures and the frames of videos side by side on labelled sheets, `words` writes down
 * what is said in them. Everything happens on this computer: ffmpeg for the pictures, faster-whisper (run by `uv`,
 * which installs it on the first use) for the speech.
 */
const run = promisify(execFile);
const BIG = 64 * 1024 * 1024;

export interface Shot {
  /** What the sheet writes above it: the item's id, whose it is. */
  label: string;
  /** The file on this computer. */
  file: string;
  /** The length of a video or an animation; absent for a still picture. */
  seconds?: number;
  /** Frames of this one; without it, by its length. */
  frames?: number;
  /** Width by height, to put it into a fitting box. */
  width?: number;
  height?: number;
}

export interface Sheet {
  path: string;
  /** How many pictures and frames are on it. */
  tiles: number;
}

const WIDTH = 1560;
const GAP = 6;
/** The strip above a picture that holds its label, so that nothing of the picture is covered. */
const STRIP = 32;
/** Rows of a sheet: more, and a viewer scales the sheet down until nothing can be read. */
const HEIGHT = 1600;
/** ffmpeg keeps colours for two pixels at a time: an odd side does not fit into its box. */
const even = (side: number): number => 2 * Math.floor(side / 2);
const NONE = "ffmpeg is not installed: the files can be opened one by one";

/** So many frames show a video of this length: a short one closely, a long one in outline. */
export const framesFor = (seconds: number): number => (seconds <= 4 ? 2 : seconds <= 15 ? 3 : seconds <= 60 ? 6 : seconds <= 300 ? 9 : 12);

const tall = (shot: Shot): boolean => (shot.height ?? 1) > (shot.width ?? 1) * 1.15;

/**
 * Labelled sheets of all shots, in their order, wide ones and tall ones apart. A picture gets as much room as the number
 * of pictures leaves it. `failed` names what ffmpeg could not read.
 */
export async function sheets(shots: Shot[], outDir: string, name: string): Promise<{ sheets: Sheet[]; failed: string[] }> {
  const work = mkdtempSync(join(tmpdir(), "sheets-"));
  mkdirSync(outDir, { recursive: true });
  const failed: string[] = [];
  try {
    const made = await Promise.all(
      [shots.filter((shot) => !tall(shot)), shots.filter(tall)].map(async (group, g): Promise<Sheet[]> => {
        const count = (shot: Shot): number => (shot.seconds === undefined ? 1 : (shot.frames ?? framesFor(shot.seconds)));
        const total = group.reduce((sum, shot) => sum + count(shot), 0);
        if (!total) return [];
        const columns = g === 1 ? Math.min(total, 4) : total === 1 ? 1 : total <= 4 ? 2 : 3;
        const width = even(WIDTH / Math.max(columns, g === 1 ? 2 : 1) - GAP);
        const height = even(g === 1 ? Math.min(width * 1.6, HEIGHT) : width * 0.66);
        const tiles = (
          await mapLimit(group, 4, async (shot): Promise<string[]> => {
            const stem = join(work, `${g}-${group.indexOf(shot)}`);
            const frames = count(shot);
            writeFileSync(`${stem}.txt`, shot.label);
            const text = (more: string, x: string): string => `drawtext=${more}:fontsize=${width < 450 ? 14 : 18}:fontcolor=white:box=1:boxcolor=black:boxborderw=5:x=${x}:y=7`;
            const filters = [
              ...(shot.seconds === undefined ? [] : [`fps=${frames}/${Math.max(shot.seconds, 0.5)}`]),
              `scale=${width}:${height - STRIP}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
              `pad=${width}:${height}:(ow-iw)/2:${STRIP}+(oh-${STRIP}-ih)/2:color=0x202020`,
              text(`textfile=${stem}.txt:expansion=none`, "7"),
              ...(shot.seconds === undefined ? [] : [text("text='%{eif\\:trunc(t/60)\\:d}\\:%{eif\\:mod(t\\,60)\\:d\\:2}'", "w-tw-7")]),
              "format=yuvj420p",
            ];
            try {
              await run("ffmpeg", ["-v", "error", "-y", "-i", shot.file, "-vf", filters.join(","), "-frames:v", String(frames), "-q:v", "3", `${stem}-%02d.jpg`], { maxBuffer: BIG });
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code === "ENOENT") throw error;
              failed.push(shot.label);
              return [];
            }
            return readdirSync(work).filter((file) => file.startsWith(`${g}-${group.indexOf(shot)}-`)).sort().map((file) => join(work, file));
          })
        ).flat();
        const rows = Math.max(1, Math.floor(HEIGHT / (height + GAP)));
        const pages = Array.from({ length: Math.ceil(tiles.length / (columns * rows)) }, (_, i) => tiles.slice(i * columns * rows, (i + 1) * columns * rows));
        return mapLimit(pages, 4, async (page): Promise<Sheet> => {
          const at = pages.indexOf(page);
          const path = join(outDir, `${name}${g === 1 ? "-tall" : ""}${pages.length > 1 ? `-${at + 1}` : ""}.jpg`);
          const listed = join(work, `${g}-page-${at}.txt`);
          writeFileSync(listed, page.map((file) => `file '${file}'\n`).join(""));
          await run("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", listed, "-vf", `tile=${columns}x${Math.ceil(page.length / columns)}:padding=${GAP}:color=white`, "-frames:v", "1", "-q:v", "4", path], { maxBuffer: BIG });
          return { path, tiles: page.length };
        });
      }),
    );
    return { sheets: made.flat(), failed };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { sheets: [], failed: [NONE] };
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export interface Line {
  /** Seconds from the start. */
  at: number;
  text: string;
}
export interface Words {
  /** Who wrote it down: the site's own subtitles, or this computer from the sound. */
  from: string;
  language: string;
  lines: Line[];
}

/** `0:12 What is said there`, in pieces of about half a minute: a line per breath costs more than it tells. */
export function spoken(lines: Line[], every = 25): string {
  const pieces: Line[] = [];
  for (const { at, text } of lines) {
    const last = pieces.at(-1);
    if (last && at - last.at < every) last.text += ` ${text.trim()}`;
    else pieces.push({ at, text: text.trim() });
  }
  return pieces.map(({ at, text }) => `${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, "0")} ${text}`).join("\n");
}

/** Subtitles in the WebVTT form, one file or its parts one after the other. */
export function subtitles(vtt: string): Line[] {
  const out: Line[] = [];
  for (const block of vtt.replace(/\r/g, "").split(/\n\n+/)) {
    const rows = block.split("\n");
    const time = rows.findIndex((row) => row.includes("-->"));
    if (time < 0) continue;
    const [seconds = 0, minutes = 0, hours = 0] = (rows[time] as string).split("-->")[0]?.trim().split(":").map(Number).reverse() ?? [];
    const text = rows.slice(time + 1).join(" ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
    // A cue that crosses the border of two parts stands in both.
    if (text && out.at(-1)?.text !== text) out.push({ at: hours * 3600 + minutes * 60 + seconds, text });
  }
  return out;
}

/** PyAV 19 dropped an argument that this faster-whisper still passes. */
const PACKAGES = ["faster-whisper==1.2.1", "av<19"];
const ON_CARD = ["nvidia-cublas-cu12", "nvidia-cudnn-cu12>=9,<10"];
/** One process for all files, because loading the model takes longer than a short video. A line of JSON per file. */
const SCRIPT = `import ctypes, glob, json, sys
try:
    import nvidia
    for folder in nvidia.__path__:
        for lib in sorted(glob.glob(folder + "/*/lib/*.so*")):
            try:
                ctypes.CDLL(lib, mode=ctypes.RTLD_GLOBAL)
            except OSError:
                pass
except ImportError:
    pass
from faster_whisper import BatchedInferencePipeline, WhisperModel

def load(name, **how):
    # Without a look at the network when the model is on this computer.
    try:
        return BatchedInferencePipeline(WhisperModel(name, local_files_only=True, **how))
    except Exception:
        return BatchedInferencePipeline(WhisperModel(name, **how))

def heard(path):
    parts, info = pipe.transcribe(path, batch_size=8, beam_size=1, without_timestamps=False)
    return {"file": path, "language": info.language, "lines": [{"at": p.start, "text": p.text} for p in parts]}

card, files = sys.argv[1] == "card", sys.argv[2:]
pipe = None
for path in files:
    # The card can be missing its libraries or its memory: then the processor does it, with a smaller model.
    while True:
        try:
            if pipe is None:
                pipe = load("turbo", device="cuda", compute_type="float16") if card else load("small", device="cpu", compute_type="int8")
            said = heard(path)
        except Exception as error:
            if isinstance(error, IndexError):
                said = {"file": path, "why": "no sound in it"}
            elif card:
                card, pipe = False, None
                continue
            else:
                said = {"file": path, "why": str(error)[:200]}
        print(json.dumps(said), flush=True)
        break
`;

/** What is said in these files, by path; a string says why there is nothing. The first use downloads the model (1.6 GB with a graphics card, 0.5 GB without). */
export async function words(site: Site, files: string[]): Promise<Map<string, Words | string>> {
  const out = new Map<string, Words | string>();
  if (!files.length) return out;
  const script = cachePath(site, "words.py");
  mkdirSync(dirname(script), { recursive: true, mode: 0o700 });
  const card = existsSync("/proc/driver/nvidia/version");
  // As a script with its own list of packages: then uv gives it an environment without the packages of the system.
  writeFileSync(script, `# /// script\n# requires-python = ">=3.10,<3.14"\n# dependencies = ${JSON.stringify([...PACKAGES, ...(card ? ON_CARD : [])])}\n# ///\n${SCRIPT}`);
  try {
    const { stdout } = await run("uv", ["run", "--script", script, card ? "card" : "none", ...files], { maxBuffer: BIG });
    for (const line of stdout.split("\n").filter((text) => text.startsWith("{"))) {
      const said = JSON.parse(line) as { file: string; language?: string; lines?: Line[]; why?: string };
      out.set(said.file, said.lines ? { from: "written down on this computer from the sound", language: said.language ?? "", lines: said.lines } : (said.why ?? "it could not be read"));
    }
  } catch (error) {
    const why = (error as NodeJS.ErrnoException).code === "ENOENT" ? "`uv` is not installed, which runs the speech recognition" : `the speech recognition failed: ${String((error as { stderr?: string }).stderr || (error as Error).message).trim().split("\n").at(-1)?.slice(0, 200)}`;
    for (const file of files) if (!out.has(file)) out.set(file, why);
  }
  return out;
}

const DAY = 86_400_000;
/** A folder for files that were fetched only to be looked at; what is older than a day goes. */
export function lookDir(site: Site): string {
  const dir = cachePath(site, "look");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (Date.now() - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0) > DAY) rmSync(path, { recursive: true, force: true });
  }
  return dir;
}
