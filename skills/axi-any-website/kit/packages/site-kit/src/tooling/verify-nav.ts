import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decode } from "@toon-format/toon";
import { isDict } from "../json.ts";
import { receivedDir } from "../layout.ts";
import { checkInvocation, extractInvocations, indexCommands, indexNeighbours, report, type CommandIndex, type SkillProject } from "./project.ts";
import { fingerprint } from "./verify-params.ts";

/**
 * verify-nav: an agent can go through the site with this tool as it would in a browser. After every command it
 * sees where it is, what is beside, what it can open and what it can do, and picks its next step from that,
 * instead of choosing blindly among commands.
 *
 * Every read command says what its output is (`screen` in its spec), and the outputs that the end-to-end tests
 * recorded are held against it:
 *   - `list`: `page` (the address of the same view) and, when there are rows, `open` (the command that opens one);
 *   - `item`: `page` and `actions` (what can be done with it now);
 *   - `{ none: <why> }`: neither, with the reason.
 * A command shown in `open`, `tabs` or `actions` exists, with the flags it is shown with. And a change offers `--diff` only
 * when it can read its item: the runs of the tests say whether its plan had a `read`.
 */
export interface Recorded {
  args: string[];
  code: number;
  stdout: string;
}

export const recordedFile = (root: string, group: string | undefined): string => join(receivedDir(root, group), `${process.pid}.screens`);

export function parsed(stdout: string): Record<string, unknown> | undefined {
  try {
    const out: unknown = stdout.trimStart().startsWith("{") ? JSON.parse(stdout) : decode(stdout);
    return isDict(out) ? out : undefined;
  } catch {
    return undefined;
  }
}

/** Rows an agent could open: a list of objects with an id, whatever its member is called. */
export const rowsOf = (out: Record<string, unknown>): Array<Record<string, unknown>> => Object.entries(out).flatMap(([key, value]) => (key !== "actions" && Array.isArray(value) && isDict(value[0]) && "id" in value[0] ? (value as Array<Record<string, unknown>>) : []));

/** What one output lacks as the screen it says it is. */
export function lacks(out: Record<string, unknown>, screen: "list" | "item"): string[] {
  const missing: string[] = [];
  if (typeof out.page !== "string") missing.push("`page` (the address of this view)");
  if (screen === "item" && out.actions === undefined) missing.push("`actions` (what can be done with it now)");
  if (screen === "list" && out.open === undefined && rowsOf(out).length) missing.push("`open` (the command that opens a row, or `nothing: <why>`)");
  return missing;
}

/** Where an output offers commands as the next step. */
function offers(out: Record<string, unknown>): string[] {
  const actions = Array.isArray(out.actions) ? out.actions.flatMap((one) => (isDict(one) && typeof one.command === "string" ? [`\`${one.command}\``] : [])) : [];
  return [...[out.open, out.tabs].filter((text): text is string => typeof text === "string"), ...actions];
}
/** The commands an output offers, checked against the commands there are. */
export function wrongMoves(out: Record<string, unknown>, bin: string, index: CommandIndex): string[] {
  return offers(out).flatMap((text) => extractInvocations(text, bin).flatMap(({ tokens, text: shown }) => checkInvocation(index, tokens).problems.map((problem) => `offers \`${shown}\`, which ${problem}`)));
}

/** The changes whose `--diff` is not true: offered although no recorded run had a `read`, or left out although one had. */
function wrongDiffs(dir: string, index: CommandIndex): string[] {
  const reads = new Map<string, boolean>();
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".plans"))) {
    for (const line of readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean)) {
      const plan = JSON.parse(line) as { path: string; reads: boolean };
      reads.set(plan.path, plan.reads || (reads.get(plan.path) ?? false));
    }
  }
  return index.leaves.flatMap(({ path, spec }) => {
    const offered = spec.flags?.some((flag) => flag.name === "diff") ?? false;
    if (!reads.has(path) || reads.get(path) === offered) return [];
    return [offered ? `\`${path}\` offers --diff, but its plan has no \`read\`: say why in \`noDiff\` of its \`defineWrite\`` : `\`${path}\` has a \`read\` in its plan and no --diff: take \`noDiff\` out`];
  });
}

export async function verifyNav(root: string, project: SkillProject, group?: string): Promise<void> {
  const bin = project.api.site.bin;
  const check = group ? `verify-nav (${group})` : "verify-nav";
  const index = await indexCommands(project);
  const own = index.leaves.filter((leaf) => !leaf.builtin && leaf.kind === "read" && !leaf.spec.handsOver);
  const problems: string[] = [];
  for (const { path, spec } of own) {
    if (spec.screen === undefined) problems.push(`\`${path}\` does not say what its output is: \`screen: "list"\`, \`"item"\`, or \`{ none: "<why>" }\` in its spec`);
    else if (typeof spec.screen === "object" && spec.screen.none.trim().length < 10) problems.push(`\`${path}\`: \`screen.none\` needs a reason (at least a short sentence)`);
  }
  const help = ["`listView` and `cursorView` take `page`, `tabs` and `open`; an item prints `head()`, `...place(site, id)` and `...moves([...])`", "docs/output-vocabulary.md, \"Going through a site\", shows both"];
  const dir = receivedDir(root, group);
  const run = existsSync(join(dir, "run.json")) ? (JSON.parse(readFileSync(join(dir, "run.json"), "utf8")) as { fingerprint?: string }) : undefined;
  if (!run) return report(check, [...problems, "no end-to-end run was recorded: run `npm test` first"], "", help);
  if (run.fingerprint !== fingerprint(root, group)) return report(check, [...problems, "the recorded end-to-end run is older than the build or the fixtures: run `npm test` again"], "", help);

  problems.push(...wrongDiffs(dir, index));
  const seen = new Set<string>();
  const said = new Set<string>();
  let views = 0;
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".screens")).sort()) {
    for (const line of readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean)) {
      const { args, code, stdout } = JSON.parse(line) as Recorded;
      if (code !== 0 || args.includes("--help")) continue;
      const leaf = checkInvocation(index, args).command;
      const screen = leaf?.spec.screen;
      const out = parsed(stdout);
      if (!leaf || !out || !own.includes(leaf) || screen === undefined) continue;
      seen.add(leaf.path);
      if (typeof screen === "object") continue;
      views++;
      // A group's own check knows its own commands only; a view may well lead into another group.
      if (group) for (const problem of await indexNeighbours(root, project, index, offers(out))) if (!problems.includes(problem)) problems.push(problem);
      for (const problem of [...lacks(out, screen).map((what) => `prints no ${what}`), ...wrongMoves(out, bin, index)]) {
        const text = `\`${leaf.path}\` (${screen}) ${problem}`;
        if (!said.has(text)) problems.push(`${text}: \`${bin} ${args.join(" ")}\``);
        said.add(text);
      }
    }
  }
  for (const { path, spec } of own) if (typeof spec.screen === "string" && !seen.has(path)) problems.push(`\`${path}\`: no test ran it with success, so nobody has seen its screen`);
  report(check, problems, `${own.length} read commands, ${views} recorded views: each says where it is, what opens and what can be done`, help);
}
