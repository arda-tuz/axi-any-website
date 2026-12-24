import { execFile } from "node:child_process";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { dict, download, fail, lookDir, mapLimit, str, type Dict } from "axi-site-kit";
import { api } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The little pictures that the page shows above its time bar. YouTube keeps them ready for every video, one for every few
 * seconds, many on one sheet: to look through an hour of film takes a few pictures and no film.
 */
const run = promisify(execFile);
interface Level {
  url: (sheet: number) => string;
  width: number;
  height: number;
  count: number;
  columns: number;
  rows: number;
  /** Seconds between two pictures. */
  every: number;
}
export function levelOf(answer: Dict, length: number): Level | undefined {
  const boards = dict(answer.storyboards);
  const [base, ...levels] = str(dict(boards.playerStoryboardSpecRenderer).spec).split("|");
  const at = levels.length - 1;
  const [width, height, count, columns, rows, every, name, sign] = (levels[at] ?? "").split("#");
  if (!base || !sign || !Number(count)) return undefined;
  return {
    url: (sheet) => `${base.replace("$L", String(at)).replace("$N", (name as string).replace("$M", String(sheet)))}&sigh=${encodeURIComponent(decodeURIComponent(sign))}`,
    width: Number(width),
    height: Number(height),
    count: Number(count),
    columns: Number(columns),
    rows: Number(rows),
    every: Number(every) / 1000 || length / Number(count),
  };
}

const MOST_ON_ONE = 24;
/** Frames between two seconds, evenly spread, each with its time on it, drawn on sheets of at most 24. */
export async function framesOn(id: string, level: Level, from: number, to: number, wanted: number): Promise<{ sheets: string[]; times: number[] }> {
  const [first, last] = [Math.min(level.count - 1, Math.floor(from / level.every)), Math.min(level.count - 1, Math.floor(Math.max(from, to - 0.001) / level.every))];
  const there = last - first + 1;
  const frames = [...new Set(Array.from({ length: Math.min(wanted, there) }, (_, i) => first + Math.floor(((i + 0.5) * there) / Math.min(wanted, there))))];
  const per = level.columns * level.rows;
  const dir = lookDir(site);
  const boards = [...new Set(frames.map((frame) => Math.floor(frame / per)))];
  const files = new Map(await mapLimit(boards, 8, async (board) => {
    const path = join(dir, `${id}-board-${level.width}-${board}.jpg`);
    await download(api.client(), level.url(board), path);
    return [board, path] as const;
  }));
  const tall = level.height > level.width;
  const columns = Math.min(frames.length, tall ? 6 : 4);
  const width = tall ? 180 : 320;
  const height = Math.round((width * level.height) / level.width / 2) * 2;
  const work = mkdtempSync(join(tmpdir(), "frames-"));
  try {
    const sheets = await mapLimit(Array.from({ length: Math.ceil(frames.length / MOST_ON_ONE) }, (_, i) => frames.slice(i * MOST_ON_ONE, (i + 1) * MOST_ON_ONE)), 3, async (part, i): Promise<string> => {
      const inputs = [...new Set(part.map((frame) => Math.floor(frame / per)))];
      const uses = inputs.map((board) => part.filter((frame) => Math.floor(frame / per) === board).length);
      const cut = part.map((frame, n) => {
        const at = frame % per;
        const input = inputs.indexOf(Math.floor(frame / per));
        const nth = part.slice(0, n).filter((one) => Math.floor(one / per) === Math.floor(frame / per)).length;
        const time = Math.round(frame * level.every);
        const label = `${time >= 3600 ? `${Math.floor(time / 3600)}\\:` : ""}${String(Math.floor(time / 60) % 60).padStart(time >= 3600 ? 2 : 1, "0")}\\:${String(time % 60).padStart(2, "0")}`;
        return `[b${input}_${nth}]crop=${level.width}:${level.height}:${(at % level.columns) * level.width}:${Math.floor(at / level.columns) * level.height},scale=${width}:${height},setsar=1,drawtext=text='${label}':expansion=none:fontsize=20:fontcolor=white:box=1:boxcolor=black:boxborderw=4:x=6:y=6[f${n}]`;
      });
      const split = inputs.map((_, n) => `[${n}:v]format=yuvj420p,split=${uses[n]}${Array.from({ length: uses[n] as number }, (__, k) => `[b${n}_${k}]`).join("")}`);
      const places = part.map((_, n) => `${(n % columns) * (width + 4)}_${Math.floor(n / columns) * (height + 4)}`).join("|");
      const join_ = part.length === 1 ? "[f0]null" : `${part.map((_, n) => `[f${n}]`).join("")}xstack=inputs=${part.length}:layout=${places}:fill=white`;
      const out = join(work, `${i}.jpg`);
      await run("ffmpeg", ["-v", "error", "-y", ...inputs.flatMap((board) => ["-i", files.get(board) as string]), "-filter_complex", [...split, ...cut, join_].join(";"), "-frames:v", "1", "-q:v", "3", out]);
      const path = join(dir, `${id}-${Math.floor(from)}-${Math.floor(to)}-${wanted}-${i + 1}.jpg`);
      renameSync(out, path);
      return path;
    });
    return { sheets, times: frames.map((frame) => frame * level.every) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") fail("TOOL_ERROR", "ffmpeg is needed to put the frames on a sheet", ["Install ffmpeg, then run this again"]);
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
