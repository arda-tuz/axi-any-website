/**
 * The in-page half of recon. `installRecon` is ONE self-contained function:
 * everything it needs comes in through its two parameters, because the shim an
 * agent evaluates in a page is built from this function's source text.
 *
 * Rules for this file:
 * - never `eval`, `new Function` or an injected script: a page's Content
 *   Security Policy blocks them outside the tool's own evaluation;
 * - recorder code must never throw into the page or change what the page gets
 *   back: every hook is wrapped, the native call always runs with the page's
 *   own arguments;
 * - the capture is raw: nothing is masked, renamed or left out on purpose. What
 *   is cut for size says so on the record (`truncated`, `note`);
 * - analysis belongs to the CLI. The page only does what an agent needs at once:
 *   the index of what an action sent, and the checks that answer in a line.
 */
import type { Core, DecodedBody, Shape } from "../core/core.ts";

export interface ShimConfig {
  version: string;
  /** The whole shim expression, kept in the tab (window.name, sessionStorage) for the one-line install after a reload. */
  source: string;
  /** That one line. */
  line: string;
}

/** What the page showed for one inventory row: the visible text of the page or of one region, with its structure. */
export interface Snap {
  /** Number of the snapshot inside its capture. */
  k: number;
  /** The inventory row (the `feature` given to mark()). */
  id: string;
  t: number;
  url: string;
  title: string;
  selector?: string;
  /** Headings as `#` lines, items as `- ` lines with their states in brackets, table rows as `| a | b |`. */
  text: string;
  /** Characters of the whole region, when the text was cut. */
  chars?: number;
  /** Items, tables and each state, counted over the whole region (also past the cut). */
  counts: Record<string, number>;
  truncated?: boolean;
}

/** A place of the page that holds a value some request carried: how the page gets a credential. */
export interface PageSource {
  kind: string;
  name: string;
  /** The expression the page itself would use to read it. */
  expr: string;
  value: string;
}

export interface Frame {
  d: "out" | "in";
  t: number;
  kind: string;
  size: number;
  event?: string;
  text?: string;
  /** Parsed JSON of `text`; filled in by the CLI when it reads a body file, never stored. */
  value?: unknown;
  truncated?: boolean;
}

export interface ResponseInfo extends DecodedBody {
  ctype?: string;
  headers?: Record<string, string>;
  /** `opaque` for a no-cors response the page itself cannot read. */
  type?: string;
  redirected?: string;
  bytes?: number;
  streaming?: boolean;
}

export interface ShimRecord {
  seq: number;
  nav: number;
  /** `document`: the page's own HTML. `link`: a link the user followed that left the page in place (a download, a new tab). `listed`: a row of a network listing. */
  kind: "fetch" | "xhr" | "beacon" | "ws" | "sse" | "form" | "document" | "link" | "listed";
  t: number;
  action: string | null;
  feature?: string;
  write?: boolean;
  /** Milliseconds between `mark()` and this request. */
  age?: number;
  method: string;
  url: string;
  page: string;
  /** Whether the browser attached cookies: `include`, `same-origin` or `omit`. */
  cred?: string;
  /** The operation discriminator as the page's index prints it; the CLI works it out again at ingest. */
  disc?: string;
  /** `pageload`: sent by the page's own scripts while `pageload()` loaded the page again in a frame. */
  via?: string;
  req: { headers: Record<string, string>; body: DecodedBody };
  status?: number;
  res?: ResponseInfo;
  dur?: number;
  error?: string;
  note?: string;
  done: boolean;
  rev: number;
  sent: number;
  frames?: Frame[];
  fin?: number;
  fout?: number;
  fdrop?: number;
}

export interface MissedCall {
  why: "before-install" | "bypassed";
  type: string;
  url: string;
  status?: number;
  /** Milliseconds after the shim was installed (negative: before). */
  at: number;
  /** When the call started on the page's own clock; not part of a drain. */
  start?: number;
  /** The operation discriminator the URL carries (`?method=feed.list`). */
  disc?: string;
  /** A captured request of the same method-less identity (host, path, discriminator): its number and its HTTP method. The browser's timing list has no methods. */
  seq?: number;
  method?: string;
}

export interface DrainEnvelope {
  format: "recon-drain";
  v: 2;
  shim: string;
  cap: string;
  origin: string;
  page: string;
  t: number;
  records: ShimRecord[];
  /** Every sequence range a full drain of this capture has handed out: `ingest` finds a frame that never arrived. */
  drained?: [number, number][];
  /** Records this drain left out by its `skip` option. */
  skipped?: number;
  remaining: number;
  lost: number;
  /** Places of the page (meta tags, hidden inputs, readable cookies, storage, globals) that hold a value a request carried. */
  sources: PageSource[];
  cookies: string[];
  missed: MissedCall[];
  /** Page snapshots taken with snap(), all that the page holds. */
  snaps?: Snap[];
  marks: { action: string; feature?: string; write?: boolean; at: number; requests: number }[];
  perfFull: boolean;
  wrappers: Record<string, boolean>;
}

export function installRecon(core: Core, cfg: ShimConfig): string {
  const TOP = window as any;
  const KEY = "__recon";
  const SS_STATE = "__recon_state__";
  const SS_SRC = "__recon_shim__";
  const MINE = /^\/\*recon/;
  const LINE = cfg.line;
  if (TOP[KEY] && TOP[KEY].version) {
    const other = TOP[KEY].version !== cfg.version ? ` (the page holds version ${TOP[KEY].version}, this one is ${cfg.version}: reload the page to replace it)` : "";
    return TOP[KEY].status(`already installed${other}`);
  }

  const now = (): number => Date.now();
  const perfInstalled = performance.now();
  const rnd = (n: number): string => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
  const q = JSON.stringify;
  // Stored characters per request body, response body and socket frame; frames per socket; characters read
  // from one response before giving up on parsing it; characters held in the page; characters carried over a navigation.
  // `doc`: the page's own HTML; it has to fit into one drain chunk. `snap`: one page snapshot.
  const CAPS = { req: 65536, res: 524288, doc: 700000, snap: 20000, frame: 4096, frames: 200, read: 8e6, held: 32e6, persist: 3e6 };

  // ---- state (survives a same-origin navigation through sessionStorage) ----
  let S = {
    cap: rnd(3),
    seq: 0,
    nav: 0,
    label: null as { action: string; feature?: string; write?: boolean; at: number } | null,
    lost: 0,
    marks: [] as DrainEnvelope["marks"],
    recs: [] as ShimRecord[],
    snaps: [] as Snap[],
    snapK: 0,
    drained: [] as [number, number][],
  };
  let restored = 0;
  const hide = (o: object, k: string, v: unknown): void => {
    Object.defineProperty(o, k, { value: v, enumerable: false, writable: true });
  };
  const adopt = (): void => {
    try {
      const raw = sessionStorage.getItem(SS_STATE);
      if (!raw) return;
      sessionStorage.removeItem(SS_STATE);
      const p = JSON.parse(raw);
      if (!p || p.v !== 2 || !p.s) return;
      const mine = S.recs;
      const known = new Set(mine.map((r) => r.seq));
      const theirs = (p.s.recs as ShimRecord[]).filter((r) => !known.has(r.seq) || p.s.cap !== S.cap);
      const flags = new Map<number, [number, number, number]>((p.shown ?? []).map((x: [number, number, number]) => [x[0], x]));
      for (const r of theirs) {
        const f = flags.get(r.seq);
        if (f && f[1]) {
          hide(r, "_c", f[1]);
          hide(r, "_f", f[2] ?? 0);
        }
      }
      restored = theirs.length;
      if (mine.length && p.s.cap === S.cap) {
        // Back from the back/forward cache: another document continued this capture meanwhile.
        S.seq = Math.max(S.seq, p.s.seq);
        S.recs = [...theirs, ...mine].sort((a, b) => a.seq - b.seq);
        S.nav = Math.max(S.nav, p.s.nav) + 1;
      } else {
        S = { ...S, ...p.s, recs: theirs, nav: p.s.nav + 1 };
      }
    } catch {
      // No stored state, or storage is not available on this page.
    }
  };
  adopt();

  // ---- records --------------------------------------------------------------
  let active = now();
  const bump = (rec: ShimRecord): void => {
    rec.rev++;
    active = now();
  };
  const trim = (): void => {
    let total = 0;
    for (const r of S.recs) total += (r as any)._n ?? 0;
    for (let i = 0; total > CAPS.held && i < S.recs.length; i++) {
      const r = S.recs[i] as ShimRecord;
      if (!r.done) continue;
      total -= (r as any)._n ?? 0;
      if (r.sent !== r.rev) S.lost++;
      S.recs.splice(i--, 1);
    }
  };
  const finish = (rec: ShimRecord): void => {
    rec.done = true;
    rec.dur = now() - rec.t;
    bump(rec);
    try {
      hide(rec, "_n", q(rec).length);
      trim();
    } catch {
      // Size accounting is best effort.
    }
  };
  const NOISY = /telemetry|analytics|metrics|beacon|collect|track|heartbeat|ping|\/log(s|ging)?\b|\/events?\b/i;
  const textual = (ct: string): boolean => /json|text|xml|javascript|urlencoded|graphql|event-stream/i.test(ct);
  const binaryType = (ct: string): boolean => /^(image|audio|video|font)\/|octet-stream|pdf|zip|gzip|protobuf|grpc|wasm|msgpack/i.test(ct);

  /** What `drain({skip})` can leave out: code, pictures and films, measurements. */
  const typeOf = (r: ShimRecord): "script" | "media" | "telemetry" | "" => {
    let path = r.url;
    try {
      path = new URL(r.url).pathname;
    } catch {
      // Judged by its text.
    }
    const ct = (r.res && r.res.ctype) || "";
    if (/javascript|ecmascript|wasm|text\/css/i.test(ct) || /\.(?:m?js|css|wasm|map)$/i.test(path)) return "script";
    if (/^(?:image|audio|video|font)\/|mpegurl|dash\+xml/i.test(ct) || /\.(?:m3u8|mpd|m4s|m4a|mp4|ts|webm|mp3|aac|jpe?g|png|gif|webp|avif|svg|ico|woff2?)$/i.test(path)) return "media";
    return r.kind === "beacon" || NOISY.test(path) ? "telemetry" : "";
  };

  /** The operation discriminator of a request, for the index: worked out once, when the body is known. */
  const setDisc = (rec: ShimRecord, parsed?: unknown): void => {
    try {
      const u = new URL(rec.url);
      const d = core.discriminator(u.pathname, [...u.searchParams.entries()], parsed, rec.req.body.fields ?? rec.req.body.parts?.filter((p) => p.value !== undefined).map((p) => [p.name, p.value as string] as [string, string]));
      if (d) {
        rec.disc = d.disc;
        hide(rec, "_d", d);
      }
    } catch {
      // A URL that does not parse has no discriminator.
    }
  };
  /** FNV-1a of a text: tells whether two answers are the same without keeping either twice. */
  const hash = core.checksum;
  /** Link clicks whose outcome (the page left, or a download started) is not known yet. */
  let linkWait = 0;

  /** Turn a response text into the stored form: as it came, shaped, cut at the cap. */
  const absorb = (rec: ShimRecord, text: string, cut: boolean): void => {
    const res = rec.res as ResponseInfo;
    const ct = res.ctype ?? "";
    const d: DecodedBody = cut ? { kind: "text", size: text.length, text: text.slice(0, CAPS.res), truncated: true } : core.decodeText(text, ct, CAPS.res);
    if (d.kind === "form") {
      // An answer is never a form to fill in: `a=1&b=2` as an answer is text.
      d.kind = "text";
      d.text = text.slice(0, CAPS.res);
      delete d.fields;
    }
    if (d.kind === "text" && /html/i.test(ct)) d.kind = "html";
    if (d.truncated) rec.note = `${rec.note ? `${rec.note}; ` : ""}answer cut: ${(d.text ?? "").length} of ${text.length}${cut ? " or more" : ""} characters are stored${typeOf(rec) === "script" ? ". A script is a public file: fetch its URL for the whole text" : ""}`;
    Object.assign(res, d);
    hide(rec, "_h", hash(text));
  };

  const readCapped = async (stream: ReadableStream<Uint8Array>, cap: number, ms: number): Promise<{ text: string; cut: boolean; timedOut: boolean }> => {
    const reader = stream.getReader();
    const dec = new TextDecoder();
    let text = "";
    let cut = false;
    let timedOut = false;
    const deadline = now() + ms;
    for (;;) {
      const left = deadline - now();
      if (left <= 0) {
        timedOut = true;
        break;
      }
      let timer = 0;
      const step = await Promise.race([
        reader.read(),
        new Promise<null>((r) => {
          timer = setTimeout(() => r(null), left) as unknown as number;
        }),
      ]);
      clearTimeout(timer);
      if (step === null) {
        timedOut = true;
        break;
      }
      if (step.done) break;
      text += dec.decode(step.value, { stream: true });
      if (text.length > cap) {
        cut = true;
        break;
      }
    }
    if (cut || timedOut) reader.cancel().catch(() => {});
    return { text, cut, timedOut };
  };

  /**
   * Put the recorder on one window: the page itself, or the frame `pageload()` loads the page into again.
   * Constructors are taken from that window, because an object made in a frame is not an instance of the
   * top window's classes.
   */
  const hook = (W: any, via?: string) => {
    const begin = (kind: ShimRecord["kind"], method: string, rawUrl: string, headers: [string, string][], cred?: string): ShimRecord | null => {
      let abs = rawUrl;
      try {
        abs = new URL(rawUrl, W.document.baseURI).href;
      } catch {
        // Keep what the page passed.
      }
      if (!/^(https?|wss?):/i.test(abs)) return null;
      const l = S.label;
      const rec: ShimRecord = {
        seq: ++S.seq,
        nav: S.nav,
        kind,
        t: now(),
        action: l ? l.action : null,
        method: method.toUpperCase(),
        url: abs,
        page: W.location.href,
        req: { headers: {}, body: { kind: "none" } },
        done: false,
        rev: 0,
        sent: -1,
      };
      if (via) rec.via = via;
      if (l) {
        const m = S.marks[S.marks.length - 1];
        if (m && m.at === l.at) m.requests++;
        rec.age = rec.t - l.at;
        if (l.feature !== undefined) rec.feature = l.feature;
        if (l.write !== undefined) rec.write = l.write;
      }
      if (cred) rec.cred = cred;
      if (!via) {
        hide(rec, "_u", abs.split("#")[0]);
        hide(rec, "_p", performance.now());
      }
      for (const [k, v] of headers) {
        const name = k.toLowerCase();
        rec.req.headers[name] = name in rec.req.headers ? `${rec.req.headers[name]}, ${v}` : v;
      }
      setDisc(rec);
      S.recs.push(rec);
      active = rec.t;
      return rec;
    };

    /** Describe what the page sends. Returns a promise only for a Blob that has to be read. */
    const describe = (rec: ShimRecord, body: any, ct: string): void | Promise<void> => {
      const set = (b: DecodedBody, parsed?: unknown): void => {
        rec.req.body = b;
        setDisc(rec, parsed);
      };
      const fromText = (text: string, type: string): void => {
        const keep: { v?: unknown } = {};
        set(core.decodeText(text, type, CAPS.req, keep), keep.v);
      };
      if (body == null) return;
      if (typeof body === "string") return fromText(body, ct);
      if (body instanceof W.URLSearchParams) return fromText(body.toString(), "application/x-www-form-urlencoded");
      if (body instanceof W.FormData) {
        const parts: NonNullable<DecodedBody["parts"]> = [];
        body.forEach((v: any, name: string) => {
          if (typeof v === "string") parts.push({ name, value: v.slice(0, CAPS.req) });
          else parts.push({ name, file: { name: v.name, type: v.type, size: v.size } });
        });
        return set({ kind: "multipart", parts });
      }
      if (body instanceof W.Blob) {
        const type = ct || body.type;
        if (body.size <= CAPS.req * 4 && (textual(type) || !type)) return body.text().then((t: string) => fromText(t, type));
        return set({ kind: "binary", size: body.size, type: body.type });
      }
      if (body instanceof W.ArrayBuffer || ArrayBuffer.isView(body)) {
        const size = body.byteLength;
        if (size <= CAPS.req * 4 && textual(ct) && !binaryType(ct)) {
          try {
            return fromText(new TextDecoder("utf-8", { fatal: true }).decode(body as ArrayBuffer), ct);
          } catch {
            // Not text after all.
          }
        }
        return set({ kind: "binary", size });
      }
      return set({ kind: "stream" });
    };

    // ---- fetch ----------------------------------------------------------------
    const nativeFetch: typeof fetch = W.fetch;
    const onFetch = (input: any, init: any): ShimRecord | null => {
      const isReq = typeof W.Request !== "undefined" && input instanceof W.Request;
      const url = isReq ? input.url : String(input);
      const method = (init && init.method) || (isReq ? input.method : "GET");
      const hs: [string, string][] = [];
      const h = init && init.headers ? init.headers : isReq ? input.headers : null;
      if (h) new Headers(h).forEach((v, k) => hs.push([k, v]));
      const rec = begin("fetch", method, url, hs, (init && init.credentials) || (isReq ? input.credentials : "same-origin"));
      if (!rec) return null;
      const ct = hs.find(([k]) => k === "content-type")?.[1] ?? "";
      let pending: void | Promise<void> = undefined;
      if (init && init.body != null) pending = describe(rec, init.body, ct);
      else if (isReq && input.body && !input.bodyUsed) {
        pending = input
          .clone()
          .blob()
          .then((b: Blob) => describe(rec, b, ct || input.headers.get("content-type") || ""));
      }
      if (pending) pending.then(() => bump(rec)).catch(() => {});
      return rec;
    };
    const onResponse = async (rec: ShimRecord, res: Response): Promise<void> => {
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
      const ct = res.headers.get("content-type") ?? "";
      rec.status = res.status;
      rec.res = { kind: "none", ctype: ct, headers };
      if (res.type === "opaque" || res.type === "opaqueredirect") rec.res.type = res.type;
      if (res.redirected) rec.res.redirected = res.url;
      const len = Number(res.headers.get("content-length"));
      if (len > 0) rec.res.bytes = len;
      if (!res.body || res.type === "opaque" || rec.method === "HEAD" || res.status === 204 || res.status === 304) return finish(rec);
      if (binaryType(ct)) {
        rec.res.kind = "binary";
        return finish(rec);
      }
      const stream = /event-stream/i.test(ct);
      let copy: Response;
      try {
        copy = res.clone();
      } catch {
        rec.note = "the response body could not be copied";
        return finish(rec);
      }
      // The page gets its response now; the copy is read on the side, at most to the cap.
      readCapped(copy.body as ReadableStream<Uint8Array>, CAPS.read, stream ? 3000 : 30000)
        .then(({ text, cut, timedOut }) => {
          if (timedOut) (rec.res as ResponseInfo).streaming = true;
          absorb(rec, text, cut || timedOut);
        })
        .catch((e) => {
          rec.note = `the response body could not be read: ${String(e && e.message).slice(0, 80)}`;
        })
        .finally(() => finish(rec));
    };
    const wrappedFetch = function (this: unknown, input: any, init?: any): Promise<Response> {
      let rec: ShimRecord | null = null;
      try {
        rec = onFetch(input, init);
      } catch {
        // Capture failed; the page's call must not.
      }
      const p = nativeFetch.apply(this === undefined ? W : (this as any), arguments as any);
      if (rec) {
        const r = rec;
        p.then(
          (res) => onResponse(r, res).catch(() => finish(r)),
          (e) => {
            r.error = String((e && e.message) || e).slice(0, 200);
            finish(r);
          },
        );
      }
      return p;
    };
    if (typeof nativeFetch === "function") W.fetch = wrappedFetch;

    // ---- XMLHttpRequest (patched on the prototype: a saved constructor is still covered) ----
    const XP = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
    const xmeta = new WeakMap<object, { method: string; url: string; headers: [string, string][] }>();
    const xhr = XP ? { open: XP.open, send: XP.send, set: XP.setRequestHeader } : null;
    let wrappedXhrSend: unknown;
    const onXhrEnd = (rec: ShimRecord, x: XMLHttpRequest): void => {
      try {
        rec.status = x.status;
        if (x.status === 0) rec.error = "no response (network error, blocked by CORS, or aborted)";
        const headers: Record<string, string> = {};
        for (const line of (x.getAllResponseHeaders() || "").trim().split(/[\r\n]+/)) {
          const i = line.indexOf(":");
          if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
        }
        const ct = x.getResponseHeader("content-type") ?? "";
        rec.res = { kind: "none", ctype: ct, headers };
        if (x.responseURL && x.responseURL.split("#")[0] !== rec.url.split("#")[0]) rec.res.redirected = x.responseURL;
        const done = (text: string | null): void => {
          if (text != null && text !== "") absorb(rec, text, false);
          finish(rec);
        };
        const type = x.responseType;
        const body = x.response;
        if (binaryType(ct)) {
          rec.res.kind = "binary";
          const len = Number(x.getResponseHeader("content-length"));
          if (len > 0) rec.res.bytes = len;
          else if (body && typeof body === "object") rec.res.bytes = body.byteLength ?? body.size;
          return finish(rec);
        }
        if (type === "" || type === "text") return done(x.responseText);
        if (type === "json") return done(body == null ? null : q(body));
        if (type === "arraybuffer" && body) return done(new TextDecoder().decode(body));
        if (type === "blob" && body) {
          body.text().then(done, () => finish(rec));
          return;
        }
        rec.note = `responseType ${type} is not read`;
      } catch (e) {
        rec.note = `the response could not be read: ${String((e as Error).message).slice(0, 80)}`;
      }
      finish(rec);
    };
    if (XP && xhr) {
      XP.open = function (this: XMLHttpRequest, method: string, url: string | URL) {
        try {
          xmeta.set(this, { method: String(method), url: String(url), headers: [] });
        } catch {
          // Capture failed; the page's call must not.
        }
        return xhr.open.apply(this, arguments as any);
      };
      XP.setRequestHeader = function (this: XMLHttpRequest, k: string, v: string) {
        try {
          xmeta.get(this)?.headers.push([String(k), String(v)]);
        } catch {
          // Capture failed; the page's call must not.
        }
        return xhr.set.apply(this, arguments as any);
      };
      XP.send = function (this: XMLHttpRequest, body?: any) {
        try {
          const m = xmeta.get(this);
          if (m) {
            const rec = begin("xhr", m.method, m.url, m.headers, this.withCredentials ? "include" : "same-origin");
            if (rec) {
              const ct = m.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
              const pending = body instanceof W.Document ? undefined : describe(rec, body, ct);
              if (pending) pending.then(() => bump(rec)).catch(() => {});
              this.addEventListener("loadend", () => onXhrEnd(rec, this));
            }
          }
        } catch {
          // Capture failed; the page's call must not.
        }
        return xhr.send.apply(this, arguments as any);
      };
      wrappedXhrSend = XP.send;
    }

    // ---- sendBeacon -----------------------------------------------------------
    const NP = W.Navigator && W.Navigator.prototype;
    const nativeBeacon = NP && NP.sendBeacon;
    const wrappedBeacon = function (this: Navigator, url: string | URL, data?: any): boolean {
      const ok = nativeBeacon.apply(this, arguments as any);
      try {
        const rec = begin("beacon", "POST", String(url), [], "include");
        if (rec) {
          rec.note = ok ? "queued by the browser; a beacon has no readable response" : "the browser refused to queue it";
          const pending = describe(rec, data, data instanceof W.Blob ? data.type : "");
          if (pending) pending.then(() => finish(rec)).catch(() => finish(rec));
          else finish(rec);
        }
      } catch {
        // Capture failed; the page's call must not.
      }
      return ok;
    };
    if (nativeBeacon) NP.sendBeacon = wrappedBeacon;

    // ---- WebSocket and EventSource --------------------------------------------
    const addFrame = (rec: ShimRecord, d: "out" | "in", data: any, event?: string): void => {
      try {
        if (d === "out") rec.fout = (rec.fout ?? 0) + 1;
        else rec.fin = (rec.fin ?? 0) + 1;
        const frames = (rec.frames ??= []);
        if (frames.length >= CAPS.frames) {
          rec.fdrop = (rec.fdrop ?? 0) + 1;
          return bump(rec);
        }
        const f: Frame = { d, t: now() - rec.t, kind: "binary", size: 0 };
        if (event) f.event = event;
        if (typeof data === "string") {
          const b = core.decodeText(data, "", CAPS.frame);
          f.kind = b.kind;
          f.size = data.length;
          f.text = data.slice(0, CAPS.frame);
          if (data.length > CAPS.frame) f.truncated = true;
        } else if (data) f.size = data.byteLength ?? data.size ?? 0;
        frames.push(f);
        bump(rec);
      } catch {
        // A frame that cannot be described is counted, not stored.
      }
    };
    const NWS = W.WebSocket;
    const socks = new WeakMap<object, ShimRecord>();
    const trackSocket = (ws: WebSocket, late: boolean): ShimRecord | null => {
      const rec = begin("ws", "GET", ws.url, []);
      if (!rec) return null;
      socks.set(ws, rec);
      if (ws.protocol) rec.req.headers["sec-websocket-protocol"] = ws.protocol;
      if (late) rec.note = "this socket was opened before the shim was installed; earlier frames were not seen";
      rec.res = { kind: "none" };
      rec.done = true;
      bump(rec);
      ws.addEventListener("open", () => {
        rec.status = 101;
        rec.dur = now() - rec.t;
        bump(rec);
      });
      ws.addEventListener("message", (e) => addFrame(rec, "in", e.data));
      ws.addEventListener("close", (e) => {
        rec.note = `${rec.note ? `${rec.note}; ` : ""}closed with code ${e.code}`;
        bump(rec);
      });
      ws.addEventListener("error", () => {
        rec.error = "socket error";
        bump(rec);
      });
      return rec;
    };
    let wsSend: any;
    let wrappedWsSend: any;
    if (NWS) {
      W.WebSocket = new Proxy(NWS, {
        construct(target, args, newTarget) {
          const ws = Reflect.construct(target, args, newTarget === W.WebSocket ? target : newTarget) as WebSocket;
          try {
            trackSocket(ws, false);
          } catch {
            // Capture failed; the page's socket must not.
          }
          return ws;
        },
      });
      wsSend = NWS.prototype.send;
      wrappedWsSend = function (this: WebSocket, data: any) {
        try {
          const rec = socks.get(this) ?? trackSocket(this, true);
          if (rec) addFrame(rec, "out", data);
        } catch {
          // Capture failed; the page's frame must not.
        }
        return wsSend.apply(this, arguments as any);
      };
      NWS.prototype.send = wrappedWsSend;
    }
    const NES = W.EventSource;
    const streams = new WeakMap<object, { rec: ShimRecord; types: Set<string> }>();
    let esAdd: any;
    let wrappedEsAdd: unknown;
    if (NES) {
      W.EventSource = new Proxy(NES, {
        construct(target, args, newTarget) {
          const es = Reflect.construct(target, args, newTarget === W.EventSource ? target : newTarget) as EventSource;
          try {
            const rec = begin("sse", "GET", es.url, [], es.withCredentials ? "include" : "same-origin");
            if (rec) {
              rec.res = { kind: "none", ctype: "text/event-stream", streaming: true };
              rec.done = true;
              bump(rec);
              streams.set(es, { rec, types: new Set(["message"]) });
              esAdd.call(es, "open", () => {
                rec.status = 200;
                bump(rec);
              });
              esAdd.call(es, "message", (e: MessageEvent) => addFrame(rec, "in", e.data, "message"));
              esAdd.call(es, "error", () => {
                rec.note = "the stream reported an error or was closed by the server";
                bump(rec);
              });
            }
          } catch {
            // Capture failed; the page's stream must not.
          }
          return es;
        },
      });
      // Named events are only delivered to listeners of that name: tap each name the page subscribes to.
      esAdd = NES.prototype.addEventListener;
      NES.prototype.addEventListener = function (this: EventSource, type: string) {
        try {
          const s = streams.get(this);
          if (s && typeof type === "string" && type !== "open" && type !== "error" && !s.types.has(type)) {
            s.types.add(type);
            esAdd.call(this, type, (e: MessageEvent) => addFrame(s.rec, "in", e.data, type));
          }
        } catch {
          // Capture failed; the page's listener must not.
        }
        return esAdd.apply(this, arguments as any);
      };
      wrappedEsAdd = NES.prototype.addEventListener;
    }

    // ---- plain form posts (request side only: the response is the next document) ----
    const onForm = (form: HTMLFormElement, submitter?: HTMLElement | null): void => {
      const method = ((submitter && submitter.getAttribute("formmethod")) || form.getAttribute("method") || "GET").toUpperCase();
      if (method === "DIALOG") return;
      const action = (submitter && submitter.getAttribute("formaction")) || form.getAttribute("action") || W.location.href;
      const data = new W.FormData(form, submitter as HTMLElement);
      let url = action;
      let body: any = null;
      const enc = (form.getAttribute("enctype") || "").toLowerCase();
      if (method === "GET") {
        const u = new URL(action, W.document.baseURI);
        u.search = new URLSearchParams(data as any).toString();
        url = u.href;
      } else body = enc.includes("multipart") ? data : new W.URLSearchParams(data as any);
      const rec = begin("form", method, url, [], "include");
      if (!rec) return;
      rec.note = "a form submission: the browser navigates to the response, which this capture cannot see";
      describe(rec, body, "");
      finish(rec);
    };
    const onSubmit = (e: SubmitEvent): void => {
      const form = e.target as HTMLFormElement;
      // Decided after the page's own handlers ran: a prevented submit is an in-page request, captured elsewhere.
      setTimeout(() => {
        try {
          if (!e.defaultPrevented && form && form.tagName === "FORM") onForm(form, e.submitter);
        } catch {
          // Capture failed; the page's submit must not.
        }
      }, 0);
    };
    W.addEventListener("submit", onSubmit, true);
    const FP = W.HTMLFormElement && W.HTMLFormElement.prototype;
    const nativeSubmit = FP && FP.submit;
    if (nativeSubmit) {
      FP.submit = function (this: HTMLFormElement) {
        try {
          onForm(this, null);
        } catch {
          // Capture failed; the page's submit must not.
        }
        return nativeSubmit.apply(this, arguments as any);
      };
    }

    // ---- links that leave the page in place: downloads, new tabs -----------------
    // A navigation is the browser's own request: the page never sees its response. What can be recorded is the
    // link, and what a HEAD request to it answers (the file's type, name and size, and the host a redirect leads to).
    const follow = (url: string, how: string): void => {
      const rec = begin("link", "GET", url, [], "include");
      if (!rec) return;
      rec.note = `${how}: a navigation or a download, sent by the browser itself; its response is not visible to the page`;
      nativeFetch
        .call(W, rec.url, { method: "HEAD", credentials: "include" })
        .then(
          (res: Response) => {
            const headers: Record<string, string> = {};
            res.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
            rec.status = res.status;
            rec.res = { kind: "none", ctype: res.headers.get("content-type") ?? "", headers };
            if (res.redirected) rec.res.redirected = res.url;
            const len = Number(res.headers.get("content-length"));
            if (len > 0) rec.res.bytes = len;
            rec.note += "; status and headers are those of a HEAD request the shim sent to the same URL";
          },
          (e: Error) => {
            rec.note += `; a HEAD request to it failed (${String(e && e.message).slice(0, 80)}): another origin that does not allow this page to read it, or a redirect to one`;
          },
        )
        .finally(() => finish(rec));
    };
    const onClick = (e: MouseEvent): void => {
      try {
        const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
        if (!a || !/^https?:/i.test(a.href) || a.href.split("#")[0] === W.location.href.split("#")[0]) return;
        const href = a.href;
        const here = W.location.href;
        if (a.hasAttribute("download")) return follow(href, "a download link was clicked");
        // A link that navigates this tab takes the page away; one that is still here a moment later, with the
        // address unchanged and the click not handled by the page's router, started a download or opened a tab.
        linkWait++;
        setTimeout(() => {
          linkWait--;
          try {
            if (!e.defaultPrevented && W.location.href === here) follow(href, a.target && a.target !== "_self" ? `a link was opened in ${a.target}` : "a link was clicked and 1.5 s later the page was still here (a download, or a slow navigation)");
          } catch {
            // Capture failed; nothing of the page depends on it.
          }
        }, 1500);
      } catch {
        // Capture failed; the page's click must not.
      }
    };
    W.addEventListener("click", onClick, true);
    const nativeOpen = W.open;
    if (typeof nativeOpen === "function") {
      W.open = function (this: unknown, url?: string | URL) {
        try {
          if (url && /^https?:/i.test(new URL(String(url), W.document.baseURI).href)) follow(new URL(String(url), W.document.baseURI).href, "the page called window.open");
        } catch {
          // Capture failed; the page's call must not.
        }
        return nativeOpen.apply(W, arguments as any);
      };
    }

    return {
      /** Which wrappers are still the ones put here: a page can replace them after install. */
      wrappers: (): Record<string, boolean> => ({
        fetch: W.fetch === wrappedFetch,
        xhr: !!XP && XP.send === wrappedXhrSend,
        beacon: !!NP && NP.sendBeacon === wrappedBeacon,
        websocket: !!NWS && NWS.prototype.send === wrappedWsSend,
        eventsource: !!NES && NES.prototype.addEventListener === wrappedEsAdd,
      }),
      begin,
      fetch: nativeFetch,
    };
  };
  const top = hook(TOP);
  const wrappers = top.wrappers;

  // ---- what went around the wrappers ----------------------------------------
  const perf: { type: string; url: string; start: number; status?: number }[] = [];
  let perfFull = false;
  try {
    perfFull = performance.getEntriesByType("resource").length >= 250;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceResourceTiming[]) {
        if (perf.length >= 5000) return;
        if (e.initiatorType === "fetch" || e.initiatorType === "xmlhttprequest" || e.initiatorType === "beacon") {
          perf.push({ type: e.initiatorType, url: e.name, start: e.startTime, status: (e as any).responseStatus });
        }
      }
    }).observe({ type: "resource", buffered: true });
  } catch {
    // No Performance Timeline here; missed() says so.
  }
  const missedList = (): MissedCall[] => {
    // One captured call accounts for one timing entry of the same URL: pairs are made closest in time first,
    // and an entry that started before install can never be a captured call.
    // The shim's own requests (the document it fetched, the HEAD of a followed link) are in the browser's list too.
    const mine = S.recs.filter((r) => r.nav === S.nav && !r.via && (r.kind === "fetch" || r.kind === "xhr" || r.kind === "beacon" || r.kind === "document" || r.kind === "link")).map((r) => ({ u: (r as any)._u as string, p: (r as any)._p as number, used: false }));
    const entries = perf.map((e) => ({ e, url: e.url.split("#")[0], used: false }));
    const pairs: { d: number; a: (typeof entries)[number]; m: (typeof mine)[number] }[] = [];
    for (const a of entries) {
      if (a.e.start < perfInstalled - 5) continue;
      for (const m of mine) if (m.u === a.url && Math.abs(m.p - a.e.start) <= 1000) pairs.push({ d: Math.abs(m.p - a.e.start), a, m });
    }
    pairs.sort((x, y) => x.d - y.d);
    for (const pair of pairs) {
      if (pair.a.used || pair.m.used) continue;
      pair.a.used = true;
      pair.m.used = true;
    }
    const out: MissedCall[] = [];
    for (const a of entries) {
      if (a.used) continue;
      const e = a.e;
      const call: MissedCall = { why: e.start < perfInstalled ? "before-install" : "bypassed", type: e.type, url: e.url, at: Math.round(e.start - perfInstalled) };
      hide(call, "start", e.start);
      if (e.status) call.status = e.status;
      // What the URL says about the operation, and a captured request of the same identity when there is one
      // (a later call, or the page's load repeated by pageload()): that one has the HTTP method and the body.
      try {
        const u = new URL(e.url);
        const d = core.discriminator(u.pathname, [...u.searchParams.entries()], undefined, undefined);
        if (d) call.disc = d.disc;
        const same = S.recs.filter((r) => {
          const at = r.url.indexOf(u.host + u.pathname);
          return at > 0 && at < 9 && /^$|^[?#]/.test(r.url.slice(at + (u.host + u.pathname).length));
        });
        const exact = same.find((r) => (d ? (r as any)._d && (r as any)._d.value === d.value : r.url.split("#")[0] === a.url));
        if (exact) call.seq = exact.seq;
        const known = exact ?? (new Set(same.map((r) => r.method)).size === 1 ? same[0] : undefined);
        if (known) call.method = known.method;
      } catch {
        // Listed by its URL alone.
      }
      out.push(call);
    }
    return out;
  };

  // ---- where the page keeps what it sends -----------------------------------
  /**
   * The places of the page that hold a value some held request carried in a header, the query or the body:
   * that is how the CLI's author learns where a token lives. Only matches are reported, so the list stays
   * small; which of them are credentials is the CLI's call.
   */
  const sourcesOf = (): PageSource[] => {
    const sent = new Set<string>();
    const add = (v: unknown): void => {
      if (typeof v !== "string" || v.length < 8 || v.length > 8192 || sent.size > 20000) return;
      sent.add(v);
      const scheme = /^[A-Za-z][A-Za-z0-9-]* +(\S+)$/.exec(v);
      if (scheme) sent.add(scheme[1] as string);
    };
    const leaves = (v: unknown, depth: number): void => {
      if (typeof v === "string") add(v);
      else if (v && typeof v === "object" && depth > 0) for (const x of Object.values(v)) leaves(x, depth - 1);
    };
    for (const r of S.recs) {
      for (const v of Object.values(r.req.headers)) add(v);
      try {
        for (const v of new URL(r.url).searchParams.values()) add(v);
      } catch {
        // No query to read.
      }
      const b = r.req.body;
      for (const [, v] of b.fields ?? []) add(v);
      for (const p of b.parts ?? []) add(p.value);
      if (b.kind === "json" && b.text && !b.truncated) leaves(core.parseJson(b.text), 6);
    }
    const out: PageSource[] = [];
    const seen = new Set<string>();
    const hit = (value: unknown, kind: string, name: string, expr: string): void => {
      if (typeof value !== "string" || !sent.has(value) || seen.has(expr) || out.length >= 200) return;
      seen.add(expr);
      out.push({ kind, name, expr, value });
    };
    const acc = (k: string): string => (/^[A-Za-z_$][\w$]*$/.test(k) ? `.${k}` : `[${q(k)}]`);
    const walk = (o: any, expr: string, kind: string, depth: number, budget: { n: number }): void => {
      if (!o || typeof o !== "object" || depth < 0) return;
      let keys: string[];
      try {
        keys = Object.keys(o);
      } catch {
        return;
      }
      for (const k of keys.slice(0, 300)) {
        if (budget.n-- <= 0) return;
        let v: any;
        try {
          const d = Object.getOwnPropertyDescriptor(o, k);
          if (!d || !("value" in d)) continue;
          v = d.value;
        } catch {
          continue;
        }
        if (typeof v === "string") hit(v, kind, k, expr + acc(k));
        else if (v && typeof v === "object") {
          const proto = Object.getPrototypeOf(v);
          if (proto === Object.prototype || proto === null || Array.isArray(v)) walk(v, expr + acc(k), kind, depth - 1, budget);
        }
      }
    };
    try {
      document.querySelectorAll("meta[name],meta[property],input[type=hidden][name]").forEach((el) => {
        const meta = el.tagName === "META";
        const attr = meta ? (el.hasAttribute("name") ? "name" : "property") : "name";
        const n = el.getAttribute(attr) as string;
        hit(meta ? (el as HTMLMetaElement).content : (el as HTMLInputElement).value, meta ? "meta" : "input", n, `document.querySelector(${q(`${meta ? "meta" : "input"}[${attr}="${n}"]`)}).${meta ? "content" : "value"}`);
      });
    } catch {
      // No DOM.
    }
    try {
      for (const part of document.cookie.split("; ")) {
        const eq = part.indexOf("=");
        if (eq < 1) continue;
        const n = part.slice(0, eq);
        const v = part.slice(eq + 1);
        const expr = `document.cookie.match(/(?:^|; )${n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}=([^;]*)/)[1]`;
        hit(v, "cookie", n, expr);
        try {
          hit(decodeURIComponent(v), "cookie", n, `decodeURIComponent(${expr})`);
        } catch {
          // Not percent-encoded.
        }
      }
    } catch {
      // Cookies are not readable here (sandboxed document).
    }
    for (const label of ["localStorage", "sessionStorage"]) {
      try {
        const store = TOP[label] as Storage;
        for (let i = 0; i < store.length && i < 300; i++) {
          const k = store.key(i) as string;
          if (k === SS_STATE || k === SS_SRC) continue;
          const v = store.getItem(k);
          if (v == null || v.length > 200000) continue;
          const expr = `${label}.getItem(${q(k)})`;
          hit(v, label, k, expr);
          if (/^[[{]/.test(v)) walk(core.parseJson(v), `JSON.parse(${expr})`, label, 6, { n: 4000 });
        }
      } catch {
        // Storage is blocked on this page.
      }
    }
    try {
      const budget = { n: 6000 };
      for (const k of Object.keys(TOP)) {
        const d = Object.getOwnPropertyDescriptor(TOP, k);
        if (!d || !("value" in d) || k === KEY) continue;
        const v = d.value;
        if (typeof v === "string") hit(v, "global", k, `window${acc(k)}`);
        else if (v && typeof v === "object") {
          const proto = Object.getPrototypeOf(v);
          if (proto === Object.prototype || proto === null) walk(v, `window${acc(k)}`, "global", 3, budget);
        }
      }
    } catch {
      // A hostile global.
    }
    return out;
  };

  // ---- the document itself, and the data inside it ---------------------------
  let doc: { url: string; html: string; seq: number } | null = null;
  /** The page's own HTML as the server sends it now, stored as a record so that it reaches the ledger. */
  const fetchDoc = async (): Promise<{ url: string; html: string; seq: number }> => {
    const url = location.href.split("#")[0] as string;
    if (doc && doc.url === url) return doc;
    const rec = top.begin("document", "GET", url, [], "include") as ShimRecord;
    hide(rec, "_p", performance.now());
    let html = "";
    try {
      const res = await top.fetch.call(TOP, url, { credentials: "include" });
      html = await res.text();
      rec.status = res.status;
      rec.res = { kind: "html", ctype: res.headers.get("content-type") ?? "text/html", size: html.length, text: html.slice(0, CAPS.doc) };
      if (html.length > CAPS.doc) rec.res.truncated = true;
      if (res.redirected) rec.res.redirected = res.url;
      rec.note = "the document, fetched again by the shim: what the server sends for this address now";
    } catch (e) {
      // The address cannot be fetched again (a page reached by POST, a one-time URL): the live DOM stands in.
      html = document.documentElement.outerHTML;
      rec.res = { kind: "html", ctype: "text/html", size: html.length, text: html.slice(0, CAPS.doc) };
      if (html.length > CAPS.doc) rec.res.truncated = true;
      rec.note = `the document as the page holds it now (the DOM after scripts ran): fetching the address again failed (${String((e as Error).message).slice(0, 60)})`;
    }
    finish(rec);
    doc = { url, html, seq: rec.seq };
    return doc;
  };
  const pagedata = async (opts: any): Promise<string> => {
    const d = await fetchDoc();
    const spots = core.pageData(d.html);
    const head = `recon pagedata | ${location.host}${location.pathname} | document ${d.html.length} chars, stored as seq ${d.seq}${d.html.length > CAPS.doc ? ` (cut at ${CAPS.doc})` : ""} | ${spots.length} data spot${spots.length === 1 ? "" : "s"}`;
    const want = opts && (opts.show ?? opts.name);
    if (want !== undefined) {
      const spot = spots.find((x) => x.name === want) ?? spots.find((x) => x.name.split(" ")[1] === want || x.name.startsWith(`${want} `));
      if (!spot) return `${head}\nno spot named ${q(want)}. Names: ${spots.map((x) => x.name).join(", ") || "none"}`;
      const text = spot.json ? q(spot.value) : d.html.slice(spot.start, spot.start + spot.chars);
      const max = (opts && opts.maxChars) || 4000;
      return `${head}\n${spot.name} | ${spot.json ? "json" : "not JSON"} ${spot.chars} chars\n${text.length > max ? `${text.slice(0, max)}\n... (cut, ${text.length} chars: raise maxChars, or read it from the ledger with \`recon page\`)` : text}`;
    }
    const lines = spots
      .slice(0, 40)
      .map((x) => `${x.name} | ${x.json ? `json ${x.chars} chars${x.from ? "" : " (a script without an id: no page-fixture spot)"} | ${core.sig(core.shape(x.value), 2, 10)}` : `not JSON ${x.chars} chars (a JavaScript literal: no page-fixture spot) | keys ${(x.keys ?? []).slice(0, 12).join(",") || "?"}`}`);
    if (spots.length > 40) lines.push(`more: ${spots.length - 40} not shown; \`recon page <site>\` lists all of them from the ledger`);
    if (!spots.length) lines.push("0 data spots: no script variable, script tag with an id or attribute of this document holds an object or array. The data comes by request: see drain() and missed().");
    else lines.push(`names and kinds only. One value: await __recon.pagedata({show:"<name>"}). After a full drain: \`recon page <site>\`, \`recon fixture <site> --page <seq> --out <dir>\``);
    return [head, ...lines].join("\n");
  };

  // ---- the page's load, repeated in a frame with the recorder in place ---------
  const quiet = (pending: () => boolean, ms: number, limit: number): Promise<void> =>
    new Promise((resolve) => {
      const end = now() + limit;
      const tick = (): void => {
        if ((!pending() && now() - active > ms) || now() > end) resolve();
        else setTimeout(tick, 50);
      };
      tick();
    });
  const pageload = async (opts: any): Promise<string> => {
    const o = opts || {};
    const d = await fetchDoc();
    const first = S.seq + 1;
    if (!S.label) api.mark("page load");
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    // The size of the viewport, so that the page lays itself out as it does at the top level.
    frame.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;border:0;visibility:hidden;pointer-events:none";
    document.documentElement.appendChild(frame);
    let note = "";
    try {
      const W = frame.contentWindow as any;
      hook(W, "pageload");
      // Under a policy with nonces, the scripts of the copy run with the nonce of the document that is here.
      const nonce = (document.querySelector("script[nonce]") as HTMLScriptElement | null)?.nonce;
      const html = nonce ? d.html.replace(/(<(?:script|style|link)\b[^>]*?\snonce=)(["'])[^"']*\2/gi, `$1$2${nonce}$2`) : d.html;
      active = now();
      W.document.open();
      W.document.write(html);
      W.document.close();
      await quiet(() => S.recs.some((r) => r.via === "pageload" && !r.done && r.kind !== "ws" && r.kind !== "sse"), o.quiet ?? 1500, o.wait ?? 15000);
    } catch (e) {
      note = `the frame could not be written (${String((e as Error).message).slice(0, 80)})`;
    }
    frame.remove();
    const mine = S.recs.filter((r) => r.seq >= first && r.via === "pageload");
    const head = `recon pageload | ${location.host}${location.pathname} | ${mine.length} requests sent by the page's own start-up, recorded with method and body (seq ${first}-${S.seq})${note ? ` | ${note}` : ""}`;
    const rows = groupRows(mine, o.maxChars ?? 6000).lines;
    if (!mine.length) rows.push("0 requests: the copy of the page sent nothing. Either the page loads no data by request (see pagedata()), or it refuses to run in a frame.");
    rows.push("this ran the page's start-up a second time, in a hidden frame of the viewport's size, with the session of this tab. Not seen: requests of workers, and what the page sends only when it is the top window");
    return [head, ...rows].join("\n");
  };

  // ---- what the page showed -------------------------------------------------
  // Matched against a class token with its block prefix (`card--`, `post__`) and its hyphens removed.
  const STATES = /^(?:is|has)?(unread|read|pinned|selected|active|current|checked|disabled|expanded|collapsed|open|closed|new|starred|favorite|favou?rited|resolved|unresolved|unanswered|answered|private|public|draft|archived|muted|locked|hidden|highlighted|important|flagged|done|completed|pending|error|online|offline|following|liked|bookmarked|sticky|featured|verified|instructor|student|anonymous)$/i;
  const snap = (id: string, selector?: string, opts?: any): string => {
    if (!id || typeof id !== "string") return 'recon snap: give the inventory row id: __recon.snap("<row id>", "<css selector, or nothing for the whole page>")';
    let root: Element | null = document.body;
    if (selector) {
      try {
        root = document.querySelector(selector);
      } catch {
        return `recon snap: ${q(selector)} is not a valid selector`;
      }
      if (!root) return `recon snap: no element matches ${q(selector)}. Nothing stored.`;
    }
    const max = (opts && opts.maxChars) || CAPS.snap;
    const counts: Record<string, number> = {};
    const count = (k: string): void => {
      counts[k] = (counts[k] ?? 0) + 1;
    };
    const lines: string[] = [];
    let used = 0;
    const put = (line: string): void => {
      if (used <= max) lines.push(line);
      used += line.length + 1;
    };
    const flat = (t: string, n: number): string => {
      const x = t.replace(/\s+/g, " ").trim();
      return x.length > n ? `${x.slice(0, n)}...` : x;
    };
    const seen = (el: Element): boolean => {
      if (el.getAttribute("aria-hidden") === "true" || (el as HTMLElement).hidden) return false;
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility !== "hidden";
    };
    /** The states an element shows: ARIA states that are on, and state words among its own and its children's class names. */
    const statesOf = (el: Element): string[] => {
      const found = new Set<string>();
      for (const a of ["selected", "current", "checked", "expanded", "pressed", "disabled"]) {
        const v = el.getAttribute(`aria-${a}`);
        if (v && v !== "false") found.add(a);
      }
      const look = [el, ...Array.from(el.querySelectorAll("[class]")).slice(0, 40)];
      for (const x of look) {
        for (const c of String(x.getAttribute("class") ?? "").split(/\s+/)) {
          const m = STATES.exec(c.replace(/^.*(?:--|__)/, "").replace(/[_-]/g, ""));
          if (m && seen(x)) found.add((m[1] as string).toLowerCase());
        }
      }
      return [...found].sort();
    };
    const item = (el: Element): void => {
      const st = statesOf(el);
      count("items");
      for (const x of st) count(x);
      put(`- ${flat((el as HTMLElement).innerText ?? el.textContent ?? "", 300)}${st.length ? ` [${st.join(", ")}]` : ""}${controlsIn(el)}`);
    };
    /** Children that repeat one pattern (three or more of the same tag and first class) are the items of a list, whatever the tags. */
    const repeats = (el: Element): boolean => {
      const kids = Array.from(el.children).filter(seen);
      if (kids.length < 3) return false;
      const sign = (k: Element): string => `${k.tagName} ${String(k.getAttribute("class") ?? "").split(/\s+/)[0]}`;
      const first = sign(kids[0] as Element);
      return kids.filter((k) => sign(k) === first).length >= Math.max(3, kids.length * 0.7) && kids.some((k) => ((k as HTMLElement).innerText ?? "").trim().length > 0);
    };
    /** A box, a radio button or a switch with its state. A page often hides the real input and draws its own: then the label is what a person sees. */
    const control = (el: Element): string | null => {
      const role = el.getAttribute("role") ?? "";
      const box = el.tagName === "INPUT" && /^(?:checkbox|radio)$/.test((el as HTMLInputElement).type);
      if (!box && !/^(?:switch|checkbox|radio|menuitemcheckbox|menuitemradio)$/.test(role)) return null;
      const on = box ? (el as HTMLInputElement).checked : el.getAttribute("aria-checked") === "true";
      const by = el.getAttribute("aria-labelledby");
      const label = (box && (el as HTMLInputElement).labels?.[0]) || (by ? document.getElementById(by.split(/\s+/)[0] as string) : null);
      if (!seen(el) && !(label && seen(label))) return null;
      const name = el.getAttribute("aria-label") || (label ? ((label as HTMLElement).innerText ?? "") : "") || (box ? (el as HTMLInputElement).name : ((el as HTMLElement).innerText ?? ""));
      return `[${role || (el as HTMLInputElement).type}] ${flat(name, 120)}: ${role === "switch" ? (on ? "on" : "off") : on ? "checked" : "not checked"}`;
    };
    /** The states of the controls inside an item: its text alone does not have them. */
    const controlsIn = (el: Element): string => {
      const all = Array.from(el.querySelectorAll("input[type=checkbox],input[type=radio],[role=switch],[role=checkbox],[role=radio]")).map(control).filter(Boolean);
      return all.length ? ` ${all.slice(0, 8).join(" ")}${all.length > 8 ? ` +${all.length - 8}` : ""}` : "";
    };
    const walk = (el: Element, depth: number): void => {
      // The label of a box stands for it: its text and its state are one line.
      const own = el.tagName === "LABEL" ? (el as HTMLLabelElement).control : null;
      const state = depth > 60 ? null : control(own ?? el);
      if (state !== null) {
        count("controls");
        return put(state);
      }
      if (depth > 60 || !seen(el)) return;
      const tag = el.tagName;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME|HEAD)$/i.test(tag)) return;
      const role = el.getAttribute("role") ?? "";
      const h = /^H([1-6])$/.exec(tag);
      if (h || role === "heading") {
        count("headings");
        return put(`${"#".repeat(h ? Number(h[1]) : Number(el.getAttribute("aria-level") ?? 2))} ${flat(el.textContent ?? "", 200)}`);
      }
      if (tag === "TABLE" || role === "table" || role === "grid") {
        count("tables");
        const rows = Array.from(el.querySelectorAll("tr,[role=row]")).filter(seen);
        counts.rows = (counts.rows ?? 0) + rows.length;
        for (const r of rows) {
          const st = statesOf(r);
          for (const x of st) count(x);
          put(`| ${Array.from(r.querySelectorAll("th,td,[role=cell],[role=gridcell],[role=columnheader]")).map((c) => flat(c.textContent ?? "", 80)).join(" | ")} |${st.length ? ` [${st.join(", ")}]` : ""}`);
        }
        return;
      }
      if (tag === "LI" || /^(listitem|option|treeitem|menuitem|tab|row|article)$/.test(role)) {
        // An item that holds a list of its own is a branch: its own line, then its items.
        if (el.querySelector("li,[role=listitem],[role=treeitem]")) {
          const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3 || (n.nodeType === 1 && !(n as Element).querySelector("li,[role=listitem],[role=treeitem]") && !/^(UL|OL)$/.test((n as Element).tagName))).map((n) => n.textContent ?? "").join(" ");
          if (own.trim()) put(`- ${flat(own, 200)}`);
          for (const k of Array.from(el.children)) walk(k, depth + 1);
          return;
        }
        return item(el);
      }
      if (repeats(el)) {
        for (const k of Array.from(el.children)) {
          if (!seen(k)) continue;
          if (/^(UL|OL|TABLE)$/.test(k.tagName) || repeats(k)) walk(k, depth + 1);
          else if (((k as HTMLElement).innerText ?? "").trim()) item(k);
        }
        return;
      }
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) {
        const f = el as HTMLInputElement;
        if (f.type === "hidden") return;
        return put(`[${tag === "INPUT" ? f.type : tag.toLowerCase()}${f.name ? ` ${f.name}` : ""}] ${f.type === "password" ? "" : flat(tag === "SELECT" ? ((el as unknown as HTMLSelectElement).selectedOptions[0]?.text ?? "") : f.value || f.placeholder || "", 120)}`);
      }
      const kids = Array.from(el.children);
      const block = kids.some((k) => /^(DIV|P|UL|OL|LI|TABLE|SECTION|ARTICLE|NAV|HEADER|FOOTER|MAIN|ASIDE|H[1-6]|FORM|DL|DT|DD|BLOCKQUOTE|PRE|FIELDSET|DETAILS)$/.test(k.tagName));
      if (!block) {
        const text = flat((el as HTMLElement).innerText ?? el.textContent ?? "", 600);
        if (text) put(`${tag === "BUTTON" || role === "button" ? "[button] " : ""}${text}${controlsIn(el)}`);
        return;
      }
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType === 3) {
          const text = flat(n.textContent ?? "", 600);
          if (text) put(text);
        } else if (n.nodeType === 1) walk(n as Element, depth + 1);
      }
    };
    walk(root as Element, 0);
    const one: Snap = { k: ++S.snapK, id: id.slice(0, 80), t: now(), url: location.href, title: document.title, text: lines.join("\n"), counts };
    if (selector) one.selector = selector;
    if (used > max) {
      one.truncated = true;
      one.chars = used;
    }
    S.snaps.push(one);
    if (S.snaps.length > 200) S.snaps.shift();
    const tally = Object.keys(counts)
      .map((k) => `${counts[k]} ${k}`)
      .join(", ");
    return `recon snap ${q(one.id)} | ${one.text.length} chars${one.truncated ? ` (CUT from ${used}: pass a selector, or {maxChars})` : ""}, ${lines.length} lines | ${tally || "no headings, items or tables"} | goes to the ledger with the next full drain (\`recon packet <site> ${one.id}\` shows it)`;
  };

  // ---- did that action write something? ---------------------------------------
  const where = (r: ShimRecord): string => {
    try {
      const u = new URL(r.url);
      return `${u.pathname}${r.disc ? ` ${r.disc}` : ""}`;
    } catch {
      return r.url;
    }
  };
  let checked = 0;
  /** When the current action was marked, on the clock of the browser's timing list. */
  let markedPerf = performance.now();
  /** Calls the browser's timing list holds since then that did not pass the wrappers. */
  const aroundSince = (since: number): MissedCall[] => missedList().filter((m) => m.why === "bypassed" && (m.start ?? 0) >= since);
  const check = async (opts: any): Promise<string> => {
    const o = opts || {};
    const l = S.label;
    const from = l ? (S.recs.find((r) => r.t >= l.at && r.action === l.action)?.seq ?? S.seq + 1) : checked + 1;
    // The browser lists a finished call a moment after the page got its answer: without this pause a call
    // that went around the wrappers would be reported one action late.
    await new Promise((resolve) => setTimeout(resolve, 150));
    await quiet(() => linkWait > 0 || S.recs.some((r) => r.seq >= from && !r.done && r.kind !== "ws" && r.kind !== "sse"), 250, o.wait ?? 3000);
    const mine = S.recs.filter((r) => r.seq >= from && r.kind !== "document" && !r.via);
    checked = S.seq;
    const pending = mine.filter((r) => !r.done).length;
    const failed = mine.filter((r) => r.error || (r.status !== undefined && r.status >= 400)).length;
    const around = aroundSince(markedPerf);
    const first = around[0];
    let aroundText = "";
    if (first) {
      let target = first.url;
      try {
        target = new URL(first.url).pathname;
      } catch {
        // Shown as it is.
      }
      aroundText = ` | ${around.length} more went around the recorder (${target}${first.disc ? ` ${first.disc}` : ""}${around.length > 1 ? ", .." : ""}): __recon.missed()`;
    }
    const head = `recon check | ${l ? `action ${q(l.action)}` : "no action marked (requests since the last check)"} | ${mine.length} request${mine.length === 1 ? "" : "s"}${mine.length ? ` (seq ${(mine[0] as ShimRecord).seq}-${(mine[mine.length - 1] as ShimRecord).seq})` : ""}: ${
      mine.length === 0 ? (first ? "none through the recorder" : "none arrived: the action sent nothing (the data was in the page already), or the page has not reacted yet") : pending ? `${pending} still pending, ${mine.length - pending} answered` : `all answered${failed ? `, ${failed} with an error status` : ""}`
    }${aroundText}`;
    const writes: string[] = [];
    const unknown: string[] = [];
    const fetching: string[] = [];
    let noisy = 0;
    for (const r of mine) {
      if (r.kind === "ws" || r.kind === "sse" || r.kind === "link") continue;
      let path = r.url;
      try {
        path = new URL(r.url).pathname;
      } catch {
        // Judged by the whole URL.
      }
      const e = core.effect(r.method, (r as any)._d ?? null, path, undefined);
      if (e.rw === "read") continue;
      if (r.kind === "beacon" || NOISY.test(path)) {
        noisy++;
        continue;
      }
      const row = `seq ${r.seq} ${r.method} ${where(r)}`;
      if (e.rw === "write") writes.push(`${row} (${e.basis === "name" ? `the name "${e.name}" reads like a mutation` : e.basis === "operation" ? "a GraphQL mutation" : `a ${r.method}`})`);
      else if (core.nameReads(e.name) === "fetch") fetching.push(e.name);
      else unknown.push(row);
    }
    const lines = [head];
    const more = (list: string[]): string => `${list.slice(0, 4).join("; ")}${list.length > 4 ? `; +${list.length - 4}` : ""}`;
    const named = fetching.length ? `${fetching.length} non-GET named like a fetch (${[...new Set(fetching)].slice(0, 4).join(", ")})` : "";
    lines.push(
      `writes: ${writes.length ? `${writes.length} state-changing: ${more(writes)}` : mine.length ? "none by method or name" : "nothing was sent"}${unknown.length ? ` | ${unknown.length} that may write (a non-GET whose name says nothing): ${more(unknown)}` : ""}${named ? ` | ${named}` : ""}${noisy ? ` | ${noisy} telemetry-like left out` : ""}`,
    );
    // The same request sent before this action and again during it, answered differently: something changed in between.
    const same = (r: ShimRecord): string => `${r.method} ${r.url} ${r.req.body.text ?? q(r.req.body.fields ?? "")}`;
    const changed: string[] = [];
    for (const r of mine) {
      if (!(r as any)._h) continue;
      const before = S.recs.filter((x) => x.seq < from && (x as any)._h && same(x) === same(r)).pop();
      if (before && (before as any)._h !== (r as any)._h) changed.push(`seq ${r.seq} ${where(r)} answers differently than seq ${before.seq} did before this action`);
    }
    if (changed.length) lines.push(`re-read: ${more(changed)}: state changed in between (by this action, or by someone else)`);
    return lines.join("\n");
  };

  // ---- output ---------------------------------------------------------------
  const bodySig = core.bodySig;
  const rowOf = (r: ShimRecord): string => {
    let where = r.url;
    try {
      const u = new URL(r.url);
      const keys = [...new Set([...u.searchParams.keys()])];
      where = `${u.host}${core.pathTemplate(u.pathname)}${keys.length ? `?${keys.join(",")}` : ""}`;
    } catch {
      // A URL that does not parse is shown as it was stored.
    }
    const status = r.error ? "ERR" : r.status === undefined ? (r.done ? "-" : "pending") : String(r.status);
    const req = bodySig(r.req.body);
    const frames = r.frames ? ` frames(out ${r.fout ?? 0}, in ${r.fin ?? 0})` : "";
    return `${r.kind} ${r.method} ${status} ${where}${r.disc ? ` ${r.disc}` : ""}${req ? ` ${req}` : ""} -> ${bodySig(r.res) || "-"}${frames}`;
  };
  /** Where the shim's own text is kept in this tab, for the one-line install after a reload. */
  let kept = "";
  const keep = (): void => {
    const places: string[] = [];
    try {
      // window.name outlives reloads and navigations of this tab, to other origins too. A name the page set is left alone.
      if (!TOP.name || MINE.test(TOP.name)) {
        TOP.name = cfg.source;
        places.push("window.name");
      }
    } catch {
      // A sandboxed document.
    }
    try {
      sessionStorage.setItem(SS_SRC, cfg.source);
      places.push("sessionStorage");
    } catch {
      // Storage is blocked on this page.
    }
    kept = places.join(" and ");
  };
  const status = (lead?: string): string => {
    const w = wrappers();
    const off = Object.keys(w).filter((k) => !w[k]);
    const undrained = S.recs.filter((r) => r.sent !== r.rev).length;
    return [
      `recon ${cfg.version}${lead ? ` ${lead}` : ""} | capture ${S.cap} | ${location.origin}`,
      `held: ${S.recs.length} record${S.recs.length === 1 ? "" : "s"} (${undrained} not yet in a full drain), seq up to ${S.seq}${restored ? `, ${restored} carried over the last navigation` : ""}${S.lost ? `, ${S.lost} LOST to the memory cap` : ""}`,
      `action: ${S.label ? q(S.label.action) : "none (requests are recorded as background)"}`,
      `wrappers: ${off.length ? `REPLACED by the page: ${off.join(", ")} (calls through them are not captured; see missed())` : "fetch, XMLHttpRequest, sendBeacon, WebSocket, EventSource, form submit, link clicks"}`,
      'use: __recon.mark("<label>", {feature, write}) before each UI action | await __recon.check() after it | __recon.drain({mode:"full"}) for the ledger | await __recon.pageload() | await __recon.pagedata() | __recon.snap("<row id>", "<selector>") | __recon.missed()',
      kept ? `after a reload or a navigation, in this tab: ${LINE}  (the shim's text stays in ${kept})` : "after a reload: install again as the first time (neither window.name nor sessionStorage can hold the shim's text on this page)",
    ].join("\n");
  };

  /** Index rows of some records, grouped by action, repeats folded; stops at the budget. */
  const groupRows = (list: ShimRecord[], budget: number): { lines: string[]; shown: number; last: number } => {
    const lines: string[] = [];
    let used = 0;
    let shown = 0;
    let last = 0;
    let group = "\u0000";
    let prev: { text: string; seqs: number[]; at: number } | null = null;
    for (const r of list) {
      const g = r.action === null ? "# background (no action marked)" : `# action ${q(r.action)}${r.feature ? ` feature=${r.feature}` : ""}${r.write === undefined ? "" : ` write=${r.write}`}`;
      const text = rowOf(r);
      if (used + text.length + g.length > budget && shown > 0) break;
      if (g !== group) {
        lines.push(g);
        used += g.length;
        group = g;
        prev = null;
      }
      if (prev && prev.text === text) {
        prev.seqs.push(r.seq);
        const x = prev.seqs;
        lines[prev.at] = `${x.length > 4 ? `${x.slice(0, 3).join(",")},..,${x[x.length - 1]}` : x.join(",")} (x${x.length}) ${text}`;
      } else {
        prev = { text, seqs: [r.seq], at: lines.length };
        lines.push(`${r.seq} ${text}`);
        used += text.length + 8;
      }
      shown++;
      last = r.seq;
      hide(r, "_c", r.done ? 2 : 1);
      hide(r, "_f", r.frames ? r.frames.length + (r.fdrop ?? 0) : 0);
    }
    return { lines, shown, last };
  };

  const compact = (opts: any): string => {
    // Without `since`: what the agent has not seen settled yet (new records, records that were pending, sockets with new frames).
    const fresh = (r: any): boolean => r._c !== 2 || (r.frames ? r.frames.length + (r.fdrop ?? 0) : 0) !== (r._f ?? 0);
    const since = opts.since ?? 0;
    const list = S.recs.filter((r) => (opts.since === undefined ? fresh(r) : r.seq >= since));
    const { lines, shown, last } = groupRows(list, opts.maxChars ?? 9000);
    const rest = list.length - shown;
    const head = `recon index | capture ${S.cap} | ${shown} records${shown ? ` (seq ${(list[0] as ShimRecord).seq}-${last})` : ""} | ${S.recs.length} held${S.lost ? ` | ${S.lost} LOST to the memory cap` : ""}`;
    if (!shown) lines.push("0 new requests: no fetch, XHR, beacon, socket or form request since the last index. If the action did load something, see __recon.missed().");
    else lines.unshift("columns: seq kind METHOD status host/path-template?query-keys [discriminator] request-shape -> response-shape (types only)");
    if (rest > 0) lines.push(`more: ${rest} records not shown. Call __recon.drain({since:${last + 1}})`);
    return [head, ...lines].join("\n");
  };

  const filler = (n: number, seed: number): string => {
    // High-entropy text: a harness that measures a result in tokens cannot count it as short.
    const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let x = seed | 1;
    let s = "";
    while (s.length < n) {
      x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
      s += a.charAt((x >> 16) % 62);
    }
    return s;
  };
  const full = (opts: any): string => {
    const minChars = opts.minChars ?? 64000;
    const maxRaw = Math.max(20000, Math.floor(((opts.maxChars ?? 1000000) - 4000) * 0.74));
    // `skip: true` leaves out scripts, media and telemetry; `{hosts, types}` says which.
    const skip = opts.skip === true ? { types: ["script", "media", "telemetry"] } : opts.skip || {};
    const out = (r: ShimRecord): boolean => {
      const host = (/^[a-z]+:\/\/([^/?#:]+)/i.exec(r.url)?.[1] ?? "").toLowerCase();
      return (skip.hosts ?? []).some((h: string) => host === h || host.endsWith(`.${h}`)) || (skip.types ?? []).includes(typeOf(r));
    };
    const held = S.recs.filter((r) => (opts.all || r.sent !== r.rev) && r.seq >= (opts.since ?? 0));
    const want = held.filter((r) => !out(r));
    const chunk: ShimRecord[] = [];
    let size = 0;
    // Snapshots count too: many long ones would make a frame larger than what was asked for.
    const allSnaps = S.snaps.filter((x: any) => opts.all || !x._s);
    const snaps: Snap[] = [];
    for (const x of allSnaps) {
      const n = q(x).length;
      if (snaps.length && size + n > maxRaw) break;
      snaps.push(x);
      size += n;
    }
    for (const r of want) {
      const n = q(r).length;
      if (chunk.length + snaps.length && size + n > maxRaw) break;
      chunk.push(r);
      size += n;
    }
    const env: DrainEnvelope = {
      format: "recon-drain",
      v: 2,
      shim: cfg.version,
      cap: S.cap,
      origin: location.origin,
      page: location.href,
      t: now(),
      records: chunk,
      drained: [],
      ...(held.length > want.length ? { skipped: held.length - want.length } : {}),
      remaining: want.length - chunk.length + allSnaps.length - snaps.length,
      lost: S.lost,
      sources: sourcesOf(),
      cookies: (() => {
        try {
          return document.cookie
            .split("; ")
            .map((c) => c.split("=")[0] as string)
            .filter(Boolean);
        } catch {
          return [];
        }
      })(),
      missed: missedList(),
      snaps,
      marks: S.marks,
      perfFull,
      wrappers: wrappers(),
    };
    for (const r of chunk) {
      const last = S.drained[S.drained.length - 1];
      if (last && r.seq >= last[0] && r.seq <= last[1] + 1) last[1] = Math.max(last[1], r.seq);
      else S.drained.push([r.seq, r.seq]);
    }
    env.drained = S.drained;
    let payload = q(env);
    if (payload.length > maxRaw * 1.3 && chunk.length === 1) {
      // One record larger than a whole chunk: its bodies are dropped, and it says so.
      const r = { ...(chunk[0] as ShimRecord), note: "bodies dropped: this record alone exceeds the drain chunk size" };
      r.req = { headers: r.req.headers, body: { kind: r.req.body.kind, size: r.req.body.size, truncated: true } };
      if (r.res) r.res = { kind: r.res.kind, ctype: r.res.ctype, size: r.res.size, shape: r.res.shape, truncated: true };
      delete r.frames;
      env.records = [r];
      payload = q(env);
    }
    for (const r of chunk) r.sent = r.rev;
    // What was left out counts as handled: the next plain drain does not bring it, `all` does.
    for (const r of held) if (r.done && out(r)) r.sent = r.rev;
    for (const x of env.snaps ?? []) hide(x, "_s", 1);
    const frame = core.frame(payload);
    const range = chunk.length ? `seq ${(chunk[0] as ShimRecord).seq}-${(chunk[chunk.length - 1] as ShimRecord).seq}` : "nothing new";
    let head =
      `recon-drain 2 | capture ${S.cap} | ${chunk.length} records (${range})${env.snaps?.length ? `, ${env.snaps.length} snapshots` : ""}${env.skipped ? ` | ${env.skipped} left out by skip` : ""} | ${env.remaining} remaining${env.remaining ? ' (call __recon.drain({mode:"full"}) again after ingesting this one)' : ""} | frame ${frame.length} chars. ` +
      `This is a transport frame for the ledger, not text to read. Run: recon ingest <site> <path of the file this result was saved to>. ` +
      `If this text arrived inline and not as a saved-file notice, the result was too short for the harness to save: call __recon.drain({mode:"full",all:true,minChars:${minChars * 2}}). `;
    // The first 2 KB of a saved result are shown to the model as a preview: keep them free of payload.
    if (minChars > 0) head = head.padEnd(2100, " .");
    const text = `${head}\n${frame}\n`;
    return text.length < minChars ? text + filler(minChars - text.length, frame.length) : text;
  };

  const save = (): void => {
    try {
      const keep = S.recs.filter((r) => r.sent !== r.rev || !r.done);
      for (const r of keep) {
        if (!r.done) {
          r.error = r.error ?? "the page navigated away before the response was read";
          r.done = true;
          r.rev++;
        }
      }
      // Snapshots already in a full drain are not carried: the ledger has them.
      const pack = (recs: ShimRecord[]): string => q({ v: 2, s: { ...S, recs, snaps: S.snaps.filter((x: any) => !x._s) }, shown: recs.map((r: any) => [r.seq, r._c, r._f]) });
      let text = pack(keep);
      if (text.length > CAPS.persist) {
        // Too much to carry: keep the index facts, drop the bodies, and say so on each record.
        text = pack(
          keep.map((r) => ({
            ...r,
            note: `${r.note ? `${r.note}; ` : ""}bodies dropped when the page navigated before a full drain`,
            req: { headers: r.req.headers, body: { kind: r.req.body.kind, size: r.req.body.size, shape: r.req.body.shape, truncated: true } },
            res: r.res ? { kind: r.res.kind, ctype: r.res.ctype, size: r.res.size, shape: r.res.shape, truncated: true } : undefined,
            frames: undefined,
          })) as ShimRecord[],
        );
      }
      sessionStorage.setItem(SS_STATE, text);
    } catch {
      // Storage is full or blocked: what was not drained before the navigation is gone.
    }
  };
  TOP.addEventListener("pagehide", save);
  TOP.addEventListener("pageshow", (e: PageTransitionEvent) => {
    if (e.persisted) adopt();
  });
  keep();

  const api = {
    version: cfg.version,
    /** Name the UI action that is about to happen. No argument: back to background. */
    mark(label?: string, opts?: { feature?: string; write?: boolean }): string {
      // The action that ends here: did its requests arrive? One clause, so that a silent action is noticed at once.
      const before = S.label ? S.marks[S.marks.length - 1] : undefined;
      const waiting = before ? S.recs.filter((r) => r.action === before.action && !r.done && r.kind !== "ws" && r.kind !== "sse").length : 0;
      const around = before ? aroundSince(markedPerf).length : 0;
      const prev = before
        ? ` | previous ${q(before.action)}: ${before.requests} request${before.requests === 1 ? "" : "s"}${before.requests ? (waiting ? `, ${waiting} still pending` : ", all answered") : around ? "" : " (nothing was sent)"}${around ? `, ${around} more went around the recorder (__recon.missed())` : ""}`
        : "";
      markedPerf = performance.now();
      if (label === undefined || label === null || label === "") {
        S.label = null;
        return `recon: no action; requests are recorded as background${prev}`;
      }
      S.label = { action: String(label).slice(0, 200), at: now() };
      if (opts && opts.feature !== undefined) S.label.feature = String(opts.feature).slice(0, 80);
      if (opts && typeof opts.write === "boolean") S.label.write = opts.write;
      if (S.marks.length < 1000) S.marks.push({ ...S.label, requests: 0 });
      return `recon: action ${q(S.label.action)} from seq ${S.seq + 1}${prev}`;
    },
    /** After an action: did its requests arrive, and did any of them write? Two or three lines. */
    check(opts?: any): Promise<string> {
      return check(opts);
    },
    /** Load the page again in a hidden frame with the recorder in place: the requests of the page's own start-up. */
    pageload(opts?: any): Promise<string> {
      return pageload(opts);
    },
    /** The data inside the page's own HTML, by name, size and shape; `{show: "<name>"}` prints one value. */
    pagedata(opts?: any): Promise<string> {
      return pagedata(opts);
    },
    /** Store what the page (or the region of a selector) shows, under an inventory row id. */
    snap(id: string, selector?: string, opts?: any): string {
      try {
        return snap(id, selector, opts);
      } catch (e) {
        return `recon snap: failed (${String((e as Error).message).slice(0, 120)}). Nothing stored.`;
      }
    },
    /** `{mode:"full"}` for the ledger; `{wait: ms}` returns a promise that settles when the page's requests have. */
    drain(opts?: any): string | Promise<string> {
      const o = opts || {};
      const run = (): string => (o.mode === "full" ? full(o) : compact(o));
      if (!o.wait) return run();
      const end = now() + Number(o.wait);
      return new Promise((resolve) => {
        const tick = (): void => {
          if ((!S.recs.some((r) => !r.done) && now() - active > 150) || now() > end) resolve(run());
          else setTimeout(tick, 40);
        };
        tick();
      });
    },
    missed(): string {
      const list = missedList();
      const since = list.filter((m) => m.seq !== undefined).length;
      const head = `recon missed | ${list.length} of ${perf.length} fetch/XHR/beacon calls in the browser's resource timing list were not captured (${list.filter((m) => m.why === "bypassed").length} bypassed the wrappers, ${list.filter((m) => m.why === "before-install").length} made before install)${since ? ` | ${since} of them have a captured request of the same operation (seq given)` : ""}`;
      // why, type, status, METHOD, host/path?query-keys, discriminator. The method is the one of a captured request of the same operation; the browser's list has none.
      const rows = new Map<string, { n: number; at: number }>();
      for (const m of list) {
        let target = m.url;
        try {
          const u = new URL(m.url);
          const keys = [...new Set([...u.searchParams.keys()])];
          target = `${u.host}${u.pathname}${keys.length ? `?${keys.join(",")}` : ""}`;
        } catch {
          // Shown as stored.
        }
        const row = `${m.why} ${m.type} ${m.status ?? "-"} ${m.method ?? "?"} ${target}${m.disc ? ` ${m.disc}` : ""}${m.seq !== undefined ? ` = seq ${m.seq}` : ""}`;
        const had = rows.get(row);
        if (had) had.n++;
        else rows.set(row, { n: 1, at: m.at });
      }
      const lines = [...rows].slice(0, 60).map(([row, x]) => `${row}${x.n > 1 ? ` (x${x.n})` : ""} at ${x.at >= 0 ? "+" : ""}${(x.at / 1000).toFixed(1)}s`);
      if (rows.size > 60) lines.push(`more: ${rows.size - 60} not shown; the full list is stored by the next full drain`);
      if (list.some((m) => !m.method)) lines.push("method ?: the browser's timing list has no HTTP methods and no bodies. `await __recon.pageload()` repeats the page's start-up with the recorder in place and gives both");
      if (perfFull) lines.push("note: the page's resource timing buffer was full at install, so calls made before install may be missing from this list");
      if (list.some((m) => m.why === "bypassed")) lines.push("bypassed: the page calls a fetch or XHR reference it saved before install (or a worker, iframe or service worker made the call). `await __recon.pageload()` records a page that saves its references at start-up; else capture with a driver that injects the shim before page scripts, or ingest a HAR.");
      if (list.some((m) => m.why === "before-install" && m.seq === undefined)) lines.push("before-install: `await __recon.pageload()` captures them; or repeat the feature inside the app (move away and back without a reload).");
      if (!list.length) lines.push("nothing missed: every listed call went through the wrappers. Not listed by the browser at all: WebSocket, requests from workers and iframes, navigations.");
      return [head, ...lines].join("\n");
    },
    status(lead?: string): string {
      return status(lead);
    },
  };
  Object.defineProperty(TOP, KEY, { value: api, configurable: true, enumerable: false, writable: false });
  return status("installed");
}
