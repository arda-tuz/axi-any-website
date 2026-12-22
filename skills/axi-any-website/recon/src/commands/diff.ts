import { flagBool } from "../args.ts";
import { diffRequests } from "../analysis/diff.ts";
import { linkRequests } from "../analysis/link.ts";
import type { Command } from "../command.ts";
import { usage } from "../errors.ts";
import { findRecord, readBody } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { carry, open, SITE_ARG } from "./common.ts";

const command: Command = {
  spec: {
    path: "diff",
    summary: "Parameters versus constants of an operation, from two captured examples; a third one is the held-out check",
    positionals: [SITE_ARG, { name: "seqA", desc: "First example", required: true }, { name: "seqB", desc: "Second example: the same action with another input", required: true }, { name: "seqC", desc: "Held-out third example" }],
    flags: [{ name: "full", type: "boolean", desc: "List every constant (default: the first 40)" }],
    examples: [`${BIN} diff shop 12 19`, `${BIN} diff shop 12 19 27`],
    notes: [
      "Compared: every path segment, query parameter, page-set header and body field, with nested encodings opened ($ = JSON inside a string, & = a query string inside a field)",
      "Credentials (by name, scheme word or look) are listed apart from the parameters, by kind and length: `same value` or `differs`",
      "With a third example: every constant must hold in it and it may bring no new slot; otherwise the check fails and says which slot",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const [a, b, third] = parsed.positionals.slice(1).map((raw) => findRecord(site, raw));
    if (!a || !b) usage("diff needs two sequence numbers");
    if (a.n === b.n || (third && (third.n === a.n || third.n === b.n))) usage("diff needs different requests", [`Run \`${BIN} list ${site.name}${c}\` for the sequence numbers`]);
    const load = (n: number) => readBody(site, n);
    const result = diffRequests({ rec: a, body: load(a.n) }, { rec: b, body: load(b.n) }, third ? { rec: third, body: load(third.n) } : undefined);
    const epA = analysis.byN.get(a.n);
    const epB = analysis.byN.get(b.n);
    const epC = third ? analysis.byN.get(third.n) : undefined;
    const same = epA?.id === epB?.id && (!third || epC?.id === epA?.id);
    const links = linkRequests(site.records, load);
    // A source is claimed only when both examples took the slot's value from the same place.
    const source = (slot: string): string => {
      const la = links.find((x) => x.n === a.n && x.slot === slot);
      const lb = links.find((x) => x.n === b.n && x.slot === slot);
      if (!la || !lb || la.at !== lb.at || la.kind !== lb.kind) return "";
      const from = la.from === lb.from ? `request ${la.from}` : `requests ${la.from} and ${lb.from}`;
      return `${from} ${la.at}${la.kind === "parameter" ? " (list item)" : ""}`;
    };
    const out: Record<string, unknown> = {
      diff: {
        a: a.n,
        b: b.n,
        ...(third ? { held_out: third.n } : {}),
        endpoint: same ? `${epA?.id} ${epA?.identity}` : `DIFFERENT endpoints: ${epA?.identity} | ${epB?.identity}${third ? ` | ${epC?.identity}` : ""}`,
        summary: `${result.parameters.length} parameters, ${result.constants.length} constants, ${result.optional.length} optional, ${result.credentials.length} credentials`,
      },
    };
    out.parameters = result.parameters.length ? result.parameters.map((p) => ({ slot: p.slot, type: p.type, a: p.a, b: p.b, from_earlier_response: source(p.slot) })) : `0 parameters: requests ${a.n} and ${b.n} are identical in every compared slot. Capture the action again with a different input`;
    if (result.optional.length) out.optional = result.optional;
    if (result.credentials.length) out.credentials = result.credentials;
    const full = flagBool(parsed, "full");
    const constants = full ? result.constants : result.constants.slice(0, 40);
    out.constants = constants.length ? constants : "0 constants";
    if (result.holdout) {
      out.held_out_check = result.holdout.result === "pass" ? `pass: request ${third?.n} has every constant and no new slot` : { result: "fail", violations: result.holdout.violations };
    }
    const help: string[] = [];
    if (!same) help.push("These requests belong to different endpoints, so most slots differ by nature: pick two requests of one endpoint (`recon list <site> --endpoint <id>`)");
    if (!full && result.constants.length > constants.length) help.push(`${result.constants.length - constants.length} more constants: \`${BIN} diff ${site.name} ${a.n} ${b.n}${third ? ` ${third.n}` : ""} --full${c}\``);
    if (!third && same) help.push(`Add a third example as the held-out check: \`${BIN} diff ${site.name} ${a.n} ${b.n} <seqC>${c}\``);
    if (result.holdout?.result === "fail") help.push("A failed check means two examples were not enough: treat the named slots as parameters, or capture more examples");
    if (help.length) out.help = help;
    return out;
  },
};

export default command;
