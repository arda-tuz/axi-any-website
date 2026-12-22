import { flagInt, flagString } from "../args.ts";
import { linkRequests } from "../analysis/link.ts";
import type { Command } from "../command.ts";
import { findRecord, readBody } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { carry, LIMIT_FLAG, open, pageOf, SITE_ARG } from "./common.ts";

const KIND = { parameter: "parameter (an item of a list)", reference: "run-time reference (a single generated field)", credential: "credential issued by a response" } as const;

const command: Command = {
  spec: {
    path: "link",
    summary: "Request values that an earlier response had already shown: where a client gets each one from",
    positionals: [SITE_ARG],
    flags: [{ name: "seq", type: "string", value: "<n>", desc: "Only the links of this request" }, LIMIT_FLAG(100)],
    examples: [`${BIN} link shop`, `${BIN} link shop --seq 19`],
    notes: [
      "parameter: the value is an item of a list in an earlier response (the user picked a row): a CLI takes it as an argument and can list the choices",
      "run-time reference: a single generated field of an earlier response (an upload id, a draft id): a CLI must make that earlier call first",
      "credential: a credential that an earlier response issued, matched by its value; the report names its kind and length, `show --body` has the value",
      "Noise requests are left out. Words and small numbers are ignored unless they come from a list",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const records = site.records.filter((r) => !analysis.byN.get(r.n)?.noise);
    let links = linkRequests(records, (n) => readBody(site, n));
    const only = flagString(parsed, "seq");
    if (only !== undefined) {
      const rec = findRecord(site, only);
      links = links.filter((l) => l.n === rec.n);
    }
    if (links.length === 0) {
      return {
        site: site.name,
        links: `0 links${only !== undefined ? ` for request ${only}` : ""}: no request value was found in an earlier captured response (${records.length} requests checked)`,
        help: ["A value can only be traced to a response that was captured: capture the list before the item, in one session", `Run \`${BIN} endpoints ${site.name}${c}\` for the endpoints`],
      };
    }
    const { rows, more } = pageOf(links, flagInt(parsed, "limit") ?? 100);
    const count = (k: string): number => links.filter((l) => l.kind === k).length;
    return {
      site: site.name,
      count: `${rows.length} of ${links.length} links (${count("parameter")} parameters, ${count("reference")} run-time references, ${count("credential")} credentials)`,
      links: rows.map((l) => ({ seq: l.n, slot: l.slot, value: l.value.length > 32 ? `${l.value.slice(0, 32)}...` : l.value, kind: KIND[l.kind], from_seq: l.from, at: l.at })),
      help: [
        ...(more > 0 ? [`${more} more: \`${BIN} link ${site.name} --limit ${links.length}${c}\``] : []),
        `Run \`${BIN} show ${site.name} <from_seq>${c}\` for the response a value came from`,
        `Run \`${BIN} diff ${site.name} <seqA> <seqB>${c}\` to confirm a slot is a parameter with a second example`,
      ],
    };
  },
};

export default command;
