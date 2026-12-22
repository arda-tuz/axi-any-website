import { isDict } from "./json.ts";

/**
 * The three documented ways to hand a browser session to `auth import`. Every function returns
 * names and values but never puts a value into an error: a parse error says what is wrong with
 * the form of the input and nothing about its content.
 */
export type ImportFormat = "header" | "netscape" | "json";

export interface Imported {
  format: ImportFormat;
  cookies: Record<string, string>;
  tokens: Record<string, string>;
  /** Cookies left out because they belong to another site or have expired (a count, not names). */
  skipped: number;
}

export class ImportError extends Error {}

/** `name=value; name2=value2`, with or without a leading `Cookie:`. */
export function parseCookieHeader(text: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  const line = text.replace(/^\s*cookie\s*:/i, "").replace(/[\r\n]+/g, " ");
  for (const part of line.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name && value && /^[^\s;,=]+$/.test(name)) cookies[name] = value;
  }
  return cookies;
}

/** Does a cookie stored for `domain` reach `host`? (`.example.com` and `example.com` both cover `shop.example.com`.) */
export function domainMatches(domain: string, host: string): boolean {
  const d = domain.replace(/^\./, "").toLowerCase();
  const h = host.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

/**
 * A Netscape cookie file (the `cookies.txt` format of curl and of browser export add-ons): seven
 * tab-separated fields per line. A line that starts with `#HttpOnly_` is a cookie, not a comment.
 */
export function parseNetscape(text: string, hosts: string[], now = Date.now()): { cookies: Record<string, string>; skipped: number } {
  const cookies: Record<string, string> = {};
  let skipped = 0;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw;
    if (line.startsWith("#HttpOnly_")) line = line.slice("#HttpOnly_".length);
    else if (line.startsWith("#") || line.trim() === "") continue;
    const fields = line.split("\t");
    if (fields.length < 7) continue;
    const [domain, , , , expires, name] = fields as [string, string, string, string, string, string];
    const value = fields.slice(6).join("\t");
    if (!name || !value) continue;
    const until = Number(expires);
    const expired = Number.isFinite(until) && until > 0 && until * 1000 < now;
    if (expired || !hosts.some((host) => domainMatches(domain, host))) {
      skipped++;
      continue;
    }
    cookies[name] = value;
  }
  return { cookies, skipped };
}

/**
 * JSON, in one of three forms:
 *   {"sid": "..."}                                    a cookie map
 *   {"cookies": {"sid": "..."}, "tokens": {"api": "..."}}   cookies and named tokens
 *   [{"name": "sid", "value": "...", "domain": ".example.com"}]   the list a browser export add-on writes
 */
export function parseJsonSession(text: string, hosts: string[]): { cookies: Record<string, string>; tokens: Record<string, string>; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError("the input is not valid JSON");
  }
  const cookies: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  let skipped = 0;
  const takeMap = (source: unknown, into: Record<string, string>): void => {
    if (!isDict(source)) throw new ImportError("expected a JSON object of name to value");
    for (const [name, value] of Object.entries(source)) {
      if (typeof value !== "string") throw new ImportError("every value in the JSON map must be a string");
      if (value) into[name] = value;
    }
  };
  if (Array.isArray(data)) {
    for (const item of data) {
      if (!isDict(item) || typeof item.name !== "string" || typeof item.value !== "string") throw new ImportError("every entry of the JSON list needs a string `name` and a string `value`");
      const domain = typeof item.domain === "string" ? item.domain : undefined;
      if (domain && !hosts.some((host) => domainMatches(domain, host))) {
        skipped++;
        continue;
      }
      if (item.value) cookies[item.name] = item.value;
    }
  } else if (isDict(data) && (isDict(data.cookies) || isDict(data.tokens))) {
    if (data.cookies !== undefined) takeMap(data.cookies, cookies);
    if (data.tokens !== undefined) takeMap(data.tokens, tokens);
  } else {
    takeMap(data, cookies);
  }
  return { cookies, tokens, skipped };
}

export function detectFormat(text: string): ImportFormat {
  const trimmed = text.trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
  if (/^# (Netscape )?HTTP Cookie File/im.test(text) || text.split(/\r?\n/).some((line) => line.split("\t").length >= 7)) return "netscape";
  return "header";
}

export function parseImport(text: string, hosts: string[], format: ImportFormat | "auto" = "auto"): Imported {
  const chosen = format === "auto" ? detectFormat(text) : format;
  if (chosen === "json") return { format: chosen, ...parseJsonSession(text, hosts) };
  if (chosen === "netscape") return { format: chosen, ...parseNetscape(text, hosts), tokens: {} };
  return { format: chosen, cookies: parseCookieHeader(text), tokens: {}, skipped: 0 };
}

/** Apply the Set-Cookie headers of a response to a jar. Returns the names whose value changed or went away. */
export function absorbSetCookies(jar: Record<string, string>, setCookies: string[], now = Date.now()): string[] {
  const changed: string[] = [];
  for (const line of setCookies) {
    const parts = line.split(";");
    const first = parts[0] ?? "";
    const eq = first.indexOf("=");
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    let expired = false;
    for (const attr of parts.slice(1)) {
      const [rawKey, ...rest] = attr.split("=");
      const key = (rawKey ?? "").trim().toLowerCase();
      const val = rest.join("=").trim();
      if (key === "max-age" && /^-?\d+$/.test(val) && Number(val) <= 0) expired = true;
      if (key === "expires") {
        const at = Date.parse(val);
        if (Number.isFinite(at) && at <= now) expired = true;
      }
    }
    const current = jar[name];
    if (!value || expired) {
      if (current !== undefined) {
        delete jar[name];
        changed.push(name);
      }
    } else if (current !== value) {
      jar[name] = value;
      changed.push(name);
    }
  }
  return changed;
}

export function cookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}
