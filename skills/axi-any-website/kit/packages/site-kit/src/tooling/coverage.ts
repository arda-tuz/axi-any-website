import { BUILT_REASONS, featureRows, STATUSES, type Status } from "./verify-parity.ts";
import { readNeedsBrowser, stepsFollowed } from "./needs-browser.ts";

/**
 * What an installed site AXI knows about its own coverage, without its project folder: the
 * parity rows by status, the rows that need another role with their reasons, and the rows that
 * need a browser with their steps. `site-kit skill` writes it as `skills/<bin>/coverage.json`
 * (and checks its freshness with the skills); `<bin> coverage` prints it and sends nothing.
 */
export interface Coverage {
  coverage_version: 1;
  site: string;
  bin: string;
  counts: Record<Status, number>;
  rows: Array<{ id: string; feature: string; status: Status | "invalid"; command: string; reason?: string }>;
  needs_role: Array<{ id: string; feature: string; reason: string }>;
  /** `steps_followed`: the day somebody did the steps on the live site to the end; absent, they were only written. `command`: the one that checks the input and hands over. */
  needs_browser: Array<{ id: string; feature: string; steps_followed?: string; command?: string; where: string; why: string; steps: string[]; inputs: string; verify: string; axi_help: string }>;
  built_reasons: Record<string, string>;
}

export function buildCoverage(root: string, site: { name: string; bin: string }): Coverage {
  const { rows } = featureRows(root);
  const sections = readNeedsBrowser(root).entries;
  const counts = Object.fromEntries(STATUSES.map((status) => [status, rows.filter((row) => row.status === status).length])) as Record<Status, number>;
  return {
    coverage_version: 1,
    site: site.name,
    bin: site.bin,
    counts,
    rows: rows.map((row) => ({ id: row.id, feature: row.feature, status: row.status ?? "invalid", command: (row.cells.command ?? "").replace(/`/g, ""), ...(row.reason ? { reason: row.reason } : {}) })),
    needs_role: rows.filter((row) => row.status === "needs-role").map((row) => ({ id: row.id, feature: row.feature, reason: row.reason })),
    needs_browser: rows
      .filter((row) => row.status === "needs-browser")
      .map((row) => {
        const section = sections.find((entry) => entry.id === row.id);
        const day = stepsFollowed(row.cells.evidence ?? "");
        const command = (row.cells.command ?? "").replace(/`/g, "").trim();
        return { id: row.id, feature: row.feature, ...(day ? { steps_followed: day } : {}), ...(/^[-\s]*$/.test(command) ? {} : { command }), where: section?.where ?? row.where, why: section?.why ?? "", steps: section?.steps ?? [], inputs: section?.inputs ?? "", verify: section?.verify ?? "", axi_help: section?.axi_help ?? "" };
      }),
    built_reasons: { ...BUILT_REASONS },
  };
}
