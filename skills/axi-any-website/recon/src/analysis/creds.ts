/**
 * Which values of a request are credentials, and which values of a response are credentials it issued.
 *
 * This is classification for `recon auth`, `recon link` and `recon diff`: it tells the author of a CLI where
 * the session lives. Nothing is masked on the strength of it; the ledger holds every value as it was.
 * Sources of the name lists: see NOTICE (OpenTabs header list, agent-browser's header and parameter classes,
 * OpenCLI's field pattern), merged and widened.
 */
import { core } from "../core/instance.ts";
import type { BodyFile, CredRef } from "../ledger/model.ts";

const CRED_HEADERS = ["authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key", "x-auth-token", "x-access-token", "x-api-token", "www-authenticate", "x-csrf-token", "x-xsrf-token"];
const CRED_PARTS = ["token", "csrf", "xsrf", "secret", "password", "passwd", "apikey", "authorization", "credential", "sessionid", "accesskey", "privatekey", "signature", "bearer", "cardnumber"];
const CRED_WORDS = ["auth", "pass", "pwd", "otp", "cvv", "cvc", "sig", "sign", "signing", "sid", "hmac", "nonce", "jwt", "ssn", "cookie", "session"];
const CURSOR_WORDS = ["next", "page", "prev", "previous", "sync", "start", "resume", "continuation", "cursor"];
const SCHEME_RE = /^(bearer|basic|digest|token|negotiate|oauth|jwt|apikey|api-key|key|ssws|hmac|signature|dpop|mac|aws4-hmac-sha256) +(\S.*)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const squash = (name: string): string => String(name).toLowerCase().replace(/[^a-z0-9]/g, "");

/** A header, query key or body key whose value is a credential. Pagination cursors are not. */
export function credName(name: string): boolean {
  const lower = String(name).toLowerCase();
  if (CRED_HEADERS.includes(lower)) return true;
  const w = core.words(String(name));
  const squashed = squash(lower);
  if (squashed.endsWith("pagetoken") || squashed.includes("continuation") || squashed.includes("cursor")) return false;
  if (w.includes("token") && w.some((x) => CURSOR_WORDS.includes(x))) return false;
  if (CRED_PARTS.some((p) => squashed.includes(p))) return true;
  if (squashed === "pin" || squashed === "pincode") return true;
  // `ticket`, `wsTicket`, `auth_ticket` are grants; `ticket_id` and `tickets` are data.
  if (w[w.length - 1] === "ticket") return true;
  return w.some((x) => CRED_WORDS.includes(x));
}

/** What a credential value looks like, for a report that does not print it: `jwt`, `uuid`, `digits`, `hex` or `opaque`. */
export function valueKind(v: string): string {
  if (/^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/.test(v)) return "jwt";
  if (UUID_RE.test(v)) return "uuid";
  if (/^\d+$/.test(v)) return "digits";
  if (v.length >= 8 && /^[0-9a-f]+$/i.test(v)) return "hex";
  return "opaque";
}

/** `Bearer abc` -> `{scheme: "bearer", value: "abc"}`: the scheme word names the method, the rest is the secret. */
export function splitScheme(raw: string): { scheme: string | null; value: string } {
  const m = SCHEME_RE.exec(raw);
  return m ? { scheme: (m[1] as string).toLowerCase(), value: m[2] as string } : { scheme: null, value: raw };
}

/** `jwt, 843 chars`: a credential in a report. The value itself is in the ledger (`recon show <seq> --body`). */
export const describeValue = (raw: string): string => {
  const { scheme, value } = splitScheme(raw);
  return `${scheme ? `${scheme} ` : ""}${valueKind(value)}, ${value.length} chars`;
};

/** 16+ hex characters, or 20+ base64-like characters with a digit, that do not read as words. */
export const opaque = (v: string): boolean => {
  if (v.length >= 16 && /^[0-9a-f]+$/i.test(v)) return true;
  return v.length >= 20 && /\d/.test(v) && /^[A-Za-z0-9+/=_.-]+$/.test(v) && !core.wordy(v);
};

// Short names that hold a token on many sites and a plain word on others: the value decides.
const SHORT = ["key", "code", "state", "hash", "at", "sig"];
const ALPHA = /^[A-Za-z0-9+/=_.:~%-]+$/;
/** Looks generated: no spaces, letters with digits or mixed case, not made of words. */
const loose = (v: string): boolean => v.length >= 12 && ALPHA.test(v) && (/\d/.test(v) || (/[a-z]/.test(v) && /[A-Z]/.test(v))) && /[A-Za-z]/.test(v) && !core.wordy(v);
/** Looks like a token under any name: long, digits and both cases, and neither a UUID nor a hex id (those are record ids far more often). */
const strong = (v: string): boolean => v.length >= 20 && ALPHA.test(v) && /\d/.test(v) && /[a-z]/.test(v) && /[A-Z]/.test(v) && !UUID_RE.test(v) && !core.wordy(v);
const idName = (name: string): boolean => /(id|ids|uuid|guid|ref|slug|etag|version|sha|digest|checksum|cursor|url|uri|href|link|path|name|title|text|body|content|query|q)$/i.test(squash(name));
/** A value that is a credential by what it looks like, given its name. `signed`: it sits next to a credential in one URL. */
const tokenAt = (name: string, v: string, signed: boolean): boolean => {
  if (v.length < 12) return false;
  if (SHORT.includes(squash(name))) return loose(v);
  if (signed) return loose(v) || opaque(v);
  return !idName(name) && strong(v);
};
const looksUrl = (v: string): boolean => v.length < 8192 && !/\s/.test(v) && (/^[a-z][a-z0-9+.-]*:\/\/\S+[?#]\S*=/i.test(v) || /^\/[^?#\s]*[?#]\S*=/.test(v));

type Found = { at: string; v: string };

/** Collects credentials from the places of one message. `where` prefixes the place: `body`, `response`, `frame`. */
class Finder {
  found: Found[] = [];
  private add(at: string, raw: string): void {
    const v = splitScheme(raw).value;
    if (v === "" || this.found.some((f) => f.at === at && f.v === v)) return;
    this.found.push({ at, v });
  }
  header(name: string, value: string): void {
    const n = name.toLowerCase();
    if (credName(n)) this.add(`header:${n}`, value);
    else if (looksUrl(value)) this.url(value);
    else if (SCHEME_RE.test(value) || opaque(value)) this.add(`header:${n}`, value);
  }
  pairs(list: [string, string][], at: string): void {
    const signed = list.some(([k]) => credName(k));
    for (const [k, v] of list) {
      if (v === "") continue;
      if (credName(k) || tokenAt(k, v, signed)) this.add(`${at}:${k}`, v);
      else this.str(v, at);
    }
  }
  url(input: string): void {
    const hash = input.indexOf("#");
    const frag = hash === -1 ? "" : input.slice(hash + 1);
    const rest = hash === -1 ? input : input.slice(0, hash);
    if (frag.includes("=")) this.pairs(core.parsePairs(frag), "fragment");
    const q = rest.indexOf("?");
    if (q !== -1) this.pairs(core.parsePairs(rest.slice(q + 1)), "query");
  }
  /** A string that may carry another encoding: JSON in a string, a query string in a field, a link with a query. */
  str(s: string, at: string): void {
    const first = s.charAt(0);
    if (s.length > 1 && (first === "{" || first === "[")) {
      const parsed = core.parseJson(s);
      if (parsed !== undefined) return this.json(parsed, at);
    }
    if (s.length < 4096 && core.looksEncodedForm(s)) return this.pairs(core.parsePairs(s), at);
    if (looksUrl(s)) this.url(s);
  }
  private everyLeaf(v: unknown, at: string): void {
    if (typeof v === "string") this.add(at, v);
    else if (typeof v === "number") this.add(at, String(v));
    else if (v && typeof v === "object") for (const x of Object.values(v)) this.everyLeaf(x, at);
  }
  json(v: unknown, at: string, depth = 0): void {
    if (depth > 40) return;
    if (typeof v === "string") return this.str(v, at);
    if (Array.isArray(v)) {
      for (const x of v) this.json(x, at, depth + 1);
      return;
    }
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (credName(k)) this.everyLeaf(x, `${at}:${k}`);
        else if (typeof x === "string" && tokenAt(k, x, false)) this.add(`${at}:${k}`, x);
        else this.json(x, at, depth + 1);
      }
    }
  }
  /** Tokens a page hands to its own script, and credential-named pairs in text that is not valid JSON. */
  text(input: string, contentType = ""): void {
    const t = input.length > 2_000_000 ? input.slice(0, 2_000_000) : input;
    const attr = (tag: string, name: string): string | null => {
      const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
      return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
    };
    if (/html|xml/i.test(contentType) || /<(meta|input)\b/i.test(t)) {
      for (const m of t.matchAll(/<(meta|input)\b[^>]*>/gi)) {
        const tag = m[0];
        const name = attr(tag, "name") ?? attr(tag, "property") ?? "";
        if (!name || !credName(name)) continue;
        const v = attr(tag, /^<meta/i.test(tag) ? "content" : "value");
        if (v) this.add(`html:${name}`, v);
      }
    }
    for (const m of t.matchAll(/(["'])([A-Za-z0-9_.-]{2,60})\1(\s*:\s*)(["'])((?:(?!\4)[^\\\n]){1,4096})\4/g)) if (credName(m[2] as string)) this.add(`text:${m[2]}`, m[5] as string);
    for (const m of t.matchAll(/(^|[^A-Za-z0-9_$"'])([A-Za-z_$][A-Za-z0-9_$]{1,59})(\s*[:=]\s*)(["'`])((?:(?!\4)[^\\\n]){8,4096})\4/g)) if (credName(m[2] as string)) this.add(`text:${m[2]}`, m[5] as string);
    for (const m of t.matchAll(/\b(Bearer|Basic) +([A-Za-z0-9+/=_.~-]{8,})/g)) this.add("text:authorization", m[2] as string);
  }
  body(b: BodyFile["request"]["body"] | null | undefined, at: string, contentType = ""): void {
    if (!b) return;
    if (b.kind === "json" && b.value !== undefined) this.json(b.value, at);
    else if (b.fields) this.pairs(b.fields, at);
    else if (b.parts) this.pairs(b.parts.filter((p) => p.value !== undefined).map((p) => [p.name, p.value as string]), at);
    else if (b.text !== undefined) this.text(b.text, contentType);
  }
}

/** The credentials a request carried: in its URL, its page-set headers and its body. */
export function requestCreds(url: string, headers: Record<string, string>, body: BodyFile["request"]["body"] | undefined, sources: { kind: string; name: string; expr: string; value: string }[] = []): CredRef[] {
  const f = new Finder();
  f.url(url);
  for (const [k, v] of Object.entries(headers)) f.header(k, v);
  f.body(body, "body", headers["content-type"]);
  // A value the page keeps in a cookie, a meta tag or storage and sends in a header is a credential whatever
  // the header is called (a double-submit token under a neutral name).
  for (const [k, v] of Object.entries(headers)) {
    const value = splitScheme(v).value;
    if (!f.found.some((x) => x.at === `header:${k}`) && sources.some((s) => s.value === value && (s.kind === "cookie" || credName(s.name)))) f.found.push({ at: `header:${k}`, v: value });
  }
  return f.found.map(({ at, v }) => {
    const src = sources.find((s) => s.value === v);
    return src ? { at, v, src: { kind: src.kind, name: src.name, expr: src.expr } } : { at, v };
  });
}

/** The credentials a response handed out: in its headers, its body and the frames of its socket. */
export function responseIssued(response: BodyFile["response"], frames: BodyFile["frames"]): CredRef[] {
  const f = new Finder();
  if (response) {
    for (const [k, v] of Object.entries(response.headers ?? {})) f.header(k, v);
    if (response.redirected) f.url(response.redirected);
    f.body(response, "response", response.ctype);
  }
  for (const frame of frames ?? []) {
    if (frame.d !== "in") continue;
    if (frame.value !== undefined) f.json(frame.value, "frame");
    else if (frame.text !== undefined) f.text(frame.text);
  }
  return f.found;
}

/** Whether a slot name of `recon diff` (`header.x-csrf`, `query.api_key`, `body$.auth.token`) names a credential. */
export function credSlot(slot: string, value: unknown): boolean {
  if (typeof value !== "string" || value === "") return false;
  const header = /^header\.(.+)$/.exec(slot);
  if (header) return credName(header[1] as string) || SCHEME_RE.test(value) || opaque(value);
  if (!/^(query|body)/.test(slot)) return false;
  const names = slot
    .replace(/#\d+$/, "")
    .split(/[.&$]/)
    .map((s) => s.replace(/\[\d+\]/g, ""))
    .filter(Boolean)
    .slice(1);
  if (names.some((n) => credName(n))) return true;
  const last = names[names.length - 1] ?? "";
  return tokenAt(last, value, false);
}
