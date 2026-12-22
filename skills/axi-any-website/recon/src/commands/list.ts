import { flagBool, flagInt, flagList, flagString } from "../args.ts";
import { actionsOf } from "../analysis/endpoints.ts";
import type { Command } from "../command.ts";
import { fail } from "../errors.ts";
import type { IndexRecord } from "../ledger/model.ts";
import { BIN } from "../version.ts";
import { carry, LIMIT_FLAG, open, pageOf, SITE_ARG, statusOf, target } from "./common.ts";

const EXTRA = ["time", "kind", "feature", "req", "res", "size", "ms", "capture", "page"] as const;

const command: Command = {
  spec: {
    path: "list",
    summary: "List the captured requests of a site, by action or by endpoint",
    positionals: [SITE_ARG],
    flags: [
      { name: "action", type: "string", value: "<label>", desc: "Only requests of this action (exact label, else a case-insensitive part of it); `none` for background requests" },
      { name: "endpoint", type: "string", value: "<id>", desc: "Only requests of this endpoint (id from `endpoints`)" },
      { name: "all", type: "boolean", desc: "Include requests classified as noise" },
      LIMIT_FLAG(100),
      { name: "offset", type: "int", desc: "Skip this many rows", default: 0 },
      { name: "fields", type: "list", value: "<a,b>", desc: "Extra columns", choices: EXTRA, always: ["seq", "action", "method", "status", "target", "endpoint"] },
    ],
    examples: [`${BIN} list shop`, `${BIN} list shop --action "search: type a query"`, `${BIN} list shop --endpoint 3fa9c1 --fields req,res`],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const action = flagString(parsed, "action");
    const endpoint = flagString(parsed, "endpoint");
    const all = flagBool(parsed, "all");
    let rows = site.records;
    const filters: string[] = [];
    if (endpoint !== undefined) {
      const ep = analysis.endpoints.find((e) => e.id === endpoint);
      if (!ep) fail("NOT_FOUND", `no endpoint "${endpoint}" in site "${site.name}"`, [`Run \`${BIN} endpoints ${site.name} --all${c}\` for the endpoint ids`]);
      rows = ep.records;
      filters.push(`--endpoint ${endpoint}`);
    }
    if (action !== undefined) {
      const labels = actionsOf(site.records);
      const wanted = action === "none" ? null : (labels.find((l) => l === action) ?? labels.find((l) => l.toLowerCase().includes(action.toLowerCase())));
      if (wanted === undefined) {
        return {
          requests: `0 requests: no action label in site "${site.name}" matches "${action}"`,
          help: labels.length ? [`Actions here: ${labels.slice(0, 20).map((l) => JSON.stringify(l)).join(", ")}${labels.length > 20 ? `, +${labels.length - 20}` : ""}`] : ["No action was marked in this site's captures: call __recon.mark(\"<label>\") before each UI action"],
        };
      }
      rows = rows.filter((r) => r.action === wanted);
      filters.push(wanted === null ? "background requests (no action)" : `action ${JSON.stringify(wanted)}`);
    }
    const scoped = rows.length;
    const hidden = all || endpoint !== undefined ? 0 : rows.filter((r) => analysis.byN.get(r.n)?.noise).length;
    if (hidden) rows = rows.filter((r) => !analysis.byN.get(r.n)?.noise);
    const extra = flagList(parsed, "fields");
    const { rows: page, more } = pageOf(rows, flagInt(parsed, "limit") ?? 100, flagInt(parsed, "offset") ?? 0);
    const out: Record<string, unknown> = { site: site.name };
    const scope = filters.length ? ` for ${filters.join(" and ")}` : "";
    if (rows.length === 0) {
      out.requests = scoped === 0 ? `0 requests in site "${site.name}"${scope}` : `0 requests${scope} besides ${hidden} classified as noise`;
      out.help = hidden ? [`Run \`${BIN} list ${site.name} --all${c}\` to include noise, \`${BIN} noise ${site.name}${c}\` for why`] : [`Run \`${BIN} shim\` for the capture steps`];
      return out;
    }
    out.count = `${page.length} of ${rows.length} requests${scope}${hidden ? ` (${hidden} noise requests hidden)` : ""}; ${site.records.length} in the ledger`;
    out.requests = page.map((r: IndexRecord) => {
      const row: Record<string, unknown> = { seq: r.n, action: r.action ?? "-", method: r.method, status: statusOf(r), target: target(r), endpoint: analysis.byN.get(r.n)?.id ?? "" };
      for (const f of extra) {
        if (f === "time") row.time = r.t;
        else if (f === "kind") row.kind = r.kind;
        else if (f === "feature") row.feature = r.feature ?? "";
        else if (f === "req") row.req = r.req.sig ?? "";
        else if (f === "res") row.res = r.res.sig ?? "";
        else if (f === "size") row.size = r.res.size ?? r.res.bytes ?? "";
        else if (f === "ms") row.ms = r.dur ?? "";
        else if (f === "capture") row.capture = `${r.cap}:${r.seq}`;
        else if (f === "page") row.page = r.page ?? "";
      }
      return row;
    });
    const help: string[] = [];
    const filterFlags = `${action !== undefined ? ` --action ${JSON.stringify(action)}` : ""}${endpoint !== undefined ? ` --endpoint ${endpoint}` : ""}${all ? " --all" : ""}`;
    if (more > 0) help.push(`${more} more: \`${BIN} list ${site.name}${filterFlags} --offset ${(flagInt(parsed, "offset") ?? 0) + page.length}${c}\``);
    if (hidden) help.push(`Run \`${BIN} list ${site.name}${filterFlags} --all${c}\` to include the ${hidden} noise requests`);
    help.push(`Run \`${BIN} show ${site.name} <seq>${c}\` for one request, \`${BIN} endpoints ${site.name}${c}\` for the grouped view`);
    out.help = help;
    return out;
  },
};

export default command;
