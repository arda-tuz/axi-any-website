import type { DecodedBody, Shape } from "../core/core.ts";
import type { Frame, MissedCall, PageSource, ResponseInfo, Snap } from "../shim/page.ts";

/** 2: the ledger is raw (no value is masked), JSON bodies are stored as their own text, credentials carry their value. */
export const LEDGER_FORMAT = 2;

/** A credential in a request (`creds`) or handed out by a response (`issued`): where it sat and its value. */
export interface CredRef {
  /** `header:authorization`, `query:api_key`, `body:csrf`, `response:token`, `html:csrf-token`. */
  at: string;
  /** The value, without an authorization scheme word. */
  v: string;
  /** How the page obtains the value, when the shim found it in the page (requests only). */
  src?: { kind: string; name: string; expr: string };
}

/** One line of `index.jsonl`: everything the analyses need without opening a body file. */
export interface IndexRecord {
  /** Ledger sequence number: what every command calls `<seq>`. */
  n: number;
  /** Where the record came from: capture id (shim), `har-<hash>` or `net-<hash>`, its sequence there, and its revision. */
  cap: string;
  seq: number;
  rev: number;
  /** `shim`: captured in the page. `har`: from a HAR file. `netlog`: a row of a browser tool's network listing (no bodies). */
  src: "shim" | "har" | "netlog";
  /** `pageload`: sent while `pageload()` loaded the page again in a frame with the recorder in place. */
  via?: string;
  t: string;
  kind: string;
  action: string | null;
  feature?: string;
  write?: boolean;
  /** Milliseconds between the action mark and the request. */
  age?: number;
  method: string;
  /** Full URL, as the page sent it. */
  url: string;
  host: string;
  path: string;
  page?: string;
  status?: number;
  error?: string;
  note?: string;
  dur?: number;
  /** Whether the browser attached cookies: `include`, `same-origin`, `omit`. */
  cred?: string;
  /** Operation discriminator inside one URL (RPC method, GraphQL operation, tRPC procedure). */
  disc?: string;
  protocol?: string;
  /** The same discriminator as a place a request matcher can test. Absent for batches and tRPC paths. */
  discAt?: { in: "query" | "body"; key: string; value: string };
  /** Headers the page set (shim) or all non-browser headers (HAR). */
  headers: Record<string, string>;
  req: { kind: string; ctype?: string; size?: number; sig?: string; keys?: string[] };
  res: { kind: string; ctype?: string; size?: number; bytes?: number; sig?: string; truncated?: boolean; streaming?: boolean; hash?: string; type?: string };
  creds?: CredRef[];
  issued?: CredRef[];
  frames?: { out: number; in: number; dropped: number };
}

/** `bodies/<n>.json`: the request and response of one record, as they were. */
export interface BodyFile {
  n: number;
  /** `browser`: headers the browser added by itself (only a HAR knows them), kept apart from what the page set. */
  request: { headers: Record<string, string>; body: DecodedBody; browser?: Record<string, string> };
  response: ResponseInfo | null;
  frames?: Frame[];
}

export interface CaptureInfo {
  src: "shim" | "har" | "netlog";
  origin?: string;
  shim?: string;
  file?: string;
  first: string;
  last: string;
  records: number;
  lost?: number;
  remaining?: number;
  /** Records left out by the `skip` option of its drains. */
  skipped?: number;
  perfFull?: boolean;
  wrappers?: Record<string, boolean>;
  missed?: MissedCall[];
  cookies?: string[];
  /** Places of the page that held a value a request carried. */
  sources?: PageSource[];
  /** Every `mark()` of the capture with the number of requests it caused: an action with none leaves no other trace. */
  marks?: { action: string; feature?: string; write?: boolean; at: number; requests: number }[];
}

/** One line of `snaps.jsonl`: what the page showed for an inventory row, as `snap()` stored it. */
export interface StoredSnap extends Snap {
  cap: string;
}

export interface Meta {
  format: number;
  site: string;
  created: string;
  updated: string;
  /** Next free ledger sequence number. */
  next: number;
  captures: Record<string, CaptureInfo>;
}

export type { DecodedBody, Frame, MissedCall, PageSource, ResponseInfo, Shape, Snap };
