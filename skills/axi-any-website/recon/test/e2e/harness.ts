import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const CLI = join(ROOT, "dist", "bin", "recon.js");
export const SHIM = readFileSync(join(ROOT, "shim.js"), "utf8").trim();

export interface Result {
  stdout: string;
  stderr: string;
  code: number;
  /** stdout parsed as JSON (run the command with --json). */
  json: () => Record<string, any>;
}

/** Run a command the way an agent does: as a child process, reading stdout and the exit code. */
export function exec(command: string, args: string[], options: { stdin?: string; env?: Record<string, string>; cwd?: string } = {}): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd ?? ROOT, env: { ...process.env, ...options.env }, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, stderr, code: code ?? -1, json: () => JSON.parse(stdout) }));
    child.stdin.end(options.stdin ?? "");
  });
}

export interface World {
  /** Scratch folder of this test file. */
  work: string;
  /** Ledger root of the CLI under test: always explicit, never the folder the tests run in. */
  ledger: string;
  recon: (args: string[], options?: { stdin?: string; cwd?: string; env?: Record<string, string> }) => Promise<Result>;
  close: () => void;
}

export function createWorld(): World {
  const work = mkdtempSync(join(tmpdir(), "recon-e2e-"));
  const ledger = join(work, "ledger");
  return {
    work,
    ledger,
    recon: (args, options = {}) => exec(process.execPath, [CLI, ...args], { ...options, env: { RECON_DIR: ledger, NO_COLOR: "1", TZ: "UTC", ...options.env } }),
    close: () => rmSync(work, { recursive: true, force: true }),
  };
}

/** Every file under a folder, with its text and its permission bits. */
export function filesUnder(dir: string): { path: string; text: string; mode: number; dir: boolean }[] {
  const out: { path: string; text: string; mode: number; dir: boolean }[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      out.push({ path, text: "", mode: stat.mode & 0o777, dir: true });
      out.push(...filesUnder(path));
    } else out.push({ path, text: readFileSync(path, "utf8"), mode: stat.mode & 0o777, dir: false });
  }
  return out;
}

/** The frames of a full drain, decoded: what a reader of the saved tool-result file can recover from it. */
export function decodeFrames(text: string): string {
  let out = "";
  for (const m of text.matchAll(/RECON1:(\d+):([0-9a-f]{8}):([A-Za-z0-9_-]+):1NOCER/g)) out += Buffer.from(m[3] as string, "base64url").toString("utf8");
  return out;
}

/** What the desktop app writes when a tool result is too long to show: a JSON array of text blocks. */
export function asSavedToolResult(result: string, origin: string): string {
  return JSON.stringify([
    { type: "text", text: `${JSON.stringify(result)}\n\n(captured at origin ${origin})` },
    { type: "text", text: "\n\nTab Context:\n- Executed on tabId: tab-1\n- Available tabs:\n  • tabId tab-1: \"Shop\"" },
  ]);
}
