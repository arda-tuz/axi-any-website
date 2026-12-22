import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decode, encode } from "@toon-format/toon";
import { shapeOf } from "../contract.ts";
import { GLOBAL_FLAGS, type CommandSpec, type FlagSpec } from "../args.ts";
import { readJson } from "../state.ts";
import { ToolError, type SkillProject } from "./project.ts";
import { commandOfRow, runBuilt } from "./run-command.ts";
import { LIVE_CHECKS_DIR, type LiveCheckRecord } from "./verify-parity.ts";

/**
 * What a record keeps of a command line: the command and the flags that were given, with the
 * placeholder of its help in place of every value (`books rename <book> --title <text>`). A value may
 * be a name, an address or a text somebody wrote, and a record is made to be committed. Only one of a
 * flag's declared choices stays as it was given.
 */
export function commandShape(spec: CommandSpec, argv: string[]): string[] {
  const flags = new Map<string, FlagSpec>([...(spec.flags ?? []), ...GLOBAL_FLAGS, { name: "help", type: "boolean", desc: "" } satisfies FlagSpec].flatMap((flag) => [[`--${flag.name}`, flag] as const, ...(flag.short ? [[`-${flag.short}`, flag] as const] : [])]));
  const path = spec.path.split(" ");
  // `books b-101` may run the group's fallback: only the words of the path that were typed are left out.
  let rest = argv;
  for (const word of path) if (rest[0] === word) rest = rest.slice(1);
  const out = [...path];
  let position = 0;
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    const name = word.split("=")[0] as string;
    const flag = word.startsWith("-") && word !== "-" ? flags.get(name) : undefined;
    if (!flag) {
      const positional = spec.positionals?.[Math.min(position++, (spec.positionals?.length ?? 1) - 1)];
      out.push(`<${positional?.name ?? "value"}>`);
      continue;
    }
    out.push(`--${flag.name}`);
    if (flag.type === "boolean") continue;
    const value = word.includes("=") ? word.slice(word.indexOf("=") + 1) : rest[++i];
    // One of a flag's fixed choices is a word of the tool, not of a person.
    out.push(value !== undefined && flag.choices?.includes(value) ? value : flag.value && /^<.*>$/.test(flag.value) ? flag.value : "<value>");
  }
  return out;
}

/**
 * site-kit live-check <row id> [--local] [--force] -- <bin> <command...>
 *
 * Runs one command of the project's built CLI against the LIVE site, shows its output, and
 * writes docs/live-checks/<row id>.json: the row, the command (never the values it was given), the
 * date, the exit code, how many requests (and how many writes) the run sent, and the output's size,
 * hash and shape (names and kinds). Never the output itself, so the record can be committed. A parity row's
 * `live: YYYY-MM-DD` counts only when this record exists for that date.
 *
 * `--local` is for a command that answers from local state and never sends a request (a saved
 * default, a setting): the record then says `local: true`, and it is refused when the run did
 * send something.
 *
 * A row whose evidence says `never live: <why>` is not run (`--force` runs it all the same).
 *
 * The record proves that the command ran and what its output looked like. Whether the output
 * says what the page says is the comparison a reader makes with the page open; no check can
 * make it for them.
 */
export async function liveCheck(root: string, project: SkillProject, rowId: string, command: string[], local = false, force = false): Promise<void> {
  const site = project.api.site;
  const ran = await commandOfRow(root, project, rowId, command, `site-kit live-check <row id> [--local] -- ${site.bin} <command...>`, force);
  if (ran.spec.handsOver) throw new ToolError(`\`${site.bin} ${ran.path}\` hands over to a browser, so a run of it compares nothing: do its steps on the live site, then write \`steps followed: YYYY-MM-DD\` into the row's evidence`);
  // A run against a test address proves nothing about the live site.
  const redirected = Object.keys(process.env).filter((name) => name.startsWith(`${site.envPrefix}_BASE_URL`));
  if (redirected.length) throw new ToolError(`${redirected.join(", ")} is set, so the command would not reach ${site.origin}: unset it for a live check`);

  // The client's own send log (names and shapes, no values) says whether the run reached the site at all.
  const result = await runBuilt(root, project, command);
  const sent = result.sent;
  if (local && sent.length > 0) throw new ToolError(`--local says \`${command.join(" ")}\` sends no request, but this run sent ${sent.length}: run the live check without --local`);
  let shape: unknown = "text";
  try {
    shape = shapeOf(decode(result.stdout));
  } catch {
    // Output that is not TOON (a --json run, plain text) is recorded by size and hash only.
  }
  const record: LiveCheckRecord = {
    live_check_version: 1,
    row: rowId,
    command: [site.bin, ...commandShape(ran.spec, command.slice(1))],
    date: new Date().toISOString().slice(0, 10),
    origin: site.origin,
    exit_code: result.code,
    requests: sent.length,
    writes: sent.filter((line) => line.write === true).length,
    // Which hosts were asked (an alias of the site's own, or the name of a host a download moved on to), and how many requests fetched a file.
    hosts: [...new Set(sent.map((line) => line.host ?? "main"))].sort(),
    downloads: sent.filter((line) => line.download === true).length,
    ...(local ? { local: true } : {}),
    output: { bytes: Buffer.byteLength(result.stdout), lines: result.stdout.split("\n").filter(Boolean).length, sha256: createHash("sha256").update(result.stdout).digest("hex"), shape },
  };
  const file = join(LIVE_CHECKS_DIR, `${rowId}.json`);
  // A run that failed says nothing about the page, so it does not take the place of one that worked.
  const earlier = readJson<LiveCheckRecord>(join(root, file));
  const kept = result.code !== 0 && earlier?.exit_code === 0;
  if (!kept) {
    mkdirSync(join(root, LIVE_CHECKS_DIR), { recursive: true });
    writeFileSync(join(root, file), `${JSON.stringify(record, null, 2)}\n`);
  }

  process.stdout.write(result.stdout.endsWith("\n") || result.stdout === "" ? result.stdout : `${result.stdout}\n`);
  if (result.stderr) process.stderr.write(result.stderr);
  process.stdout.write(
    `${encode({
      live_check: { row: rowId, record: file, date: record.date, exit_code: result.code, requests: record.requests, writes: record.writes, stored: kept ? `nothing: the record of the run of ${earlier.date}, which worked, stays` : "the command without the values it was given, the exit code and the output's size, hash and shape; never the output" },
      live_check_next:
        result.code !== 0
          ? ["The command failed, and a failed run is no evidence: fix it and run the live check again"]
          : local
            ? ["The command sent no request, as --local says: compare its output with what it should say", `When it agrees, cite the record in the row's evidence: fixtures: none; live: ${record.date}`]
          : sent.length === 0
            ? ["The command sent no request to the site (a help page, a usage error): this record is no evidence of a live comparison. For a command that never sends one, run the live check with --local"]
            : [`Compare the output above with the page, field by field; no check does that for you`, `When it agrees, cite the record in the row's evidence: live: ${record.date}`]
    })}\n`,
  );
  if (result.code !== 0) process.exitCode = 1;
}
