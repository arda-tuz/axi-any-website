import { AxiError } from "axi-sdk-js";

/**
 * Every failure a site CLI reports carries one of these codes, or one of the two that carry the
 * site's name: `<SITE>_ERROR` (the site refused the request) and `<SITE>_CHANGED` (the site no
 * longer answers the way the tool was built against). VALIDATION_ERROR exits 2; the rest exit 1.
 */
export const GENERIC_CODES = [
  "VALIDATION_ERROR",
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "NOT_FOUND",
  "NEEDS_BROWSER",
  "NETWORK_ERROR",
  "RATE_LIMITED",
  "BLOCKED",
  "IO_ERROR",
  "INTERNAL_ERROR",
] as const;

export type GenericCode = (typeof GENERIC_CODES)[number];
export type ErrorCode = GenericCode | `${string}_ERROR` | `${string}_CHANGED`;

export interface ErrorExtra {
  /** Overrides the retry hint derived from the code. */
  retry?: string;
  /** Extra members printed with the error, e.g. `outcome: unknown` after a write whose answer was lost. */
  fields?: Record<string, unknown>;
  /** Facts for the code that catches the error; never printed. */
  meta?: Record<string, unknown>;
}

/** An AxiError that can say whether retrying makes sense and carry structured members. */
export class KitError extends AxiError {
  retry: string | undefined;
  fields: Record<string, unknown> | undefined;
  meta: Record<string, unknown> | undefined;
  constructor(message: string, code: string, help: string[] = [], extra: ErrorExtra = {}) {
    super(message, code, help);
    this.name = "KitError";
    this.retry = extra.retry;
    this.fields = extra.fields;
    this.meta = extra.meta;
  }
}

/** Said of one request. An error about a whole change leaves it out: another request of it may have changed something. */
export const NOTHING_CHANGED = "Nothing was changed by this request";

export function fail(code: ErrorCode, message: string, help: string[] = [], extra: ErrorExtra = {}): never {
  throw new KitError(message, code, help, extra);
}

/** A usage mistake: exit code 2, raised before any request is made. */
export function usage(message: string, help: string[] = []): never {
  throw new KitError(message, "VALIDATION_ERROR", help);
}

export function isAxiError(error: unknown): error is AxiError {
  return error instanceof AxiError;
}

export function exitCodeFor(code: string): 1 | 2 {
  return code === "VALIDATION_ERROR" ? 2 : 1;
}

/**
 * Whether doing the same thing again can help, in words an agent can act on. The site-named
 * codes are recognised by their suffix, so this needs no site object.
 */
export function retryHint(code: string): string {
  switch (code) {
    case "VALIDATION_ERROR":
      return "no: correct the command";
    case "AUTH_REQUIRED":
      return "after a session is stored again";
    case "FORBIDDEN":
      return "no: this account may not do it";
    case "NOT_FOUND":
      return "no: check the id or name";
    case "NEEDS_BROWSER":
      return "no: do the steps in a browser";
    case "NETWORK_ERROR":
      return "yes: later, as it is";
    case "RATE_LIMITED":
      return "yes: after a pause";
    case "BLOCKED":
      return "no: open the page in a browser";
    case "IO_ERROR":
      return "after the path is fixed";
    case "INTERNAL_ERROR":
      return "no: this is a bug in the tool";
    default:
      if (code.endsWith("_CHANGED")) return "no: the tool needs the maintain flow";
      return "no: read the message";
  }
}

/** What each code means and what to do about it; the usage skill's table is generated from this. `NEEDS_BROWSER` is in it for a tool that has a command which hands over. */
export function errorTable(siteError: string, siteChanged: string, bin: string, maintainSkill: string, handsOver = false, sessionless = false, prepares = false): Array<{ code: string; meaning: string; todo: string }> {
  return [
    { code: "VALIDATION_ERROR", meaning: "Wrong flag, argument or value (exit 2)", todo: "Read the message: it lists the valid flags or choices" },
    ...(sessionless ? [] : [{ code: "AUTH_REQUIRED", meaning: "Not signed in, or the session expired", todo: `Get a session: \`${bin} auth --help\` lists the ways` }]),
    { code: "FORBIDDEN", meaning: sessionless ? "The site does not give this to everyone" : "The signed-in account may not do this", todo: "Tell the user; there is nothing to retry" },
    { code: "NOT_FOUND", meaning: "No such item", todo: "Check the id with a list command" },
    ...(handsOver ? [{ code: "NEEDS_BROWSER", meaning: `The site takes this from its own page only; ${prepares ? "at most what `prepared` names was done" : "nothing was done"}`, todo: "Do the `steps` in a browser, then run the command in `read_back`" }] : []),
    { code: "RATE_LIMITED", meaning: "The site asked the tool to slow down", todo: "Wait for the time in `retry`, then run the command again" },
    { code: "BLOCKED", meaning: "A check against automation or a firewall stopped the request; it is no sign of an expired session or a broken tool", todo: "Do it in the user's own browser; do not repeat the command" },
    { code: "NETWORK_ERROR", meaning: "The site could not be reached", todo: "Retry later; reads were already retried" },
    { code: siteError, meaning: "The site refused the request", todo: "Read the site's own message in `error`" },
    { code: siteChanged, meaning: "The site no longer matches the tool", todo: `Load the \`${maintainSkill}\` skill` },
    { code: "IO_ERROR", meaning: "A local file could not be read or written", todo: "Fix the path or its permissions" },
    { code: "INTERNAL_ERROR", meaning: "A bug in the tool", todo: `Load the \`${maintainSkill}\` skill and report what you ran` },
  ];
}

/**
 * Output that cannot be true: more rows than the site says exist, a negative count, a position
 * past the end. The vocabulary helpers throw it instead of printing the line, and the CLI turns
 * it into the site's CHANGED error: a renamed or missing field of the answer is the usual cause.
 */
export class ImpossibleOutput extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImpossibleOutput";
  }
}
