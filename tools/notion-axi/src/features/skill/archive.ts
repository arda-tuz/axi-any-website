import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { download, fail, usage } from "axi-site-kit";
import { api } from "./api.ts";

/** A skill travels as a packed folder with a SKILL.md in it. Every system this tool runs on has `tar`. */

const run = promisify(execFile);
const tar = (...args: string[]): Promise<unknown> => run("tar", args).catch((error: Error & { stderr?: string }) => fail("IO_ERROR", `tar failed: ${error.stderr?.trim() || error.message}`));

/** What the head of a SKILL.md says, and what stands below it. */
export function frontmatter(markdown: string): { name?: string; description?: string; body: string } {
  const found = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!found) return { body: markdown };
  const lines = (found[1] as string).split(/\r?\n/);
  const value = (key: string): string | undefined => {
    const at = lines.findIndex((line) => line.startsWith(`${key}:`));
    if (at < 0) return undefined;
    const first = (lines[at] as string).slice(key.length + 1).trim();
    const more: string[] = [];
    for (const line of lines.slice(at + 1)) {
      if (!/^\s+\S/.test(line)) break;
      more.push(line.trim());
    }
    return [/^[|>][-+]?$/.test(first) ? "" : first.replace(/^(["'])(.*)\1$/, "$2"), ...more].filter(Boolean).join(" ");
  };
  const [name, description] = [value("name"), value("description")];
  return { ...(name ? { name } : {}), ...(description ? { description } : {}), body: markdown.slice(found[0].length).replace(/^\s*\n/, "") };
}

export interface Packed {
  name: string;
  description: string;
  data: Uint8Array;
}

/** A folder, a SKILL.md or an archive on this computer as the archive Notion takes, with its name and description. */
export async function pack(path: string): Promise<Packed> {
  const about = await stat(path).catch(() => fail("IO_ERROR", `there is no file or folder ${path}`));
  const temp = await mkdtemp(join(tmpdir(), "notion-axi-skill-"));
  try {
    let folder = path;
    if (!about.isDirectory()) {
      folder = join(temp, "folder");
      await mkdir(folder);
      if (/\.(tar\.gz|tgz)$/i.test(path)) await tar("-xzf", path, "-C", folder);
      else if (/\.(zip|skill)$/i.test(path)) await run("unzip", ["-q", path, "-d", folder]).catch(() => tar("-xf", path, "-C", folder));
      else if (/\.(md|markdown)$/i.test(path)) await copyFile(path, join(folder, "SKILL.md"));
      else usage(`${basename(path)} is no skill`, ["Give a folder with a SKILL.md in it, a SKILL.md, or such a folder as .zip or .tar.gz"]);
    }
    let names = await readdir(folder);
    const [only] = names;
    if (names.length === 1 && only && !/^skill\.md$/i.test(only)) {
      folder = join(folder, only);
      names = await readdir(folder).catch(() => []);
    }
    const main = names.find((name) => name === "SKILL.md") ?? fail("IO_ERROR", `there is no SKILL.md in ${path}`, ["A skill is a folder with a SKILL.md that begins with its name and description"]);
    const { name, description } = frontmatter(await readFile(join(folder, main), "utf8"));
    if (!name || !description) usage(`the SKILL.md in ${path} does not begin with a name and a description`, ["It has to begin with:", "---", "name: my-skill", "description: Use it when ...", "---"]);
    const out = join(temp, "skill.tar.gz");
    await tar("-czf", out, "-C", folder, ...names.filter((one) => !/^(\.git|\.DS_Store|__MACOSX)$/.test(one)));
    return { name, description, data: await readFile(out) };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** Fetch an archive and open it below `out`; answers the paths that are there now. */
export async function unpack(address: string, out: string): Promise<string[]> {
  const temp = await mkdtemp(join(tmpdir(), "notion-axi-skill-"));
  try {
    const file = join(temp, "skill.tar.gz");
    await download(api.client(), address, file);
    await mkdir(out, { recursive: true });
    await tar("-xzf", file, "-C", out);
    const { stdout } = await run("tar", ["-tzf", file]);
    return stdout.split("\n").filter((line) => line && !line.endsWith("/")).map((line) => join(out, line));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
