import { encode } from "@toon-format/toon";
import { isDict } from "../json.ts";
import { checkInvocation, indexCommands, ToolError, type SkillProject } from "./project.ts";
import { runBuilt } from "./run-command.ts";
import { lacks, parsed, rowsOf } from "./verify-nav.ts";

/**
 * site-kit walk [--steps <n>] -- <bin> <list command...>
 *
 * Goes through the live site the way a person clicks: opens the list, opens its first row with the command the
 * list itself offers, then what that view offers, and the neighbour below; it knows nothing but what each output
 * said. Where a view leaves it without a next step, an agent would stand there too. Reads only: a command that
 * changes state is never followed. Prints what each step saw and how long it took; the output itself is not kept.
 */
const STEPS = 5;

interface Step {
  step: number;
  command: string;
  seconds: string;
  sees: string;
  lacks: string;
}

const inTicks = (text: unknown): string | undefined => (typeof text === "string" ? /`([^`]+)`/.exec(text)?.[1] : undefined);
/** The shell words of a command line printed by the tool. */
const wordsOf = (line: string): string[] => [...line.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'])*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? (m[3] as string));

export async function runWalk(root: string, project: SkillProject, command: string[], steps = STEPS): Promise<void> {
  const bin = project.api.site.bin;
  const index = await indexCommands(project);
  if (command[0] !== bin) throw new ToolError(`the command starts with ${bin}: site-kit walk -- ${bin} <list command...>`);
  const rows: Step[] = [];
  const been = new Set<string>();
  let next: string[] | undefined = command;
  let stuck = "";
  let fromList = false;
  while (next && rows.length < steps) {
    const leaf = checkInvocation(index, next.slice(1)).command;
    if (!leaf) throw new ToolError(`\`${next.join(" ")}\` is no command of ${bin}`);
    if (leaf.kind !== "read") throw new ToolError(`\`${next.join(" ")}\` changes state: a walk only reads`);
    been.add(next.join(" "));
    const args = next.includes("--json") ? next : [...next, "--json"];
    const start = performance.now();
    const ran = await runBuilt(root, project, args);
    const seconds = ((performance.now() - start) / 1000).toFixed(1);
    const out = parsed(ran.stdout);
    if (ran.code !== 0 || !out) {
      rows.push({ step: rows.length + 1, command: next.join(" "), seconds, sees: `failed (exit ${ran.code}): ${String(out?.error ?? "no output")}`, lacks: "-" });
      stuck = "a command that a view offered failed";
      break;
    }
    const screen = typeof leaf.spec.screen === "string" ? leaf.spec.screen : "list";
    const opened = rowsOf(out);
    const at = isDict(out.place) ? out.place : undefined;
    rows.push({
      step: rows.length + 1,
      command: next.join(" "),
      seconds,
      sees: [String(out.view ?? ""), out.showing ?? out.count, at ? `row ${String(at.row)}` : "", opened.length ? `${opened.length} rows to open` : "", Array.isArray(out.actions) ? `${out.actions.length} actions` : ""].filter(Boolean).join("; "),
      lacks: [...lacks(out, screen), ...(fromList && screen === "item" && !at ? ["`place` (where it stood in the list it was opened from)"] : [])].join(", ") || "-",
    });
    // A click on a row; from an item without rows of its own, on to the neighbour below in the list it came from.
    const open = inTicks(out.open);
    const candidates: string[][] = [];
    if (open) for (const row of opened) candidates.push(wordsOf(open).map((word) => word.replace(/<([\w-]+)>/g, (whole, key: string) => String(row[key] ?? (key === "id" || !(key in row) ? row.id : undefined) ?? whole))));
    const below = typeof at?.below === "string" ? at.below : "";
    if (below && !below.startsWith("n")) {
      const id = below.split(" ")[0] as string;
      candidates.push([...next.map((word) => (word === currentId(next as string[], leaf.path) ? id : word))]);
    }
    const go = candidates.find((words) => !been.has(words.join(" ")) && !words.some((word) => /^<.*>$/.test(word)) && checkInvocation(index, words.slice(1)).command?.kind === "read");
    if (!go) stuck = rows.length < steps ? "nothing further to open from here" : "";
    fromList = Boolean(go) && opened.length > 0 && screen === "list";
    next = go;
  }
  const incomplete = rows.filter((row) => row.lacks !== "-").length;
  process.stdout.write(`${encode({ walk: `${rows.length} steps, ${rows.reduce((sum, row) => sum + Number(row.seconds), 0).toFixed(1)} s in all`, steps: rows, ...(stuck ? { ended: stuck } : {}), result: incomplete || stuck.includes("failed") ? "FAIL: an agent would have to guess" : "ok: every step came from what the step before had printed" })}\n`);
  if (incomplete || stuck.includes("failed")) process.exitCode = 1;
}

/** The first argument after the command's path: the id of the item that is open. */
function currentId(words: string[], path: string): string | undefined {
  let rest = words.slice(1);
  for (const word of path.split(" ")) if (rest[0] === word) rest = rest.slice(1);
  return rest.find((word) => !word.startsWith("-"));
}
