import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fail } from "axi-site-kit";
import { watchPage } from "../../format.ts";

/**
 * The film itself comes through yt-dlp, a program of its own that keeps up with how YouTube hands out films. `uv` runs its
 * newest version in a place apart, because the one of a system is soon too old. It gets no cookie of the account.
 */
const run = promisify(execFile);
export async function fetchFilm(id: string, args: string[], out: string): Promise<string> {
  try {
    const { stdout } = await run("uvx", ["--from", "yt-dlp[default]@latest", "yt-dlp", "--ignore-config", "--no-playlist", "--js-runtimes", "node", "--no-warnings", "--no-simulate", "--no-overwrites", "--windows-filenames", "--print", "after_move:filepath", "-o", out, ...args, watchPage(id)], { maxBuffer: 64 * 1024 * 1024 });
    return stdout.trim().split("\n").at(-1) ?? "";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fail("TOOL_ERROR", "uv is needed: it runs yt-dlp, which fetches the film", ["Install uv (https://docs.astral.sh/uv/), then run this again"]);
    const why = String((error as { stderr?: string }).stderr ?? error).split("\n").filter((line) => line.startsWith("ERROR")).join(" ").replace(/\s*(Please report|Use --cookies|See {2}).*$/s, "");
    // After several films in a short time YouTube asks this address for a person in a browser. That is for a person to answer, not for a program.
    if (/not a bot|HTTP Error 429/i.test(why))
      return fail("BLOCKED", "YouTube gives no film to this address for now: after several downloads it asks for a person in a browser", [`What does not need the film goes on working: \`youtube-axi video transcript ${id}\`, \`youtube-axi video look ${id}\``, "Try the download again in some hours, one film at a time"]);
    return fail("DOWNLOAD_ERROR", `yt-dlp could not fetch video ${id}: ${why || "it does not say why"}`, [`Its facts, words and frames do not need it: \`youtube-axi video view ${id}\``]);
  }
}
