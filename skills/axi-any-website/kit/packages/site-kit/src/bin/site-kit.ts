#!/usr/bin/env node
/**
 * site-kit: the checks and generators a site CLI project runs on itself. Run it in the project
 * root (the folder with package.json); it reads the project's own source, `src/skill.ts`.
 */
import { encode } from "@toon-format/toon";
import { FixtureError } from "../fixtures.ts";
import { KIT_VERSION } from "../kit-version.ts";
import { runBaseline } from "../tooling/baseline.ts";
import { liveCheck } from "../tooling/live-check.ts";
import { loadProject, ToolError } from "../tooling/project.ts";
import { runSkill } from "../tooling/skill.ts";
import { runGroupCheck, runTests } from "../tooling/group.ts";
import { resetReceivedLog, verifyParams } from "../tooling/verify-params.ts";
import { verifyFixtures } from "../tooling/verify-fixtures.ts";
import { runWords } from "../tooling/words.ts";
import { verifyNav } from "../tooling/verify-nav.ts";
import { runWalk } from "../tooling/walk.ts";
import { verifyParity } from "../tooling/verify-parity.ts";
import { verifySkill } from "../tooling/verify-skill.ts";

const COMMANDS: Record<string, { summary: string; flags: string[] }> = {
  skill: { summary: "Generate skills/<bin>/SKILL.md and skills/<bin>-maintain/SKILL.md; --check fails when a committed one is stale", flags: ["--check"] },
  baseline: { summary: "Build the operation contracts of contract/baseline.json from the fixtures; --check fails when they are stale", flags: ["--check"] },
  "verify-skill": { summary: "Every command and flag the skills show exists; every command is in the usage skill", flags: [] },
  "verify-parity": { summary: "Every feature row (docs/web-parity.md and each group's parity.md) has one of the five statuses and the evidence it needs; --final is the stop rule (no row is open)", flags: ["--final"] },
  "verify-params": { summary: "The requests received in the end-to-end run have the identity and the keys of the recon fixtures", flags: [] },
  "verify-nav": { summary: "Every view recorded in the end-to-end run says where it is (`page`), what opens a row (`open`) or what can be done with the item (`actions`)", flags: [] },
  walk: { summary: "Go through the live site by clicks: open a list, a row, what it offers, the neighbour below, from nothing but what each output says; reads only: walk [--steps <n>] -- <bin> <list command...>", flags: [] },
  "live-check": { summary: "Run one command against the live site and record that it ran (docs/live-checks/<row id>.json; never the output): live-check <row id> [--local] [--force] -- <bin> <command...>", flags: [] },
  words: { summary: "Run one read command and list every word of the site's raw answers that its output lacks, by field; nothing is stored: words <row id> [--force] -- <bin> <command...>", flags: [] },
  "verify-fixtures": { summary: "No item of a fixture has the same number in two fields (a test could not tell them apart); --fix gives them different ones", flags: ["--fix"] },
  group: { summary: "One feature group's own check, safe to run next to another group's: its types, its tests from source, its requests and its parity rows: group <name>", flags: [] },
  test: { summary: "Run every end-to-end test file (test/e2e and each feature group's) against the built CLI", flags: [] },
  "e2e-log": { summary: "Start a fresh log of received requests for an end-to-end run (--reset)", flags: ["--reset"] },
};

function fail(message: string, help: string[]): never {
  process.stdout.write(`${encode({ error: message, code: "VALIDATION_ERROR", help })}\n`);
  process.exit(2);
}

const argv = process.argv.slice(2);
const [command, ...rest] = argv;
if (command === "--version" || command === "-v" || command === "-V") {
  process.stdout.write(`${KIT_VERSION}\n`);
} else if (!command || command === "--help") {
  process.stdout.write(`${encode({ usage: "site-kit <command> [flags]", description: "Checks and generators of a site CLI project; run in the project root", commands: Object.fromEntries(Object.entries(COMMANDS).map(([name, c]) => [`${name}${c.flags.length ? ` [${c.flags.join("] [")}]` : ""}`, c.summary])) })}\n`);
} else {
  const known = COMMANDS[command];
  if (!known) fail(`unknown command "${command}"`, [`commands: ${Object.keys(COMMANDS).join(", ")}`]);
  for (const flag of ["live-check", "words", "group", "walk"].includes(command) ? [] : rest) {
    if (!known.flags.includes(flag)) fail(`unknown flag ${flag.startsWith("-") ? flag : "(an argument)"} for \`${command}\``, [`valid flags for \`${command}\`: ${known.flags.join(", ") || "none"}`]);
  }
  const root = process.cwd();
  try {
    if (command === "e2e-log") {
      if (!rest.includes("--reset")) fail("`e2e-log` needs --reset", ["usage: site-kit e2e-log --reset"]);
      resetReceivedLog(root);
    } else if (command === "test") {
      await runTests(root);
    } else if (command === "group") {
      if (rest.length !== 1 || rest[0]?.startsWith("-")) fail("`group` needs the name of one feature group", ["usage: site-kit group <name>  (npm run test:group -- <name>)"]);
      await runGroupCheck(root, rest[0] as string);
    } else if (command === "verify-fixtures") {
      verifyFixtures(root, rest.includes("--fix"));
    } else {
      const project = await loadProject(root);
      if (command === "skill") await runSkill(root, project, rest.includes("--check"));
      else if (command === "baseline") runBaseline(root, project, rest.includes("--check"));
      else if (command === "verify-skill") await verifySkill(root, project);
      else if (command === "live-check" || command === "words") {
        const split = rest.indexOf("--");
        const before = split === -1 ? [] : rest.slice(0, split);
        const local = before.includes("--local");
        const force = before.includes("--force");
        const ids = before.filter((word) => word !== "--force" && !(word === "--local" && command === "live-check"));
        if (ids.length !== 1 || ids[0]?.startsWith("-") || rest.length < split + 2) fail(`\`${command}\` needs a row id and a command`, [`usage: site-kit ${command} <row id> ${command === "live-check" ? "[--local] " : ""}[--force] -- ${project.api.site.bin} <command...>`]);
        if (command === "words") await runWords(root, project, ids[0] as string, rest.slice(split + 1), force);
        else await liveCheck(root, project, ids[0] as string, rest.slice(split + 1), local, force);
      } else if (command === "verify-nav") await verifyNav(root, project);
      else if (command === "walk") {
        const split = rest.indexOf("--");
        const before = split === -1 ? [] : rest.slice(0, split);
        const steps = before[0] === "--steps" ? Number(before[1]) : 5;
        if (split === -1 || rest.length < split + 3 || !Number.isInteger(steps) || steps < 1 || ![0, 2].includes(before.length)) fail("`walk` needs a list command", [`usage: site-kit walk [--steps <n>] -- ${project.api.site.bin} <list command...>`]);
        await runWalk(root, project, rest.slice(split + 1), steps);
      } else if (command === "verify-parity") await verifyParity(root, project, rest.includes("--final"));
      else verifyParams(root, project);
    }
  } catch (error) {
    if (error instanceof ToolError || error instanceof FixtureError) {
      process.stdout.write(`${encode({ error: error.message, code: "VALIDATION_ERROR" })}\n`);
      process.exitCode = 1;
    } else {
      throw error;
    }
  }
}
