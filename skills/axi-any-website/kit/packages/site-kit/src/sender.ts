import { once } from "node:events";
import type { IncomingMessage } from "node:http";
import { Readable, type Transform } from "node:stream";

/**
 * One request, sent plainly over `node:http`: it carries the headers it was given and the few that HTTP itself needs (`host`,
 * `connection`, `content-length`, `accept-encoding`). Node's `fetch` adds more that nobody declared (`sec-fetch-mode: cors`,
 * `accept-language: *`, and `pragma` and `cache-control` to a conditional read), as if a page had sent the request, and there are
 * sites that refuse a request for that. Nothing here stands in for a browser: what is not declared is left out.
 *
 * A redirect is an answer like any other. Connections are kept for the next request (Node's own agents, which also follow
 * `NODE_USE_ENV_PROXY`).
 */
export interface Send {
  method: string;
  headers: Record<string, string>;
  body?: string | Uint8Array | FormData;
  /** For the whole exchange, the body of the answer included. */
  timeoutMs: number;
}

/** A connection that is not there after this time will not come: the next attempt is a better use of the wait. */
const CONNECT_MS = 10_000;

/** What came back. The body is read once: as a whole with `text()` (which may be asked again), or in pieces with `body`. */
export class Answer {
  readonly status: number;
  /** Lower-case names; a header that came several times is joined with a comma, `set-cookie` is in `cookies` alone. */
  readonly headers = new Map<string, string>();
  /** The `set-cookie` lines, each as it came. */
  readonly cookies: string[] = [];
  body: Readable;
  private readonly source: Readable;
  private whole?: Promise<string>;

  constructor(message: IncomingMessage, body: Readable) {
    this.status = message.statusCode ?? 0;
    this.body = this.source = body;
    for (let i = 0; i < message.rawHeaders.length; i += 2) {
      const [name, value] = [(message.rawHeaders[i] as string).toLowerCase(), message.rawHeaders[i + 1] as string];
      if (name === "set-cookie") this.cookies.push(value);
      else this.headers.set(name, this.headers.has(name) ? `${this.headers.get(name)}, ${value}` : value);
    }
  }

  text(): Promise<string> {
    return (this.whole ??= (async () => {
      const pieces: Buffer[] = [];
      for await (const piece of this.body) pieces.push(piece as Buffer);
      return new TextDecoder().decode(Buffer.concat(pieces));
    })());
  }

  /** The start of the text, at least `chars` long when there is that much. `body` still gives all of it, and a failure when its turn comes. */
  async head(chars: number): Promise<string> {
    if (this.whole) return this.whole;
    const rest = this.source[Symbol.asyncIterator]();
    const pieces: Buffer[] = [];
    let ended = false;
    let failure: unknown;
    for (let bytes = 0; bytes < chars && !ended && !failure; ) {
      try {
        const next = await rest.next();
        if (next.done) ended = true;
        else {
          pieces.push(next.value as Buffer);
          bytes += (next.value as Buffer).length;
        }
      } catch (error) {
        failure = error;
      }
    }
    const read = [...pieces];
    this.body = Readable.from(
      (async function* () {
        yield* read;
        if (failure) throw failure;
        while (!ended) {
          const next = await rest.next();
          if (next.done) return;
          yield next.value as Buffer;
        }
      })(),
      { objectMode: false },
    );
    this.body.on("error", () => undefined);
    return new TextDecoder().decode(Buffer.concat(pieces));
  }

  /** The rest of the body is not wanted. */
  drop(): void {
    if (!this.source.readableEnded) this.source.destroy();
    if (this.body !== this.source) this.body.destroy();
  }
}

export async function send(url: URL, { method, headers, body, timeoutMs }: Send): Promise<Answer> {
  let bytes = body as string | Uint8Array | undefined;
  headers = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, value.trim()]));
  if (body !== undefined && typeof body !== "string" && !(body instanceof Uint8Array)) {
    const form = new Response(body);
    headers["content-type"] = form.headers.get("content-type") as string;
    bytes = new Uint8Array(await form.arrayBuffer());
  }
  if (bytes !== undefined) headers["content-length"] = String(Buffer.byteLength(bytes));
  // A part of a file is a part of its own bytes, not of packed ones.
  headers["accept-encoding"] ??= headers.range ? "identity" : url.protocol === "https:" ? "gzip, deflate, br" : "gzip, deflate";
  const { request } = url.protocol === "https:" ? await import("node:https") : await import("node:http");

  return new Promise<Answer>((resolve, reject) => {
    const outgoing = request(url, { method, headers, maxHeaderSize: 65_536 });
    let incoming: IncomingMessage | undefined;
    const end = (why: Error): unknown => (incoming ?? outgoing).destroy(why);
    const late = setTimeout(() => end(Object.assign(new Error("no answer in time"), { name: "TimeoutError" })), timeoutMs);
    outgoing.on("error", reject);
    outgoing.on("close", () => clearTimeout(late));
    outgoing.on("socket", (socket) => {
      if (!socket.connecting) return;
      const unreachable = setTimeout(() => end(Object.assign(new Error("no connection"), { code: "ETIMEDOUT" })), CONNECT_MS);
      const settled = (): void => clearTimeout(unreachable);
      socket.once(url.protocol === "https:" ? "secureConnect" : "connect", settled).once("close", settled);
    });
    outgoing.on("response", (message) => {
      incoming = message;
      unpacked(message, method).then((stream) => {
        // Whoever reads the body gets the failure; one that nobody reads must not end the process.
        stream.on("error", () => undefined);
        resolve(new Answer(message, stream));
      }, reject);
    });
    outgoing.end(bytes);
  });
}

/** The body as the site wrote it, before it was packed for the way. */
async function unpacked(message: IncomingMessage, method: string): Promise<Readable> {
  const packed = (message.headers["content-encoding"] ?? "").toLowerCase().split(",").map((name) => name.trim()).filter(Boolean);
  if (!packed.length || method === "HEAD" || message.statusCode === 204 || message.statusCode === 304) return message;
  const zlib = await import("node:zlib");
  // A site may end without the last mark of the format: what arrived is the answer then, as it is in a browser.
  const flush = { flush: zlib.constants.Z_SYNC_FLUSH, finishFlush: zlib.constants.Z_SYNC_FLUSH };
  const brotli = { flush: zlib.constants.BROTLI_OPERATION_FLUSH, finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH };
  const makers: Record<string, (first: number) => Transform> = {
    gzip: () => zlib.createGunzip(flush),
    "x-gzip": () => zlib.createGunzip(flush),
    // Some sites send `deflate` without its two-byte head.
    deflate: (first) => ((first & 0x0f) === 8 ? zlib.createInflate(flush) : zlib.createInflateRaw(flush)),
    br: () => zlib.createBrotliDecompress(brotli),
  };
  if (packed.some((name) => !makers[name])) return message;
  const { pipeline } = await import("node:stream");
  let stream: Readable = message;
  for (const name of packed.reverse()) {
    const first = name === "deflate" ? await firstByte(stream) : 0;
    const next = (makers[name] as (first: number) => Transform)(first);
    // A failure of the connection reaches the reader through the last stream of the chain, and dropping that one drops the connection.
    pipeline(stream, next, () => undefined);
    stream = next;
  }
  return stream;
}

async function firstByte(stream: Readable): Promise<number> {
  if (!stream.readableLength && !stream.readableEnded) await once(stream, "readable");
  const piece = stream.read() as Buffer | null;
  if (piece?.length) stream.unshift(piece);
  return piece?.[0] ?? 8;
}
