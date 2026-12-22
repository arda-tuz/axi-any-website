import { authReport } from "../analysis/auth.ts";
import { linkRequests } from "../analysis/link.ts";
import type { Command } from "../command.ts";
import { readBody } from "../ledger/store.ts";
import { BIN } from "../version.ts";
import { carry, open, SITE_ARG } from "./common.ts";

const command: Command = {
  spec: {
    path: "auth",
    summary: "How the page authenticates: headers it sets, where credentials come from, endpoints that need the page, cookie session",
    positionals: [SITE_ARG],
    examples: [`${BIN} auth shop`],
    notes: [
      "The capture never sees cookies or other browser-set headers. A cookie session is inferred when calls succeed without a page-set credential, and has to be confirmed by repeating one call without cookies",
      "A source is an expression to evaluate in the page, never a value",
      "An endpoint whose requests carry a signature that changes per request is marked page-context only: plain HTTP replay needs the signing code",
      "Noise requests are left out",
    ],
  },
  run: async (parsed) => {
    const { site, analysis } = open(parsed);
    const c = carry(parsed);
    const records = site.records.filter((r) => !analysis.byN.get(r.n)?.noise);
    if (records.length === 0) {
      return { site: site.name, auth: `nothing to analyse: site "${site.name}" holds no request besides noise`, help: [`Run \`${BIN} list ${site.name} --all${c}\``] };
    }
    const report = authReport(site.meta, analysis, linkRequests(records, (n) => readBody(site, n)));
    const out: Record<string, unknown> = { site: site.name, analysed: `${report.apiCalls} requests (noise left out)` };
    out.sessions = report.sessions;
    out.credentials = report.credentials.length ? report.credentials : "0 credentials: no captured request carried a credential-like header, query parameter or body field set by the page";
    out.headers_set_by_page = report.headers.length ? report.headers : "0 headers: the page set no request header in the captured calls";
    out.transport = report.transport.length ? report.transport : "no endpoint carries a per-request signature: nothing here forces calls to be made from the page";
    out.readable_cookie_names = report.readableCookies.length ? report.readableCookies.join(", ") : "none readable by script (HttpOnly cookies cannot be seen from the page)";
    const har = Object.values(site.meta.captures).some((x) => x.src === "har");
    out.help = [
      "Confirm an inferred cookie session with an omission test: repeat one captured read from the page with `credentials: \"omit\"`; a 401/403 confirms it",
      "A source is the expression the PAGE uses to get a credential, with its kind and length: it tells the CLI's author where a token lives. Never evaluate it to bring a value into your context, and never read document.cookie or storage for one",
      "The CLI's own session comes from the user's sign-in or a session the user imports into the CLI, never from this capture: the ledger holds no credential value",
      ...(har ? ["Requests from a HAR carry every header the browser sent, not only the ones the page set: read `headers_set_by_page` with that in mind"] : []),
      `Run \`${BIN} show ${site.name} <seq>${c}\` to see the credentials of one request`,
    ];
    return out;
  },
};

export default command;
