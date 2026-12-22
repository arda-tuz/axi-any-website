import { flagBool, flagInt } from "../args.ts";
import { sideEffects } from "../analysis/rw.ts";
import type { Command } from "../command.ts";
import { BIN } from "../version.ts";
import { carry, LIMIT_FLAG, open, pageOf, SITE_ARG, target } from "./common.ts";

const command: Command = {
  spec: {
    path: "side-effects",
    summary: "Requests that fired during an action labelled as a read and that look state-changing",
    positionals: [SITE_ARG],
    flags: [{ name: "all", type: "boolean", desc: "Include requests classified as noise, and non-GET requests whose name reads like a fetch" }, LIMIT_FLAG(100)],
    examples: [`${BIN} side-effects shop`, `${BIN} side-effects shop --all`],
    notes: [
      'Only actions marked with {write: false} are looked at: __recon.mark("open a message", {feature: "inbox", write: false})',
      "likely: PUT, PATCH or DELETE, a GraphQL mutation, or an operation or path name that reads like a mutation (mark_read, setSeen, track.add). possible: another non-GET whose name says nothing",
      "This answers `does reading this change anything?` (marking as read, view counters). A CLI must not send these calls on a read unless the user asked for that effect",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const all = flagBool(parsed, "all");
    const pool = site.records.filter((r) => all || !analysis.byN.get(r.n)?.noise);
    const noiseLeftOut = site.records.length - pool.length;
    const { found, fetchLike, readActions } = sideEffects(pool);
    const declared = site.records.filter((r) => r.write !== undefined).length;
    if (readActions === 0) {
      return {
        site: site.name,
        side_effects: `nothing to judge: no captured action was labelled as a read (${declared} of ${site.records.length} requests carry a {write} label at all)`,
        help: ['Label every action when capturing: __recon.mark("<label>", {feature: "<id>", write: false}) for a read, write: true for a change', `Run \`${BIN} endpoints ${site.name}${c}\` for each endpoint's own read or write verdict`],
      };
    }
    const listed = all ? [...found, ...fetchLike.map((rec) => ({ rec, strength: "fetch-like" as const, why: `${rec.method} request whose name reads like a fetch` }))] : found;
    if (listed.length === 0) {
      return {
        site: site.name,
        side_effects: `0 side effects: no state-changing-looking request fired during the ${readActions} action${readActions === 1 ? "" : "s"} labelled as reads`,
        left_out: `${fetchLike.length} non-GET requests whose name reads like a fetch, ${noiseLeftOut} noise requests`,
        help: [`Run \`${BIN} side-effects ${site.name} --all${c}\` to list what was left out`, "Not seen by this check: an effect behind a GET with a neutral name, and anything the wrappers missed (__recon.missed() in the page)"],
      };
    }
    const { rows, more } = pageOf(listed, flagInt(parsed, "limit") ?? 100);
    const likely = found.filter((x) => x.strength === "likely").length;
    return {
      site: site.name,
      count: `${rows.length} of ${listed.length} requests (${likely} likely, ${found.length - likely} possible) during ${readActions} action${readActions === 1 ? "" : "s"} labelled as reads`,
      side_effects: rows.map((x) => ({ seq: x.rec.n, strength: x.strength, action: x.rec.action ?? "", method: x.rec.method, target: target(x.rec), operation: x.rec.disc ?? "", why: x.why })),
      ...(all ? {} : { left_out: `${fetchLike.length} non-GET requests whose name reads like a fetch, ${noiseLeftOut} noise requests` }),
      help: [
        ...(more > 0 ? [`${more} more: \`${BIN} side-effects ${site.name} --limit ${listed.length}${c}\``] : []),
        "A likely row means: reading this feature in the page also changes state. Do not replay that call from a read command; say so in the CLI's notes",
        `Run \`${BIN} show ${site.name} <seq>${c}\` for one of them`,
      ],
    };
  },
};

export default command;
