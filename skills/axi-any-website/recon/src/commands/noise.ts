import { flagInt } from "../args.ts";
import type { Command } from "../command.ts";
import { BIN } from "../version.ts";
import { carry, LIMIT_FLAG, open, pageOf, SITE_ARG } from "./common.ts";

const command: Command = {
  spec: {
    path: "noise",
    summary: "What was classified as analytics, telemetry, static or background, and why",
    positionals: [SITE_ARG],
    flags: [LIMIT_FLAG(200)],
    examples: [`${BIN} noise shop`],
    notes: [
      "Rules: a static file extension; a known analytics host; a telemetry path segment (/collect, /track, /beacon, ...); sent with sendBeacon; a CORS preflight; a poll (steady interval, response never varies); or a call made three times or more under no action whose response never varies",
      "A request is never dropped for going to another host than the page: on many sites the real API lives on one",
      "Nothing is deleted: `list --all` and `endpoints --all` show noise too",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const noise = analysis.endpoints.filter((e) => e.noise);
    const calls = noise.reduce((n, e) => n + e.records.length, 0);
    if (noise.length === 0) {
      return {
        site: site.name,
        noise: `0 of ${analysis.endpoints.length} endpoints classified as noise: every one of the ${site.records.length} requests is treated as API traffic`,
        help: [`Run \`${BIN} endpoints ${site.name}${c}\` for the endpoints`],
      };
    }
    const { rows, more } = pageOf(noise, flagInt(parsed, "limit") ?? 200);
    const byClass = new Map<string, number>();
    for (const e of noise) byClass.set(e.noise?.class ?? "", (byClass.get(e.noise?.class ?? "") ?? 0) + e.records.length);
    return {
      site: site.name,
      count: `${rows.length} of ${noise.length} noise endpoints, ${calls} of ${site.records.length} requests (${[...byClass].map(([k, n]) => `${k} ${n}`).join(", ")})`,
      noise: rows.map((e) => ({ id: e.id, class: e.noise?.class ?? "", calls: e.records.length, target: `${e.method} ${e.host}${e.template}${e.disc ? ` ${e.disc}` : ""}`, why: e.noise?.why ?? "" })),
      help: [
        ...(more > 0 ? [`${more} more: \`${BIN} noise ${site.name} --limit ${noise.length}${c}\``] : []),
        `Run \`${BIN} list ${site.name} --endpoint <id>${c}\` to look at one of them; a wrong verdict costs nothing, the requests stay in the ledger`,
        `Run \`${BIN} endpoints ${site.name}${c}\` for the ${analysis.endpoints.length - noise.length} endpoints that are not noise`,
      ],
    };
  },
};

export default command;
