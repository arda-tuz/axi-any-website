import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Shape } from "./contract.ts";
import { fail } from "./errors.ts";

/**
 * What a site's own client code says about its API, read on demand (`discover`, `doctor`) and
 * compared with the recorded baseline. A site publishes no reference for its private API; its
 * script bundles are the reference. How to read them is a site hook (`hooks.discoverSurface`);
 * what to do with the result is generic and lives here.
 */
export interface Surface {
  /** Logical bundle name -> file name as served (the content hash is usually part of it). */
  bundles: Record<string, string>;
  /** Endpoint, RPC method or GraphQL operation names found in the client code -> parameter names seen with them (may be empty). */
  endpoints: Record<string, string[]>;
  /** Named facts about pages and bundles the tool depends on -> whether each holds. */
  markers: Record<string, boolean>;
}

export interface BaselineOperation {
  /** `GET https://bookshop.example /api/books/{}` (and ` [body method=...]` when there is a discriminator). */
  identity: string;
  /** Merged response shape of the operation's fixtures; null when the answer is not JSON. */
  response: Shape | null;
  /** Ids of the fixtures the shape was built from. */
  fixtures: string[];
}

export interface Baseline {
  baseline_version: 1;
  site: string;
  /** Built by `site-kit baseline` from the operations and the fixtures. */
  operations: Record<string, BaselineOperation>;
  /** Recorded by `<bin> discover --write` from the live site. */
  surface: Surface & { captured_at?: string };
}

export const EMPTY_SURFACE: Surface = { bundles: {}, endpoints: {}, markers: {} };

export interface SurfaceDiff {
  /** Changes that break a feature of the tool. */
  breaking: string[];
  /** Changes worth knowing that break nothing the tool uses. */
  notes: string[];
}

/**
 * Compare the live surface with the baseline. `used` maps an endpoint name to the reason the tool
 * needs it (taken from the operations' `surfaceKey`); only a used endpoint that the baseline saw
 * can "go missing".
 */
export function diffSurface(baseline: Surface, live: Surface, used: Record<string, string>): SurfaceDiff {
  const breaking: string[] = [];
  const notes: string[] = [];
  for (const [marker, ok] of Object.entries(live.markers)) {
    if (!ok) breaking.push(`no longer true: ${marker}`);
  }
  for (const marker of Object.keys(baseline.markers)) {
    if (!(marker in live.markers)) notes.push(`marker no longer checked: ${marker}`);
  }
  const liveNames = new Set(Object.keys(live.endpoints));
  // An empty scan means the bundle was not found (a marker says so); it does not mean every endpoint is gone.
  const scanned = liveNames.size > 0;
  for (const [endpoint, why] of Object.entries(used)) {
    if (scanned && endpoint in baseline.endpoints && !liveNames.has(endpoint)) breaking.push(`${endpoint} is gone from the site's client code: ${why}`);
  }
  const added = [...liveNames].filter((name) => !(name in baseline.endpoints));
  const removed = Object.keys(baseline.endpoints).filter((name) => !liveNames.has(name) && !(name in used));
  if (added.length) notes.push(`new in the site's client code: ${added.join(", ")}`);
  if (scanned && removed.length) notes.push(`no longer in the site's client code (unused by this tool): ${removed.join(", ")}`);
  for (const endpoint of Object.keys(used)) {
    const before = baseline.endpoints[endpoint];
    const after = live.endpoints[endpoint];
    if (!before || !after) continue;
    const gone = before.filter((k) => !after.includes(k));
    const fresh = after.filter((k) => !before.includes(k));
    if (gone.length || fresh.length) {
      notes.push(`${endpoint} parameters changed${gone.length ? `, dropped: ${gone.join(", ")}` : ""}${fresh.length ? `, added: ${fresh.join(", ")}` : ""}`);
    }
  }
  for (const [name, file] of Object.entries(live.bundles)) {
    const was = baseline.bundles[name];
    if (was && was !== file) notes.push(`${name} bundle was rebuilt (${was} -> ${file})`);
  }
  return { breaking, notes };
}

export const baselinePath = (root: string): string => join(root, "contract", "baseline.json");

export function readBaseline(root: string): Baseline {
  const path = baselinePath(root);
  if (!existsSync(path)) fail("IO_ERROR", `contract/baseline.json is missing from ${root}`, ["Run `npm run baseline` in the checkout"]);
  try {
    const data = JSON.parse(readFileSync(path, "utf8")) as Baseline;
    return { ...data, operations: data.operations ?? {}, surface: { ...EMPTY_SURFACE, ...data.surface } };
  } catch {
    fail("IO_ERROR", "contract/baseline.json is not valid JSON", ["Run `npm run baseline` in the checkout"]);
  }
}

export function writeBaseline(root: string, baseline: Baseline): void {
  writeFileSync(baselinePath(root), `${JSON.stringify(baseline, null, 2)}\n`);
}
