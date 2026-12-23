import { usage } from "axi-site-kit";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isText } from "./zip.ts";

/** Comparing two texts, with the programs that do it best: git for lines and words, latexdiff for a marked LaTeX file. */
export const run = (name: string, args: string[]): { status: number | null; stdout: string } => {
  const ran = spawnSync(name, args, { maxBuffer: 256 * 1024 * 1024, encoding: "utf8" });
  if (ran.error) usage(`${name} is not installed on this computer`);
  return ran;
};
export const inFiles = <Answer>(contents: Uint8Array[], use: (files: string[]) => Answer): Answer => {
  const work = mkdtempSync(join(tmpdir(), "overleaf-"));
  try {
    return use(contents.map((data, i) => {
      writeFileSync(join(work, String(i)), data);
      return join(work, String(i));
    }));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};
/** The difference of two texts as `diff -u` writes it. */
export function unified(path: string, from: Buffer | undefined, to: Buffer | undefined, names: [string, string], words: boolean): string {
  const [a, b] = [from ?? Buffer.alloc(0), to ?? Buffer.alloc(0)];
  if (!isText({ path, data: a }) || !isText({ path, data: b })) return `${path}: no text, ${a.length} bytes ${names[0]}, ${b.length} bytes ${names[1]}\n`;
  const text = inFiles([a, b], ([x = "", y = ""]) => run("git", ["diff", "--no-index", "--no-color", ...(words ? ["--word-diff=plain"] : []), x, y]).stdout);
  return text.replace(/^(?:diff --git|index|new file|deleted file|old mode|new mode).*\n/gm, "").replace(/^--- .*\n\+\+\+ .*\n/m, `--- ${path} (${names[0]})\n+++ ${path} (${names[1]})\n`);
}
/** Both versions as one LaTeX text with the changes marked, by `latexdiff`. */
export const marked = (from: Buffer, to: Buffer): string => inFiles([from, to], ([a = "", b = ""]) => run("latexdiff", [a, b]).stdout);
