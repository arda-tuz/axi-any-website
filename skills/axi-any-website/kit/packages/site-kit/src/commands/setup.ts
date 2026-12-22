import { existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { flagBool, flagString } from "../args.ts";
import type { Command, Group, Output } from "../command.ts";
import { fail } from "../errors.ts";
import type { Api } from "../http.ts";
import { projectRoot, tilde } from "../state.ts";

type LinkState = "linked" | "missing" | "other";

function linkState(link: string, target: string): LinkState {
  let stat;
  try {
    stat = lstatSync(link);
  } catch {
    return "missing";
  }
  if (!stat.isSymbolicLink()) return "other";
  try {
    return realpathSync(link) === realpathSync(target) ? "linked" : "other";
  } catch {
    return "other";
  }
}

const inside = (path: string, dir: string): boolean => path === dir || path.startsWith(`${dir}/`);

/**
 * Create or repair a symlink. Anything that is not a symlink is left alone and reported. A link
 * that leads to something that exists outside this checkout belongs to another tool (one with
 * the same command name, or another checkout of this one): it is replaced only with `--force`.
 * A link whose target is gone (a moved or deleted checkout) is repaired.
 */
function ensureLink(link: string, target: string, relativeLink: boolean, root: string, force: boolean): string {
  const state = linkState(link, target);
  if (state === "linked") return "already linked (no-op)";
  const to = relativeLink ? relative(dirname(link), target) : target;
  if (state === "other") {
    if (!lstatSync(link).isSymbolicLink()) return "SKIPPED: something that is not a link already exists here";
    const previous = readlinkSync(link);
    let leadsTo: string | undefined;
    try {
      leadsTo = realpathSync(link);
    } catch {
      leadsTo = undefined; // dangling: what it pointed at is gone
    }
    if (leadsTo !== undefined && !inside(leadsTo, realpathSync(root)) && !force) {
      return `SKIPPED: this link belongs to another project (${tilde(leadsTo)}); --force replaces it`;
    }
    rmSync(link);
    symlinkSync(to, link);
    return `repaired (was ${tilde(previous)})`;
  }
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(to, link);
  return "linked";
}

/**
 * `setup install` makes the tool usable from any agent session: the command on PATH, and the
 * usage skill and the maintain skill in the user-level skill folders (the shared `~/.agents/skills`
 * and Claude Code's `~/.claude/skills`). Everything is a symlink into the checkout, so a rebuilt
 * or repaired tool is live at once. Nothing else is installed: no session hook, because the home
 * view is a live request to the site and must not run on every session start.
 */
export function setupGroup<Id extends string>(api: Api<Id>): Group {
  const site = api.site;
  const bin = site.bin;
  const skills = [site.usageSkill, site.maintainSkill];

  const plan = (binDir?: string) => {
    const root = projectRoot(site);
    const home = homedir();
    return {
      root,
      bin: { link: join(resolve(binDir ?? join(home, ".local", "bin")), bin), target: join(root, "dist", "bin", `${bin}.js`) },
      skills: skills.map((name) => ({ name, source: join(root, "skills", name), store: join(home, ".agents", "skills", name), claude: join(home, ".claude", "skills", name) })),
    };
  };

  const status: Command = {
    spec: { path: "setup", summary: "Show whether the command and its two agent skills are installed", examples: [`${bin} setup`] },
    run: async (): Promise<Output> => {
      const p = plan();
      const onPath = (process.env.PATH ?? "").split(":").includes(dirname(p.bin.link));
      const rows = [
        { item: `${bin} command`, where: tilde(p.bin.link), state: linkState(p.bin.link, p.bin.target) },
        ...p.skills.flatMap((s) => [
          { item: `skill ${s.name}`, where: tilde(s.store), state: linkState(s.store, s.source) },
          { item: `skill ${s.name} (Claude Code)`, where: tilde(s.claude), state: linkState(s.claude, s.source) },
        ]),
      ];
      const out: Output = { version: site.version, checkout: tilde(p.root), installed: rows };
      const help: string[] = [];
      if (rows.some((r) => r.state !== "linked")) help.push(`Run \`${bin} setup install\` to link what is missing`);
      if (!onPath) help.push(`${tilde(dirname(p.bin.link))} is not on PATH; add it, or pass --bin-dir to \`setup install\``);
      if (help.length) out.help = help;
      return out;
    },
  };

  const install: Command = {
    spec: {
      path: "setup install",
      summary: "Link the command onto PATH and the two skills into the agent skill folders",
      flags: [
        { name: "bin-dir", type: "string", value: "<dir>", desc: "Where to link the command (default: ~/.local/bin)" },
        { name: "force", type: "boolean", desc: "Replace links that belong to another project (never a file or folder that is not a link)" },
      ],
      notes: [
        "Everything is a symlink into this checkout, so a rebuilt or repaired tool is live at once",
        "Skills go to ~/.agents/skills and are linked from ~/.claude/skills",
        "Safe to repeat: correct links are left alone, links of a moved checkout are repaired, anything that is not a link is never touched",
        "A link that leads into another project (a tool with the same command name) is left alone and reported; only --force replaces it",
      ],
      examples: [`${bin} setup install`, `${bin} setup install --bin-dir ~/bin`],
    },
    run: async (parsed): Promise<Output> => {
      const p = plan(flagString(parsed, "bin-dir"));
      if (!existsSync(p.bin.target)) fail("IO_ERROR", "this checkout has not been built", ["Run `npm install && npm run build` in the checkout first"]);
      const force = flagBool(parsed, "force");
      const rows = [{ item: `${bin} command`, where: tilde(p.bin.link), result: ensureLink(p.bin.link, p.bin.target, false, p.root, force) }];
      for (const s of p.skills) {
        if (!existsSync(join(s.source, "SKILL.md"))) {
          rows.push({ item: `skill ${s.name}`, where: tilde(s.store), result: "SKIPPED: the skill is missing from this checkout (run `npm run build:skills`)" });
          continue;
        }
        rows.push({ item: `skill ${s.name}`, where: tilde(s.store), result: ensureLink(s.store, s.source, false, p.root, force) });
        rows.push({ item: `skill ${s.name} (Claude Code)`, where: tilde(s.claude), result: ensureLink(s.claude, s.store, true, p.root, force) });
      }
      const out: Output = { checkout: tilde(p.root), installed: rows };
      if (rows.some((r) => r.result.startsWith("SKIPPED"))) {
        // Nothing that is not a link of this tool is ever replaced: the user decides what happens to it.
        process.exitCode = 1;
        out.help = [
          "A row marked SKIPPED was not installed, and what was there is untouched",
          "A link of another project: decide with the user which tool keeps the name, then run the command again with --force; a file or folder: move it aside first",
        ];
        return out;
      }
      out.help = [`Run \`${bin}\` for the home view`, "New agent sessions pick the skills up automatically"];
      return out;
    },
  };

  return { name: "setup", summary: "Install the command and its agent skills", subcommands: { status, install }, fallback: "status" };
}

/** A site CLI is built from its own checkout; there is no package registry to download a newer one from. */
export function updateCommand<Id extends string>(api: Api<Id>): Command {
  const site = api.site;
  return {
    spec: { path: "update", summary: "How to update this locally built tool", examples: [`${site.bin} update`] },
    run: async (): Promise<Output> => {
      const root = tilde(projectRoot(site));
      return {
        version: site.version,
        checkout: root,
        update: "this tool is built from its own checkout; nothing is downloaded from a package registry",
        steps: [`npm --prefix ${root} install`, `npm --prefix ${root} run build`],
        help: [`If ${site.name} changed and a command reports ${site.changedCode}, load the \`${site.maintainSkill}\` skill instead`],
      };
    },
  };
}
