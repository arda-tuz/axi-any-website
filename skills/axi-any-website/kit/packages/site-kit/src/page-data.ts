import { at as atPath } from "./json.ts";

/**
 * Data a site ships inside the HTML of a page instead of answering a request with it: a script
 * variable (`const USER = {...}`), a script element that holds JSON (`<script id="__NEXT_DATA__">`),
 * an attribute (`<div id="app" data-page="{...}">`). A locator names such a spot; `readSpot` reads
 * it. The three locators, and how each is read, are specified in docs/fixture-format.md ("Page
 * fixtures"); the fixture loader, the fake site and the HTTP client all read through this file.
 */
export type PageLocator = { variable: string } | { script: string } | { attribute: string; element?: string };

/** A spot an operation reads: where it is, and optionally a dot path inside the parsed value. */
export type PageSpot = PageLocator & { at?: string };

export function locatorOf(spot: PageSpot): PageLocator {
  if ("variable" in spot) return { variable: spot.variable };
  if ("script" in spot) return { script: spot.script };
  return spot.element === undefined ? { attribute: spot.attribute } : { attribute: spot.attribute, element: spot.element };
}

export const sameLocator = (a: PageLocator, b: PageLocator): boolean => JSON.stringify(locatorOf(a as PageSpot)) === JSON.stringify(locatorOf(b as PageSpot));

/** A locator in words, for an error or a drift report. */
export function locatorText(locator: PageLocator): string {
  if ("variable" in locator) return `the script variable \`${locator.variable}\``;
  if ("script" in locator) return `the script element with the id "${locator.script}"`;
  return `the attribute \`${locator.attribute}\`${locator.element ? ` of the element with the id "${locator.element}"` : ""}`;
}

/** The problem of a locator that is not one of the three, else undefined. */
export function locatorProblem(from: unknown): string | undefined {
  if (typeof from !== "object" || from === null || Array.isArray(from)) return "must be an object with one of `variable`, `script`, `attribute`";
  const given = from as Record<string, unknown>;
  const named = ["variable", "script", "attribute"].filter((key) => given[key] !== undefined);
  if (named.length !== 1) return "must name exactly one of `variable`, `script`, `attribute`";
  const key = named[0] as string;
  if (typeof given[key] !== "string" || !given[key]) return `\`${key}\` must be a non-empty string`;
  if (key === "variable" && !/^[A-Za-z_$][\w$]*$/.test(given[key])) return "`variable` must be a JavaScript identifier";
  if (given.element !== undefined && (key !== "attribute" || typeof given.element !== "string" || !given.element)) return "`element` is the id of the element, for an `attribute` locator only";
  return undefined;
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ENTITIES: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'" };
const unescapeHtml = (text: string): string =>
  text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(quot|amp|lt|gt|apos));/gi, (_all, dec: string | undefined, hex: string | undefined, name: string | undefined) =>
    dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(Number.parseInt(hex, 16)) : (ENTITIES[(name as string).toLowerCase()] as string),
  );

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The end (exclusive) of the JSON object or array that starts at `from`; -1 when it never closes. */
function jsonEnd(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
    } else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      if (--depth === 0) return i + 1;
    }
  }
  return -1;
}

/** Inline scripts in document order: the attributes of the tag and the text. */
function* inlineScripts(html: string): Generator<{ attrs: string; text: string }> {
  const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (let m = scripts.exec(html); m; m = scripts.exec(html)) {
    const attrs = ` ${m[1] ?? ""}`;
    if (/\ssrc\s*=/i.test(attrs)) continue;
    yield { attrs, text: m[2] ?? "" };
  }
}

function attribute(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${escapeRegex(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? unescapeHtml(m[1] ?? m[2] ?? m[3] ?? "") : undefined;
}

function readVariable(html: string, name: string): unknown {
  // `const X = `, `let`, `var`, `X = `, `window.X = `, `window["X"] = `, `self.X = `, `globalThis.X = `, then a JSON value or JSON.parse of one string.
  const n = escapeRegex(name);
  const assign = new RegExp(`(?:^|[^\\w$.])(?:(?:const|let|var)\\s+${n}|(?:window|self|globalThis)\\s*(?:\\.\\s*${n}|\\[\\s*["']${n}["']\\s*\\])|${n})\\s*=\\s*(?=[\\[{]|JSON\\.parse\\(\\s*["'])`, "g");
  for (const script of inlineScripts(html)) {
    const type = (attribute(script.attrs, "type") ?? "").toLowerCase();
    if (type && !/javascript|module|babel/.test(type)) continue;
    assign.lastIndex = 0;
    const m = assign.exec(script.text);
    if (!m) continue;
    // The first assignment in the document is the spot, whatever it holds.
    const start = m.index + m[0].length;
    if (script.text.startsWith("JSON.parse", start)) {
      const open = start + (/^JSON\.parse\(\s*/.exec(script.text.slice(start)) as RegExpExecArray)[0].length;
      const quote = script.text[open] as string;
      let end = open + 1;
      for (; end < script.text.length && script.text[end] !== quote; end++) if (script.text[end] === "\\") end++;
      const literal = script.text.slice(open, end + 1);
      // The literal is a JavaScript string: a JSON string when double-quoted, else re-quoted as one.
      const inner = parse(quote === '"' ? literal : `"${literal.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`);
      return typeof inner === "string" ? parse(inner) : undefined;
    }
    const end = jsonEnd(script.text, start);
    return end === -1 ? undefined : parse(script.text.slice(start, end));
  }
  return undefined;
}

function readScript(html: string, id: string): unknown {
  for (const script of inlineScripts(html)) if (attribute(script.attrs, "id") === id) return parse(script.text);
  return undefined;
}

function readAttribute(html: string, name: string, element: string | undefined): unknown {
  const tags = /<[A-Za-z][\w-]*\b[^>]*>/g;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    const tag = m[0];
    if (element !== undefined && attribute(tag, "id") !== element) continue;
    const value = attribute(tag, name);
    if (value !== undefined) return parse(value);
  }
  return undefined;
}

/**
 * The value of a spot of a document, by the rule of its locator, at the spot's own path; undefined
 * when the spot is not there, is not JSON, or has nothing at that path.
 */
export function readSpot(html: string, spot: PageSpot): unknown {
  const whole = "variable" in spot ? readVariable(html, spot.variable) : "script" in spot ? readScript(html, spot.script) : readAttribute(html, spot.attribute, spot.element);
  if (whole === undefined || whole === null) return undefined;
  return spot.at ? atPath(whole, spot.at) : whole;
}
