import { flagBool, flagInt } from "../args.ts";
import { actionsOf, type Endpoint } from "../analysis/endpoints.ts";
import type { Command } from "../command.ts";
import { BIN } from "../version.ts";
import { carry, LIMIT_FLAG, open, pageOf, SITE_ARG } from "./common.ts";

export function rwText(ep: Endpoint): string {
  if (ep.rw.rw === "unknown") return "unknown";
  return ep.rw.rw === "mixed" ? "mixed" : `${ep.rw.rw} (${ep.rw.basis})`;
}

const command: Command = {
  spec: {
    path: "endpoints",
    summary: "The site's API as endpoints: method + host + path template + operation, with the actions that caused each",
    positionals: [SITE_ARG],
    flags: [{ name: "all", type: "boolean", desc: "Include endpoints classified as noise" }, LIMIT_FLAG(200)],
    examples: [`${BIN} endpoints shop`, `${BIN} endpoints shop --all`],
    notes: [
      "Operations that share one URL are kept apart by a discriminator: an RPC method key in the query or body, a GraphQL operation (only when the query text parses as one), a tRPC procedure",
      "Path ids are folded by their look ({num}, {uuid}, {hex}, {token}); {var} is inferred when at least three sibling paths answer with the same shape",
      "read/write: `write` for PUT, PATCH, DELETE, a GraphQL mutation, or an operation or path name that reads like a mutation; `read` for a GET, a GraphQL query, or another request under an action marked {write: false}; else `unknown`. The words of an action's label are never evidence",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const all = flagBool(parsed, "all");
    const noise = analysis.endpoints.filter((e) => e.noise);
    const shown = all ? analysis.endpoints : analysis.endpoints.filter((e) => !e.noise);
    const out: Record<string, unknown> = { site: site.name };
    const noiseCalls = noise.reduce((n, e) => n + e.records.length, 0);
    if (shown.length === 0) {
      out.endpoints = site.records.length === 0 ? `0 endpoints: site "${site.name}" holds no requests` : `0 endpoints besides noise: all ${site.records.length} requests were classified as analytics, telemetry or static`;
      out.help = site.records.length === 0 ? [`Run \`${BIN} shim\` for the capture steps`] : [`Run \`${BIN} noise ${site.name}${c}\` for what was classified and why`];
      return out;
    }
    const { rows, more } = pageOf(shown, flagInt(parsed, "limit") ?? 200);
    const calls = shown.reduce((n, e) => n + e.records.length, 0);
    out.count = `${rows.length} of ${shown.length} endpoints over ${calls} requests${!all && noise.length ? ` (${noise.length} noise endpoints with ${noiseCalls} requests hidden)` : ""}`;
    out.endpoints = rows.map((e) => {
      const statuses = [...new Set(e.records.map((r) => (r.error ? "ERR" : String(r.status ?? "-"))))];
      const actions = actionsOf(e.records);
      return {
        id: e.id,
        method: e.method,
        target: `${e.host}${e.template}`,
        operation: e.disc ?? "",
        calls: `${e.records.length} (${statuses.join(",")})`,
        rw: e.noise ? "" : rwText(e),
        actions: actions.length ? `${actions.slice(0, 3).join("; ")}${actions.length > 3 ? `; +${actions.length - 3}` : ""}` : "background",
        ...(all ? { noise: e.noise ? e.noise.class : "" } : {}),
      };
    });
    const help: string[] = [];
    if (more > 0) help.push(`${more} more: \`${BIN} endpoints ${site.name} --limit ${shown.length}${all ? " --all" : ""}${c}\``);
    if (!all && noise.length) help.push(`Run \`${BIN} noise ${site.name}${c}\` for the ${noise.length} endpoints classified as noise and why`);
    const pair = shown.find((e) => e.records.length >= 2);
    help.push(`Run \`${BIN} list ${site.name} --endpoint <id>${c}\` for an endpoint's requests`);
    if (pair) help.push(`Run \`${BIN} diff ${site.name} ${(pair.records[0] as { n: number }).n} ${(pair.records[1] as { n: number }).n}${c}\` to tell an endpoint's parameters from its constants`);
    help.push(`Run \`${BIN} auth ${site.name}${c}\` for credentials and which endpoints need the page, \`${BIN} link ${site.name}${c}\` for where request values come from`);
    out.help = help;
    return out;
  },
};

export default command;
