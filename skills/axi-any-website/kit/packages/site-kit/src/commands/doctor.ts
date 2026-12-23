import { rmSync } from "node:fs";
import { basename } from "node:path";
import { flagBool } from "../args.ts";
import type { Command, Output } from "../command.ts";
import { addedKeys, conforms, shapeOf } from "../contract.ts";
import { isAxiError } from "../errors.ts";
import type { Api, Operation, SiteClient } from "../http.ts";
import { dict, str } from "../json.ts";
import { listDriftReports, projectRoot, readJson, readSession } from "../state.ts";
import { diffSurface, readBaseline, type Baseline } from "../surface.ts";

interface Check {
  check: string;
  status: "ok" | "FAIL" | "skipped";
  detail: string;
}

/** Endpoint names the tool depends on, with the operation that needs each: the `used` side of a surface diff. */
export function usedEndpoints(operations: Record<string, Operation>): Record<string, string> {
  const used: Record<string, string> = {};
  for (const [id, op] of Object.entries(operations)) if (op.surfaceKey) used[op.surfaceKey] = `operation ${id}${op.summary ? ` (${op.summary})` : ""}`;
  return used;
}

/**
 * The full health check. It is deliberately a separate command: ordinary commands never spend a
 * request on "has the site changed?". They only notice a change when an answer they needed anyway
 * lost what they read, and then they point here.
 *
 * GENERIC: the session check, the contract check of every probe, the surface diff, the list of
 * drift reports. SITE HOOKS: `hooks.whoami`, `hooks.probes` (which reads to repeat) and
 * `hooks.discoverSurface` (how to read the site's client code).
 */
export function doctorCommand<Id extends string>(api: Api<Id>): Command {
  const site = api.site;
  const bin = site.bin;
  return {
    spec: {
      path: "doctor",
      summary: `Check, on demand, that ${site.name} still behaves the way this tool expects`,
      flags: [{ name: "clear", type: "boolean", desc: "Delete the stored drift reports (after a repair is verified)" }],
      notes: [`Never runs by itself; a command that meets a changed site reports code ${site.changedCode} and points here`, "Reads only: the session check, the probes declared for this site, and the site's public client code"],
      examples: [`${bin} doctor`, `${bin} doctor --clear`],
    },
    run: async (parsed): Promise<Output> => {
      if (flagBool(parsed, "clear")) {
        const reports = listDriftReports(site);
        for (const file of reports) rmSync(file, { force: true });
        return { drift_reports: reports.length ? `${reports.length} deleted` : "none to delete (no-op)" };
      }

      const checks: Check[] = [];
      const run = async <T>(name: string, fn: () => Promise<[T, string]>): Promise<T | undefined> => {
        try {
          const [value, detail] = await fn();
          checks.push({ check: name, status: "ok", detail });
          return value;
        } catch (error) {
          if (error instanceof CheckFailed) checks.push({ check: name, status: "FAIL", detail: error.message });
          else if (isAxiError(error)) checks.push({ check: name, status: "FAIL", detail: `${error.code}: ${error.message}` });
          else {
            checks.push({ check: name, status: "FAIL", detail: "the check itself failed: a bug in the tool (details on stderr)" });
            process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
          }
          return undefined;
        }
      };
      const skip = (name: string, why: string): void => void checks.push({ check: name, status: "skipped", detail: why });

      let baseline: Baseline | undefined;
      await run("baseline", async () => {
        baseline = readBaseline(projectRoot(site));
        return [baseline, `${Object.keys(baseline.operations).length} operation contracts, ${Object.keys(baseline.surface.endpoints).length} endpoints recorded`];
      });

      let client: SiteClient | undefined;
      if (site.sessionless) client = api.client();
      else if (!readSession(site)) skip("session", "not signed in: the checks that need the account are skipped");
      else {
        client = await run("session", async () => {
          const c = api.client();
          const user = await site.hooks.whoami(c);
          return [c, `${site.name} accepts the stored session (${user.name})`];
        });
      }

      // Probes: the site's own (`hooks.probes`), then every operation that declares one (`probe:`), each once.
      const probes = [...(site.hooks.probes ?? [])];
      for (const [id, op] of Object.entries<Operation>(api.operations)) {
        if (op.probe !== undefined && !probes.some((probe) => probe.operation === id)) probes.push({ operation: id, ...(op.probe === true ? {} : { input: op.probe }) });
      }
      if (probes.length === 0) skip("contracts", "no probes are declared for this site (`probe:` on an operation, or hooks.probes)");
      for (const probe of probes) {
        const name = `contract ${probe.operation}`;
        const op = api.operations[probe.operation as Id] as Operation | undefined;
        if (!op || op.write) {
          checks.push({ check: name, status: "FAIL", detail: op ? "a probe must be a read; this operation is a write" : "the probe names an operation that is not declared" });
          continue;
        }
        if (!client) {
          skip(name, "needs a valid session");
          continue;
        }
        const live = client;
        await run(name, async () => {
          // The stored contract is the shape of the whole answer as the page received it, so compare the whole answer, not the unwrapped payload.
          const { data, response } = await live.exchange(probe.operation, probe.input ?? {});
          const contract = baseline?.operations[probe.operation]?.response;
          if (contract === undefined || contract === null || response.json === undefined) return [data, "answered; no stored response contract to compare with"];
          const shape = shapeOf(response.json);
          const violations = conforms(shape, contract);
          if (violations.length) {
            throw new CheckFailed(`no longer matches the stored contract: ${violations.map((v) => `${v.path || "the answer"}: expected ${v.expected}, ${v.observed}`).join("; ")}`);
          }
          const added = addedKeys(shape, contract);
          return [data, added.length ? `matches the stored contract; new members: ${added.slice(0, 8).join(", ")}${added.length > 8 ? ` and ${added.length - 8} more` : ""}` : "matches the stored contract"];
        });
      }

      if (!site.hooks.discoverSurface) skip("client code", "no surface reader for this site (hooks.discoverSurface)");
      else if (!baseline) skip("client code", "needs the baseline");
      else {
        const recorded = baseline;
        const reader = site.hooks.discoverSurface;
        await run("client code", async () => {
          const { surfaceClient } = await import("./discover.ts");
          const live = await reader(surfaceClient(api));
          const diff = diffSurface(recorded.surface, live, usedEndpoints(api.operations));
          if (diff.breaking.length) throw new CheckFailed(diff.breaking.join("; "));
          return [live, `${Object.keys(live.endpoints).length} endpoints in the site's client code${diff.notes.length ? `; ${diff.notes.join("; ")}` : "; same as the recorded baseline"}`];
        });
      }

      const reports = listDriftReports(site);
      const failed = checks.filter((c) => c.status === "FAIL");
      const out: Output = {
        result: failed.length ? `${failed.length} of ${checks.length} checks failed` : `all ${checks.filter((c) => c.status === "ok").length} checks passed${checks.some((c) => c.status === "skipped") ? `, ${checks.filter((c) => c.status === "skipped").length} skipped` : ""}`,
        checks,
      };
      if (reports.length) {
        out.drift_reports = reports.slice(0, 5).map((file) => {
          const report = dict(readJson(file));
          return { file: basename(file), check: str(report.check), where: str(report.where) };
        });
      }
      const help: string[] = [];
      if (failed.some((c) => c.detail.startsWith("AUTH_REQUIRED"))) help.push(`The session is the problem, not ${site.name}: get a session again (\`${bin} auth --help\`)`);
      if (failed.some((c) => !c.detail.startsWith("AUTH_REQUIRED"))) help.push(`Load the \`${site.maintainSkill}\` skill: it explains how to find what changed and repair the tool`);
      if (!failed.length && reports.length) help.push(`Everything passes now; run \`${bin} doctor --clear\` to delete the ${reports.length} old drift report(s)`);
      if (help.length) out.help = help;
      if (failed.length) process.exitCode = 1;
      return out;
    },
  };
}

/** A check that ran and found the site different; its message is the finding. */
class CheckFailed extends Error {}
