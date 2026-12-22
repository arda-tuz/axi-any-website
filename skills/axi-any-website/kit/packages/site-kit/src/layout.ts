import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Where the parts of a site CLI project are. A feature group is ONE folder,
 * `src/features/<group>/`, that holds everything about one top-level command:
 *
 *   api.ts             the group's operations
 *   commands.ts        the command (or command group) named like the folder
 *   fake.ts            what the fake site needs beyond the fixtures, for this group
 *   home.ts            optional: the group's part of the home view
 *   skill.ts           optional: what the generated skills say about this group
 *   fixtures/*.json    the group's recon fixtures
 *   *.test.ts          the group's end-to-end tests
 *   parity.md          the group's feature rows
 *   needs-browser.md   optional: the browser steps of its `needs-browser` rows
 *
 * What belongs to the site as a whole stays where it was: `src/site.ts`, `src/api.ts`,
 * `fixtures/`, `test/e2e/`, `docs/web-parity.md`, `docs/needs-browser.md`. Every reader below
 * returns the site's part first, then the groups in name order, so nothing lists groups by hand.
 */
export const FEATURES = join("src", "features");
export const GROUP_NAME = /^[a-z][a-z0-9-]*$/;

/** Names of the feature groups of the project in `root`, sorted. */
export function groupNames(root: string): string[] {
  const dir = join(root, FEATURES);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => GROUP_NAME.test(name) && statSync(join(dir, name)).isDirectory())
    .sort();
}

export const groupDir = (root: string, group: string): string => join(root, FEATURES, group);

const present = (paths: string[]): string[] => paths.filter((path) => existsSync(path));

/** The fixture folders: the site's, then each group's (only `groups` when given). */
export function fixtureDirs(root: string, groups: string[] = groupNames(root)): string[] {
  return present([join(root, "fixtures"), ...groups.map((group) => join(groupDir(root, group), "fixtures"))]);
}

/** The parity documents: `docs/web-parity.md`, then each group's `parity.md`; with `group`, that group's alone. */
export function parityFiles(root: string, group?: string): string[] {
  if (group) return present([join(groupDir(root, group), "parity.md")]);
  return present([join(root, "docs", "web-parity.md"), ...groupNames(root).map((name) => join(groupDir(root, name), "parity.md"))]);
}

/** The sources of the needs-browser file: `docs/needs-browser.md`, then each group's `needs-browser.md`; with `group`, that group's alone. */
export function needsBrowserFiles(root: string, group?: string): string[] {
  if (group) return present([join(groupDir(root, group), "needs-browser.md")]);
  return present([join(root, "docs", "needs-browser.md"), ...groupNames(root).map((name) => join(groupDir(root, name), "needs-browser.md"))]);
}

/** The lists of deliberate request differences: `contract/params-allowlist.json`, then each group's `params-allowlist.json`. */
export function allowlistFiles(root: string, group?: string): string[] {
  // The site's own file comes along for its `fixture: "*"` entries.
  if (group) return present([join(root, "contract", "params-allowlist.json"), join(groupDir(root, group), "params-allowlist.json")]);
  return present([join(root, "contract", "params-allowlist.json"), ...groupNames(root).map((name) => join(groupDir(root, name), "params-allowlist.json"))]);
}

/** Where the fake writes what it received: one folder per run (`all`, or `group-<name>`), one file per test process. */
export const receivedDir = (root: string, group?: string): string => join(root, ".site-kit", "received", group ? `group-${group}` : "all");

const testsIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".test.ts"))
        .sort()
        .map((name) => join(dir, name))
    : [];

/** The end-to-end test files: `test/e2e/*.test.ts`, then each group's `*.test.ts` (only `groups` when given). */
export function testFiles(root: string, groups?: string[]): string[] {
  return [...(groups ? [] : testsIn(join(root, "test", "e2e"))), ...(groups ?? groupNames(root)).flatMap((group) => testsIn(groupDir(root, group)))];
}
