import { analyze, actionsOf } from "../analysis/endpoints.ts";
import type { Command, Output } from "../command.ts";
import { ledgerRoot, listSites, openSite } from "../ledger/store.ts";
import { BIN, VERSION } from "../version.ts";

/** The no-argument view: which sites have a ledger, how much is in each, what to do next. */
export function home(dirFlag: string | undefined): Output {
  const root = ledgerRoot(dirFlag);
  const c = dirFlag ? ` --dir ${/\s/.test(dirFlag) ? JSON.stringify(dirFlag) : dirFlag}` : "";
  const names = listSites(root);
  if (names.length === 0) {
    return {
      ledger: root,
      sites: "0 sites: nothing has been captured into this ledger yet",
      help: [
        `Run \`${BIN} shim\` for the capture shim and the steps to install it in a page`,
        `Then \`${BIN} ingest <site> <saved tool-result file>\` stores what the page drained (a HAR file works too)`,
        `Run \`${BIN} --help\` for every command`,
      ],
    };
  }
  const sites = names.map((name) => {
    try {
      const site = openSite(root, name);
      const analysis = analyze(site.records);
      const real = analysis.endpoints.filter((e) => !e.noise);
      return { site: name, requests: site.records.length, endpoints: real.length, noise_endpoints: analysis.endpoints.length - real.length, actions: actionsOf(site.records).length, updated: site.meta.updated };
    } catch (error) {
      return { site: name, requests: "unreadable", endpoints: "", noise_endpoints: "", actions: "", updated: (error as Error).message };
    }
  });
  const first = names[0] as string;
  return {
    ledger: root,
    count: `${sites.length} site${sites.length === 1 ? "" : "s"}`,
    sites,
    help: [
      `Run \`${BIN} endpoints ${first}${c}\` for a site's API, \`${BIN} list ${first}${c}\` for its requests`,
      `Run \`${BIN} shim\` to capture more; \`${BIN} ingest <site> <file>${c}\` to store it`,
      `Run \`${BIN} --help\` for every command`,
    ],
  };
}

export const update: Command = {
  spec: {
    path: "update",
    summary: "How to update this locally built tool",
    examples: [`${BIN} update`],
  },
  run: async () => ({
    update: `${BIN} ${VERSION} is built from its source folder and has no release channel`,
    help: ["Pull the source, then run `npm install && npm run build` in the recon folder", "After a rebuild, seed open tabs again (`recon serve`, its seed page, the site, the install line): a tab keeps the shim text it was seeded with, and an installed older shim keeps working until then"],
  }),
};
