import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flagBool } from "../args.ts";
import type { Command } from "../command.ts";
import { INSTALL_LINE, shimBody, wrapShim } from "../shim/build.ts";
import { BIN, VERSION } from "../version.ts";

const BUILT = ["../../../shim.js", "../../shim.js"];

/** The built, minified shim when it is there (a package or a build), else the unminified one from source. */
export function shimText(): string {
  for (const path of BUILT) {
    try {
      return readFileSync(new URL(path, import.meta.url), "utf8").trim();
    } catch {
      // Try the next location.
    }
  }
  return wrapShim(shimBody());
}

/** Where the built shim is on disk: the file a browser tool's file upload takes. */
export function shimFile(): string | null {
  for (const path of BUILT) {
    const url = new URL(path, import.meta.url);
    try {
      readFileSync(url);
      return fileURLToPath(url);
    } catch {
      // Try the next location.
    }
  }
  return null;
}

export const DEFAULT_PORT = 7333;

/** The ways to get the shim into a page, cheapest first. `seed` is the URL `recon serve` answers on. */
export function installSteps(seed: string, file: string | null): string[] {
  return [
    `1. Every time, on any page of the tab (after a reload too): evaluate  ${INSTALL_LINE}`,
    `2. First time in a tab: run \`${BIN} serve\` (it keeps running), navigate the tab to ${seed} and then to the site (two navigations, not a redirect), then step 1. The seed page puts the shim's text into the tab's window.name, which outlives navigations`,
    `3. If step 1 answers that there is no shim in this tab on the site (a site with a cross-origin opener policy empties the name) or no server can run: a) evaluate  document.body.insertAdjacentHTML('beforeend',\`<input type=file id=__recon_in aria-label='recon shim file'>\`)  b) upload ${file ?? "the file shim.js of the recon folder"} into that input with the browser tool's file upload (find it by its label, recon shim file)  c) evaluate  sessionStorage.__recon_shim__=await document.getElementById('__recon_in').files[0].text();document.getElementById('__recon_in').remove()  d) step 1`,
    `4. A browser whose pages may load from 127.0.0.1 (not the desktop app's pane, which blocks it for every page): evaluate  ${loaderLine(seed)}`,
    `5. Last resort: \`${BIN} shim --raw\` prints the shim (one expression); pass it unchanged as the text of the evaluation. A changed character is caught by its checksum`,
  ];
}

/**
 * Loads the shim from the local server: as a module, else as a script element that carries the page's own nonce
 * (what a nonce policy without `strict-dynamic` allows), else as text that is evaluated. Each step fails when the
 * page's policy forbids it.
 */
export function loaderLine(seed: string): string {
  const base = seed.replace(/\/$/, "");
  return `await(async()=>{const b='${base}';let how='import';try{await import(b+'/shim.js')}catch{try{how='a script element';await new Promise((y,n)=>{const s=document.createElement('script');s.nonce=document.querySelector('script[nonce]')?.nonce||'';s.src=b+'/shim.js';s.onload=y;s.onerror=n;document.head.append(s)})}catch{try{how='fetch';(0,eval)(await(await fetch(b+'/shim.txt')).text())}catch(e){return'recon: this page cannot load the shim from '+b+' ('+e.message+'). Use the seed page or the file route: \`${BIN} shim\`'}}}return window.__recon?__recon.status('installed by '+how):'recon: the shim was loaded by '+how+' but did not install'})()`;
}

export const HOWTO = [
  'Before each UI action: __recon.mark("<what you are about to do>", {feature: "<inventory row id>", write: true|false})  - then do the action in the page',
  "After the action: await __recon.check()  - did its requests arrive, did any of them write; two or three lines. `await __recon.drain({wait: 3000})` prints them as an index of shapes",
  "The page's own start-up requests: await __recon.pageload()  - what was sent before the shim existed, with method and body. `__recon.missed()` lists what went around the recorder",
  "Data inside the page's HTML: await __recon.pagedata()  - names, sizes and shapes; the document goes to the ledger",
  'What the page shows for an inventory row: __recon.snap("<row id>", "<css selector, or nothing>")',
  `To the ledger: __recon.drain({mode:"full"})  - the harness saves the long result to a file and shows its path; then \`${BIN} ingest <site> <that path>\`. Repeat while it reports records remaining. Drain before you leave the origin`,
  `Then: \`${BIN} packet <site> <row id>\` for everything a builder needs for a row; \`${BIN} endpoints <site>\`, \`${BIN} diff <site> <seqA> <seqB>\`, \`${BIN} auth <site>\` for the parts`,
  `From a shell-driven browser, skip the padding: eval '__recon.drain({mode:"full",minChars:0})' > drain.txt, then \`${BIN} ingest <site> drain.txt\`. A driver with an init script (a script evaluated before the page's own) takes shim.js as it is: then nothing is missed`,
];

const command: Command = {
  spec: {
    path: "shim",
    summary: "How to install the in-page capture shim and use it; --raw prints the shim itself",
    flags: [{ name: "raw", type: "boolean", desc: "Print only the shim expression (to paste, or for a driver's init script)" }],
    examples: [`${BIN} shim`, `${BIN} shim --raw > shim.js`],
    notes: [
      "The shim is one JavaScript expression. It wraps fetch, XMLHttpRequest, WebSocket, EventSource, sendBeacon, form submits and link clicks, and records what the page sends and receives as it is: nothing is masked",
      `The shim's text is not printed without --raw: it is about ${Math.round(shimText().length / 1000)},000 characters, and the install line reads it from the tab instead`,
    ],
  },
  run: async (parsed) => {
    const shim = shimText();
    if (flagBool(parsed, "raw")) return shim;
    const file = shimFile();
    return {
      shim: `recon shim ${VERSION}, one expression, ${shim.length} characters${file ? `, in ${file}` : ""}`,
      install: installSteps(`http://127.0.0.1:${DEFAULT_PORT}/`, file),
      use: HOWTO,
    };
  },
};

export default command;
