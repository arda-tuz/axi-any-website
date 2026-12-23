import { featureRows } from "./verify-parity.ts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { checkInvocation, extractInvocations, indexCommands, report, type SkillProject } from "./project.ts";
import { COMMANDS_FILE, listsApart, needsBrowserLine, SAFETY } from "./skill.ts";

/**
 * verify-skill: the two skills and the CLI say the same thing.
 *   1. Every invocation of the command a skill shows (in code blocks and inline code) names a
 *      command that exists, with flags that command has.
 *   2. Every command of the CLI appears in the usage skill, or in the `commands.md` next to it that
 *      the skill of a tool with many commands points at.
 *   3. The usage skill carries the four safety lines, word for word, lists every command that
 *      changes state under "Commands that change state", and points at the needs-browser file.
 *   4. What a fact of the maintain skill relies on is there: an operation the tool declares or a feature row, a file
 *      of the project.
 *   5. `--version` (src/version.ts, a leaf module) and package.json name the same version.
 * It reads the committed SKILL.md files, so it also catches a skill edited by hand.
 */
export async function verifySkill(root: string, project: SkillProject): Promise<void> {
  const site = project.api.site;
  const index = await indexCommands(project);
  const problems: string[] = [];
  const mentioned = new Set<string>();
  const apart = listsApart(index);
  const files = [`${site.usageSkill}/SKILL.md`, ...(apart ? [`${site.usageSkill}/${COMMANDS_FILE}`] : []), `${site.maintainSkill}/SKILL.md`];
  /** The skill's table of commands that change state holds this one: by its line, or by its name in the group's row. */
  const listed = (section: string, path: string): boolean => {
    if (!apart) return section.includes(`\`${site.bin} ${path}`);
    const [top, sub] = path.split(" ");
    return section.split("\n").some((line) => line.startsWith(`| \`${site.bin} ${top}\` |`) && (!sub || line.includes(`\`${sub}\``) || line.includes(`\`${sub} `)));
  };
  for (const name of files) {
    const relative = `skills/${name}`;
    const file = join(root, relative);
    if (!existsSync(file)) {
      problems.push(`${relative} is missing`);
      continue;
    }
    const text = readFileSync(file, "utf8");
    if (name === files[0]) {
      if (apart && !text.includes(`\`${COMMANDS_FILE}\``)) problems.push(`${relative} does not point at ${COMMANDS_FILE}`);
      for (const line of SAFETY) if (!text.includes(`- ${line}\n`)) problems.push(`${relative} lacks the safety line "${line.slice(0, 40)}..."`);
      if (!text.includes(needsBrowserLine(site.bin, site.name))) problems.push(`${relative} lacks the line that points at needs-browser.md`);
      const section = /\n## Commands that change state\n([\s\S]*?)\n## /.exec(text)?.[1];
      if (section === undefined) problems.push(`${relative} has no "Commands that change state" section`);
      else for (const command of index.leaves.filter((c) => c.kind === "write" && !c.spec.handsOver)) if (!listed(section, command.path)) problems.push(`${relative} does not list \`${site.bin} ${command.path}\` among the commands that change state`);
    }
    for (const invocation of extractInvocations(text, site.bin)) {
      const result = checkInvocation(index, invocation.tokens);
      for (const problem of result.problems) problems.push(`${relative}:${invocation.line} ${problem}`);
      if (result.command && name.startsWith(`${site.usageSkill}/`)) mentioned.add(result.command.path);
    }
  }
  for (const command of index.leaves) {
    if (!mentioned.has(command.path)) problems.push(`the usage skill never shows \`${site.bin} ${command.path}\``);
  }
  const said = existsSync(join(root, "src/version.ts")) ? /VERSION = "([^"]+)"/.exec(readFileSync(join(root, "src/version.ts"), "utf8"))?.[1] : undefined;
  const packed = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: string }).version;
  if (said !== undefined && said !== packed) problems.push(`src/version.ts says ${said}, package.json ${packed}: \`--version\` would name another version`);
  const rows = new Set(featureRows(root).rows.map((row) => row.id));
  for (const { fact, reliesOn } of project.maintain.facts ?? []) {
    const about = `the fact "${fact.slice(0, 50)}${fact.length > 50 ? "..." : ""}" relies on`;
    // A whole text of one dashed word is the id of an operation or of a feature row; `src/...` in backticks is a file.
    if (/^`?[a-z][a-z0-9]*(?:-[a-z0-9]+)+`?$/.test(reliesOn) && !(reliesOn.replace(/`/g, "") in project.api.operations) && !rows.has(reliesOn.replace(/`/g, ""))) problems.push(`${about} "${reliesOn}", which is no operation and no feature row of the tool`);
    for (const [, path] of reliesOn.matchAll(/`((?:src|docs|contract|fixtures|test|scripts)\/[\w./-]+)`/g)) if (!existsSync(join(root, path as string))) problems.push(`${about} \`${path}\`, which does not exist`);
  }
  report("verify-skill", problems, `${index.leaves.length} commands, all in the usage skill; every command and flag the skills show exists`, ["Run `npm run build:skills`, or correct the text in src/skill.ts"]);
}
