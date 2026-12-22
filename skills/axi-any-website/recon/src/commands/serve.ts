import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { encode } from "@toon-format/toon";
import { flagInt } from "../args.ts";
import type { Command } from "../command.ts";
import { fail } from "../errors.ts";
import { INSTALL_LINE } from "../shim/build.ts";
import { BIN, VERSION } from "../version.ts";
import { DEFAULT_PORT, installSteps, shimFile, shimText } from "./shim.ts";

/** The page that hands the shim's text to the tab: `window.name` outlives the navigation to the site. */
function seedPage(shim: string, to: string | null): string {
  // Inside a script element only `<` needs care: it must never spell `</script` or `<!--`.
  const text = JSON.stringify(shim).replace(/</g, "\\u003c");
  const next = to ? `location.replace(${JSON.stringify(to).replace(/</g, "\\u003c")});` : "";
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>recon seed</title></head>
<body>
<h1>recon seed</h1>
<p id="state">The shim's text (${shim.length} characters) is in this tab's <code>window.name</code>.</p>
<p>Now navigate this tab to the site, then evaluate this line in it (and again after every reload):</p>
<pre id="line"></pre>
<script>window.name = ${text}; document.getElementById("line").textContent = ${JSON.stringify(INSTALL_LINE).replace(/</g, "\\u003c")}; ${next}</script>
</body>
</html>
`;
}

const command: Command = {
  spec: {
    path: "serve",
    summary: "Serve the shim on 127.0.0.1 so that installing it in a page is one short line; runs until stopped",
    flags: [{ name: "port", type: "int", value: "<n>", desc: `Port on 127.0.0.1 (default ${DEFAULT_PORT}; 0 picks a free one)` }],
    examples: [`${BIN} serve`, `${BIN} serve --port 7400`],
    notes: [
      "Listens on 127.0.0.1 only and serves nothing but the shim: `/` (the seed page), `/shim.js`, `/shim.txt`. Run it in the background and stop it when the capture is done",
      "`/?to=<url>` seeds the tab and goes on to the URL by itself, for a browser that allows a page to do that; the desktop app's pane needs two navigations",
    ],
  },
  run: async (parsed) => {
    const shim = shimText();
    const wanted = flagInt(parsed, "port") ?? DEFAULT_PORT;
    const cors = { "access-control-allow-origin": "*", "access-control-allow-private-network": "true", "cache-control": "no-store" };
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...cors, "access-control-allow-methods": "GET", "access-control-allow-headers": "*" });
        res.end();
      } else if (url.pathname === "/shim.js") {
        res.writeHead(200, { ...cors, "content-type": "text/javascript; charset=utf-8" });
        res.end(`${shim}\n`);
      } else if (url.pathname === "/shim.txt") {
        res.writeHead(200, { ...cors, "content-type": "text/plain; charset=utf-8" });
        res.end(shim);
      } else if (url.pathname === "/health") {
        res.writeHead(200, { ...cors, "content-type": "text/plain; charset=utf-8" });
        res.end(`recon ${VERSION}\n`);
      } else if (url.pathname === "/") {
        const to = url.searchParams.get("to");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(seedPage(shim, to && /^https?:\/\//i.test(to) ? to : null));
      } else {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("recon serve: /, /shim.js, /shim.txt\n");
      }
    });
    const refused = await new Promise<NodeJS.ErrnoException | null>((resolve) => {
      server.once("error", resolve);
      server.listen(wanted, "127.0.0.1", () => resolve(null));
    });
    if (refused?.code === "EADDRINUSE") fail("IO_ERROR", `port ${wanted} on 127.0.0.1 is in use`, [`Another \`${BIN} serve\` may be running there already: use it (its seed page is http://127.0.0.1:${wanted}/). Or pass --port <n>`]);
    if (refused) fail("IO_ERROR", `cannot listen on 127.0.0.1:${wanted}: ${refused.message}`);
    const seed = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const head = { serving: `${seed} until this process is stopped (the shim, ${shim.length} characters, and nothing else)`, install: installSteps(seed, shimFile()).slice(0, 4) };
    // Printed now: the command stays in the foreground for as long as it serves.
    process.stdout.write(`${parsed.json ? JSON.stringify(head, null, 2) : encode(head)}\n`);
    await new Promise<void>((resolve) => {
      for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, resolve);
    });
    await new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
    return "";
  },
};

export default command;
