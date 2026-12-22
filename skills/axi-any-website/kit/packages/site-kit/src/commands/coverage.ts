import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { flagString } from "../args.ts";
import type { Command, Output } from "../command.ts";
import { fail, usage } from "../errors.ts";
import type { Api } from "../http.ts";
import { projectRoot } from "../state.ts";
import type { Coverage } from "../tooling/coverage.ts";

const STATUS_MEANING: Record<string, string> = {
  covered: "built, tested, and compared with the live page",
  built: "built and tested; never compared live, for the reason in the row",
  "needs-role": "this account lacks the permission",
  "needs-browser": "impossible over plain HTTP; the steps for a browser are listed",
  open: "not built yet",
};

/**
 * `<bin> coverage`: what of the site this tool covers, read from the file that ships with the
 * usage skill (`skills/<bin>/coverage.json`, generated from the parity documents). No request is
 * sent and no session is needed, so a wrapper can ask an installed tool what it cannot do and
 * how a browser does it instead.
 */
export function coverageCommand<Id extends string>(api: Api<Id>): Command {
  const site = api.site;
  const bin = site.bin;
  return {
    spec: {
      path: "coverage",
      kind: "read",
      summary: `What of ${site.name} this tool covers, what needs a browser and what needs another role (no request is sent)`,
      flags: [{ name: "status", type: "string", value: "<status>", desc: "List the rows of one status: covered, built, needs-role, needs-browser or open" }],
      notes: [
        "Counts per status, then the rows that need another role (with the reason) and the rows that need a browser",
        "With --json a needs-browser row carries everything a browser needs: where, why, steps, inputs, verify, axi_help",
        `The same browser steps are in needs-browser.md, next to the ${site.usageSkill} skill`,
      ],
      examples: [`${bin} coverage`, `${bin} coverage --json`, `${bin} coverage --status open`],
    },
    run: async (parsed): Promise<Output> => {
      const file = join(projectRoot(site), "skills", site.usageSkill, "coverage.json");
      if (!existsSync(file)) fail("IO_ERROR", "this checkout has no coverage file", ["Run `npm run build:skills` in the checkout: it writes the file next to the usage skill"]);
      const coverage = JSON.parse(readFileSync(file, "utf8")) as Coverage;
      const followed = coverage.needs_browser.filter((row) => row.steps_followed).length;
      // Steps that were only written are a promise, not an experience: the two are counted apart.
      const browser = `${STATUS_MEANING["needs-browser"]}: those of ${followed} were followed on the live site, ${coverage.needs_browser.length - followed} are written only`;
      const counts = Object.entries(coverage.counts).map(([status, rows]) => ({ status, rows, means: status === "needs-browser" && rows > 0 ? browser : (STATUS_MEANING[status] ?? "") }));
      const status = flagString(parsed, "status");
      if (status !== undefined) {
        if (!(status in coverage.counts)) usage(`unknown status "${status}"`, [`statuses: ${Object.keys(coverage.counts).join(", ")}`]);
        const rows = coverage.rows.filter((row) => row.status === status);
        return { status, count: `${rows.length} of ${coverage.rows.length} features`, rows: rows.map((row) => ({ id: row.id, feature: row.feature, command: row.command, ...(row.reason ? { reason: row.reason } : {}) })) };
      }
      return {
        site: coverage.site,
        features: coverage.rows.length,
        counts,
        needs_role: coverage.needs_role.length ? coverage.needs_role : "none",
        needs_browser: coverage.needs_browser.length ? coverage.needs_browser : "none",
        help: [
          ...(coverage.needs_browser.length ? [`The steps of each needs-browser row: \`${bin} coverage --json\`, or needs-browser.md next to the ${site.usageSkill} skill`] : []),
          `Run \`${bin} coverage --status <status>\` for the rows of one status`,
        ],
      };
    },
  };
}
