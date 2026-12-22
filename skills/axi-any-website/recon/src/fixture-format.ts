/**
 * The fixture format recon writes: version 1 of the kit's format, defined in
 * `kit/docs/fixture-format.md` (sibling folder). This module holds the types
 * and the one conformance rule of that document, so that recon checks every
 * fixture the way its readers will before it writes the file.
 */

/** A contract shape: `"string"`, `"number"`, `"boolean"`, `"null"`, a `|` union of kind names, `[S]`, `[]`, an object of key to shape (`key?` = optional), or a map `{"*": S}` (the keys are data). */
export type KitShape = string | KitShape[] | { [key: string]: KitShape };

/** Where a data spot of a document is: exactly one of the three. */
export type PageLocator = { variable: string } | { script: string } | { attribute: string; element?: string };

export interface Fixture {
  fixture_version: 1;
  id: string;
  feature?: string;
  captured_at?: string;
  request: {
    method: string;
    origin: string;
    path: string;
    /** `name?`: some calls of the endpoint go without it. */
    query: Record<string, "string" | ["string"]>;
    discriminator: { in: "query" | "body" | "header"; key: string; value: string } | null;
    headers: string[];
    body: { kind: "none" | "json" | "form" | "multipart" | "text" | "binary"; shape: KitShape | null };
    /** What sending this request does: the kit refuses to treat a `write` or `unknown` as a read. */
    effect: "read" | "write" | "unknown";
  };
  response: {
    status: number;
    headers: Record<string, string>;
    body_kind: "json" | "text" | "base64" | "none";
    body?: unknown;
    shape: KitShape | null;
    /** The status is 2xx, but the body is the site's refusal: the fake answers with it only when a test selects it. */
    refused?: true;
    /** A page fixture: the data spots inside the document that `body` holds. */
    page?: { data: { from: PageLocator; at?: string; shape: KitShape }[] };
  };
  /** Extension: how recon made this file. Readers ignore it. */
  x_recon: { values: "synthesized"; source: string; endpoint: string; effect_basis: string; notes?: string[] };
}

const kindOf = (value: unknown): string => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "object" ? "object" : typeof value);

/**
 * "When a value conforms to a shape", as the format document states it.
 * Returns the first violation as text, or null when the value conforms.
 */
export function violation(value: unknown, shape: KitShape, at = "$"): string | null {
  if (value === null || value === undefined || shape === "null") return null;
  if (typeof shape === "string") {
    return shape.split("|").includes(kindOf(value)) ? null : `${at}: ${kindOf(value)} where the shape says ${shape}`;
  }
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return `${at}: ${kindOf(value)} where the shape says array`;
    if (shape.length === 0) return null;
    for (let i = 0; i < value.length; i++) {
      const found = violation(value[i], shape[0] as KitShape, `${at}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (Array.isArray(value) || typeof value !== "object") return `${at}: ${kindOf(value)} where the shape says object`;
  const record = value as Record<string, unknown>;
  if ("*" in shape) {
    // A map: no key is required, every value conforms to the one shape.
    for (const [key, item] of Object.entries(record)) {
      const found = violation(item, shape["*"] as KitShape, `${at}.${key}`);
      if (found) return found;
    }
    return null;
  }
  for (const [key, sub] of Object.entries(shape)) {
    const optional = key.endsWith("?");
    const name = optional ? key.slice(0, -1) : key;
    if (!(name in record)) {
      if (!optional) return `${at}.${name}: missing`;
      continue;
    }
    const found = violation(record[name], sub, `${at}.${name}`);
    if (found) return found;
  }
  return null;
}

/** Structural check of a parsed fixture file: the members the format requires, and its own body against its own shape. */
export function checkFixture(parsed: unknown): string | null {
  const f = parsed as Fixture;
  if (!f || typeof f !== "object") return "not an object";
  if (f.fixture_version !== 1) return `fixture_version is ${String(f.fixture_version)}, expected 1`;
  if (typeof f.id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(f.id)) return "id is missing or not [a-z0-9][a-z0-9._-]*";
  if (!f.request || typeof f.request.method !== "string" || f.request.method !== f.request.method.toUpperCase()) return "request.method is missing or not upper case";
  if (typeof f.request.origin !== "string" || !/^https?:\/\/[^/]+$/.test(f.request.origin)) return "request.origin is not scheme://host[:port]";
  if (typeof f.request.path !== "string" || !f.request.path.startsWith("/") || f.request.path.includes("?")) return "request.path is not a path template";
  if (!f.response || typeof f.response.status !== "number") return "response.status is missing";
  if (!["json", "text", "base64", "none"].includes(f.response.body_kind)) return "response.body_kind is not json, text, base64 or none";
  if (f.response.body_kind === "json") {
    if (f.response.shape === null || f.response.shape === undefined) return "response.shape is required for a json body";
    const found = violation(f.response.body, f.response.shape);
    if (found) return `response.body does not conform to response.shape (${found})`;
  }
  if (f.response.page !== undefined) {
    if (f.response.body_kind !== "text" || typeof f.response.body !== "string") return "a page fixture needs the document as a text body";
    const data = f.response.page.data;
    if (!Array.isArray(data) || data.length === 0) return "response.page.data is missing or empty";
    for (const d of data) {
      const locators = ["variable", "script", "attribute"].filter((k) => d.from && typeof (d.from as Record<string, unknown>)[k] === "string");
      if (locators.length !== 1) return "a page data spot needs exactly one of from.variable, from.script, from.attribute";
      if (d.shape === undefined || d.shape === null) return "a page data spot needs a shape";
    }
  }
  return null;
}
