import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, relative } from "node:path";
import { groupDir, groupNames, testFiles } from "../layout.ts";
import { loadProject, report, ToolError } from "./project.ts";
import { resetReceivedLog, verifyParams } from "./verify-params.ts";
import { verifyNav } from "./verify-nav.ts";
import { verifyParity } from "./verify-parity.ts";

interface Ran {
  code: number;
  output: string;
}

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, show: boolean): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const take = (chunk: Buffer): void => {
      output += chunk.toString("utf8");
      if (show) process.stdout.write(chunk);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });
}

const testEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  // Set by `node --test` for its own children; a test runner started here must not inherit it.
  delete env.NODE_TEST_CONTEXT;
  return env;
};

/** How many test files run at the same time: half the processors, at most 6; `SITE_KIT_TEST_FILES=<n>` overrides (1: one after the other). */
function filesAtOnce(): number {
  const asked = Number(process.env.SITE_KIT_TEST_FILES);
  return Number.isInteger(asked) && asked > 0 ? asked : Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)));
}

/**
 * `site-kit test`: every end-to-end test file of the project, the site's (`test/e2e/`) and each
 * feature group's, against the built CLI. Several files run at the same time: each has a fake, ports,
 * temp folders and a log of its own. `npm test` builds and starts a fresh log before it.
 */
export async function runTests(root: string): Promise<void> {
  const files = testFiles(root).map((file) => relative(root, file));
  if (files.length === 0) throw new ToolError("the project has no end-to-end test file (test/e2e/*.test.ts, src/features/<group>/*.test.ts)");
  const env = testEnv();
  delete env.SITE_KIT_GROUP;
  const result = await run(process.execPath, ["--test", `--test-concurrency=${filesAtOnce()}`, ...files], root, env, true);
  if (result.code !== 0) process.exitCode = 1;
}

/**
 * `site-kit group <name>` (`npm run test:group -- <name>`): the whole check of ONE feature
 * group, made so that several builders can each run their own in the same checkout at the same
 * time. It touches nothing another group's run touches:
 *
 *   1. types: `tsc` over the project, reporting only what lies in the group's folder;
 *   2. tests: the group's `*.test.ts`, with the CLI run from source (no shared `dist/`), a fake
 *      made of the site's fixtures and this group's, ports chosen by the system, temp folders of
 *      its own, and a request log of its own (`.site-kit/received/group-<name>/`);
 *   3. verify-params for the group's fixtures and operations, from that log;
 *   4. verify-nav for the group's views, from the same run;
 *   5. verify-parity for the group's rows.
 *
 * What only the whole project can say (both skills, the baseline, duplicate ids across groups,
 * the stop rule) stays with `npm run check`.
 */
export async function runGroupCheck(root: string, group: string): Promise<void> {
  const all = groupNames(root);
  if (!all.includes(group)) throw new ToolError(`there is no feature group "${group}" (src/features/ has: ${all.join(", ") || "none"})`);
  const dir = relative(root, groupDir(root, group));

  // 1. Types. Another group's half-written code must not fail this one, so only this folder's diagnostics count.
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  if (existsSync(tsc)) {
    const result = await run(process.execPath, [tsc, "-p", "tsconfig.json", "--pretty", "false"], root, process.env, false);
    const own = result.output.split("\n").filter((line) => line.replace(/\\/g, "/").startsWith(`${dir}/`));
    report(`types (${group})`, own, `${dir} type-checks`);
    if (own.length) return;
  }

  // 2. Tests, from source.
  const files = testFiles(root, [group]).map((file) => relative(root, file));
  if (files.length === 0) report(`tests (${group})`, [], `${dir} has no test file: nothing to run`);
  else {
    resetReceivedLog(root, group, true);
    const result = await run(process.execPath, ["--test", "--test-concurrency=1", ...files], root, { ...testEnv(), SITE_KIT_GROUP: group }, true);
    if (result.code !== 0) {
      report(`tests (${group})`, ["an end-to-end test of the group failed (see the output above)"], "");
      return;
    }
  }

  // 3 to 5. The group's requests and rows.
  const project = await loadProject(root, [group]);
  if (files.length) {
    verifyParams(root, project, group);
    await verifyNav(root, project, group);
  }
  await verifyParity(root, project, false, group);
}
