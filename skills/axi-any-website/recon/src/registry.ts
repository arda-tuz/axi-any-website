import type { Command, Group } from "./command.ts";

/**
 * Every top-level command with a one-line summary and a lazy loader: only the
 * module of the command that runs is imported.
 */
export interface Entry {
  summary: string;
  kind: "capture" | "read" | "analyse" | "export";
  load: () => Promise<Command | Group>;
}

export const REGISTRY: Record<string, Entry> = {
  serve: { kind: "capture", summary: "Serve the shim on 127.0.0.1: installing it in a page is then one short line (runs until stopped)", load: async () => (await import("./commands/serve.ts")).default },
  shim: { kind: "capture", summary: "How to install the in-page capture shim and use it; --raw prints the shim itself", load: async () => (await import("./commands/shim.ts")).default },
  ingest: { kind: "capture", summary: "Store a full drain (the harness's saved tool-result file, as it is), a HAR file or a browser tool's network listing in a site's ledger", load: async () => (await import("./commands/ingest.ts")).default },
  packet: { kind: "read", summary: "Everything a builder needs for inventory rows in one document: requests, parameters and sources, shapes, writes, page data, what the page showed", load: async () => (await import("./commands/packet.ts")).default },
  page: { kind: "read", summary: "Data inside a page's own HTML: stored documents and their data spots by name, size and shape", load: async () => (await import("./commands/page.ts")).default },
  list: { kind: "read", summary: "List a site's captured requests, by action or by endpoint", load: async () => (await import("./commands/list.ts")).default },
  show: { kind: "read", summary: "One captured request: what was sent, what came back, shapes; --body for the bodies as they were", load: async () => (await import("./commands/show.ts")).default },
  endpoints: { kind: "analyse", summary: "The API as endpoints: method + host + path template + operation, with counts and causing actions", load: async () => (await import("./commands/endpoints.ts")).default },
  diff: { kind: "analyse", summary: "Parameters versus constants from two examples of an operation; a third is the held-out check", load: async () => (await import("./commands/diff.ts")).default },
  link: { kind: "analyse", summary: "Request values that an earlier response supplied: parameters, run-time references, issued credentials", load: async () => (await import("./commands/link.ts")).default },
  auth: { kind: "analyse", summary: "Page-set headers, where credentials come from, endpoints that need the page, cookie session", load: async () => (await import("./commands/auth.ts")).default },
  noise: { kind: "analyse", summary: "What was classified as analytics, telemetry or static, and why", load: async () => (await import("./commands/noise.ts")).default },
  "side-effects": { kind: "analyse", summary: "Requests that fired during an action labelled as a read and that look state-changing", load: async () => (await import("./commands/side-effects.ts")).default },
  coverage: { kind: "analyse", summary: "Which features of an inventory have a captured action", load: async () => (await import("./commands/coverage.ts")).default },
  fixture: { kind: "export", summary: "Write captured requests (and, with --page, the data inside a document) as test fixtures with synthesized values and a contract shape", load: async () => (await import("./commands/fixture.ts")).default },
  update: { kind: "export", summary: "How to update this locally built tool", load: async () => (await import("./commands/home.ts")).update },
};
