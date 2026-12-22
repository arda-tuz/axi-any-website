/**
 * The rule set shared by the in-page shim and the ledger CLI.
 *
 * `reconCore` is ONE self-contained function: it must not reference anything
 * outside its own body, because the shim is built by embedding its source text
 * (`Function.prototype.toString`) into the expression an agent evaluates in a
 * page. The CLI calls the same function in Node, so the page's compact index
 * and the ledger's analysis read a request the same way.
 *
 * Nothing here hides or changes a value: the capture is raw. Only what the
 * page needs to print its index lives here; everything else is in the CLI.
 *
 * Only syntax that erases cleanly (type annotations) is allowed inside.
 */

/** A JSON shape: types only, never values. See README "Contract shape". */
export type Shape = string | Shape[] | { [key: string]: Shape };

export interface DecodedBody {
  kind: "none" | "json" | "form" | "multipart" | "text" | "html" | "binary" | "stream";
  /** Characters (text kinds) or bytes (binary) of the original body. */
  size?: number;
  /** The body as it was sent or received, cut at the capture cap (kinds json, text, html). */
  text?: string;
  /** The parsed JSON of `text`. Never stored: the CLI fills it in when it reads a body file. */
  value?: unknown;
  /** Ordered, decoded fields (kind form). */
  fields?: [string, string][];
  /** Multipart parts: a value, or the facts of a file. */
  parts?: { name: string; value?: string; file?: { name: string; type: string; size: number } }[];
  shape?: Shape;
  truncated?: boolean;
  type?: string;
}

/** One piece of data inside a document's HTML. `from` is the kit's page-fixture locator (null: none fits). */
export interface PageSpot {
  name: string;
  from: { variable: string } | { script: string } | { attribute: string; element?: string } | null;
  /** The spot's text is valid JSON holding an object or array: it can be a page-fixture spot. */
  json: boolean;
  chars: number;
  /** Where the spot's text starts in the document. */
  start: number;
  /** What introduces the value: `const X = `, a script type, the attribute's element name. */
  form: string;
  value?: unknown;
  /** Top-level keys of a literal that is not JSON. */
  keys?: string[];
}

export function reconCore() {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const words = (name: string): string[] =>
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);

  /** Reads as ordinary words (`SignatureVersion2`, `keep-alive`), so it is a setting and not an id. */
  const wordy = (v: string): boolean =>
    words(v).every((w) => {
      const letters = (/^[a-z]*/.exec(w) as RegExpExecArray)[0].length;
      const rest = w.slice(letters);
      return /^\d{0,4}$/.test(rest) && (letters >= 3 || letters === 0 || rest.length > 0);
    });

  /** An id-like path segment or object key: the value is data, the position is the structure. */
  const segKind = (s: string): string | null => {
    if (/^\d+$/.test(s)) return "num";
    if (UUID_RE.test(s)) return "uuid";
    if (s.length >= 16 && /^[0-9a-f]+$/i.test(s)) return "hex";
    if (s.length >= 12 && /\d/.test(s) && /[A-Za-z]/.test(s) && /^[A-Za-z0-9_-]+$/.test(s) && !wordy(s)) return "token";
    return null;
  };

  /** `a=1&b=2`: a query string carried in a body or inside another field. */
  const looksEncodedForm = (s: string): boolean => /^[A-Za-z0-9_.%+[\]-]+=[^&]*(&[A-Za-z0-9_.%+[\]-]+=[^&]*)+$/.test(s);

  // ---- shapes -------------------------------------------------------------
  // The shape rules are the kit's fixture format (kit/docs/fixture-format.md, "Shapes" and "Maps"):
  // `{"*": S}` is a map, an object whose keys are data.
  const kinds = (s: Shape): string[] => (typeof s === "string" ? s.split("|") : Array.isArray(s) ? ["array"] : ["object"]);
  const mergeShape = (a: Shape, b: Shape): Shape => {
    if (JSON.stringify(a) === JSON.stringify(b)) return a;
    // null says nothing about structure.
    if (a === "null" && typeof b !== "string") return b;
    if (b === "null" && typeof a !== "string") return a;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length === 0) return b;
      if (b.length === 0) return a;
      return [mergeShape(a[0] as Shape, b[0] as Shape)];
    }
    if (typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      // A map (`{"*": S}`: the keys are data) merged with an object takes the object's values into S.
      if ("*" in a || "*" in b) return { "*": [...Object.values(a), ...Object.values(b)].reduce((x, y) => mergeShape(x, y)) };
      const out: { [key: string]: Shape } = {};
      const bare = (k: string): string => (k.endsWith("?") ? k.slice(0, -1) : k);
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)].map(bare))) {
        const x = a[k] ?? a[`${k}?`];
        const y = b[k] ?? b[`${k}?`];
        const optional = x === undefined || y === undefined || `${k}?` in a || `${k}?` in b;
        out[optional ? `${k}?` : k] = x === undefined ? (y as Shape) : y === undefined ? x : mergeShape(x, y);
      }
      return out;
    }
    // A union names kinds only; the structure of an object or array in it is dropped.
    return [...new Set([...kinds(a), ...kinds(b)])].sort().join("|");
  };

  /**
   * Types only: no lengths, no counts, no values. An array holds the merged
   * shape of its elements and a key that some elements lack ends in `?`.
   */
  const shape = (v: unknown, depth = 40): Shape => {
    if (v === null || v === undefined) return "null";
    if (Array.isArray(v)) {
      if (v.length === 0 || depth <= 0) return [];
      let merged = shape(v[0], depth - 1);
      for (let i = 1; i < v.length && i < 1000; i++) merged = mergeShape(merged, shape(v[i], depth - 1));
      return [merged];
    }
    if (typeof v === "object") {
      const rec = v as Record<string, unknown>;
      // A key that itself ends in `?` cannot be expressed and is left out.
      const keys = Object.keys(rec).filter((k) => !k.endsWith("?"));
      if (depth <= 0) return {};
      // Keys that are ids are data: the shape names the map, not its entries.
      if (keys.length >= 1 && keys.every((k) => segKind(k) !== null)) {
        let merged = shape(rec[keys[0] as string], depth - 1);
        for (let i = 1; i < keys.length && i < 1000; i++) merged = mergeShape(merged, shape(rec[keys[i] as string], depth - 1));
        return { "*": merged };
      }
      const out: { [key: string]: Shape } = {};
      for (const k of keys) out[k] = shape(rec[k], depth - 1);
      return out;
    }
    return typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : "string";
  };

  /** One-line form of a shape for an index row: `{hits:[{id:num,title:str}],page:num}`. */
  const sig = (s: Shape | undefined, depth = 3, maxKeys = 12): string => {
    if (s === undefined) return "";
    if (typeof s === "string") return s.replace(/string/g, "str").replace(/number/g, "num").replace(/boolean/g, "bool");
    if (Array.isArray(s)) return s.length === 0 ? "[]" : `[${sig(s[0], depth - 1, maxKeys)}]`;
    if ("*" in s) return `{<id>:${sig(s["*"], depth - 1, maxKeys)}}`;
    const keys = Object.keys(s);
    if (keys.length === 0) return "{}";
    if (depth <= 0) return `{${keys.length} keys}`;
    const shown = keys.slice(0, maxKeys).map((k) => `${k}:${sig(s[k], depth - 1, maxKeys)}`);
    if (keys.length > maxKeys) shown.push(`+${keys.length - maxKeys} keys`);
    return `{${shown.join(",")}}`;
  };

  const kb = (n: number | undefined): string => (n === undefined ? "?" : n < 1024 ? `${n}` : n < 1048576 ? `${(n / 1024).toFixed(1)}K` : `${(n / 1048576).toFixed(1)}M`);

  /** One-line description of a body for an index row: kind and shape, never content. */
  const bodySig = (b: (DecodedBody & { bytes?: number }) | undefined | null): string => {
    if (!b || b.kind === "none") return "";
    if (b.kind === "json") return `json${sig(b.shape)}`;
    if (b.kind === "form") return `form{${(b.fields ?? []).map(([k]) => k).join(",")}}`;
    if (b.kind === "multipart") return `multipart{${(b.parts ?? []).map((p) => (p.file ? `${p.name}:file(${kb(p.file.size)})` : p.name)).join(",")}}`;
    return `${b.kind}(${kb(b.size ?? b.bytes)})`;
  };

  // ---- bodies -------------------------------------------------------------
  const parsePairs = (text: string): [string, string][] => {
    const out: [string, string][] = [];
    for (const part of text.split("&")) {
      if (part === "") continue;
      const eq = part.indexOf("=");
      const dec = (s: string): string => {
        try {
          return decodeURIComponent(s.replace(/\+/g, " "));
        } catch {
          return s;
        }
      };
      out.push(eq === -1 ? [dec(part), ""] : [dec(part.slice(0, eq)), dec(part.slice(eq + 1))]);
    }
    return out;
  };

  /** The JSON a body text holds (an anti-hijacking prefix such as `)]}',` skipped), or undefined. */
  const parseJson = (text: string): unknown => {
    try {
      return JSON.parse(text.trimStart().replace(/^\)\]\}',?\s*/, ""));
    } catch {
      return undefined;
    }
  };

  /**
   * Describe a textual body by what it is and cut it at `cap`. The text is kept as it was: a JSON body is
   * stored as its own characters, so a number of any size and the order of keys survive. The shape is taken
   * before the cut. `keep.v` receives the parsed JSON for a caller that needs it once.
   */
  const decodeText = (raw: string, contentType: string, cap: number, keep?: { v?: unknown }): DecodedBody => {
    const ct = (contentType || "").toLowerCase();
    const first = raw.trimStart().charAt(0);
    const cut = (kind: DecodedBody["kind"]): DecodedBody => (raw.length > cap ? { kind, size: raw.length, text: raw.slice(0, cap), truncated: true } : { kind, size: raw.length, text: raw });
    if (raw.length <= 8_000_000 && (ct.includes("json") || first === "{" || first === "[")) {
      const parsed = parseJson(raw);
      if (parsed !== null && typeof parsed === "object") {
        if (keep) keep.v = parsed;
        return { ...cut("json"), shape: shape(parsed) };
      }
    }
    if (ct.includes("x-www-form-urlencoded") || (!ct.includes("json") && raw.length < 65536 && looksEncodedForm(raw))) return { kind: "form", size: raw.length, fields: parsePairs(raw) };
    return cut(/html/.test(ct) ? "html" : "text");
  };

  // ---- endpoint discriminators -------------------------------------------
  const DISC_KEYS = ["method", "op", "operation", "operationname", "action", "cmd", "command", "rpc", "fn", "func", "function", "procedure", "api_method", "_method"];
  const GQL_PATH = /\/graphql\/(?:([^/]+)\/)?([A-Za-z_][A-Za-z0-9_]*)\/?$/;
  const identifier = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z_][A-Za-z0-9_.:/-]{0,79}$/.test(v);

  /**
   * The head of a GraphQL document, or null when the string is not one:
   * `{type, name, fields}`. A `query` key holding a search phrase does not parse.
   */
  const graphql = (doc: unknown): { type: string; name: string | null; fields: string[] } | null => {
    if (typeof doc !== "string" || doc.length < 3) return null;
    // Strings and comments are blanked so that braces inside them do not count.
    const src = doc
      .replace(/"""[\s\S]*?"""/g, '""')
      .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
      .replace(/#[^\n]*/g, "");
    let depth = 0;
    for (const c of src) {
      if (c === "{") depth++;
      else if (c === "}" && --depth < 0) return null;
    }
    if (depth !== 0) return null;
    const head = /^[\s,]*(?:(query|mutation|subscription)\b\s*([A-Za-z_][A-Za-z0-9_]*)?\s*(\([^{]*\))?\s*((?:@[A-Za-z_][^{]*)?)\{|\{)/.exec(src);
    if (!head) {
      // A document that starts with fragments and has an operation later.
      const later = /\}\s*(query|mutation|subscription)\b\s*([A-Za-z_][A-Za-z0-9_]*)?[^{]*\{/.exec(src);
      if (!later || !/^[\s,]*fragment\s+[A-Za-z_]/.test(src)) return null;
      return { type: later[1] as string, name: later[2] ?? null, fields: [] };
    }
    // Root fields: names at depth 1 of the first selection set, aliases resolved.
    const fields: string[] = [];
    let i = head[0].length;
    let d = 1;
    let paren = 0;
    let token = "";
    let skip = 0;
    let bad = false;
    const flush = (): void => {
      if (!token) return;
      if (token === "...") skip = 2;
      else if (skip > 0) skip--;
      else if (token.startsWith("...") || token.startsWith("@")) skip = 0;
      else if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(token)) bad = true;
      else if (!fields.includes(token)) fields.push(token);
      token = "";
    };
    for (; i < src.length && d > 0; i++) {
      const c = src.charAt(i);
      if (paren > 0) {
        if (c === "(") paren++;
        else if (c === ")") paren--;
        continue;
      }
      if (c === "(") {
        if (d === 1) flush();
        paren++;
      } else if (c === "{") {
        if (d === 1) flush();
        d++;
      } else if (c === "}") {
        if (d === 1) flush();
        d--;
      } else if (d === 1) {
        if (c === ":") token = "";
        else if (/[\s,]/.test(c)) flush();
        else token += c;
      }
    }
    // Root tokens that are not names (`{"a":1}` is JSON, not a selection set) or no field at all: not GraphQL.
    if (bad || fields.length === 0) return null;
    return { type: head[1] ?? "query", name: head[2] ?? null, fields };
  };

  /**
   * What tells calls apart when several operations share one URL: a tRPC
   * procedure, a GraphQL operation, an RPC method key in the query or body.
   */
  const discriminator = (
    path: string,
    query: [string, string][],
    body: unknown,
    form?: [string, string][],
  ): { disc: string; protocol: string; in?: "query" | "body"; key?: string; value?: string } | null => {
    const trpc = /\/trpc\/([A-Za-z0-9_.,-]+)$/.exec(path);
    if (trpc) return { disc: `trpc:${trpc[1]}`, protocol: "trpc" };
    /** `/graphql/<document id>/<OperationName>` or `/graphql/<OperationName>`: the path names a persisted operation. */
    const inPath = GQL_PATH.exec(path);

    const gqlOf = (o: Record<string, unknown>, qv: (k: string) => unknown): string | null => {
      const parsed = graphql(qv("query"));
      const ext = o.extensions ?? qv("extensions");
      let persisted = false;
      try {
        const e = typeof ext === "string" ? JSON.parse(ext) : ext;
        persisted = Boolean(e && typeof e === "object" && (e as Record<string, unknown>).persistedQuery);
      } catch {
        // Not an extensions object.
      }
      const opName = qv("operationName");
      if (!parsed && !persisted) return null;
      const type = parsed ? parsed.type : "persisted";
      const name = identifier(opName) ? opName : parsed?.name;
      if (name) return `${type} ${name}`;
      return `${type} {${(parsed?.fields ?? []).slice(0, 4).join(",")}}`;
    };

    if (Array.isArray(body) && body.length > 0 && body.every((x) => x && typeof x === "object")) {
      const parts = body.map((x) => {
        const o = x as Record<string, unknown>;
        const g = gqlOf(o, (k) => o[k]);
        if (g) return `gql:${g}`;
        return identifier(o.method) ? `method=${o.method}` : null;
      });
      if (parts.every((x) => x !== null)) {
        const uniq = [...new Set(parts as string[])];
        return { disc: `batch(${uniq.slice(0, 6).join("+")}${uniq.length > 6 ? `+${uniq.length - 6}` : ""})`, protocol: (parts[0] as string).startsWith("gql:") ? "graphql" : "rpc" };
      }
    }
    const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    const qget = (k: string): string | undefined => query.find(([name]) => name === k)?.[1];
    const g = gqlOf(obj ?? {}, (k) => (obj && obj[k] !== undefined ? obj[k] : qget(k)));
    if (g) {
      // Where a request matcher can find the operation: its name when the request carries one, else the document itself.
      const where = obj ? "body" : "query";
      const named = obj ? obj.operationName : qget("operationName");
      const doc = obj ? obj.query : qget("query");
      if (identifier(named)) return { disc: `gql:${g}`, protocol: "graphql", in: where, key: "operationName", value: named };
      if (typeof doc === "string") return { disc: `gql:${g}`, protocol: "graphql", in: where, key: "query", value: doc };
      return { disc: `gql:${g}`, protocol: "graphql" };
    }

    if (inPath && segKind(inPath[2] as string) === null) return { disc: `gql:persisted ${inPath[2]}`, protocol: "graphql" };

    for (const [k, v] of query) {
      if (!DISC_KEYS.includes(k.toLowerCase()) || !identifier(v)) continue;
      // The same name in the query and in the body: the body is the place a matcher reads (the query copy is
      // often only there for the server's logs), and the kit accepts either place when both agree.
      const both = (obj && obj[k] === v) || (form ?? []).some(([fk, fv]) => fk === k && fv === v);
      return both ? { disc: `${k}=${v}`, protocol: obj && obj.jsonrpc ? "json-rpc" : "rpc", in: "body", key: k, value: v } : { disc: `?${k}=${v}`, protocol: "rpc", in: "query", key: k, value: v };
    }
    if (obj) {
      for (const k of Object.keys(obj)) {
        const v = obj[k];
        if (DISC_KEYS.includes(k.toLowerCase()) && identifier(v)) return { disc: `${k}=${v}`, protocol: obj.jsonrpc ? "json-rpc" : "rpc", in: "body", key: k, value: v };
      }
    }
    for (const [k, v] of form ?? []) if (DISC_KEYS.includes(k.toLowerCase()) && identifier(v)) return { disc: `${k}=${v}`, protocol: "rpc", in: "body", key: k, value: v };
    return null;
  };

  /**
   * `/items/42/comments` -> `/items/{num}/comments`, by the look of each segment alone.
   * A leading number of up to three digits (`/1/indexes/...`) is an API version, not an id:
   * it names no parent collection, so it stays literal.
   */
  const pathTemplate = (path: string): string => {
    // The document id before an operation name changes with every build of the site: never part of the identity.
    const document = GQL_PATH.exec(path)?.[1];
    return path
      .split("/")
      .map((seg, i, all) => {
        if (document !== undefined && seg === document && /^graphql$/.test(all[i - 1] ?? "")) return "{token}";
        let dec = seg;
        try {
          dec = decodeURIComponent(seg);
        } catch {
          // Keep the raw segment.
        }
        if (i === 1 && /^\d{1,3}$/.test(dec)) return seg;
        const kind = segKind(dec);
        return kind ? `{${kind}}` : seg;
      })
      .join("/");
  };

  // ---- read or write -------------------------------------------------------
  /** Words that, in an operation or path name, say "this changes something". Nouns that double as verbs (post, order, comment) are left out. */
  const MUTATION_WORDS =
    "create add update edit delete remove destroy save set put patch insert upsert send submit mark rename move archive unarchive toggle enable disable publish unpublish subscribe unsubscribe follow unfollow join leave vote upvote downvote register login logout signin signout upload cancel approve reject invite assign reset change write clear dismiss ack acknowledge apply confirm pay checkout transfer revoke grant attach detach pin unpin star unstar like unlike".split(
      " ",
    );
  const FETCH_WORDS = "get list fetch search find query load read view count check is has show lookup describe export download".split(" ");

  /** The name a request goes by: its discriminator's value, else the last literal path segment. */
  const opName = (d: { disc?: string; key?: string; value?: string } | null | undefined, path: string): string => {
    if (d && d.value !== undefined && d.key !== "query") return d.value;
    const named = /^(?:gql:(?:query|mutation|subscription|persisted) ([A-Za-z_][A-Za-z0-9_]*)|trpc:(.+))$/.exec((d && d.disc) || "");
    if (named) return (named[1] ?? named[2]) as string;
    const segs = path.split("/").filter((x) => x && /[A-Za-z]/.test(x) && !/\d{3,}/.test(x));
    return segs[segs.length - 1] ?? "";
  };

  /** `mutation`: the name's last part has a mutation word and does not start with a fetch word. `fetch`: it starts with one. */
  const nameReads = (name: string): "mutation" | "fetch" | "neutral" => {
    const last = name.split(/[./:]/).filter(Boolean).pop() ?? "";
    const w = last
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
    if (w.length === 0) return "neutral";
    if (FETCH_WORDS.includes(w[0] as string)) return "fetch";
    return w.some((x) => MUTATION_WORDS.includes(x)) ? "mutation" : "neutral";
  };

  /**
   * Read or write for one request, from what the request is: its HTTP method, its GraphQL operation type,
   * its operation name, and what the agent declared with mark(). Anything ambiguous is `unknown`, never `read`.
   * `basis`: `declared`, `method`, `operation` (GraphQL type), `name`, or `none` for unknown.
   */
  const effect = (methodIn: string, d: { disc?: string; key?: string; value?: string } | null | undefined, path: string, declared?: boolean): { rw: "read" | "write" | "unknown"; basis: "declared" | "method" | "operation" | "name" | "none"; name: string } => {
    const method = methodIn.toUpperCase();
    const gqlType = /^gql:(query|mutation|subscription|persisted)\b/.exec((d && d.disc) || "")?.[1];
    const name = opName(d, path);
    const named = nameReads(name);
    if (method === "PUT" || method === "PATCH" || method === "DELETE") return { rw: "write", basis: "method", name };
    if (gqlType === "mutation") return { rw: "write", basis: "operation", name };
    // A GET whose name reads like a mutation (`/api/item/mark_read`) is not safely a read.
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") return named === "mutation" ? { rw: "unknown", basis: "none", name } : { rw: "read", basis: "method", name };
    if (named === "mutation") return { rw: "write", basis: "name", name };
    if (gqlType === "query") return { rw: "read", basis: "operation", name };
    // A POST that only fetches looks like any other POST: only the agent's own statement settles it.
    if (declared !== undefined) return { rw: declared ? "write" : "read", basis: "declared", name };
    return { rw: "unknown", basis: "none", name };
  };

  // ---- data inside a document ---------------------------------------------
  /** The end (exclusive) of the bracketed literal that starts at `from`, strings respected; -1 when it never closes. */
  const literalEnd = (text: string, from: number): number => {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
      const c = text.charAt(i);
      if (c === '"' || c === "'" || c === "`") {
        for (i++; i < text.length && text.charAt(i) !== c; i++) if (text.charAt(i) === "\\") i++;
      } else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        if (--depth === 0) return i + 1;
      }
    }
    return -1;
  };
  const unescapeHtml = (text: string): string =>
    text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(quot|amp|lt|gt|apos));/gi, (_m, dec, hex, name) => (dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ({ quot: '"', amp: "&", lt: "<", gt: ">", apos: "'" } as Record<string, string>)[String(name).toLowerCase()] ?? ""));
  const filled = (v: unknown): boolean => v !== null && typeof v === "object" && Object.keys(v).length > 0;

  /**
   * The data a document carries in its own HTML, by the three locators of the kit's page fixtures
   * (kit/docs/fixture-format.md, "Page fixtures"): a script variable, a script tag with an id, an attribute.
   * A spot whose text is not valid JSON (a JavaScript literal with unquoted keys) is listed with `json: false`
   * and no value: it is not a page-fixture spot. `text` is the spot's own characters, `start` where they sit.
   */
  const pageData = (html: string): PageSpot[] => {
    const out: PageSpot[] = [];
    const taken = new Set<string>();
    const add = (name: string, from: PageSpot["from"], text: string, start: number, form: string, raw?: string): void => {
      // The first spot of a name is the one a reader finds.
      if (taken.has(name) || out.length >= 400) return;
      const value = parseJson(raw ?? text);
      const json = value !== undefined && typeof value === "object" && value !== null;
      // A literal that holds functions is the page's code (an API object), not data.
      if (json ? !filled(value) : text.length < 24 || /=>|\bfunction\b/.test(text)) return;
      taken.add(name);
      const spot: PageSpot = { name, from, json, chars: text.length, start, form };
      if (json) spot.value = value;
      else {
        // Top-level keys of a literal that is not JSON: enough to recognise it.
        const keys: string[] = [];
        let depth = 0;
        for (let i = 0; i < text.length && keys.length < 40; i++) {
          const c = text.charAt(i);
          if (c === '"' || c === "'" || c === "`") {
            const open = i;
            for (i++; i < text.length && text.charAt(i) !== c; i++) if (text.charAt(i) === "\\") i++;
            if (depth === 1 && /^\s*:/.test(text.slice(i + 1, i + 8))) keys.push(text.slice(open + 1, i));
          } else if (c === "{" || c === "[") depth++;
          else if (c === "}" || c === "]") depth--;
          else if (depth === 1 && /[A-Za-z_$]/.test(c) && /[{,\s]/.test(text.charAt(i - 1))) {
            const m = /^([A-Za-z_$][\w$]*)\s*:/.exec(text.slice(i, i + 80));
            if (m) keys.push(m[1] as string);
            if (m) i += (m[1] as string).length - 1;
          }
        }
        spot.keys = keys;
      }
      out.push(spot);
    };
    const attr = (tag: string, name: string): string | null => {
      const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
      return m ? unescapeHtml(m[1] ?? m[2] ?? m[3] ?? "") : null;
    };
    const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    let anonymous = 0;
    for (let m = scripts.exec(html); m; m = scripts.exec(html)) {
      const attrs = ` ${m[1]}`;
      const body = m[2] as string;
      const at = m.index + m[0].indexOf(">") + 1;
      if (/\ssrc\s*=/i.test(attrs) || !body.trim()) continue;
      const id = attr(attrs, "id");
      const type = (attr(attrs, "type") ?? "").toLowerCase();
      if (/json/.test(type) || (id && /^\s*[[{]/.test(body) && !/javascript|module/.test(type))) {
        // A JSON script without an id has no locator: listed by its place among such scripts, so that none hides another.
        add(id ? `script ${id}` : `script #${++anonymous} (${type || "no type"}, no id)`, id ? { script: id } : null, body, at, type);
        continue;
      }
      if (type && !/javascript|module|babel/.test(type)) continue;
      // `const X = {...}`, `window.X = [...]`, `window["X"] = JSON.parse("...")`.
      const assign = /(^|[;\n{}(,\s])((?:const|let|var)\s+|(?:window|self|globalThis)\s*(?:\.\s*|\[\s*["']))?([A-Za-z_$][\w$]*)(["']\s*\])?\s*=\s*(?=[[{]|JSON\.parse\(\s*["'])/g;
      for (let a = assign.exec(body); a; a = assign.exec(body)) {
        const name = a[3] as string;
        const start = a.index + a[0].length;
        const form = `${a[2] ?? ""}${name}${a[4] ?? ""} = `;
        if (body.startsWith("JSON.parse", start)) {
          const q = body.indexOf("(", start) + 1;
          const open = q + (/^\s*/.exec(body.slice(q)) as RegExpExecArray)[0].length;
          const quote = body.charAt(open);
          let end = open + 1;
          for (; end < body.length && body.charAt(end) !== quote; end++) if (body.charAt(end) === "\\") end++;
          const literal = body.slice(open, end + 1);
          // The string literal is JavaScript: a JSON string when double-quoted, else re-quoted.
          const inner = parseJson(quote === '"' ? literal : `"${literal.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"')}"`);
          if (typeof inner === "string") add(`variable ${name}`, { variable: name }, literal, at + open, `${form}JSON.parse(`, inner);
          assign.lastIndex = end;
          continue;
        }
        const end = literalEnd(body, start);
        if (end === -1) continue;
        add(`variable ${name}`, { variable: name }, body.slice(start, end), at + start, form);
        assign.lastIndex = end;
      }
    }
    // An attribute whose value is JSON: `<div id="app" data-page="{&quot;...">`.
    const attrs = /\s([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (let m = attrs.exec(html); m; m = attrs.exec(html)) {
      const raw = (m[2] ?? m[3]) as string;
      if (raw.length < 12 || !/^\s*(?:[[{]|&quot;|&#)/.test(raw)) continue;
      const text = unescapeHtml(raw);
      if (!/^\s*[[{]/.test(text)) continue;
      const tagStart = html.lastIndexOf("<", m.index);
      const tag = html.slice(tagStart, m.index + m[0].length + 400);
      const element = /^<([A-Za-z][\w-]*)/.exec(tag)?.[1] ?? "";
      if (!element || element.toLowerCase() === "script") continue;
      const id = attr(tag.slice(0, m.index - tagStart), "id") ?? attr(/^[^>]*/.exec(html.slice(m.index + m[0].length, m.index + m[0].length + 400))?.[0] ?? "", "id");
      const name = m[1] as string;
      add(`attribute ${name}${id ? ` (element ${id})` : ""}`, id ? { attribute: name, element: id } : { attribute: name }, raw, m.index + m[0].indexOf(raw), element, text);
    }
    return out;
  };

  // ---- transport encoding -------------------------------------------------
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  /** base64url of the UTF-8 bytes: an alphabet no wrapper escapes. */
  const encode = (text: string): string => {
    const bytes = new TextEncoder().encode(text);
    const out: string[] = [];
    let chunk = "";
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i] as number;
      const b = bytes[i + 1];
      const c = bytes[i + 2];
      chunk += B64.charAt(a >> 2) + B64.charAt(((a & 3) << 4) | ((b ?? 0) >> 4));
      if (b !== undefined) chunk += B64.charAt(((b & 15) << 2) | ((c ?? 0) >> 6));
      if (c !== undefined) chunk += B64.charAt(c & 63);
      if (chunk.length > 8192) {
        out.push(chunk);
        chunk = "";
      }
    }
    out.push(chunk);
    return out.join("");
  };

  /** FNV-1a, 32 bit, as 8 hex characters: a transport checksum, not a secret hash. */
  const checksum = (text: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  };

  const frame = (payload: string): string => {
    const b64 = encode(payload);
    return `RECON1:${b64.length}:${checksum(b64)}:${b64}:1NOCER`;
  };

  return { words, wordy, segKind, looksEncodedForm, mergeShape, shape, sig, kb, bodySig, parsePairs, parseJson, decodeText, graphql, discriminator, pathTemplate, opName, nameReads, effect, pageData, unescapeHtml, encode, checksum, frame };
}

export type Core = ReturnType<typeof reconCore>;
