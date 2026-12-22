import type { CallInput, SiteClient, ResponseView } from "./http.ts";
import type { Surface } from "./surface.ts";
import type { LoginIO, LoginResult } from "./prompt.ts";

/** How a named token reaches a request and how a fresh one is obtained without a browser. */
export interface TokenSpec {
  /** Where the value goes on a request. */
  send: { header: string; prefix?: string } | { query: string } | { body: string };
  /** Which requests carry it (default: all). */
  on?: "all" | "writes";
  /** Host aliases that receive it (default: the main origin only). */
  hosts?: string[];
  /**
   * The declared way to get a fresh value:
   * - `cookie`: copy the value of a cookie of the session;
   * - `page`: GET a page with the session and take the first capture group of `pattern`;
   * - `operation`: call a declared operation and take the value at the dot path `at`;
   * - `import`: only the user can renew it (it came with `auth import` or `auth login`).
   */
  refresh:
    | { from: "cookie"; cookie: string }
    | { from: "page"; path: string; pattern: RegExp }
    | { from: "operation"; operation: string; at: string }
    | { from: "import" };
  /** Seconds a value stays usable; absent means "until the site rejects it". */
  ttlSeconds?: number;
}

export interface HostSpec {
  origin: string;
  /** Send the session's cookies to this host as well (hosts that share the sign-in). Default false. */
  cookies?: boolean;
}

/** One read the `doctor` command repeats against the live site to see that its contract still holds. */
export interface Probe {
  operation: string;
  input?: CallInput;
  /** Why this probe is safe and what it shows, for the doctor output. */
  note?: string;
}

/**
 * SITE HOOKS. Everything the kit cannot know about a site is one of these functions. The defaults
 * are deliberately empty: with no hook, responses are classified by HTTP status alone.
 */
export interface SiteHooks {
  /** Who is signed in. Used by `auth status`, `auth import`, the home view and `doctor`. Must be a read. */
  whoami: (client: SiteClient) => Promise<{ name: string; id?: string }>;
  /** True when this answer means "signed out" although its status does not say so (a 200 sign-in page, a redirect to it, an error envelope). */
  signedOut?: (response: ResponseView) => boolean;
  /** The name of the token the site just rejected, so the client can refresh it once and resend. */
  tokenRejected?: (response: ResponseView) => string | undefined;
  /**
   * The site's own error envelope on an answer whose status looks fine, or a better reading of a failed one.
   * A read that is told `rate_limited` waits and asks again, like one that is answered 429.
   */
  errorOf?: (response: ResponseView) => { kind: "forbidden" | "not_found" | "auth" | "rate_limited" | "refused"; message: string } | undefined;
  /** Terminal sign-in, run by the USER. Absent: the site is signed in to with `auth import` only. */
  login?: (io: LoginIO) => Promise<LoginResult>;
  /** End the session on the site's side; best effort, the local session is deleted either way. */
  logout?: (client: SiteClient) => Promise<void>;
  /** Read the live API surface (script bundles, endpoint names, markers) for `discover` and `doctor`. */
  discoverSurface?: (client: SiteClient) => Promise<Surface>;
  /** Reads that `doctor` repeats to check the stored contracts. */
  probes?: Probe[];
  /**
   * The `target` a command printed, with the names a person knows next to the ids in it (a course
   * number, a post's title). It runs after the command, for dry runs too, on every output and error
   * that has a `target`; what it throws is ignored and the target stays as it was.
   */
  describeTarget?: (target: string, context: { dryRun: boolean }) => string | Promise<string>;
}

export interface SiteDefinition {
  /** Short lower-case id of the site: `bookshop`. It names the two site error codes (`BOOKSHOP_ERROR`, `BOOKSHOP_CHANGED`). */
  id: string;
  /** The site's name as people write it: `Bookshop`. Used in messages and in the skills. */
  name: string;
  /** Name of the command: `bookshop-axi`. It names the state folder, the skills and the environment variables. */
  bin: string;
  version: string;
  /** One sentence for the home view and the skill. */
  description: string;
  /**
   * Commands of the kit this tool leaves out, because they are not true of the site: `auth login`
   * for a site nobody signs in to from a terminal, `auth logout` where the owner ends the session
   * in the browser. They are then in no help, no skill and no error text.
   */
  without?: Array<"auth login" | "auth logout">;
  /** The origin the session belongs to. Its cookies go here and to the `hosts` that share the sign-in. */
  origin: string;
  /** Other origins the site's own page talks to (an API host, a file host), by alias. */
  hosts?: Record<string, HostSpec>;
  session: {
    /** Cookies without which there is no session. May be empty for a token-only site. */
    requiredCookies: string[];
    tokens?: Record<string, TokenSpec>;
  };
  http?: {
    timeoutMs?: number;
    /** Statuses worth asking again for, on reads only. Default 429, 502, 503, 504. */
    retryStatuses?: number[];
    /** Headers every request carries (an Accept, an API version). A `user-agent` here replaces the kit's own, `<bin>/<version>`. */
    headers?: Record<string, string>;
    /** Requests a bulk helper keeps in flight at once when the user set nothing. Default 6. */
    concurrency?: number;
    /**
     * The key-exchange groups a TLS hello offers, as OpenSSL names them, in order. Default: the
     * classic groups first and the post-quantum hybrid last, which keeps the hello in one packet
     * (see `tuneTls` in http.ts for the measurement). `"auto"` leaves Node's own list.
     */
    tlsGroups?: string;
  };
  /**
   * The targets a user can save a default for, by key (`shelf`, `workspace`): what it is, and the
   * site command that saves it when there is one (`"shelf use <id>"`); without one, `config set`.
   * See `target()`.
   */
  defaults?: Record<string, { what: string; setWith?: string }>;
  hooks: SiteHooks;
}

export interface Site extends SiteDefinition {
  /** `BOOKSHOP_AXI`: prefix of the environment variables (`_HOME`, `_BASE_URL`, `_TIMEOUT_MS`, `_SEND_LOG`). */
  envPrefix: string;
  /** `BOOKSHOP_ERROR` */
  errorCode: `${string}_ERROR`;
  /** `BOOKSHOP_CHANGED` */
  changedCode: `${string}_CHANGED`;
  usageSkill: string;
  maintainSkill: string;
}

const upper = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");

export function defineSite(definition: SiteDefinition): Site {
  if (!/^[a-z][a-z0-9-]*$/.test(definition.id)) throw new Error(`defineSite: id must be lower-case letters, digits and dashes`);
  if (!definition.name.trim()) throw new Error(`defineSite: name is the site's name as people write it, and may not be empty`);
  for (const name of definition.without ?? []) if (name !== "auth login" && name !== "auth logout") throw new Error(`defineSite: \`without\` can leave out "auth login" and "auth logout", not "${String(name)}": the rest of the tool relies on the kit's other commands`);
  if (!/^[a-z][a-z0-9-]*$/.test(definition.bin)) throw new Error(`defineSite: bin must be lower-case letters, digits and dashes`);
  const origin = new URL(definition.origin).origin;
  const hosts: Record<string, HostSpec> = {};
  for (const [alias, host] of Object.entries(definition.hosts ?? {})) {
    if (alias === "main") throw new Error(`defineSite: "main" is the alias of the site origin itself`);
    hosts[alias] = { ...host, origin: new URL(host.origin).origin };
  }
  return {
    ...definition,
    origin,
    hosts,
    envPrefix: upper(definition.bin),
    errorCode: `${upper(definition.id)}_ERROR`,
    changedCode: `${upper(definition.id)}_CHANGED`,
    usageSkill: definition.bin,
    maintainSkill: `${definition.bin}-maintain`,
  };
}

/** Help lines for "there is no usable session": the ways to get one, the one that needs nobody first. */
export function loginHelp(site: Site): string[] {
  const lines: string[] = [
    `Take the session from a browser on this machine that is signed in to ${site.name}: \`${site.bin} auth import --browser any\` (nobody types a password)`,
    `Or import a session exported from a signed-in browser: \`${site.bin} auth import --file <file>\` (see \`${site.bin} auth import --help\`)`,
  ];
  if (site.hooks.login && !site.without?.includes("auth login")) lines.push(`Or sign in with \`${site.bin} auth login\` (it prompts for the account)`);
  lines.push(`Run \`${site.bin} auth status\` to see the current session`);
  return lines;
}

export function driftHelp(site: Site): string[] {
  return [`Run \`${site.bin} doctor\` for a full diagnosis`, `Load the \`${site.maintainSkill}\` skill to repair the tool`];
}
