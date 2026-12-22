import { resolve } from "node:path";
import { flagString } from "../args.ts";
import { coverage, readInventory } from "../analysis/coverage.ts";
import type { Command } from "../command.ts";
import { usage } from "../errors.ts";
import { BIN } from "../version.ts";
import { carry, open, SITE_ARG } from "./common.ts";

const command: Command = {
  spec: {
    path: "coverage",
    summary: "Which features of an inventory have a captured action, and which do not",
    positionals: [SITE_ARG],
    flags: [{ name: "inventory", type: "string", value: "<file>", desc: "The feature inventory (required): JSON list, or text with one `id: description` per line" }],
    examples: [`${BIN} coverage shop --inventory inventory.md`, `${BIN} coverage shop --inventory features.json`],
    notes: [
      'A feature is matched by `feature` given to mark(label, {feature: "<id>"}), or by an action label that starts with the feature id',
      'JSON items may list exact labels: {"id": "search", "name": "Search", "actions": ["type a query"]}',
      "captured = at least one request that is not noise; `marked, no request` = the action was marked and the page sent nothing through the wrappers",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const file = flagString(parsed, "inventory");
    if (!file) usage("--inventory is required for `coverage`", [`${BIN} coverage ${site.name} --inventory <file>`]);
    const features = readInventory(resolve(file));
    const { rows, unmatched } = coverage(features, site.records, analysis, site.meta);
    const captured = rows.filter((r) => r.status === "captured").length;
    const open_ = rows.filter((r) => r.status !== "captured");
    const out: Record<string, unknown> = {
      site: site.name,
      coverage: `${captured} of ${rows.length} features captured, ${open_.length} open`,
      features: rows,
    };
    out.actions_outside_inventory = unmatched.length ? unmatched : "none: every marked action belongs to an inventory feature";
    const help: string[] = [];
    const first = open_.find((r) => r.status === "not captured");
    if (first) help.push(`Next: do "${first.feature}" in the page after __recon.mark("<label>", {feature: ${JSON.stringify(first.feature.replace(/ \(.*\)$/, ""))}}), then drain and ingest`);
    if (rows.some((r) => r.status === "marked, no request")) help.push("`marked, no request`: the feature may work without the network, or its calls went around the wrappers: check __recon.missed()");
    if (rows.some((r) => r.status === "only noise")) help.push(`\`only noise\`: every request of the action was classified as noise: check with \`${BIN} noise ${site.name}${c}\``);
    if (unmatched.length) help.push("Actions outside the inventory are features the inventory does not list yet, or labels without a feature id");
    help.push(`Run \`${BIN} list ${site.name} --action "<label>"${c}\` for the requests of one action`);
    out.help = help;
    return out;
  },
};

export default command;
