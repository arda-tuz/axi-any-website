import type { Site } from "./site.ts";

/**
 * What is true of the one command this process runs: which command it is and with which
 * arguments (a drift report stores it, so that the maintain flow can run the same command
 * again), whether the user asked for fresh answers, and how old the oldest answer is that came
 * from this tool's own cache instead of from the site.
 */
let current: { command: string; argv: string[] } | undefined;
let site: Site | undefined;
let fresh = false;
let oldest: Date | undefined;
const kept = new Map<string, Date>();
let asked = false;

export function setInvocation(command: string, argv: string[]): void {
  current = { command, argv: [...argv] };
}

export function getInvocation(): { command: string; argv: string[] } | undefined {
  return current;
}

/** The site of this process, for the parts of the kit that no command hands it to. */
export const setSite = (one: Site): void => void (site = one);
export const getSite = (): Site | undefined => site;

/** `--fresh`, or a command that must never answer from the cache (`auth`, `doctor`, `discover`, `api`). */
export function askFresh(): void {
  fresh = true;
}

export const wantsFresh = (): boolean => fresh;

/** An answer of this run was read from the cache; `at` is when the site sent it, `operation` which one it is. */
export function noteCachedRead(at: Date, operation = ""): void {
  if (!oldest || at < oldest) oldest = at;
  const known = kept.get(operation);
  if (!known || at < known) kept.set(operation, at);
}

/** The site itself answered a read of this run. */
export function noteFreshRead(): void {
  asked = true;
}

/** When the oldest cached answer of this run was read from the site; undefined when every answer came from the site just now. */
export const cachedReadAt = (): Date | undefined => oldest;

/** The operations answered from the cache while the site answered others of this run; empty when everything, or nothing, came from the cache. */
export const keptParts = (): Array<{ operation: string; at: Date }> => (asked ? [...kept].map(([operation, at]) => ({ operation, at })) : []);
