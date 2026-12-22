import { flagBool } from "../args.ts";
import type { Command, Output } from "../command.ts";
import { fail } from "../errors.ts";
import { SiteClient, type Api } from "../http.ts";
import { projectRoot, readSession } from "../state.ts";
import { diffSurface, readBaseline, writeBaseline } from "../surface.ts";
import { usedEndpoints } from "./doctor.ts";

/** The stored session when there is one; otherwise an empty one, because a site's script bundles are usually public. */
export function surfaceClient<Id extends string>(api: Api<Id>): SiteClient {
  return readSession(api.site) ? api.client() : SiteClient.withSession(api.site, api.operations, { via: "import" });
}

/**
 * Read the site's live API surface from its own client code and compare it with
 * `contract/baseline.json`. Run by hand or by the maintain skill; never by the tool itself.
 *
 * GENERIC: the comparison, the report, recording a new baseline. SITE HOOK:
 * `hooks.discoverSurface` (which pages and bundles to read, and how to find endpoint names in them).
 */
export function discoverCommand<Id extends string>(api: Api<Id>): Command {
  const site = api.site;
  const bin = site.bin;
  return {
    spec: {
      path: "discover",
      summary: `Read ${site.name}'s live API surface from its client code and compare it with contract/baseline.json`,
      flags: [{ name: "write", type: "boolean", desc: "Record the live surface as the new baseline (after a repair is verified)" }],
      notes: ["Reads the site's pages and script bundles only; changes nothing on the site", "Part of the maintain flow: do not run it as a routine check"],
      examples: [`${bin} discover`, `${bin} discover --write`],
    },
    run: async (parsed): Promise<Output> => {
      const reader = site.hooks.discoverSurface;
      if (!reader) fail("VALIDATION_ERROR", `${bin} has no surface reader for ${site.name} yet`, ["Write `hooks.discoverSurface` in src/site.ts (the maintain skill says how)"]);
      const root = projectRoot(site);
      const baseline = readBaseline(root);
      const live = await reader(surfaceClient(api));
      const used = usedEndpoints(api.operations);
      const diff = diffSurface(baseline.surface, live, used);
      const names = Object.keys(used);
      const out: Output = {
        bundles: Object.keys(live.bundles).length ? live.bundles : "none found",
        endpoints: `${Object.keys(live.endpoints).length} found; ${names.filter((n) => n in live.endpoints).length} of the ${names.length} this tool uses are among them`,
        markers: Object.entries(live.markers).map(([marker, ok]) => ({ marker, holds: ok ? "yes" : "NO" })),
        breaking: diff.breaking.length ? diff.breaking : "none",
        notes: diff.notes.length ? diff.notes : "none",
      };
      const missing = names.filter((n) => !(n in live.endpoints));
      if (missing.length) out.used_but_not_found = missing;
      if (flagBool(parsed, "write")) {
        writeBaseline(root, { ...baseline, surface: { captured_at: new Date().toISOString(), ...live } });
        out.baseline = "written: contract/baseline.json now records this surface";
      } else if (diff.breaking.length) {
        process.exitCode = 1;
        out.help = [`Load the \`${site.maintainSkill}\` skill to repair the tool`, `After the repair is verified: \`${bin} discover --write\``];
      }
      return out;
    },
  };
}
