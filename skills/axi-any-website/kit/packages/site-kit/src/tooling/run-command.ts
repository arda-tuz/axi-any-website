import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkInvocation, extractInvocations, indexCommands, ToolError, type IndexedCommand, type SkillProject } from "./project.ts";
import { featureRows } from "./verify-parity.ts";

/** What `live-check` and `words` have in common: one command of one row, run as the built CLI against the live site. */

/** The command a row names, or the reason why it is not run. `never live: <why>` in a row's evidence is obeyed unless `force`. */
export async function commandOfRow(root: string, project: SkillProject, rowId: string, command: string[], usage: string, force = false): Promise<IndexedCommand> {
  const site = project.api.site;
  if (command[0] !== site.bin) throw new ToolError(`this runs the project's own command: ${usage}`);
  const row = featureRows(root).rows.find((r) => r.id === rowId);
  if (!row) throw new ToolError(`no parity document has a feature row with the id "${rowId}": give the row its id first`);
  const index = await indexCommands(project);
  const named = extractInvocations(row.cells.command ?? "", site.bin).map((i) => checkInvocation(index, i.tokens).command?.path);
  const ran = checkInvocation(index, command.slice(1)).command;
  if (!ran || !named.includes(ran.path)) {
    throw new ToolError(`\`${command.join(" ")}\` is not a command of row "${rowId}" (the row names: ${named.filter(Boolean).map((path) => `${site.bin} ${path}`).join(", ") || "no command"})`);
  }
  const why = neverLive(row.cells.evidence ?? "");
  if (why !== undefined && !force) throw new ToolError(`row "${rowId}" says \`never live: ${why}\`, so nothing was run. Only when that no longer holds, add --force before the \`--\``);
  return ran;
}

/** `never live: <why>` in the evidence of a row: running it on the live site does harm that cannot be undone. */
export const neverLive = (evidence: string): string | undefined => /never live:\s*([^;|]+)/i.exec(evidence)?.[1]?.trim();

export interface SentLine {
  write?: boolean;
  host?: string;
  download?: boolean;
}
export interface AnswerLine {
  operation: string;
  /** What the command got: the payload of a JSON answer, the text of a page. */
  data: unknown;
}

/** Run the built CLI, `--fresh`, and give back its output, what it sent, and (with `answers`) what the site answered. Nothing stays on disk. */
export async function runBuilt(root: string, project: SkillProject, command: string[], options: { answers?: boolean } = {}): Promise<{ code: number; stdout: string; stderr: string; sent: SentLine[]; answers: AnswerLine[] }> {
  const site = project.api.site;
  const entry = join(root, "dist", "bin", `${site.bin}.js`);
  if (!existsSync(entry)) throw new ToolError("the project is not built: run `npm run build` first");
  // mkdtemp makes the folder for this user alone (0700): the answers in it are the account's own data.
  const scratch = mkdtempSync(join(tmpdir(), "site-kit-live-"));
  try {
    const sendLog = join(scratch, "sent.jsonl");
    const answerLog = join(scratch, "answers.jsonl");
    const env = { ...process.env, [`${site.envPrefix}_SEND_LOG`]: sendLog, [`${site.envPrefix}_FRESH`]: "1", ...(options.answers ? { [`${site.envPrefix}_ANSWER_LOG`]: answerLog } : {}) };
    const result = await new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
      execFile(process.execPath, [entry, ...command.slice(1)], { cwd: root, maxBuffer: 64 * 1024 * 1024, env }, (error, stdout, stderr) => {
        done({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
      });
    });
    const lines = <T>(file: string): T[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as T) : []);
    return { ...result, sent: lines<SentLine>(sendLog), answers: lines<AnswerLine>(answerLog) };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
