import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyze, actionsOf } from "../analysis/endpoints.ts";
import { flagBool, flagString } from "../args.ts";
import type { Command } from "../command.ts";
import { core } from "../core/instance.ts";
import { fail } from "../errors.ts";
import { ingestText } from "../ledger/ingest.ts";
import { checkSiteName, ledgerRoot, openOrCreateSite, saveSite, withLock } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { carry, SITE_ARG } from "./common.ts";

function readStdin(): Promise<string> {
  return new Promise((done, reject) => {
    let text = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => (text += chunk));
    process.stdin.on("end", () => done(text));
    process.stdin.on("error", reject);
  });
}

const command: Command = {
  spec: {
    path: "ingest",
    summary: "Store a capture in a site's ledger: a full drain (the file the harness saved, as it is), a HAR file, or a browser tool's network listing",
    flags: [{ name: "from-network-log", type: "boolean", desc: "The file is a browser tool's network listing (rows `[id] METHOD url → status`): adds the requests the ledger does not hold yet, as method, URL and status" }],
    positionals: [
      { ...SITE_ARG, desc: "Site name: a short label you choose (created on first ingest)" },
      { name: "file", desc: "Path of the saved tool result or HAR file, or - for stdin", required: true },
    ],
    examples: [`${BIN} ingest hn ~/.claude/projects/<project>/<session>/tool-results/<id>.json`, `${BIN} ingest shop capture.har`, `${BIN} ingest shop network.txt --from-network-log`, `<browser-cli> eval '__recon.drain({mode:"full",minChars:0})' | ${BIN} ingest shop -`],
    notes: [
      "The file is searched for drain frames whatever wraps them, so a harness's own JSON around the result is fine",
      "The ledger is raw: every header, URL and body is stored as the page sent and received it, nothing masked. It is a local folder (./.recon, git-ignored): do not commit or share it",
      "Ingesting the same capture twice changes nothing. One ingest writes at a time (a lock in the site folder); other commands may read meanwhile",
    ],
  },
  run: async (parsed) => {
    const name = checkSiteName(parsed.positionals[0] as string);
    const file = parsed.positionals[1] as string;
    let text: string;
    if (file === "-") text = await readStdin();
    else {
      try {
        text = readFileSync(resolve(file), "utf8");
      } catch (error) {
        fail("IO_ERROR", `cannot read ${file}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`, ["Pass the path the harness printed for the saved tool result, or a HAR file"]);
      }
    }
    if (!text.trim()) fail("BAD_INPUT", `${file === "-" ? "stdin" : file} is empty`, ['Pipe or pass the result of __recon.drain({mode:"full"})']);
    const root = ledgerRoot(flagString(parsed, "dir"));
    // One writer at a time: the site is read again under the lock, so two ingests never hand out the same number.
    const { site, before, summary, bodies } = withLock(root, name, () => {
      const site = openOrCreateSite(root, name);
      const before = site.records.length;
      const { summary, bodies } = ingestText(site, text, file === "-" ? "stdin" : resolve(file), { netlog: flagBool(parsed, "from-network-log") });
      saveSite(root, site, bodies);
      return { site, before, summary, bodies };
    });

    const analysis = analyze(site.records);
    const touched = site.records.filter((r) => bodies.has(r.n));
    const noise = touched.filter((r) => analysis.byN.get(r.n)?.noise).length;
    const actions = actionsOf(touched);
    const background = touched.filter((r) => r.action === null).length;
    const c = carry(parsed);
    const out: Record<string, unknown> = {
      ingested: {
        site: name,
        source: summary.source === "har" ? "HAR file" : summary.source === "netlog" ? "network listing (methods, URLs and statuses; no bodies)" : `${summary.frames} drain frame${summary.frames === 1 ? "" : "s"}`,
        added: summary.added,
        updated: summary.updated,
        duplicates: summary.duplicates,
        ...(summary.snaps ? { snapshots: summary.snaps } : {}),
        ...(summary.known !== undefined ? { already_captured: `${summary.known} rows of the listing are requests the ledger already holds with their bodies: not added` } : {}),
        ...(summary.first !== undefined ? { seq: `${summary.first}-${summary.last}` } : {}),
        total: `${site.records.length} requests in the ledger (${before} before)`,
      },
    };
    if (summary.mapping.length) out.captures = summary.mapping;
    if (touched.length) {
      out.this_ingest = {
        actions: actions.length ? `${actions.length}: ${actions.slice(0, 8).join("; ")}${actions.length > 8 ? `; +${actions.length - 8}` : ""}` : "none marked",
        background: `${background} request${background === 1 ? "" : "s"} under no action`,
        noise: `${noise} of ${touched.length} classified as analytics, telemetry or static`,
      };
    }
    const warnings = [...summary.warnings];
    const cutBodies = touched.filter((r) => r.res.truncated);
    if (cutBodies.length) warnings.push(`${cutBodies.length} answer${cutBodies.length === 1 ? " is" : "s are"} stored in part, cut at the capture cap: ${cutBodies.slice(0, 5).map((r) => `seq ${r.n} (${core.kb(r.res.size)} of ${r.host}${core.pathTemplate(r.path)})`).join(", ")}${cutBodies.length > 5 ? `, +${cutBodies.length - 5}` : ""}. The shape is whole; a script or a page can be fetched whole from its URL`);
    if (summary.lost > 0) warnings.push(`${summary.lost} records were dropped in the page before they were drained (memory cap): drain more often`);
    if (summary.replaced.length) warnings.push(`the page replaced these wrappers after install: ${summary.replaced.join(", ")}. Calls through them are not captured`);
    const calls = (n: number): string => `${n} call${n === 1 ? "" : "s"}`;
    if (summary.missed.bypassed > 0) warnings.push(`${calls(summary.missed.bypassed)} went around the wrappers (the page uses a saved fetch/XHR reference, a worker or an iframe) and no captured request has the same operation: NOT in the ledger. See __recon.missed(), then \`await __recon.pageload()\``);
    if (summary.missed.beforeInstall > 0) warnings.push(`${calls(summary.missed.beforeInstall)} made before the shim was installed, with no captured request of the same operation: \`await __recon.pageload()\` in the page records them`);
    if (summary.missed.covered > 0) warnings.push(`${calls(summary.missed.covered)} the recorder did not see ${summary.missed.covered === 1 ? "has" : "have"} a captured request of the same operation: the ledger holds that operation`);
    if (warnings.length) out.warnings = warnings;
    const help: string[] = [];
    if (summary.remaining > 0) help.push(`${summary.remaining} records are still in the page: call __recon.drain({mode:"full"}) again and ingest that file too`);
    if (summary.added + summary.updated === 0) help.push("Nothing new: this capture is already in the ledger");
    help.push(`Run \`${BIN} endpoints ${name}${c}\` for the API as endpoints`, `Run \`${BIN} list ${name}${c}\` for the requests, \`${BIN} show ${name} <seq>${c}\` for one`);
    out.help = help;
    return out;
  },
};

export default command;
