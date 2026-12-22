import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { flagString } from "../args.ts";
import type { Command, Group, Output } from "../command.ts";
import { BROWSER_NAMES, BrowserCookieError, pickProfile, readStore, storesOf, type BrowserName, type CookieStore, type FoundCookies } from "../browser-cookies.ts";
import { clearAnswers } from "../cache.ts";
import { ImportError, parseImport, type ImportFormat } from "../cookies.ts";
import { fail, usage } from "../errors.ts";
import { isAuthRequired, SiteClient, type Api } from "../http.ts";
import { promptHidden, promptVisible, readStdinText } from "../prompt.ts";
import { loginHelp, type Site } from "../site.ts";
import { deleteSession, readSession, sessionPath, tilde, writeSession } from "../state.ts";

const FORMATS = ["auto", "header", "netscape", "json"] as const;

type User = { name: string; id?: string };

/** Ask the site who this session is, then store it. Undefined when the site does not accept it: such a session is not stored, it would only fail later. */
async function confirm(site: Site, client: SiteClient): Promise<User | undefined> {
  let user: User;
  try {
    user = await site.hooks.whoami(client);
  } catch (error) {
    if (isAuthRequired(error)) return undefined;
    throw error;
  }
  writeSession(site, client.exportSession(user));
  // Answers kept from an earlier session are not this session's.
  clearAnswers(site);
  return user;
}

async function confirmAndStore(site: Site, client: SiteClient): Promise<User> {
  const missing = client.missing();
  if (missing.length) fail("AUTH_REQUIRED", `the session is incomplete: it lacks ${missing.join(", ")}`, [`${site.name} needs: ${[...site.session.requiredCookies.map((c) => `cookie ${c}`)].join(", ") || "its tokens"}`]);
  const user = await confirm(site, client);
  if (!user) fail("AUTH_REQUIRED", `${site.name} did not accept this session (it has expired, or the export is incomplete)`, ["Nothing was stored", ...loginHelp(site)]);
  return user;
}

const BROWSER_CHOICES = ["any", ...BROWSER_NAMES] as const;
const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;
const placeOf = (store: CookieStore): string => `${store.browser}, profile ${store.profile}`;

/**
 * `auth import --browser`: take the site's cookies from a browser profile on this machine. Every
 * profile of the browser (of every browser, for `any`) is read, the most recently used first;
 * the first one whose cookies the site accepts is stored. Only names and counts are printed.
 */
async function importFromBrowser<Id extends string>(api: Api<Id>, hosts: string[], which: (typeof BROWSER_CHOICES)[number], profile: string | undefined): Promise<Output> {
  const site = api.site;
  const bin = site.bin;
  const other = [`Or import an export: \`${bin} auth import --file <file>\` (see \`${bin} auth import --help\`)`];
  const names: readonly BrowserName[] = which === "any" ? BROWSER_NAMES : [which];
  if (which === "any" && profile) usage("--profile names a profile of one browser: give that browser with --browser");
  const stores: CookieStore[] = [];
  try {
    for (const name of names) stores.push(...(profile ? pickProfile(storesOf(name), name, profile) : storesOf(name)));
  } catch (error) {
    if (error instanceof BrowserCookieError) fail("VALIDATION_ERROR", error.message, other);
    throw error;
  }
  stores.sort((a, b) => b.changed - a.changed);
  const what = which === "any" ? "a browser this tool knows" : which;
  if (stores.length === 0 && profile && which !== "any") {
    const have = storesOf(which).map((store) => store.profile);
    fail("NOT_FOUND", `${which} has no profile named ${profile} with a cookie store on this machine`, [have.length ? `Profiles of ${which} with a cookie store: ${[...new Set(have)].join(", ")}` : `No cookie store of ${which} was found at all`, ...other]);
  }
  if (stores.length === 0) {
    fail("NOT_FOUND", `no cookie store of ${what} was found on this machine`, [
      ...(which === "any" ? [] : [`Name the browser that is signed in to ${site.name} (${BROWSER_NAMES.join(", ")}), or let the tool look in all of them: \`${bin} auth import --browser any\``]),
      ...other,
    ]);
  }

  const finds: FoundCookies[] = [];
  const unreadable: string[] = [];
  for (const store of stores) {
    try {
      finds.push(...(await readStore(store, hosts)));
    } catch (error) {
      if (!(error instanceof BrowserCookieError)) throw error;
      unreadable.push(`${placeOf(store)}: ${error.message}`);
    }
  }
  const complete: Array<{ find: FoundCookies; client: SiteClient }> = [];
  const lacking = new Set<string>();
  for (const find of finds) {
    const client = SiteClient.withSession(site, api.operations, { cookies: find.cookies, via: "import", source: placeOf(find.store) });
    const missing = client.missing();
    if (missing.length === 0 && Object.keys(find.cookies).length > 0) complete.push({ find, client });
    else for (const name of missing) lacking.add(name);
  }
  const refused: string[] = [];
  for (const { find, client } of complete) {
    const user = await confirm(site, client);
    if (!user) {
      refused.push(placeOf(find.store));
      continue;
    }
    const out: Output = {
      session: "signed in",
      user: user.name,
      imported: `${count(Object.keys(find.cookies).length, "cookie")} of ${hosts.join(", ")} from ${placeOf(find.store)}`,
      stored: `${tilde(sessionPath(site))} (mode 0600)`,
    };
    if (refused.length) out.passed_over = refused.map((place) => `${place}: ${site.name} did not accept its session`);
    out.help = [`Run \`${bin}\` for the home view`];
    return out;
  }

  // Nothing worked: say how far it got, with names of places only.
  const read = count(stores.length, "cookie store");
  const undecrypted = finds.filter((find) => find.undecrypted > 0);
  const signIn = `Sign in to ${site.name} in ${which === "any" ? "a browser on this machine" : which}, then run this again`;
  if (refused.length) {
    fail("AUTH_REQUIRED", `${site.name} did not accept the session of ${refused.join("; ")}: it has expired there too`, ["Nothing was stored", signIn, ...other]);
  }
  if (undecrypted.length && lacking.size) {
    fail("AUTH_REQUIRED", `the cookies of ${site.name} in ${undecrypted.map((find) => placeOf(find.store)).join("; ")} are encrypted, and the desktop keyring gave no key that opens them`, [
      "Nothing was stored",
      "The key is in the keyring of the desktop session (read with `secret-tool`, or `kwallet-query` on KDE): run this inside that session, with the keyring unlocked",
      ...other,
    ]);
  }
  if (finds.length) {
    fail("AUTH_REQUIRED", `${read} read; ${finds.map((find) => placeOf(find.store)).join("; ")} ${finds.length === 1 ? "holds" : "hold"} cookies of ${site.name}, but no session: ${[...lacking].join(", ")} is missing`, ["Nothing was stored", signIn, ...other]);
  }
  fail("AUTH_REQUIRED", `${read} read (${[...new Set(stores.map((store) => store.browser))].join(", ")}): none holds a cookie of ${hosts.join(" or ")}`, [
    ...unreadable.map((line) => `Not readable: ${line}`),
    signIn,
    ...other,
  ]);
}

export function authGroup<Id extends string>(api: Api<Id>): Group {
  const site = api.site;
  const bin = site.bin;
  const hosts = [new URL(site.origin).hostname, ...Object.values(site.hosts ?? {}).filter((h) => h.cookies).map((h) => new URL(h.origin).hostname)];

  const status: Command = {
    spec: { path: "auth status", summary: `Show who is signed in and whether ${site.name} still accepts the session`, examples: [`${bin} auth status`] },
    run: async (): Promise<Output> => {
      const session = readSession(site);
      if (!session) return { session: "not signed in", help: loginHelp(site) };
      try {
        const user = await site.hooks.whoami(api.client());
        return { session: "valid", user: user.name, via: session.via, ...(session.source ? { from: session.source } : {}), saved: session.savedAt };
      } catch (error) {
        if (isAuthRequired(error)) return { session: "expired", user: session.user?.name ?? "unknown", via: session.via, ...(session.source ? { from: session.source } : {}), saved: session.savedAt, help: loginHelp(site) };
        throw error;
      }
    },
  };

  const logout: Command = {
    spec: { path: "auth logout", summary: "Delete the stored session and caches from this machine", examples: [`${bin} auth logout`] },
    run: async (): Promise<Output> => {
      if (readSession(site) && site.hooks.logout) {
        try {
          await site.hooks.logout(api.client());
        } catch {
          // Best effort on the site's side; the local copy is removed either way.
        }
      }
      return { session: deleteSession(site) ? "signed out (stored session deleted)" : "already signed out (no-op)" };
    },
  };

  const importSession: Command = {
    spec: {
      path: "auth import",
      summary: "Store the session of a signed-in browser: read from the browser's own profile, or from an export (a file or stdin)",
      flags: [
        { name: "browser", type: "string", value: "<name>", desc: "Read the site's cookies from this browser's profile on this machine; `any` looks in every browser", choices: BROWSER_CHOICES },
        { name: "profile", type: "string", value: "<name>", desc: "With --browser: only this profile (its folder name, or the path of the profile folder); default: every profile, the most recently used first" },
        { name: "file", type: "string", value: "<path>", desc: "Read the export from this file (default: stdin)" },
        { name: "format", type: "string", value: "<format>", desc: "How the export is written", choices: FORMATS, default: "auto" },
      ],
      notes: [
        `--browser reads only the cookies of ${hosts.join(", ")}, read-only, from the profile folder; a Chromium browser's values are decrypted with its key from the desktop keyring. \`claude\` is the browser pane of the Claude desktop app`,
        "header: the text of the browser's Cookie request header, `name=value; name2=value2`",
        "netscape: a cookies.txt file (seven tab-separated fields per line); only cookies of this site's hosts are taken",
        'json: {"name": "value"}, or {"cookies": {...}, "tokens": {...}}, or the list [{"name", "value", "domain"}] a browser export add-on writes',
        `The session is checked against ${site.name} before it is stored (mode 0600); a session the site refuses is not stored`,
      ],
      examples: [`${bin} auth import --browser any`, `${bin} auth import --browser firefox`, `${bin} auth import --file cookies.txt`, `${bin} auth import --format header < cookie-header.txt`],
    },
    run: async (parsed): Promise<Output> => {
      const file = flagString(parsed, "file");
      const browser = flagString(parsed, "browser") as (typeof BROWSER_CHOICES)[number] | undefined;
      if (browser) {
        if (file) usage("give --browser or --file, not both");
        return importFromBrowser(api, hosts, browser, flagString(parsed, "profile"));
      }
      if (flagString(parsed, "profile")) usage("--profile belongs to --browser <name>");
      if (!file && process.stdin.isTTY) usage("nothing to import: give --browser <name>, --file <path>, or pipe the export on stdin");
      let text: string;
      if (file) {
        try {
          text = readFileSync(file, "utf8");
        } catch (error) {
          fail("IO_ERROR", `could not read the export file (${(error as NodeJS.ErrnoException).code ?? "read failed"})`);
        }
      } else {
        text = await readStdinText();
      }
      if (!text.trim()) usage("the export is empty");
      let imported;
      try {
        imported = parseImport(text, hosts, (flagString(parsed, "format") ?? "auto") as ImportFormat | "auto");
      } catch (error) {
        if (error instanceof ImportError) usage(`the export could not be read: ${error.message}`, [`Run \`${bin} auth import --help\` for the three formats`]);
        throw error;
      }
      const names = Object.keys(imported.cookies);
      const tokenNames = Object.keys(imported.tokens);
      if (names.length === 0 && tokenNames.length === 0) {
        usage(`the export holds no cookie of ${hosts.join(" or ")}`, [`It was read as "${imported.format}"; pass --format if that is wrong`, `Run \`${bin} auth import --help\` for the three formats`]);
      }
      const client = SiteClient.withSession(site, api.operations, { cookies: imported.cookies, tokens: imported.tokens, via: "import", source: file ? `the file ${basename(file)}` : "stdin" });
      const user = await confirmAndStore(site, client);
      const out: Output = {
        session: "signed in",
        user: user.name,
        imported: `${names.length} cookie${names.length === 1 ? "" : "s"}${tokenNames.length ? `, ${tokenNames.length} token${tokenNames.length === 1 ? "" : "s"}` : ""} (read as ${imported.format})`,
        stored: `${tilde(sessionPath(site))} (mode 0600)`,
      };
      if (imported.skipped) out.skipped = `${imported.skipped} cookie${imported.skipped === 1 ? "" : "s"} of other sites or past their expiry`;
      out.help = [`Run \`${bin}\` for the home view`];
      return out;
    },
  };

  const login: Command = {
    spec: {
      path: "auth login",
      summary: `Sign in to ${site.name} with the account's own sign-in form`,
      notes: [
        "In a terminal it prompts; without one it reads the answers from stdin, one line per prompt, in the order of the prompts",
        "Only the session is stored",
        ...(site.hooks.login ? [] : [`${site.name} has no sign-in form in this tool: use \`${bin} auth import\``]),
      ],
      examples: [`${bin} auth login`],
    },
    run: async (): Promise<Output> => {
      const hook = site.hooks.login;
      if (!hook) fail("AUTH_REQUIRED", `${bin} has no sign-in form for ${site.name}`, loginHelp(site));
      const client = SiteClient.withSession(site, api.operations, { via: "login", source: "the sign-in form" });
      try {
        await hook({ ask: promptVisible, askHidden: promptHidden, client });
      } catch (error) {
        if (error instanceof Error && error.message === "cancelled") fail("AUTH_REQUIRED", "sign-in was cancelled, or stdin had fewer lines than the sign-in asked for");
        throw error;
      }
      const user = await confirmAndStore(site, client);
      return { session: "signed in", user: user.name, stored: `${tilde(sessionPath(site))} (mode 0600)`, help: [`Run \`${bin}\` for the home view`] };
    },
  };

  const [noLogin, noLogout] = [site.without?.includes("auth login"), site.without?.includes("auth logout")];
  const does = [...(noLogin ? [] : ["sign in"]), "check the session", "take the session from a browser", ...(noLogout ? [] : ["sign out"])].join(", ");
  return {
    name: "auth",
    summary: does.charAt(0).toUpperCase() + does.slice(1),
    subcommands: { status, ...(noLogin ? {} : { login }), import: importSession, ...(noLogout ? {} : { logout }) },
    fallback: "status",
  };
}
